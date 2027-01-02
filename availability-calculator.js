function toIso(value) {
    const s = String(value || '');
    const iso = s.includes('/') ? s.split('/').reverse().join('-') : s;
    return iso;
}

function isCancelled(row) {
    return ['STATUS', 'CUS_STATUS', 'BOOKING_STATUS'].some((key) =>
        ['CANCELLED', 'CANCELED'].includes(String(row[key] || '').trim().toUpperCase()));
}

function calculateAvailability(roomType, total, rows, from, to, count) {
    let busiest = 0;
    const start = new Date(from + 'T00:00:00Z');
    const end = new Date(to + 'T00:00:00Z');
    for (let night = start; night < end; night.setUTCDate(night.getUTCDate() + 1)) {
        const iso = night.toISOString().slice(0, 10);
        const blocking = rows.filter((row) => {
            if (isCancelled(row)) return false;
            const bookingFrom = toIso(row.CUS_FROMDATE);
            const bookingTo = toIso(row.CUS_TODATE);
            return bookingFrom <= iso && bookingTo > iso;
        });
        let booked = 0;
        if (roomType === 1) {
            const individualBooking = blocking.some((row) => Number(row.CUS_ROOMTYPE) !== 1);
            const wholeVillaBooking = blocking.some((row) => Number(row.CUS_ROOMTYPE) === 1);
            if (wholeVillaBooking || individualBooking) booked = total;
        } else {
            const wholeVillaBooked = blocking.some((row) => Number(row.CUS_ROOMTYPE) === 1);
            if (wholeVillaBooked) booked = total;
            else booked = blocking.filter((row) => Number(row.CUS_ROOMTYPE) === roomType)
                .reduce((sum, row) => sum + Number(row.CUS_NOOFROOMS || 0), 0);
        }
        busiest = Math.max(busiest, booked);
    }
    const availableRooms = Math.max(0, total - busiest);
    return {
        total,
        booked: busiest,
        availableRooms,
        available: count === undefined ? availableRooms > 0 : availableRooms >= count,
    };
}

module.exports = { calculateAvailability };
