import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
	getDocs: vi.fn(),
	reviews: vi.fn(async () => [])
}));
vi.mock('../firebase', () => ({ db: {} }));
vi.mock('./stockReviews', () => ({ getStockHistoryReviews: mocks.reviews }));
vi.mock('firebase/firestore', () => ({
	collection: (_db, ...segments) => ({ path: segments.join('/') }),
	where: (field, op, value) => ({ where: [field, op, value] }),
	orderBy: (field, direction) => ({ orderBy: [field, direction] }),
	query: (target, ...constraints) => ({ path: target.path, constraints }),
	getDocs: mocks.getDocs,
	Timestamp: { fromDate: (date) => ({ date }) }
}));

import {
	computeDailyAnalysis,
	computeHourlyActivityPattern,
	computeTopMovers,
	computeSummaryStats,
	fetchTransactionsInRange,
	getTotalItemCount,
	getSummaryStats
} from './transactionAnalysis';
import { setActiveGroupId } from './activeGroup';

/**
 * @typedef {import('../types').Transaction} Transaction
 */

/**
 * Build a transaction with sane defaults.
 * @param {Partial<Transaction>} overrides
 * @returns {Transaction}
 */
function tx(overrides = {}) {
	return {
		id: crypto.randomUUID(),
		itemId: 'item1',
		itemName: 'Item 1',
		type: 'add',
		previousCount: 0,
		newCount: 10,
		timestamp: new Date('2023-01-01T09:00:00'),
		user: 'user1',
		...overrides
	};
}

describe('computeDailyAnalysis', () => {
	it('fills every day in the range, even with no transactions (empty window)', () => {
		const start = new Date('2023-01-01T00:00:00Z');
		const end = new Date('2023-01-03T00:00:00Z');
		const result = computeDailyAnalysis([], start, end);

		expect(result).toHaveLength(3);
		expect(result.every((d) => d.transactionCount === 0)).toBe(true);
		expect(result.every((d) => d.netChange === 0)).toBe(true);
	});

	it('aggregates added/removed/net per day', () => {
		const start = new Date('2023-01-01T00:00:00Z');
		const end = new Date('2023-01-01T23:59:59Z');
		const result = computeDailyAnalysis(
			[
				tx({ timestamp: new Date('2023-01-01T09:00:00Z'), previousCount: 0, newCount: 10 }),
				tx({
					timestamp: new Date('2023-01-01T10:00:00Z'),
					type: 'remove',
					previousCount: 10,
					newCount: 4
				})
			],
			start,
			end
		);

		const day = result.find((d) => d.date === '2023-01-01');
		expect(day.totalAdded).toBe(10);
		expect(day.totalRemoved).toBe(6);
		expect(day.netChange).toBe(4);
		expect(day.transactionCount).toBe(2);
	});
});

describe('computeHourlyActivityPattern', () => {
	it('always returns 24 zeroed buckets for an empty window', () => {
		const result = computeHourlyActivityPattern([]);
		expect(result).toHaveLength(24);
		expect(result.every((h) => h.transactionCount === 0)).toBe(true);
	});

	it('buckets a single transaction into its local hour', () => {
		const result = computeHourlyActivityPattern([
			tx({ timestamp: new Date('2023-01-01T09:30:00'), previousCount: 0, newCount: 5 })
		]);
		const nine = result.find((h) => h.hour === 9);
		expect(nine.transactionCount).toBe(1);
		expect(nine.totalChange).toBe(5);
	});
});

