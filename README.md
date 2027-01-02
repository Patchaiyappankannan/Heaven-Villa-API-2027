# Lé Heaven Inn API

Node.js + Express backend for the Lé Heaven Inn website, booking system, availability checks, website content, image uploads, and admin dashboard.

The API uses Microsoft SQL Server through `mssql`.

## Technology

- Node.js
- Express
- Microsoft SQL Server
- `mssql`
- `jsonwebtoken`
- `multer`
- `nodemailer`
- `cors`
- `dotenv`
- Native Node `crypto`

## Project layout

```text
Heaven-Villa-API-2027/
├── app.js                    # Express routes, SQL, auth, booking, uploads
├── config.js                 # Database, server, email config
├── package.json              # Dependencies and start command
├── mssql-create-tables.sql   # SQL table/setup script
├── query-sitecontent.js      # Read sitecontent.body
├── test-mssql.js             # Test SQL table access
├── uploads/                  # Uploaded website images
└── README.md
```

## Requirements

- Node.js 18 or newer recommended.
- npm.
- Microsoft SQL Server database.
- Database user with permissions to:
  - Read/write `roomslist`.
  - Read/write `orderrooms`.
  - Read/write `sitecontent`.
  - Read/write `users`.
  - Create/alter tables when startup setup is used.
  - Execute `sp_getapplock` / `sp_releaseapplock`.
- Gmail account/app password for booking confirmation email.
- Admin username/password/JWT secret.

## Install

Run from the API directory:

```powershell
cd C:\Users\ADMIN\Documents\GitHub\Heavenvilla\Heaven-Villa-API-2027
npm install
```

For a reproducible install:

```powershell
npm ci
```

## Environment variables

Create `.env` in the API directory:

```env
DB_HOST=your-sql-host
DB_USER=your-sql-user
DB_PASSWORD=your-sql-password
DB_NAME=your-database
DB_PORT=1433

PORT=3005

EMAIL_USER=your-gmail-address@gmail.com
EMAIL_PASS=your-gmail-app-password

ADMIN_USER=admin
ADMIN_PASSWORD=change-this-password
JWT_SECRET=long-random-secret
```

### Database

- `DB_HOST`: SQL Server host.
- `DB_USER`: SQL login.
- `DB_PASSWORD`: SQL password.
- `DB_NAME`: database name.
- `DB_PORT`: SQL port, default `1433`.

`config.js` uses:

```text
encrypt: true
trustServerCertificate: true
```

Change those options only if your SQL Server deployment requires different TLS settings.

### Server

- `PORT`: Express port, default `3005`.

### Email

- `EMAIL_USER`: Gmail address used as the sender.
- `EMAIL_PASS`: Gmail app password.

The API uses Nodemailer Gmail service:

```text
service: gmail
auth: EMAIL_USER / EMAIL_PASS
```

For Gmail, use an app password if the account has 2-step verification.

### Admin authentication

- `ADMIN_USER`: username accepted by `/admin/login`.
- `ADMIN_PASSWORD`: password accepted by `/admin/login`.
- `JWT_SECRET`: secret used to sign/verify admin JWTs.

Never expose `ADMIN_PASSWORD` or `JWT_SECRET` to the frontend.

## Start

```powershell
npm start
```

This runs:

```text
node app.js
```

The server normally listens on:

```text
http://localhost:3005
```

## Startup database setup

`app.js` calls `ensureTables()` at startup.

It creates or updates:

- `roomslist`
- `orderrooms`
- `sitecontent`
- `users`

It also:

- Adds `ROOM_COUNT` to `roomslist` if missing.
- Adds `MAX_ADULTS`, `EXTRA_ADULT_ALLOWED`, `EXTRA_ADULT_CHARGE`, and `MAX_EXTRA_ADULTS`.
- Adds booking snapshot columns to `orderrooms`.
- Sets default room counts:
  - ID 1: 1
  - ID 2: 3
  - ID 3: 2
  - Other IDs: 1
- Adds `OFFER_ENABLED` to `sitecontent`.
- Adds default room rows ID 1, 2, and 3.
- Inserts default `users` row `admin` if missing.

The startup setup uses SQL `IF NOT EXISTS`/`COL_LENGTH` checks.

