const env = process.env;
module.exports = {
    database: {
        server: env.DB_HOST,
        user: env.DB_USER,
        password: env.DB_PASSWORD,
        database: env.DB_NAME,
        port: Number(env.DB_PORT) || 1433,
        pool: { max: 10, min: 0, idleTimeoutMillis: 30000 },
        options: { encrypt: true, trustServerCertificate: true },
    },
    server: { port: env.PORT || 3005 },
    email: { user: env.EMAIL_USER, pass: env.EMAIL_PASS },
};
