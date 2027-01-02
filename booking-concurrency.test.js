const test = require('node:test');
const assert = require('node:assert/strict');
const sql = require('mssql');
require('dotenv').config();
const config = require('./config');

test('simultaneous bookings serialize on the transaction application lock', async () => {
    const pool = await new sql.ConnectionPool(config.database).connect();
    const first = new sql.Transaction(pool);
    const second = new sql.Transaction(pool);
    await first.begin();
    await second.begin();
    try {
        const firstLock = await first.request().query(`DECLARE @result int;
            EXEC @result=sp_getapplock @Resource='hv_booking',@LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=10000;
            SELECT @result AS result`);
        assert.ok(firstLock.recordset[0].result >= 0);
        const secondLock = await second.request().query(`DECLARE @result int;
            EXEC @result=sp_getapplock @Resource='hv_booking',@LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=1000;
            SELECT @result AS result`);
        assert.ok(secondLock.recordset[0].result < 0);
        await first.commit();
        await second.rollback();
    } finally {
        await pool.close();
    }
});