The database user must have DDL permissions for startup table creation/alteration. If DDL is not allowed, create/update tables manually with `mssql-create-tables.sql`.

## SQL table assumptions

### `roomslist`

The API reads all columns from `roomslist`.

The public room list accepts common room column names:

- ID: `ROOM_TYPE`, `ROOMTYPE`, `ROOM_ID`, `id`, `ID`
- Price: `ROOM_PRICE`, `PRICE`, `AMOUNT`, `price`, `COST`
- Name: `ROOM_NAME`, `ROOMNAME`, `name`, `NAME`
- Description: `ROOM_DESC`, `DESCRIPTION`, `description`
- Image: `ROOM_IMAGE`, `IMAGE`, `image`
- Count: `ROOM_COUNT`, `ROOMCOUNT`, `room_count`

Startup setup expects `ID`, `NAME`, `COST`, and `ROOM_COUNT`.

`ROOM_COUNT` is the configured quantity available for that room type. For Whole Villa, it is the number of chargeable Villa units, not the number of physical rooms.

Occupancy settings:

- `MAX_ADULTS`: standard adults allowed per room/unit.
- `EXTRA_ADULT_ALLOWED`: extra-adult toggle.
- `EXTRA_ADULT_CHARGE`: extra-adult charge per night.
- `MAX_EXTRA_ADULTS`: maximum extra adults per room/unit.

Defaults:

- Whole Villa: 4 standard adults.
- Deluxe: 4 standard adults.
- Classic: 3 standard adults.
- Extra adults: OFF.
- Extra charge: 0.
- Max extra adults: 1.

### `orderrooms`

Expected booking columns:

```text
ID
CUS_NAME
CUS_EMAIL
CUS_MOB
CUS_ROOMTYPE
CUS_FROMDATE
CUS_TODATE
CUS_NOOFROOMS
CUS_NOOFADULT
CUS_NOOFCHILDREN
CUS_AMTPERROOM
CUS_AMTPERDAY
CUS_TOTALAMT
CREATED_DATE
CUS_PAYMENTID
CUS_NOOFDAYS
CUS_PRICE_PER_ROOM
CUS_EXTRA_ADULT_CHARGE
CUS_MAX_ADULTS
CUS_MAX_EXTRA_ADULTS
CUS_EXTRA_ADULT_ALLOWED
CUS_EXTRA_ADULTS
CUS_REQUIRED_ROOMS
```

Dates are stored as `dd/mm/yyyy` strings.

The snapshot columns are nullable for old bookings. New bookings save the price, extra-adult charge, occupancy rules, extra adults, and required rooms used at booking time. Old bookings keep their existing `CUS_TOTALAMT` unchanged.

Mixed-room booking creates one `orderrooms` row per selected room type.

### `sitecontent`

```text
id
body NVARCHAR(MAX)
OFFER_ENABLED BIT
```

`body` contains JSON website content:

- Facilities.
- Contact.
- Images.
- Hero images.
- Special offer.

The API reads row `id=1`.

### `users`

The startup setup creates:

```text
ID
username
password
```

The API login currently does **not** read this table. It compares submitted credentials to `ADMIN_USER` / `ADMIN_PASSWORD` environment variables.

The default `users` row is not used by current login authentication.

## CORS and JSON

The API enables CORS for all origins:

```text
app.use(cors())
```

JSON request limit:

```text
2 MB
```

For production, restrict CORS to the frontend domain if required.

## Public endpoints

### `GET /roomlist`

Returns all rows from `roomslist`.

Response example:

```json
[
  {
    "ID": 1,
    "NAME": "Whole Villa",
    "COST": 5000,
    "ROOM_COUNT": 1
  },
  {
    "ID": 2,
    "NAME": "Deluxe",
    "COST": 3500,
    "ROOM_COUNT": 3
  }
]
```

### `POST /check-availability`

Checks whether a requested room count is available.

Request:

```json
{
  "CUS_ROOMTYPE": 2,
  "CUS_FROMDATE": "2027-01-02",
  "CUS_TODATE": "2027-01-04",
  "CUS_NOOFROOMS": 2
}
```

Dates accept `yyyy-mm-dd` or `dd/mm/yyyy`.

Response includes:

