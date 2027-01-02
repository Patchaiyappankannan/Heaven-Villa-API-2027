require('dotenv').config();
const express = require('express');
const sql = require('mssql');
const cors = require('cors');
const crypto = require('crypto');
const nodemailer = require('nodemailer');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { unlink } = require('fs/promises');
const config = require('./config');
const { calculateBooking, requiredRooms } = require('./booking-calculator');
const { calculateAvailability } = require('./availability-calculator');

const app = express();
const pool = new sql.ConnectionPool(config.database);
const dbReady = pool.connect();
app.use(cors());
app.use(express.json({ limit: '2mb' }));

const uploadDir = path.join(__dirname, 'uploads');
fs.mkdirSync(uploadDir, { recursive: true });
app.use('/uploads', express.static(uploadDir));
const upload = multer({
    storage: multer.diskStorage({
        destination: uploadDir,
        filename: (_req, file, cb) => {
            const ext = path.extname(file.originalname).toLowerCase();
            cb(null, `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${ext}`);
        },
    }),
    limits: { fileSize: 5 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => cb(null, ['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)),
});

const fail = (status, message) => Object.assign(new Error(message), { status });
const handle = (fn) => (req, res, next) => fn(req, res).catch(next);
const pick = (row, keys) => keys.find((k) => row[k] != null);
const ID_KEYS = ['ROOM_TYPE', 'ROOMTYPE', 'ROOM_ID', 'id', 'ID'];
const PRICE_KEYS = ['ROOM_PRICE', 'PRICE', 'AMOUNT', 'price', 'COST'];

async function query(text, params = {}) {
    await dbReady;
    const request = pool.request();
    for (const [key, value] of Object.entries(params)) request.input(key, value);
    return request.query(text);
}

async function txQuery(transaction, text, params = {}) {
    const request = transaction.request();
    for (const [key, value] of Object.entries(params)) request.input(key, value);
    return request.query(text);
}

function toIso(value) {
    if (value instanceof Date && !isNaN(value)) return value.toISOString().slice(0, 10);
    const s = String(value || '');
    const iso = s.includes('/') ? s.split('/').reverse().join('-') : s;
    const d = new Date(iso);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || isNaN(d) || d.toISOString().slice(0, 10) !== iso) throw fail(400, 'Invalid date');
    return iso;
}
const dmy = (iso) => iso.split('-').reverse().join('/');
const todayIso = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

async function findBookings(type, from, to, executor = query) {
    const roomType = Number(type);
    const types = roomType === 1 ? [1, 2, 3] : [1, roomType];
    const params = { t0: types[0], t1: types[1], from, to };
    if (roomType === 1) params.t2 = types[2];
    const columnResult = await executor(`SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_NAME='orderrooms'`, {});
    const knownStatusColumns = new Set(['STATUS', 'CUS_STATUS', 'BOOKING_STATUS']);
    const statusColumns = columnResult.recordset.map((row) => String(row.COLUMN_NAME))
        .filter((column) => knownStatusColumns.has(column.toUpperCase()));
    const notCancelled = statusColumns.map((column) =>
        `AND ([${column}] IS NULL OR UPPER(LTRIM(RTRIM(CONVERT(nvarchar(50),[${column}])))) NOT IN ('CANCELLED','CANCELED'))`).join('\n');
    const text = roomType === 1
        ? `SELECT CUS_ROOMTYPE,CUS_NOOFROOMS,CUS_FROMDATE,CUS_TODATE FROM orderrooms
           WHERE CUS_ROOMTYPE IN (@t0,@t1,@t2)
           AND CONVERT(date,CUS_FROMDATE,103) < @to
           AND CONVERT(date,CUS_TODATE,103) > @from ${notCancelled}`
        : `SELECT CUS_ROOMTYPE,CUS_NOOFROOMS,CUS_FROMDATE,CUS_TODATE FROM orderrooms
           WHERE CUS_ROOMTYPE IN (@t0,@t1)
           AND CONVERT(date,CUS_FROMDATE,103) < @to
           AND CONVERT(date,CUS_TODATE,103) > @from ${notCancelled}`;
    const result = await executor(text, params);
    return result.recordset;
}

async function availability(type, from, to, count, totalOverride, executor = query, roomRows) {
    const roomType = Number(type);
    const rows = await findBookings(roomType, from, to, executor);
    const roomResult = roomRows ? { recordset: roomRows } : await executor('SELECT ID,ROOM_COUNT FROM roomslist', {});
    const room = roomResult.recordset.find((r) => Number(r.ID) === roomType);
    if (!room) throw fail(404, 'Room not found');
    const configuredCount = Number(room.ROOM_COUNT);
    if (!Number.isInteger(configuredCount) || configuredCount < 1) throw fail(500, 'Invalid configured room count');
    const total = totalOverride === undefined ? configuredCount : Number(totalOverride);
    const result = calculateAvailability(roomType, total, rows, from, to, count);
    return { bookingArray: rows, ...result };
}

app.get('/roomlist', handle(async (_req, res) => {
    const result = await query('SELECT * FROM roomslist');
    res.json(result.recordset);
}));

app.post('/check-availability', handle(async (req, res) => {
    const b = req.body;
    const type = Number(b.CUS_ROOMTYPE);
    const count = Number(b.CUS_NOOFROOMS);
    if (![1, 2, 3].includes(type) || !Number.isInteger(count) || count < 1) throw fail(400, 'Invalid room request');
    const result = await availability(type, toIso(b.CUS_FROMDATE), toIso(b.CUS_TODATE), count);
    res.json({ ...result, message: 'success' });
}));

app.get('/availability', handle(async (req, res) => {
    const roomType = Number(req.query.roomType);
    if (![1, 2, 3].includes(roomType)) throw fail(400, 'Invalid room type');
    const from = toIso(req.query.checkIn);
    const to = toIso(req.query.checkOut);
    if (to <= from) throw fail(400, 'Check-out must be after check-in');
    const result = await availability(roomType, from, to);
    res.json({ roomType, total: result.total, booked: result.booked, available: result.availableRooms });
}));

app.post('/orders', handle(async (req, res) => {
    const b = req.body;
    const name = String(b.CUS_NAME || '').trim();
    const from = toIso(b.CUS_FROMDATE);
    const to = toIso(b.CUS_TODATE);
    const nights = (new Date(to) - new Date(from)) / 86400000;
    const adults = Number(b.CUS_NOOFADULT);
    const children = Number(b.CUS_NOOFCHILDREN);
    if (!name || !/^\S+@\S+\.\S+$/.test(b.CUS_EMAIL) || !/^\d{10}$/.test(b.CUS_MOB)) throw fail(400, 'Check name, email and mobile');
    if (from < todayIso() || nights < 1) throw fail(400, 'Check the dates');
    if (![adults, children].every(Number.isInteger) || adults < 1 || children < 0) throw fail(400, 'Check rooms and guests');
    const items = Array.isArray(b.items) && b.items.length
        ? b.items
        : [{ CUS_ROOMTYPE: b.CUS_ROOMTYPE, CUS_NOOFROOMS: b.CUS_NOOFROOMS }];
    if (!items.every((item) => [1, 2, 3].includes(Number(item.CUS_ROOMTYPE)) &&
        Number.isInteger(Number(item.CUS_NOOFROOMS)) && Number(item.CUS_NOOFROOMS) > 0)) {
        throw fail(400, 'Unknown room or invalid room count');
    }
    const itemCounts = new Map();
    for (const item of items) {
        const type = Number(item.CUS_ROOMTYPE);
        itemCounts.set(type, (itemCounts.get(type) || 0) + Number(item.CUS_NOOFROOMS));
    }
    const normalizedItems = Array.from(itemCounts, ([type, count]) => ({ type, count }));
    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    let ids, total, committed = false;
    try {
        const lock = await txQuery(transaction, `DECLARE @result int;
            EXEC @result=sp_getapplock @Resource='hv_booking',@LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=10000;
            SELECT @result AS result`);
        if (lock.recordset[0].result < 0) throw fail(503, 'Server busy, try again');
        const rooms = (await txQuery(transaction, 'SELECT * FROM roomslist WITH (UPDLOCK,HOLDLOCK) ORDER BY ID')).recordset;
        const selected = normalizedItems.map((item) => {
            const room = rooms.find((r) => String(r[pick(r, ID_KEYS)]) === String(item.type));
            if (!room) throw fail(400, 'Unknown room');
            const roomCapacity = Number(room.ROOM_COUNT);
            if (!Number.isInteger(roomCapacity) || roomCapacity < 1) throw fail(500, 'Invalid configured room count');
            if (item.count > roomCapacity) throw fail(400, 'Room count exceeds configured capacity');
            const price = Number(room[pick(room, PRICE_KEYS)]);
            if (!(price > 0)) throw fail(500, 'Room price column not found');
            const maxAdults = Number(room.MAX_ADULTS || (item.type === 2 ? 4 : item.type === 3 ? 3 : 4));
            const extraAllowed = room.EXTRA_ADULT_ALLOWED === true || Number(room.EXTRA_ADULT_ALLOWED) === 1;
            const extraCharge = Number(room.EXTRA_ADULT_CHARGE || 0);
            const maxExtra = Number(room.MAX_EXTRA_ADULTS || 1);
            if (!(maxAdults > 0) || !Number.isInteger(maxExtra) || maxExtra < 0 ||
                (extraAllowed && !(extraCharge > 0))) throw fail(500, 'Invalid room occupancy settings');
            return { ...item, room, price, maxAdults, extraAllowed, extraCharge, maxExtra };
        });
        if (selected.some((item) => item.type === 1) && selected.some((item) => item.type !== 1)) {
            throw fail(400, 'Whole villa cannot be mixed with individual room types');
        }
        if (selected.length === 1) {
            const item = selected[0];
            const needed = requiredRooms(adults, item.maxAdults, item.extraAllowed, item.maxExtra);
            if (item.count < needed) throw fail(400, `Selected rooms are too low. ${needed} rooms needed for ${adults} adults.`);
        }
        for (const item of selected) {
            const result = await availability(item.type, from, to, item.count, undefined,
                (text, params) => txQuery(transaction, text, params), rooms);
            if (!result.available) throw fail(409, `Only ${result.availableRooms} rooms available`);
        }
        let calculation;
        try {
            calculation = calculateBooking(selected, adults, children, nights);
        } catch (err) {
            throw fail(400, err.message);
        }
        total = calculation.total;
        ids = [];
        for (let index = 0; index < selected.length; index += 1) {
            const item = selected[index];
            const calculated = calculation.items[index];
            const itemRequiredRooms = selected.length === 1
                ? requiredRooms(adults, item.maxAdults, item.extraAllowed, item.maxExtra)
                : item.count;
            const inserted = await txQuery(transaction, `INSERT INTO orderrooms
                (CUS_NAME,CUS_EMAIL,CUS_MOB,CUS_ROOMTYPE,CUS_FROMDATE,CUS_TODATE,CUS_NOOFROOMS,CUS_NOOFADULT,CUS_NOOFCHILDREN,CUS_AMTPERROOM,CUS_AMTPERDAY,CUS_TOTALAMT,CREATED_DATE,CUS_PAYMENTID,CUS_NOOFDAYS,CUS_PRICE_PER_ROOM,CUS_EXTRA_ADULT_CHARGE,CUS_MAX_ADULTS,CUS_MAX_EXTRA_ADULTS,CUS_EXTRA_ADULT_ALLOWED,CUS_EXTRA_ADULTS,CUS_REQUIRED_ROOMS)
                VALUES (@name,@email,@mobile,@type,@from,@to,@count,@adults,@children,@price,@perDay,@total,@created,@payment,@nights,@pricePerRoom,@extraCharge,@maxAdults,@maxExtra,@extraAllowed,@extraAdults,@requiredRooms);
                SELECT SCOPE_IDENTITY() AS id`,
                { name, email: b.CUS_EMAIL, mobile: b.CUS_MOB, type: item.type, from: dmy(from), to: dmy(to),
                  count: item.count, adults: calculated.adults, children: calculated.children, price: item.price,
                  perDay: calculated.total / nights, total: calculated.total, created: dmy(todayIso()),
                  payment: 'PAY_AT_HOTEL', nights, pricePerRoom: item.price, extraCharge: item.extraCharge,
                  maxAdults: item.maxAdults, maxExtra: item.maxExtra, extraAllowed: item.extraAllowed,
                  extraAdults: calculated.extraAdults, requiredRooms: itemRequiredRooms });
            ids.push(inserted.recordset[0].id);
        }
        await transaction.commit();
        committed = true;
    } finally {
        if (!committed) await transaction.rollback().catch(console.error);
    }
    try {
        const mail = nodemailer.createTransport({ service: 'gmail', auth: config.email });
        await mail.sendMail({ from: config.email.user, to: b.CUS_EMAIL, subject: 'Lé Heaven Inn booking confirmation',
            text: `Your booking is confirmed.\nCheck-in: ${dmy(from)}\nCheck-out: ${dmy(to)}\nTotal: Rs. ${total} (pay at hotel)` });
    } catch (err) {
        console.error('Email failed:', err.message);
        return res.status(500).send('Error sending email');
    }
    res.status(201).json({ message: 'Order placed successfully', ids, id: ids[0] });
}));

const ready = () => query(`IF NOT EXISTS (SELECT * FROM sys.tables WHERE name='sitecontent')
    CREATE TABLE sitecontent (id INT PRIMARY KEY, body NVARCHAR(MAX) NOT NULL);
    DECLARE @offerEnabledAdded BIT=0;
    IF COL_LENGTH('sitecontent','OFFER_ENABLED') IS NULL
    BEGIN
        SET @offerEnabledAdded=1;
        EXEC(N'ALTER TABLE sitecontent ADD OFFER_ENABLED BIT NOT NULL DEFAULT 1');
    END;
    IF @offerEnabledAdded=1
        EXEC(N'UPDATE sitecontent SET OFFER_ENABLED=CASE
            WHEN TRY_CAST(JSON_VALUE(body,''$.offer.enabled'') AS BIT) IS NULL THEN 1
            ELSE TRY_CAST(JSON_VALUE(body,''$.offer.enabled'') AS BIT) END
            WHERE id=1')`);
app.get('/content', handle(async (_req, res) => {
    await ready();
    const result = await query('SELECT body,OFFER_ENABLED FROM sitecontent WHERE id=1');
    if (!result.recordset.length) return res.json(null);
    const content = JSON.parse(result.recordset[0].body);
    content.offer = { ...(content.offer || {}), enabled: Boolean(result.recordset[0].OFFER_ENABLED) };
    res.json(content);
}));

const admin = express.Router();
const hash = (s) => crypto.createHash('sha256').update(String(s)).digest();
let fails = 0;
setInterval(() => { fails = 0; }, 15 * 60 * 1000).unref();
const loginFails = new Map();
setInterval(() => loginFails.clear(), 15 * 60 * 1000).unref();
admin.post('/login', handle(async (req, res) => {
    const ip = req.ip || 'unknown';
    const attempts = loginFails.get(ip) || 0;
    if (attempts >= 5) throw fail(429, 'Too many login attempts');
    const username = String(req.body.username || '');
    const password = String(req.body.password || '');
    const valid = crypto.timingSafeEqual(hash(username), hash(process.env.ADMIN_USER || '')) &&
        crypto.timingSafeEqual(hash(password), hash(process.env.ADMIN_PASSWORD || ''));
    if (!valid) {
        loginFails.set(ip, attempts + 1);
        throw fail(401, 'Wrong username or password');
    }
    loginFails.delete(ip);
    if (!process.env.JWT_SECRET) throw fail(503, 'JWT_SECRET is not set');
    const token = jwt.sign({ sub: username }, process.env.JWT_SECRET, { expiresIn: '8h' });
    res.json({ token });
}));
admin.use((req, res, next) => {
    if (fails >= 20) return next(fail(429, 'Too many attempts'));
    try {
        const token = (req.get('authorization') || '').replace(/^Bearer\s+/i, '');
        const payload = jwt.verify(token, process.env.JWT_SECRET || '');
        if (payload.sub !== process.env.ADMIN_USER) return next(fail(401, 'Invalid session'));
        next();
    } catch (err) {
        next(fail(401, 'Invalid or expired session'));
    }
});

async function primaryKey(table) {
    const result = await query(`SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE
        WHERE TABLE_NAME=@table AND CONSTRAINT_NAME LIKE 'PK_%'`, { table });
    if (!result.recordset.length) throw fail(500, `${table} has no primary key`);
    return result.recordset[0].COLUMN_NAME;
}
async function roomData(body) {
    const result = await query(`SELECT COLUMN_NAME,IS_NULLABLE,COLUMNPROPERTY(OBJECT_ID(TABLE_NAME),COLUMN_NAME,'IsIdentity') AS IsIdentity
        FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME='roomslist'`);
    const data = {};
    for (const c of result.recordset) {
        if (!c.IsIdentity && body[c.COLUMN_NAME] !== undefined) data[c.COLUMN_NAME] = body[c.COLUMN_NAME];
    }
    if (!Object.keys(data).length) throw fail(400, 'No valid room fields');
    return data;
}
const found = (result) => { if (!result.rowsAffected[0]) throw fail(404, 'Not found'); };

admin.get('/orders', handle(async (req, res) => {
    const key = await primaryKey('orderrooms');
    const page = Number(req.query.page || 1);
    const limit = Number(req.query.limit || 5);
    const search = String(req.query.search || '').trim();
    const upcoming = req.query.upcoming === 'true';
    if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 || limit > 1000) {
        throw fail(400, 'Invalid pagination');
    }
    const offset = (page - 1) * limit;
    const params = { offset, limit, search, today: todayIso() };
    const filters = [];
    if (search) filters.push(`(CHARINDEX(@search,COALESCE(CUS_NAME,''))>0 OR CHARINDEX(@search,COALESCE(CUS_MOB,''))>0)`);
    if (upcoming) filters.push(`CONVERT(date,CUS_FROMDATE,103)>=@today`);
    const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
    const countResult = await query(`SELECT COUNT(*) AS total FROM orderrooms ${where}`, params);
    const result = await query(`SELECT * FROM orderrooms ${where}
        ORDER BY TRY_CONVERT(date,CREATED_DATE,103) DESC,${key} DESC
        OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY`, params);
    res.json({
        orders: result.recordset.map((r) => ({ ...r, _id: r[key] })),
        totalCount: Number(countResult.recordset[0].total),
        page,
        limit,
    });
}));
admin.get('/dashboard-stats', handle(async (_req, res) => {
    const result = await query(`SELECT
        COUNT(*) AS allBookings,
        SUM(CASE WHEN CONVERT(date,CUS_FROMDATE,103)>=@today THEN 1 ELSE 0 END) AS upcoming,
        SUM(CASE WHEN CONVERT(date,CUS_FROMDATE,103)=@today THEN 1 ELSE 0 END) AS checkInToday,
        SUM(COALESCE(CUS_TOTALAMT,0)) AS bookedValue
        FROM orderrooms`, { today: todayIso() });
    const row = result.recordset[0];
    res.json({
        allBookings: Number(row.allBookings || 0),
        upcoming: Number(row.upcoming || 0),
        checkInToday: Number(row.checkInToday || 0),
        bookedValue: Number(row.bookedValue || 0),
    });
}));
admin.delete('/orders/:id', handle(async (req, res) => {
    const key = await primaryKey('orderrooms');
    const result = await query(`DELETE FROM orderrooms WHERE ${key}=@id`, { id: req.params.id });
    found(result);
    res.json({ deleted: 1 });
}));
admin.post('/rooms', handle(async (req, res) => {
    const data = await roomData(req.body);
    const cols = Object.keys(data);
    const values = cols.map((c, i) => `@v${i}`);
    const params = Object.fromEntries(cols.map((c, i) => [`v${i}`, data[c]]));
    const result = await query(`INSERT INTO roomslist (${cols.join(',')}) VALUES (${values.join(',')}); SELECT SCOPE_IDENTITY() AS id`, params);
    res.status(201).json({ id: result.recordset[0].id });
}));
admin.put('/rooms/:id', handle(async (req, res) => {
    const data = await roomData(req.body);
    const key = await primaryKey('roomslist');
    const currentResult = await query(`SELECT * FROM roomslist WHERE ${key}=@id`, { id: req.params.id });
    const current = currentResult.recordset[0];
    if (!current) throw fail(404, 'Room not found');
    if (data.EXTRA_ADULT_ALLOWED !== undefined) {
        data.EXTRA_ADULT_ALLOWED = data.EXTRA_ADULT_ALLOWED === true || data.EXTRA_ADULT_ALLOWED === 'true';
    }
    if (data.COST !== undefined && !(Number(data.COST) > 0)) throw fail(400, 'COST must be positive');
    if (data.ROOM_COUNT !== undefined && (!Number.isInteger(Number(data.ROOM_COUNT)) || Number(data.ROOM_COUNT) < 1)) {
        throw fail(400, 'ROOM_COUNT must be a whole number of at least 1');
    }
    if (data.MAX_ADULTS !== undefined && (!Number.isInteger(Number(data.MAX_ADULTS)) || Number(data.MAX_ADULTS) < 1)) {
        throw fail(400, 'MAX_ADULTS must be a whole number of at least 1');
    }
    if (data.EXTRA_ADULT_CHARGE !== undefined && !(Number(data.EXTRA_ADULT_CHARGE) >= 0)) {
        throw fail(400, 'EXTRA_ADULT_CHARGE cannot be negative');
    }
    if (data.MAX_EXTRA_ADULTS !== undefined &&
        (!Number.isInteger(Number(data.MAX_EXTRA_ADULTS)) || Number(data.MAX_EXTRA_ADULTS) < 1)) {
        throw fail(400, 'MAX_EXTRA_ADULTS must be a whole number of at least 1');
    }
    const effectiveAllowed = data.EXTRA_ADULT_ALLOWED ?? (current.EXTRA_ADULT_ALLOWED === true || Number(current.EXTRA_ADULT_ALLOWED) === 1);
    const effectiveCharge = data.EXTRA_ADULT_CHARGE !== undefined ? Number(data.EXTRA_ADULT_CHARGE) : Number(current.EXTRA_ADULT_CHARGE || 0);
    if (effectiveAllowed && !(effectiveCharge > 0)) throw fail(400, 'Extra adult charge must be positive when extra adults are enabled');
    if (data.ROOM_COUNT !== undefined) {
        const count = Number(data.ROOM_COUNT);
        const roomType = Number(req.params.id);
        if (!Number.isInteger(count) || count < 1) throw fail(400, 'ROOM_COUNT must be a whole number of at least 1');
        const maxToResult = await query(`SELECT MAX(CONVERT(date,CUS_TODATE,103)) AS maxTo
            FROM orderrooms WHERE CONVERT(date,CUS_TODATE,103) > @today`, { today: todayIso() });
        const maxTo = maxToResult.recordset[0]?.maxTo;
        if (maxTo) {
            const result = await availability(roomType, todayIso(), toIso(maxTo), undefined, count);
            if (count < result.booked) throw fail(409, `ROOM_COUNT cannot be lower than ${result.booked} rooms already booked on an upcoming date`);
        }
    }
    const sets = Object.keys(data).map((c, i) => `${c}=@v${i}`);
    const params = Object.fromEntries(Object.keys(data).map((c, i) => [`v${i}`, data[c]]));
    params.id = req.params.id;
    const result = await query(`UPDATE roomslist SET ${sets.join(',')} WHERE ${key}=@id`, params);
    found(result);
    res.json({ updated: 1 });
}));
admin.delete('/rooms/:id', handle(async (req, res) => {
    const key = await primaryKey('roomslist');
    const result = await query(`DELETE FROM roomslist WHERE ${key}=@id`, { id: req.params.id });
    found(result);
    res.json({ deleted: 1 });
}));
admin.put('/content', handle(async (req, res) => {
    const { facilities, contact, images, heroImages, offer } = req.body;
    if (!Array.isArray(facilities) || !contact) throw fail(400, 'Invalid content');
    const defaults = {
        mapEmbed: 'https://maps.google.com/maps?width=100%25&height=600&hl=en&q=13.0449408,80.1964032&t=&z=17&ie=UTF8&iwloc=B&output=embed',
        mapLink: 'https://maps.app.goo.gl/fuzUHG8yuhMTgKaq9',
    };
    let mapEmbed = String(contact.mapEmbed || '').trim();
    const iframeSrc = mapEmbed.match(/<iframe[^>]*\bsrc=["']([^"']+)["']/i);
    if (iframeSrc) mapEmbed = iframeSrc[1].trim();
    if (mapEmbed && mapEmbed !== defaults.mapEmbed &&
        !mapEmbed.startsWith('https://www.google.com/maps/embed')) {
        throw fail(400, 'Map embed URL must start with https://www.google.com/maps/embed');
    }
    let mapLink = String(contact.mapLink || '').trim();
    if (mapLink && !mapLink.startsWith('https://')) throw fail(400, 'Map link must start with https://');
    const savedContact = {
        ...contact,
        mapEmbed: mapEmbed || defaults.mapEmbed,
        mapLink: mapLink || defaults.mapLink,
    };
    await ready();
    const body = JSON.stringify({
        facilities, contact: savedContact, images: images || {}, heroImages: Array.isArray(heroImages) ? heroImages : [],
        offer: offer || {},
    });
    const enabled = offer?.enabled === true || offer?.enabled === 'true';
    await query(`IF EXISTS (SELECT 1 FROM sitecontent WHERE id=1)
        UPDATE sitecontent SET body=@body,OFFER_ENABLED=@enabled WHERE id=1
        ELSE INSERT INTO sitecontent (id,body,OFFER_ENABLED) VALUES (1,@body,@enabled)`, { body, enabled });
    res.json({ saved: true });
}));
admin.put('/offer-enabled', handle(async (req, res) => {
    const enabled = req.body.enabled === true || req.body.enabled === 'true';
    await ready();
    const result = await query(`UPDATE sitecontent SET OFFER_ENABLED=@enabled WHERE id=1`, { enabled });
    if (!result.rowsAffected[0]) throw fail(404, 'Website content not found');
    res.json({ enabled });
}));
admin.get('/rooms', handle(async (_req, res) => {
    const key = await primaryKey('roomslist');
    const columns = await query(`SELECT COLUMN_NAME,COLUMNPROPERTY(OBJECT_ID(TABLE_NAME),COLUMN_NAME,'IsIdentity') AS IsIdentity
        FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME='roomslist'`);
    const rows = await query('SELECT * FROM roomslist');
    res.json({
        columns: columns.recordset.filter((c) => !c.IsIdentity).map((c) => c.COLUMN_NAME),
        rooms: rows.recordset.map((r) => ({ ...r, _id: r[key] })),
    });
}));
admin.post('/upload', upload.single('file'), handle(async (req, res) => {
    if (!req.file) throw fail(400, 'Image file required');
    res.json({ url: `/uploads/${req.file.filename}` });
}));
admin.delete('/upload/:filename', handle(async (req, res) => {
    const filename = path.basename(req.params.filename);
    if (filename !== req.params.filename) throw fail(400, 'Invalid filename');
    await unlink(path.join(uploadDir, filename)).catch((err) => {
        if (err.code !== 'ENOENT') throw err;
    });
    res.json({ deleted: true });
}));

app.use('/admin', admin);
app.use((err, _req, res, _next) => {
    if (!err.status || err.status >= 500) console.error(err);
    res.status(err.status || 500).json({ error: err.status ? err.message : 'An error occurred' });
});

async function ensureTables() {
    await query(`
        IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name='roomslist')
        CREATE TABLE roomslist (
            ID INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
            NAME NVARCHAR(MAX) NULL,
            COST INT NOT NULL,
            ROOM_COUNT INT NOT NULL DEFAULT 1
        );
        DECLARE @roomCountAdded BIT=0;
        IF COL_LENGTH('roomslist','ROOM_COUNT') IS NULL
        BEGIN
            SET @roomCountAdded=1;
            EXEC(N'ALTER TABLE roomslist ADD ROOM_COUNT INT NOT NULL DEFAULT 1');
        END;
        IF @roomCountAdded=1
            EXEC(N'UPDATE roomslist SET ROOM_COUNT=CASE ID WHEN 1 THEN 1 WHEN 2 THEN 3 WHEN 3 THEN 2 ELSE 1 END');
        ELSE
            EXEC(N'UPDATE roomslist SET ROOM_COUNT=CASE ID WHEN 1 THEN 1 WHEN 2 THEN 3 WHEN 3 THEN 2 ELSE 1 END
                WHERE ROOM_COUNT IS NULL OR ROOM_COUNT < 1');
        IF COL_LENGTH('roomslist','MAX_ADULTS') IS NULL
            EXEC(N'ALTER TABLE roomslist ADD MAX_ADULTS INT NOT NULL DEFAULT 4');
        IF COL_LENGTH('roomslist','EXTRA_ADULT_ALLOWED') IS NULL
            EXEC(N'ALTER TABLE roomslist ADD EXTRA_ADULT_ALLOWED BIT NOT NULL DEFAULT 0');
        IF COL_LENGTH('roomslist','EXTRA_ADULT_CHARGE') IS NULL
            EXEC(N'ALTER TABLE roomslist ADD EXTRA_ADULT_CHARGE INT NOT NULL DEFAULT 0');
        IF COL_LENGTH('roomslist','MAX_EXTRA_ADULTS') IS NULL
            EXEC(N'ALTER TABLE roomslist ADD MAX_EXTRA_ADULTS INT NOT NULL DEFAULT 1');
        EXEC(N'UPDATE roomslist SET MAX_ADULTS=CASE ID WHEN 1 THEN 4 WHEN 2 THEN 4 WHEN 3 THEN 3 ELSE 4 END
            WHERE MAX_ADULTS IS NULL OR MAX_ADULTS < 1');
        EXEC(N'UPDATE roomslist SET EXTRA_ADULT_ALLOWED=0 WHERE EXTRA_ADULT_ALLOWED IS NULL');
        EXEC(N'UPDATE roomslist SET EXTRA_ADULT_CHARGE=0 WHERE EXTRA_ADULT_CHARGE IS NULL OR EXTRA_ADULT_CHARGE < 0');
        EXEC(N'UPDATE roomslist SET MAX_EXTRA_ADULTS=1 WHERE MAX_EXTRA_ADULTS IS NULL OR MAX_EXTRA_ADULTS < 1');
        IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name='orderrooms')
        CREATE TABLE orderrooms (
            ID INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
            CUS_NAME NVARCHAR(255) NULL,
            CUS_EMAIL NVARCHAR(255) NULL,
            CUS_MOB NVARCHAR(50) NULL,
            CUS_ROOMTYPE INT NULL,
            CUS_FROMDATE NVARCHAR(20) NULL,
            CUS_TODATE NVARCHAR(20) NULL,
            CUS_NOOFROOMS INT NULL,
            CUS_NOOFADULT INT NULL,
            CUS_NOOFCHILDREN INT NULL,
            CUS_AMTPERROOM INT NULL,
            CUS_AMTPERDAY INT NULL,
            CUS_TOTALAMT INT NULL,
            CREATED_DATE NVARCHAR(20) NULL,
            CUS_PAYMENTID NVARCHAR(100) NULL,
            CUS_NOOFDAYS INT NULL
        );
        IF COL_LENGTH('orderrooms','CUS_PRICE_PER_ROOM') IS NULL
            EXEC(N'ALTER TABLE orderrooms ADD CUS_PRICE_PER_ROOM INT NULL');
        IF COL_LENGTH('orderrooms','CUS_EXTRA_ADULT_CHARGE') IS NULL
            EXEC(N'ALTER TABLE orderrooms ADD CUS_EXTRA_ADULT_CHARGE INT NULL');
        IF COL_LENGTH('orderrooms','CUS_MAX_ADULTS') IS NULL
            EXEC(N'ALTER TABLE orderrooms ADD CUS_MAX_ADULTS INT NULL');
        IF COL_LENGTH('orderrooms','CUS_MAX_EXTRA_ADULTS') IS NULL
            EXEC(N'ALTER TABLE orderrooms ADD CUS_MAX_EXTRA_ADULTS INT NULL');
        IF COL_LENGTH('orderrooms','CUS_EXTRA_ADULT_ALLOWED') IS NULL
            EXEC(N'ALTER TABLE orderrooms ADD CUS_EXTRA_ADULT_ALLOWED BIT NULL');
        IF COL_LENGTH('orderrooms','CUS_EXTRA_ADULTS') IS NULL
            EXEC(N'ALTER TABLE orderrooms ADD CUS_EXTRA_ADULTS INT NULL');
        IF COL_LENGTH('orderrooms','CUS_REQUIRED_ROOMS') IS NULL
            EXEC(N'ALTER TABLE orderrooms ADD CUS_REQUIRED_ROOMS INT NULL');
        IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name='sitecontent')
        CREATE TABLE sitecontent (id INT PRIMARY KEY, body NVARCHAR(MAX) NOT NULL);
        DECLARE @offerEnabledAdded BIT=0;
        IF COL_LENGTH('sitecontent','OFFER_ENABLED') IS NULL
        BEGIN
            SET @offerEnabledAdded=1;
            EXEC(N'ALTER TABLE sitecontent ADD OFFER_ENABLED BIT NOT NULL DEFAULT 1');
        END;
        IF @offerEnabledAdded=1
            EXEC(N'UPDATE sitecontent SET OFFER_ENABLED=CASE
                WHEN TRY_CAST(JSON_VALUE(body,''$.offer.enabled'') AS BIT) IS NULL THEN 1
                ELSE TRY_CAST(JSON_VALUE(body,''$.offer.enabled'') AS BIT) END
                WHERE id=1');
        IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name='users')
        CREATE TABLE users (
            ID INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
            username NVARCHAR(100) NOT NULL UNIQUE,
            password NVARCHAR(255) NOT NULL
        );
        SET IDENTITY_INSERT roomslist ON;
        IF NOT EXISTS (SELECT 1 FROM roomslist WHERE ID=1)
            INSERT INTO roomslist (ID,NAME,COST) VALUES (1,'Whole Villa',5000);
        IF NOT EXISTS (SELECT 1 FROM roomslist WHERE ID=2)
            INSERT INTO roomslist (ID,NAME,COST) VALUES (2,'Deluxe',3500);
        IF NOT EXISTS (SELECT 1 FROM roomslist WHERE ID=3)
            INSERT INTO roomslist (ID,NAME,COST) VALUES (3,'Classic',2500);
        SET IDENTITY_INSERT roomslist OFF;
        IF NOT EXISTS (SELECT 1 FROM users WHERE username='admin')
            INSERT INTO users (username,password) VALUES ('admin','heavenvilla@123');
    `);
}

(async () => {
    await ensureTables();
    app.listen(config.server.port, () => console.log(`Server is running on port ${config.server.port}`));
})().catch((err) => {
    console.error('Startup database setup failed:', err);
    process.exit(1);
});
