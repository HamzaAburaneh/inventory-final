// Pure transforms behind the Analytics page. The page loads one CNE season of
// movement rows (already through preprocessStockHistory, so transfers, merges,
// vendor moves and confirmed historical transfers are out) and composes these
// per range, day and item without reading Firestore again.
import {
	addDays,
	dayFromKey,
	EVENT_TIME_ZONE,
	fairWindowForYear,
	toDayKey,
	torontoDayKey
} from './cneCalendar.js';
import { normalizeStorageLocation, STORAGE_LOCATIONS } from './stockLocations.js';

/**
 * @typedef {import('../types').Transaction} Transaction
 * @typedef {import('../types').Item} Item
 * @typedef {import('../types').SeasonDay} SeasonDay
 * @typedef {import('../types').MovementTotals} MovementTotals
 * @typedef {import('../types').DayMovement} DayMovement
 * @typedef {import('../types').StorageMovement} StorageMovement
 * @typedef {import('../types').ItemMovement} ItemMovement
 */

const torontoHour = new Intl.DateTimeFormat('en-CA', {
	timeZone: EVENT_TIME_ZONE,
	hour: '2-digit',
	hourCycle: 'h23'
});

/**
 * Signed change in the item's total stock for one ledger row.
 * @param {Transaction} row - Ledger row
 * @returns {number} newCount minus previousCount (0 when either is missing)
 */
export function movementOf(row) {
	return (
		(parseInt(/** @type {any} */ (row).newCount) || 0) -
		(parseInt(/** @type {any} */ (row).previousCount) || 0)
	);
}

/**
 * The days of one CNE season, numbered from 1.
 * @param {number} year - Season year
 * @returns {SeasonDay[]} One entry per fair day
 */
export function seasonDays(year) {
	const window = fairWindowForYear(year);
	return Array.from({ length: window.totalDays }, (_, index) => {
		const date = addDays(window.start, index);
		return { key: toDayKey(date), date, day: index + 1 };
	});
}

/**
 * Rows whose Toronto calendar day falls within the given season days.
 * @param {Transaction[]} rows - Movement rows
 * @param {SeasonDay[]} days - Days to keep
 * @returns {Transaction[]} Matching rows, original order
 */
export function rowsInDays(rows, days) {
	const keys = new Set(days.map((day) => day.key));
	return rows.filter((row) => row.timestamp && keys.has(torontoDayKey(row.timestamp)));
}

/**
 * Totals for a set of rows.
 * @param {Transaction[]} rows - Movement rows
 * @returns {MovementTotals} Records, units in/out, net and item counts
 */
export function summarizeMovement(rows) {
	const items = new Set();
	let added = 0;
	let removed = 0;
	let created = 0;
	let deleted = 0;
	for (const row of rows) {
		const change = movementOf(row);
		if (change > 0) added += change;
		else removed -= change;
		items.add(row.itemId);
		if (row.event === 'itemCreated') created++;
		if (row.event === 'itemDeleted') deleted++;
	}
	return {
		records: rows.length,
		added,
		removed,
		net: added - removed,
		itemsMoved: items.size,
		created,
		deleted
	};
}

/**
 * Per-day totals for the given days, including days with no movement.
 * @param {Transaction[]} rows - Movement rows
 * @param {SeasonDay[]} days - Days to report, in order
 * @returns {DayMovement[]} One entry per day
 */
export function dailyMovement(rows, days) {
	const byKey = new Map(
		days.map((day) => [day.key, { ...day, records: 0, added: 0, removed: 0, net: 0 }])
	);
	for (const row of rows) {
		const entry = row.timestamp && byKey.get(torontoDayKey(row.timestamp));
		if (!entry) continue;
		const change = movementOf(row);
		entry.records++;
		if (change > 0) entry.added += change;
		else entry.removed -= change;
		entry.net += change;
	}
	return [...byKey.values()];
}

/**
 * Records per hour of the day, in Toronto time.
 * @param {Transaction[]} rows - Movement rows
 * @returns {number[]} 24 counts, index = hour
 */
export function hourlyRecords(rows) {
	const hours = Array(24).fill(0);
	for (const row of rows) {
		if (!row.timestamp) continue;
		hours[Number(torontoHour.format(row.timestamp)) % 24]++;
	}
	return hours;
}