```json
{
  "bookingArray": [],
  "total": 3,
  "booked": 0,
  "availableRooms": 3,
  "available": true,
  "message": "success"
}
```

Invalid room type/count returns `400`.

### `GET /availability`

Returns availability for one room type and date range.

Request:

```text
GET /availability?roomType=2&checkIn=2027-01-02&checkOut=2027-01-04
```

Response:

```json
{
  "roomType": 2,
  "total": 3,
  "booked": 1,
  "available": 2
}
```

Check-out must be after check-in.

### `GET /content`

Returns website content from `sitecontent` row `id=1`.

The API adds/overrides:

```json
{
  "offer": {
    "enabled": true
  }
}
```

`OFFER_ENABLED` is read from the SQL column and returned as a boolean.

If no row exists:

```json
null
```

## Booking endpoint

### `POST /orders`

Creates a booking.

The endpoint accepts:

- A legacy single-room payload.
- A mixed-room `items` payload.

### Common fields

```text
CUS_NAME
CUS_EMAIL
CUS_MOB
CUS_FROMDATE
CUS_TODATE
CUS_NOOFADULT
CUS_NOOFCHILDREN
CUS_TOTALAMT
CREATED_DATE
CUS_PAYMENTID
CUS_NOOFDAYS
```

The API validates:

- Name is not empty.
- Email has `name@domain.extension`.
- Mobile has exactly 10 digits.
- Check-in is today or later.
- Check-out is after check-in.
- Adults is a whole number of at least 1.
- Children is a whole number of at least 0.

Dates are converted to ISO internally and stored as `dd/mm/yyyy`.

### Legacy single-room payload

```json
{
  "CUS_NAME": "Guest",
  "CUS_EMAIL": "guest@example.com",
  "CUS_MOB": "9876543210",
  "CUS_ROOMTYPE": 2,
  "CUS_FROMDATE": "02/01/2027",
  "CUS_TODATE": "04/01/2027",
  "CUS_NOOFROOMS": 2,
  "CUS_NOOFADULT": 6,
  "CUS_NOOFCHILDREN": 0,
  "CUS_AMTPERROOM": 3500,
  "CUS_AMTPERDAY": 7000,
  "CUS_TOTALAMT": 14000,
  "CREATED_DATE": "01/01/2027",
  "CUS_PAYMENTID": "PAY_AT_HOTEL",
  "CUS_NOOFDAYS": 2
}
```

The API uses database room settings and recalculates the required rooms, extra adults, and total. Client-supplied prices/totals are not trusted.

### Mixed-room payload

```json
{
  "CUS_NAME": "Guest",
  "CUS_EMAIL": "guest@example.com",
  "CUS_MOB": "9876543210",
  "CUS_FROMDATE": "02/01/2027",
  "CUS_TODATE": "04/01/2027",
  "CUS_NOOFADULT": 6,
  "CUS_NOOFCHILDREN": 0,
  "CUS_TOTALAMT": 14000,
  "CREATED_DATE": "01/01/2027",
  "CUS_PAYMENTID": "PAY_AT_HOTEL",
  "CUS_NOOFDAYS": 2,
  "items": [
    { "CUS_ROOMTYPE": 2, "CUS_NOOFROOMS": 1 },
    { "CUS_ROOMTYPE": 3, "CUS_NOOFROOMS": 1 }
  ]
}
```

`items` must:

- Be a non-empty array.
- Contain room type 1, 2, or 3.
- Contain a positive integer room quantity.

The API:

1. Loads `roomslist`.
2. Finds each selected room type.
3. Gets database `ROOM_COUNT`.
4. Rejects quantities above configured capacity.
5. Calculates required rooms using database `MAX_ADULTS`, `EXTRA_ADULT_ALLOWED`, and `MAX_EXTRA_ADULTS`.
6. Rejects guests above configured capacity.
7. Rejects mixing whole-villa type 1 with individual room types.
8. Checks availability for every item.
9. Calculates total from database price and extra-adult charge, multiplied by nights.
10. Creates one `orderrooms` row per item.
11. Sends one confirmation email.

Adult/child distribution across mixed rows is calculated internally:

- Adults fill each item capacity first.
- Remaining children fill remaining capacity.
- Each row receives its own adult/child counts.