describe('computeTopMovers', () => {
	it('returns an empty array for an empty window (no NaN/divide-by-zero)', () => {
		expect(computeTopMovers([])).toEqual([]);
	});

	it('yields zero volatility for a single-transaction item', () => {
		const result = computeTopMovers([tx({ previousCount: 0, newCount: 10 })]);
		expect(result).toHaveLength(1);
		expect(result[0].volatility).toBe(0);
		expect(Number.isNaN(result[0].volatility)).toBe(false);
		expect(result[0].totalTransactions).toBe(1);
	});

	it('ranks by transaction count and respects the limit', () => {
		const transactions = [
			tx({ itemId: 'a', itemName: 'A' }),
			tx({ itemId: 'a', itemName: 'A' }),
			tx({ itemId: 'b', itemName: 'B' })
		];
		const result = computeTopMovers(transactions, 1);
		expect(result).toHaveLength(1);
		expect(result[0].itemId).toBe('a');
		expect(result[0].totalTransactions).toBe(2);
	});
});

describe('computeSummaryStats', () => {
	it('returns zeroed stats for an empty window', () => {
		const result = computeSummaryStats([], 5);
		expect(result.totalTransactions).toBe(0);
		expect(result.totalAdded).toBe(0);
		expect(result.totalRemoved).toBe(0);
		expect(result.netChange).toBe(0);
		expect(result.uniqueItems).toBe(0);
		expect(result.totalItems).toBe(5);
		expect(result.inactiveItems).toBe(5);
	});

	it('counts new items, deletions, and active/inactive split', () => {
		const result = computeSummaryStats(
			[
				tx({ itemId: 'a', type: 'add', event: 'itemCreated', previousCount: 0, newCount: 10 }),
				tx({ itemId: 'a', type: 'remove', event: 'itemDeleted', previousCount: 10, newCount: 0 }),
				tx({ itemId: 'b', type: 'add', previousCount: 3, newCount: 8 })
			],
			4
		);

		expect(result.totalTransactions).toBe(3);
		expect(result.totalAdded).toBe(15); // 10 + 5
		expect(result.totalRemoved).toBe(10);
		expect(result.netChange).toBe(5);
		expect(result.newItemsCreated).toBe(1); // a: add from 0
		expect(result.itemsDeleted).toBe(1); // a: remove to 0
		expect(result.uniqueItems).toBe(2); // a, b
		expect(result.totalItems).toBe(4);
		expect(result.inactiveItems).toBe(2);
	});

	it('treats legacy rows without an explicit event as countChange', () => {
		const result = computeSummaryStats(
			[
				tx({ itemId: 'a', type: 'add', previousCount: 0, newCount: 10 }),
				tx({ itemId: 'a', type: 'remove', previousCount: 10, newCount: 0 })
			],
			2
		);

		expect(result.newItemsCreated).toBe(0);
		expect(result.itemsDeleted).toBe(0);
	});
});