/**
 * The busiest run of consecutive hours.
 * @param {number[]} hours - 24 hourly counts
 * @param {number} [width] - Hours in the window
 * @returns {{ start: number, end: number } | null} Start hour and end hour (exclusive), or null with no activity
 */
export function peakWindow(hours, width = 2) {
	let best = -1;
	let start = 0;
	for (let hour = 0; hour + width <= 24; hour++) {
		const total = hours.slice(hour, hour + width).reduce((sum, count) => sum + count, 0);
		if (total > best) {
			best = total;
			start = hour;
		}
	}
	return best > 0 ? { start, end: start + width } : null;
}

/**
 * Units added and removed per storage location. Rows without a recorded
 * location (older ledger rows) are counted under `null`.
 * @param {Transaction[]} rows - Movement rows
 * @returns {StorageMovement[]} Freezer, Refrigerator, Dry Storage, then unrecorded
 */
export function storageMovement(rows) {
	/** @type {Map<string | null, StorageMovement>} */
	const totals = new Map(
		[...STORAGE_LOCATIONS, null].map((location) => [location, { location, added: 0, removed: 0 }])
	);
	for (const row of rows) {
		let location = null;
		if (row.location) {
			try {
				location = normalizeStorageLocation(row.location);
			} catch {
				location = null;
			}
		}
		const entry = totals.get(location);
		const change = movementOf(row);
		if (change > 0) entry.added += change;
		else entry.removed -= change;
	}
	return [...totals.values()];
}

/**
 * Per-item totals, busiest first.
 * @param {Transaction[]} rows - Movement rows
 * @returns {ItemMovement[]} Items sorted by records, then name
 */
export function itemMovement(rows) {
	/** @type {Map<string, ItemMovement>} */
	const items = new Map();
	for (const row of rows) {
		if (!items.has(row.itemId)) {
			items.set(row.itemId, {
				itemId: row.itemId,
				itemName: row.itemName,
				records: 0,
				added: 0,
				removed: 0,
				net: 0
			});
		}
		const entry = items.get(row.itemId);
		const change = movementOf(row);
		entry.records++;
		if (change > 0) entry.added += change;
		else entry.removed -= change;
		entry.net += change;
	}
	return [...items.values()].sort(
		(a, b) => b.records - a.records || a.itemName.localeCompare(b.itemName)
	);
}

/**
 * Catalog items holding stock that had no movement on the last `days` days of
 * the range.
 * @param {Transaction[]} rows - Movement rows for the range
 * @param {Item[]} catalog - Current items
 * @param {SeasonDay[]} rangeDays - The range's days, in order
 * @param {number} [days] - Trailing days to check
 * @returns {Item[] | null} Quiet stocked items by name, or null when the range is too short to say
 */
export function quietStockedItems(rows, catalog, rangeDays, days = 3) {
	if (rangeDays.length <= days) return null;
	const recent = new Set(rangeDays.slice(-days).map((day) => day.key));
	const moved = new Set(
		rows
			.filter((row) => row.timestamp && recent.has(torontoDayKey(row.timestamp)))
			.map((row) => row.itemId)
	);
	return catalog
		.filter((item) => (Number(item.count) || 0) > 0 && !moved.has(item.id))
		.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Whole-number percent change, or null when there is nothing to compare with.
 * @param {number} current - This season's value
 * @param {number} previous - Last season's value
 * @returns {number | null} Rounded percent change
 */
export function percentChange(current, previous) {
	if (!previous) return null;
	return Math.round(((current - previous) / previous) * 100);
}

/**
 * Hour label in 12-hour form.
 * @param {number} hour - 0–24
 * @returns {string} For example "4 pm"
 */
export function hourLabel(hour) {
	const h = hour % 24;
	return `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? 'am' : 'pm'}`;
}

/**
 * A short date for a season day, such as "Aug 21".
 * @param {SeasonDay} day - Season day
 * @returns {string} Month and day
 */
export function shortDate(day) {
	return dayFromKey(day.key).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

/**
 * A long date for a season day, such as "Wednesday, Aug 26".
 * @param {SeasonDay} day - Season day
 * @returns {string} Weekday, month and day
 */
export function longDate(day) {
	return dayFromKey(day.key).toLocaleDateString('en-US', {
		weekday: 'long',
		month: 'short',
		day: 'numeric'
	});
}
