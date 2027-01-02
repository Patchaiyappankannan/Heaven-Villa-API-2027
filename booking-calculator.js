function positive(value) {
    return Number.isFinite(Number(value)) && Number(value) > 0;
}

function calculateBooking(selected, adults, children, nights) {
    const adultCount = Number(adults);
    const childCount = Number(children);
    if (!Number.isInteger(adultCount) || adultCount < 1 ||
        !Number.isInteger(childCount) || childCount < 0 ||
        !Number.isInteger(nights) || nights < 1) {
        throw new Error('Invalid guests or dates');
    }
    if (!Array.isArray(selected) || !selected.length) throw new Error('No rooms selected');

    let adultsLeft = adultCount;
    let childrenLeft = childCount;
    let extraAdultsTotal = 0;
    let total = 0;
    const items = [];

    const allocations = [];
    for (const item of selected) {
        const count = Number(item.count);
        const price = Number(item.price);
        const maxAdults = Number(item.maxAdults);
        const extraAllowed = item.extraAllowed === true;
        const extraCharge = Number(item.extraCharge || 0);
        const maxExtra = Number(item.maxExtra || 0);
        if (!Number.isInteger(count) || count < 1 ||
            !positive(price) || !positive(maxAdults) ||
            !Number.isInteger(maxExtra) || maxExtra < 0 ||
            (extraAllowed && !positive(extraCharge))) {
            throw new Error('Invalid room settings');
        }
        const standardCapacity = count * maxAdults;
        const extraCapacity = extraAllowed ? count * maxExtra : 0;
        const itemAdults = Math.min(adultsLeft, standardCapacity);
        adultsLeft -= itemAdults;
        allocations.push({ item, count, price, extraAllowed, extraCharge, extraCapacity, standardCapacity, itemAdults });
    }
    for (const allocation of allocations) {
        const itemExtraAdults = Math.min(adultsLeft, allocation.extraCapacity);
        adultsLeft -= itemExtraAdults;
        allocation.itemExtraAdults = itemExtraAdults;
    }
    for (const allocation of allocations) {
        const itemChildren = Math.min(childrenLeft, Math.max(0, allocation.standardCapacity - allocation.itemAdults));
        childrenLeft -= itemChildren;
        const itemTotal = (allocation.count * allocation.price + allocation.itemExtraAdults * allocation.extraCharge) * nights;
        extraAdultsTotal += allocation.itemExtraAdults;
        total += itemTotal;
        items.push({
            type: allocation.item.type,
            count: allocation.count,
            adults: allocation.itemAdults + allocation.itemExtraAdults,
            children: itemChildren,
            extraAdults: allocation.itemExtraAdults,
            total: itemTotal,
        });
    }
    if (adultsLeft > 0 || childrenLeft > 0) throw new Error('Selected rooms capacity is too low');
    return { items, extraAdults: extraAdultsTotal, total };
}

function requiredRooms(adults, maxAdults, extraAllowed, maxExtra) {
    const adultCount = Number(adults);
    const standard = Number(maxAdults);
    const extra = extraAllowed === true ? Number(maxExtra) : 0;
    if (!Number.isInteger(adultCount) || adultCount < 1 || !positive(standard) ||
        !Number.isInteger(extra) || extra < 0) throw new Error('Invalid occupancy');
    return Math.ceil(adultCount / (standard + extra));
}

module.exports = { calculateBooking, requiredRooms };