### Booking transaction and lock

The API uses a SQL transaction, an application lock, and update/hold row locks
on `roomslist` while it validates availability and inserts booking rows:

```text
sp_getapplock @Resource='hv_booking'
SELECT ... FROM roomslist WITH (UPDLOCK,HOLDLOCK)
```

The final availability query runs through the same transaction. The database
room-count rows remain locked until commit/rollback, so concurrent requests
cannot both claim the same final room.

Lock timeout failure returns `503`.

The transaction commits only after all booking rows are inserted. Failure rolls back the transaction.

### Booking response

Success:

```json
{
  "message": "Order placed successfully",
  "ids": [101, 102],
  "id": 101
}
```

Legacy single-room success also returns `ids` with one ID.

### Email failure

If booking rows are saved but email delivery fails:

```text
HTTP 500
Error sending email
```

The frontend should treat this as a saved booking with a confirmation-email warning.

## Availability logic

`availability()`:

1. Finds bookings overlapping the date range.
2. Loads `roomslist` and `ROOM_COUNT`.
3. Uses the room type's `ROOM_COUNT` from `roomslist`; missing or invalid values
   are reported as a configuration error rather than replaced with a hardcoded
   capacity.
4. Calculates the busiest overlapping night.
5. Returns available rooms.

If `orderrooms` contains a `STATUS`, `CUS_STATUS`, or `BOOKING_STATUS` column,
rows marked `CANCELLED` or `CANCELED` do not consume availability. The current
setup does not add a booking-status column; bookings removed from
`orderrooms` (including those deleted from the admin panel) are naturally not
counted.

For room type 1 (Whole Villa):

- A Villa booking blocks all Classic/Deluxe availability.
- Any Classic/Deluxe booking blocks Villa availability.
- Villa availability becomes 0 when a Villa booking overlaps the dates.
- Villa `ROOM_COUNT` is the number of chargeable Villa units.

For individual room types:

- A Whole Villa booking blocks all individual room availability.
- Same-type bookings consume that room type quantity.

Dates are compared as ISO dates. Stored booking dates are converted from `dd/mm/yyyy`.

The date interval is:

```text
check-in <= night < check-out
```

Checkout is not treated as a booked night.

## Admin authentication

### `POST /admin/login`

Request:

```json
{
  "username": "admin",
  "password": "password"
}
```

The API:

- Uses timing-safe SHA-256 comparison.
- Compares to `ADMIN_USER` / `ADMIN_PASSWORD`.
- Limits failed attempts per IP to 5.
- Clears login failures after 15 minutes.
- Returns a JWT valid for 8 hours.

Success:

```json
{
  "token": "<jwt>"
}
```

JWT payload:

```json
{
  "sub": "admin"
}
```

### Admin authorization

All routes below `/admin` except `/admin/login` require:

```text
Authorization: Bearer <jwt>
```

The API verifies:

- JWT signature.
- `JWT_SECRET`.
- `sub` equals `ADMIN_USER`.

Invalid/expired token returns `401`.

## Admin endpoints

### `GET /admin/orders`

Supports backend pagination/search:

```text
GET /admin/orders?page=1&limit=5&search=Patchai&upcoming=true
```

- `page`: positive integer, default 1.
- `limit`: positive integer, default 5.
- `search`: name/mobile substring search across all bookings.
- `upcoming=true`: only check-in dates today or later.

Response:

```json
{
  "orders": [],
  "totalCount": 0,
  "page": 1,
  "limit": 5
}
```

Rows are newest by `CREATED_DATE`, then booking ID descending.

Each row includes `_id` from the primary key.

### `GET /admin/dashboard-stats`

Returns:

```json
{
  "allBookings": 0,
  "upcoming": 0,
  "checkInToday": 0,
  "bookedValue": 0
}
```

### `DELETE /admin/orders/:id`

Deletes one booking row.

### `GET /admin/rooms`

Returns:

```json
{
  "columns": ["ID", "NAME", "COST", "ROOM_COUNT"],
  "rooms": []
}
```

`columns` excludes identity columns.

### `POST /admin/rooms`

Creates a room row.

The body may contain any non-identity `roomslist` column:

```json
{
  "NAME": "Deluxe",
  "COST": 3500,
  "ROOM_COUNT": 3
}
```

