const test = require('node:test');
const assert = require('node:assert/strict');
const { calculateAvailability } = require('./availability-calculator');

const booking = (type, count, from, to) => ({
    CUS_ROOMTYPE: type,
    CUS_NOOFROOMS: count,
    CUS_FROMDATE: from,
    CUS_TODATE: to,
});

test('Villa booking blocks Classic and Deluxe rooms', () => {
    const result = calculateAvailability(3, 2, [booking(1, 1, '02/01/2027', '04/01/2027')], '2027-01-02', '2027-01-04', 1);
    assert.equal(result.available, false);
    assert.equal(result.availableRooms, 0);
});

test('Villa booking makes Villa availability 0', () => {
    const result = calculateAvailability(1, 20, [booking(1, 1, '02/01/2027', '04/01/2027')], '2027-01-02', '2027-01-04', 1);
    assert.equal(result.available, false);
    assert.equal(result.availableRooms, 0);
});

test('Classic or Deluxe booking blocks Whole Villa', () => {
    const result = calculateAvailability(1, 20, [booking(3, 1, '02/01/2027', '04/01/2027')], '2027-01-02', '2027-01-04', 1);
    assert.equal(result.available, false);
    assert.equal(result.availableRooms, 0);
});

test('overlapping dates block availability', () => {
    const result = calculateAvailability(3, 2, [booking(3, 1, '01/01/2027', '03/01/2027')], '2027-01-02', '2027-01-04', 1);
    assert.equal(result.available, true);
    assert.equal(result.availableRooms, 1);
});

test('check-in on another booking checkout date is allowed', () => {
    const result = calculateAvailability(3, 2, [booking(3, 1, '01/01/2027', '03/01/2027')], '2027-01-03', '2027-01-05', 1);
    assert.equal(result.available, true);
    assert.equal(result.availableRooms, 2);
});

test('cancelled bookings do not consume room availability', () => {
    const result = calculateAvailability(3, 2, [
        { ...booking(3, 2, '02/01/2027', '04/01/2027'), CUS_STATUS: 'Cancelled' },
    ], '2027-01-02', '2027-01-04', 2);
    assert.equal(result.available, true);
    assert.equal(result.availableRooms, 2);
});
