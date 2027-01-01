require('dotenv').config({ quiet: true });
const sql = require('mssql');
const config = require('./config').database;

(async () => {
    const pool = await sql.connect(config);
    const result = await pool.request().query("SELECT name FROM sys.tables WHERE name IN ('roomslist','orderrooms','sitecontent') ORDER BY name");
    console.log(JSON.stringify(result.recordset));
    await pool.close();
})().catch((err) => {
    console.error('DB_ERROR=' + err.code);
    process.exit(1);
});
