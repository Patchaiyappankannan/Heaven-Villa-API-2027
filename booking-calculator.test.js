const test = require('node:test');
const assert = require('node:assert/strict');
const { calculateBooking, requiredRooms } = require('./booking-calculator');

const settings = (extraAllowed = false) => ({
    type: 1, count: 1, price: 5000, maxAdults: 4,
    extraAllowed, extraCharge: 1000, maxExtra: 1,
});

test('extra adult OFF: Villa 4 adults is 1 room and 5000', () => {
    assert.equal(requiredRooms(4, 4, false, 1), 1);
    assert.equal(calculateBooking([settings()], 4, 0, 1).total, 5000);
});
test('extra adult OFF: Villa 5 adults is 2 rooms and 10000', () => {
    assert.equal(requiredRooms(5, 4, false, 1), 2);
    assert.equal(calculateBooking([{ ...settings(), count: 2 }], 5, 0, 1).total, 10000);
});
test('extra adult OFF: Classic 3 adults is 1 room and 5000', () => {
    assert.equal(requiredRooms(3, 3, false, 1), 1);
    assert.equal(calculateBooking([{ ...settings(), type: 3, price: 5000, maxAdults: 3 }], 3, 0, 1).total, 5000);
});
test('extra adult OFF: Classic 4 adults is 2 rooms and 10000', () => {
    assert.equal(requiredRooms(4, 3, false, 1), 2);
    assert.equal(calculateBooking([{ ...settings(), type: 3, count: 2, price: 5000, maxAdults: 3 }], 4, 0, 1).total, 10000);
});
test('extra adult ON: Villa 5 adults is 1 room and 6000', () => {
    assert.equal(requiredRooms(5, 4, true, 1), 1);
    const result = calculateBooking([settings(true)], 5, 0, 1);
    assert.equal(result.extraAdults, 1);
    assert.equal(result.total, 6000);
});
test('nights are included in the backend total', () => {
    assert.equal(calculateBooking([settings()], 4, 0, 2).total, 10000);
});
