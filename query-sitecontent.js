require('dotenv').config({ quiet: true });
const sql = require('mssql');
const config = require('./config').database;
(async () => {
    const pool = await sql.connect(config);
    const result = await pool.request().query('SELECT body FROM sitecontent WHERE id=1');
    console.log(result.recordset.length ? result.recordset[0].body : 'NO_ROW');
    await pool.close();
})().catch((err) => {
    console.error('DB_ERROR=' + err.code);
    process.exit(1);
});
