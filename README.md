# Heaven Villa Server

A Node.js server for the Heaven Villa booking system with remote MySQL database connection.

## Setup Instructions

### 1. Database Configuration

1. **Create a `.env` file** from `.env.example`.
2. **Set the database values** in `.env`; never commit the `.env` file.

2. **Get your database credentials from Hostinger**:
   - Go to your Hostinger control panel
   - Navigate to "Databases" → "MySQL Databases"
   - Find your database user credentials
   - Update the `password` field in `config.js`

### 2. Remote MySQL Access

Make sure you have created a remote MySQL connection in Hostinger:
- Go to "Remote MySQL" in your Hostinger control panel
- Add your server's IP address (or use "Any Host" for testing)
- Select your database: `u208553116_heavenvilla`

### 3. Test the Connection

Run the test script to verify your database connection:
```bash
node test-connection.js
```

### 4. Start the Server

```bash
npm start
```

The server will run on `http://localhost:3005`

## API Endpoints

- `GET /roomlist` - Get list of available rooms
- `POST /orders` - Create a new booking order
- `POST /check-availability` - Check room availability for specific dates

## Database Tables

The application expects the following tables:
- `roomslist` - Available rooms
- `orderrooms` - Booking orders

## Environment Variables

Create a `.env` file:
```
DB_HOST=srv1991.hstgr.io
DB_USER=u208553116_heavenvilla
DB_PASSWORD=your_password
DB_NAME=u208553116_heavenvilla
DB_PORT=3306
```

## Troubleshooting

If you get connection errors:
1. Verify your database credentials in `.env`
2. Check that the remote MySQL connection is created in Hostinger
3. Ensure your server's IP is whitelisted in Hostinger
4. Test the connection using `node test-connection.js`