describe('analytics reads', () => {
	const start = new Date('2026-08-20T00:00:00Z');
	const end = new Date('2026-08-21T23:59:59Z');
	const row = (id, data) => ({ id, data: () => data });
	const at = (iso) => ({ toDate: () => new Date(iso) });
	const ledger = (docs) => ({ docs, size: docs.length });

	beforeEach(() => {
		vi.clearAllMocks();
		setActiveGroupId('test-group');
		mocks.reviews.mockResolvedValue([]);
	});

	/** Route each getDocs call by path: the ledger query, or the items collection. */
	function serve({ transactions = [], items = [] }) {
		mocks.getDocs.mockImplementation(async (target) =>
			target.path.endsWith('/items') ? ledger(items) : ledger(transactions)
		);
	}

	it('queries the active group ledger for an inclusive range, oldest first', async () => {
		serve({});
		await fetchTransactionsInRange(start, end);
		const ledgerQuery = mocks.getDocs.mock.calls.find(([t]) => t.constraints)[0];
		expect(ledgerQuery).toEqual({
			path: 'groups/test-group/transactions',
			constraints: [
				{ where: ['timestamp', '>=', { date: start }] },
				{ where: ['timestamp', '<=', { date: end }] },
				{ orderBy: ['timestamp', 'asc'] }
			]
		});
		expect(mocks.reviews).toHaveBeenCalledWith('test-group');
		expect(mocks.getDocs).toHaveBeenCalledWith({ path: 'groups/test-group/items' });
	});

	it('normalizes dates and drops transfers, merges and vendor movements', async () => {
		serve({
			transactions: [
				row('a', { itemId: 'fries', type: 'remove', timestamp: at('2026-08-20T10:00:00Z') }),
				row('t', {
					itemId: 'fries',
					type: 'transfer',
					event: 'stockTransfer',
					timestamp: at('2026-08-20T11:00:00Z')
				}),
				row('v', {
					itemId: 'fries',
					type: 'remove',
					event: 'vendorMovement',
					timestamp: at('2026-08-20T12:00:00Z')
				})
			],
			items: [row('fries', { name: 'Fries' })]
		});
		const rows = await fetchTransactionsInRange(start, end);
		expect(rows.map((r) => r.id)).toEqual(['a']);
		expect(rows[0].timestamp).toEqual(new Date('2026-08-20T10:00:00Z'));
		expect(rows[0].itemName).toBe('Fries');
	});

	it('maps merged aliases to the surviving item', async () => {
		serve({
			transactions: [
				row('a', {
					itemId: 'old-fries',
					itemName: 'Fries (fridge)',
					type: 'add',
					timestamp: at('2026-08-20T10:00:00Z')
				})
			],
			items: [row('fries', { name: 'Fries', legacyItemIds: ['old-fries'] })]
		});
		const [moved] = await fetchTransactionsInRange(start, end);
		expect(moved).toMatchObject({
			itemId: 'fries',
			itemName: 'Fries',
			originalItemId: 'old-fries',
			originalItemName: 'Fries (fridge)'
		});
	});

	it('excludes both sides of a confirmed historical transfer', async () => {
		mocks.reviews.mockResolvedValue([{ id: 'rv', confirmed: true, transactionIds: ['r', 'a'] }]);
		serve({
			transactions: [
				row('r', { itemId: 'x', type: 'remove', timestamp: at('2026-08-20T10:00:00Z') }),
				row('a', { itemId: 'y', type: 'add', timestamp: at('2026-08-20T10:01:00Z') }),
				row('k', { itemId: 'x', type: 'remove', timestamp: at('2026-08-20T12:00:00Z') })
			]
		});
		expect((await fetchTransactionsInRange(start, end)).map((r) => r.id)).toEqual(['k']);
	});

	it('returns [] for an empty window', async () => {
		serve({});
		expect(await fetchTransactionsInRange(start, end)).toEqual([]);
	});

	it('surfaces ledger, review and catalog read failures', async () => {
		mocks.getDocs.mockRejectedValueOnce(
			Object.assign(new Error('denied'), { code: 'permission-denied' })
		);
		await expect(fetchTransactionsInRange(start, end)).rejects.toMatchObject({
			code: 'permission-denied'
		});
		serve({});
		mocks.reviews.mockRejectedValueOnce(new Error('reviews down'));
		await expect(fetchTransactionsInRange(start, end)).rejects.toThrow('reviews down');
	});

	it('refuses to read with no active group', async () => {
		setActiveGroupId(null);
		await expect(fetchTransactionsInRange(start, end)).rejects.toThrow();
		await expect(getTotalItemCount()).rejects.toThrow();
		expect(mocks.getDocs).not.toHaveBeenCalled();
	});

	it('getTotalItemCount counts the active group catalog', async () => {
		serve({ items: [row('a', {}), row('b', {})] });
		expect(await getTotalItemCount()).toBe(2);
		expect(mocks.getDocs).toHaveBeenCalledWith({ path: 'groups/test-group/items' });
	});

	// Pinned current behavior, reported as a finding: this wrapper turns a failed
	// read into all-zero stats. It is not used by any page today.
	it('getSummaryStats currently returns zeros when the read fails', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		mocks.getDocs.mockRejectedValue(new Error('denied'));
		expect(await getSummaryStats(start, end)).toMatchObject({
			totalTransactions: 0,
			totalItems: 0
		});
	});
});