### `PUT /admin/rooms/:id`

Updates room fields.

When `ROOM_COUNT` changes:

- Must be a whole number at least 1.
- Cannot be lower than rooms already booked on any upcoming date.
- Uses `availability()` with the requested count override.

### `DELETE /admin/rooms/:id`

Deletes one room row.

### `PUT /admin/content`

Saves website content.

Request:

```json
{
  "facilities": [["Swimming pool", "Description"]],
  "contact": {
    "address": "...",
    "phone": "...",
    "email": "...",
    "mapEmbed": "...",
    "mapLink": "..."
  },
  "images": {},
  "heroImages": [],
  "offer": {}
}
```

Validation:

- `facilities` must be an array.
- `contact` is required.
- Map embed must be empty/default or start with `https://www.google.com/maps/embed`.
- Map link must start with `https://`.
- An iframe `src` is extracted from map embed HTML.

The API stores JSON in `sitecontent.body`.

### `PUT /admin/offer-enabled`

Request:

```json
{
  "enabled": true
}
```

Updates `sitecontent.OFFER_ENABLED`.

### `POST /admin/upload`

Multipart form upload:

```text
file=<image>
```

Allowed:

- `image/jpeg`
- `image/png`
- `image/webp`

Maximum:

```text
5 MB
```

Response:

```json
{
  "url": "/uploads/<filename>"
}
```

Uploaded files are served from:

```text
/uploads/<filename>
```

### `DELETE /admin/upload/:filename`

Deletes an uploaded file.

The filename is sanitized with `path.basename`.

## Uploaded files

Uploads are stored in:

```text
uploads/
```

Filename format:

```text
<timestamp>-<random hex><original extension>
```

The API serves the directory statically:

```text
app.use('/uploads', express.static(uploadDir))
```

Delete missing files is treated as success.

## Error responses

Errors use:

```json
{
  "error": "message"
}
```

Status codes include:

- `400`: invalid input/date/room request.
- `401`: invalid/expired admin session.
- `404`: room/order/content not found.
- `409`: insufficient availability or ROOM_COUNT below existing bookings.
- `429`: too many login attempts or global attempts.
- `500`: server/database/email error.
- `503`: JWT secret missing or SQL application lock busy.

The global error handler logs status `>=500` errors.

## SQL helper scripts

### `test-mssql.js`

Tests access to:

```text
roomslist
orderrooms
sitecontent
```

Run:

```powershell
node test-mssql.js
```

### `query-sitecontent.js`

Reads `sitecontent.body` for `id=1`.

Run:

```powershell
node query-sitecontent.js
```

### `mssql-create-tables.sql`

Creates:

- `roomslist`
- `orderrooms`
- `sitecontent`
- `users`

It also adds missing `ROOM_COUNT` / `OFFER_ENABLED` columns and inserts default rows.

Run it in SQL Server Management Studio or another SQL client when startup DDL is unavailable.

## Production notes

- Restrict CORS to the frontend origin.
- Use HTTPS.
- Use a strong `JWT_SECRET`.
- Use a strong `ADMIN_PASSWORD`.
- Keep `.env` out of source control.
- Use a Gmail app password.
- Ensure SQL login can execute application locks.
- Ensure SQL login can create/alter tables if `ensureTables()` is used.
- Use persistent storage for `uploads/` on serverless/container deployments.
- Run database backups.
- Monitor email failures.
- Keep transaction/lock tests in the deployment validation checklist.

## Current mixed-room behavior

Mixed-room booking inserts one `orderrooms` row per room type.

The API wraps all mixed-room inserts in a SQL transaction. If insertion fails, the transaction rolls back.

The SQL application lock serializes concurrent booking creation and availability checks.

## Security notes

- `ADMIN_USER` / `ADMIN_PASSWORD` are compared to environment variables.
- JWTs expire after 8 hours.
- Admin login attempts are limited per IP.
- Admin routes require JWT authorization.
- `JWT_SECRET` must be configured.
- Frontend `VITE_*` variables are browser-visible; never place secrets in them.
- Email app passwords and SQL passwords belong only in server `.env`.
- The API is the final authority for prices, availability, room capacity, and booking validation.
