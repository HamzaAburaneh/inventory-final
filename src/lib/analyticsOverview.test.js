import { describe, it, expect } from 'vitest';
import {
	dailyMovement,
	hourlyRecords,
	itemMovement,
	peakWindow,
	percentChange,
	quietStockedItems,
	rowsInDays,
	seasonDays,
	storageMovement,
	summarizeMovement
} from './analyticsOverview.js';

// Noon in Toronto (EDT, UTC-4) on the given August/September day, so bucketing
// is unambiguous whatever timezone the tests run in.
const at = (month, day, hourToronto = 12) =>
	new Date(Date.UTC(2026, month - 1, day, hourToronto + 4));

const row = (itemId, previousCount, newCount, timestamp, extra = {}) => ({
	itemId,
	itemName: `Item ${itemId}`,
	previousCount,
	newCount,
	timestamp,
	...extra
});

describe('seasonDays', () => {
	it('numbers the 2026 CNE from Aug 21 to Sep 7', () => {
		const days = seasonDays(2026);
		expect(days).toHaveLength(18);
		expect(days[0]).toMatchObject({ key: '2026-08-21', day: 1 });
		expect(days.at(-1)).toMatchObject({ key: '2026-09-07', day: 18 });
	});
});

describe('range slicing and daily totals', () => {
	const days = seasonDays(2026);
	const rows = [
		row('a', 10, 15, at(8, 21)),
		row('a', 15, 5, at(8, 21, 21)),
		row('b', 4, 0, at(8, 22)),
		row('b', 0, 3, at(8, 19)) // before the fair
	];

	it('drops rows outside the chosen days, by Toronto calendar day', () => {
		expect(rowsInDays(rows, days)).toHaveLength(3);
		expect(rowsInDays(rows, days.slice(1, 2))).toHaveLength(1);
	});

	it('fills every day, including quiet ones', () => {
		const daily = dailyMovement(rowsInDays(rows, days), days);
		expect(daily).toHaveLength(18);
		expect(daily[0]).toMatchObject({ day: 1, records: 2, added: 5, removed: 10, net: -5 });
		expect(daily[1]).toMatchObject({ day: 2, records: 1, added: 0, removed: 4, net: -4 });
		expect(daily[2]).toMatchObject({ records: 0, added: 0, removed: 0, net: 0 });
	});
});

describe('summarizeMovement', () => {
	it('totals units, items and lifecycle rows', () => {
		const totals = summarizeMovement([
			row('a', 0, 6, at(8, 21), { event: 'itemCreated' }),
			row('a', 6, 2, at(8, 22)),
			row('b', 3, 0, at(8, 22), { event: 'itemDeleted' })
		]);
		expect(totals).toEqual({
			records: 3,
			added: 6,
			removed: 7,
			net: -1,
			itemsMoved: 2,
			created: 1,
			deleted: 1
		});
	});
});

describe('hours', () => {
	it('buckets by Toronto hour and finds the busiest two-hour window', () => {
		const hours = hourlyRecords([
			row('a', 5, 4, at(8, 21, 16)),
			row('a', 4, 3, at(8, 21, 17)),
			row('a', 3, 2, at(8, 21, 17)),
			row('a', 9, 10, at(8, 21, 9))
		]);
		expect(hours[16]).toBe(1);
		expect(hours[17]).toBe(2);
		expect(hours[9]).toBe(1);
		expect(peakWindow(hours)).toEqual({ start: 16, end: 18 });
	});

	it('has no peak without activity', () => {
		expect(peakWindow(Array(24).fill(0))).toBeNull();
	});
});

describe('storageMovement', () => {
	it('normalizes locations and keeps unrecorded rows apart', () => {
		const totals = storageMovement([
			row('a', 5, 2, at(8, 21), { location: 'freezer' }),
			row('a', 2, 4, at(8, 21), { location: 'Fridge' }),
			row('b', 8, 7, at(8, 21)),
			row('b', 7, 6, at(8, 21), { location: 'somewhere odd' })
		]);
		expect(totals).toEqual([
			{ location: 'Freezer', added: 0, removed: 3 },
			{ location: 'Refrigerator', added: 2, removed: 0 },
			{ location: 'Dry Storage', added: 0, removed: 0 },
			{ location: null, added: 0, removed: 2 }
		]);
	});
});

describe('itemMovement', () => {
	it('ranks items by records', () => {
		const items = itemMovement([
			row('a', 5, 2, at(8, 21)),
			row('b', 1, 2, at(8, 21)),
			row('b', 2, 9, at(8, 22))
		]);
		expect(items.map((item) => item.itemId)).toEqual(['b', 'a']);
		expect(items[0]).toMatchObject({ records: 2, added: 8, removed: 0, net: 8 });
	});
});

describe('quietStockedItems', () => {
	const days = seasonDays(2026).slice(0, 6);
	const catalog = [
		{ id: 'a', name: 'Buns', count: 4 },
		{ id: 'b', name: 'Fries', count: 2 },
		{ id: 'c', name: 'Cups', count: 0 }
	];

	it('lists stocked items with no movement on the last three days', () => {
		const rows = [row('a', 5, 4, at(8, 25)), row('b', 3, 2, at(8, 21))];
		expect(quietStockedItems(rows, catalog, days).map((item) => item.id)).toEqual(['b']);
	});

	it('says nothing for a range of three days or fewer', () => {
		expect(quietStockedItems([], catalog, days.slice(0, 3))).toBeNull();
	});
});

describe('percentChange', () => {
	it('rounds, and has no answer without a baseline', () => {
		expect(percentChange(3955, 3563)).toBe(11);
		expect(percentChange(5, 0)).toBeNull();
	});
});
