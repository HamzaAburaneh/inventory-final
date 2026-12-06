import { describe, it, expect, vi, beforeEach } from 'vitest';
const mocks = vi.hoisted(() => ({
	enqueue: vi.fn(async (action) => ({ status: 'queued', ...action })),
	getDocs: vi.fn(),
	updateDoc: vi.fn(),
	onSnapshot: vi.fn(),
	pending: []
}));
vi.mock('../firebase', () => ({ db: {} }));
vi.mock('./stockActionQueue', () => ({
	enqueueStockAction: mocks.enqueue,
	getPendingStockActions: async () => mocks.pending
}));
vi.mock('firebase/firestore', () => ({
	collection: (_db, ...path) => ({ path: path.join('/') }),
	doc: (...args) => ({ id: 'new-id', path: args.filter((x) => typeof x === 'string').join('/') }),
	getDocs: mocks.getDocs,
	updateDoc: mocks.updateDoc,
	onSnapshot: mocks.onSnapshot
}));
import {
	adjustItemCount,
	setItemCount,
	transferItemStock,
	addItemWithTransaction,
	deleteItemWithTransaction,
	resetAllItemCounts,
	updateItemFields,
	getItems,
	subscribeToItems,
	sortForDisplay
} from './items';
import { setActiveGroupId } from './activeGroup';
beforeEach(() => {
	vi.clearAllMocks();
	vi.restoreAllMocks();
	setActiveGroupId('test-group');
	mocks.getDocs.mockResolvedValue({ docs: [] });
	mocks.updateDoc.mockResolvedValue(undefined);
	mocks.pending = [];
	mocks.enqueue.mockImplementation(async (action) => ({ status: 'queued', ...action }));
});
describe('stock mutation entry points', () => {
	it('passes deltas and explicit location to durable queue without an absolute stock write', async () => {
		await adjustItemCount('fries', 5, 'user', 'Freezer');
		expect(mocks.enqueue).toHaveBeenCalledWith({
			itemId: 'fries',
			kind: 'adjust',
			delta: 5,
			user: 'user',
			location: 'Freezer'
		});
		expect(mocks.updateDoc).not.toHaveBeenCalled();
	});
	it('does not truncate malformed quantities', async () => {
		await expect(adjustItemCount('fries', '5x', 'user', 'Freezer')).rejects.toThrow();
		expect(mocks.enqueue).not.toHaveBeenCalled();
	});
	it('distinguishes location set from whole-item reset', async () => {
		await setItemCount('fries', 3, 'user', 'Refrigerator');
		expect(mocks.enqueue.mock.calls[0][0]).toMatchObject({
			kind: 'set',
			quantity: 3,
			location: 'Refrigerator'
		});
		await setItemCount('fries', 0, 'user');
		expect(mocks.enqueue.mock.calls[1][0]).toMatchObject({ kind: 'reset', quantity: 0 });
		await expect(setItemCount('fries', 4, 'user')).rejects.toThrow('Choose a location');
	});
	it('uses the durable path for transfers and deletion too', async () => {
		await transferItemStock('fries', 'Freezer', 'Refrigerator', 2, 'user');
		await deleteItemWithTransaction('fries', 'user');
		expect(mocks.enqueue.mock.calls.map(([a]) => a.kind)).toEqual(['transfer', 'delete']);
	});
	it('creates opening split stock with a derived matching total', async () => {
		await addItemWithTransaction(
			{
				name: 'Fries',
				count: 5,
				storageType: 'Freezer',
				stockByStorage: { Freezer: 3, Refrigerator: 2 }
			},
			'user'
		);
		expect(mocks.enqueue.mock.calls[0][0]).toMatchObject({
			kind: 'create',
			item: { count: 5, stockByStorage: { Freezer: 3, Refrigerator: 2, 'Dry Storage': 0 } }
		});
	});
	it('refuses duplicate names and invalid opening stock', async () => {
		mocks.getDocs.mockResolvedValue({ docs: [{ id: 'old', data: () => ({ name: 'Fries' }) }] });
		await expect(
			addItemWithTransaction({ name: 'fries', count: 0, storageType: 'Freezer' }, 'user')
		).rejects.toThrow('already exists');
		await expect(
			addItemWithTransaction({ name: 'New', count: 5, stockByStorage: { Freezer: 2 } }, 'user')
		).rejects.toThrow('disagree');
		expect(mocks.enqueue).not.toHaveBeenCalled();
	});
	it('reports per-item reset failures and leaves zero items alone', async () => {
		mocks.getDocs.mockResolvedValue({
			docs: [
				{ id: 'one', data: () => ({ name: 'One', count: 2 }) },
				{ id: 'empty', data: () => ({ name: 'Empty', count: 0 }) },
				{ id: 'invalid', data: () => ({ name: 'Invalid', count: -1 }) }
			]
		});
		const outcome = await resetAllItemCounts('user');
		expect(outcome.status).toBe('attention');
		expect(outcome.results).toHaveLength(2);
		expect(mocks.enqueue).toHaveBeenCalledTimes(1);
	});
	it.each(['count', 'stockByStorage', 'storageType', 'stockRevision', 'legacyItemIds', 'unknown'])(
		'blocks direct %s edits',
		async (field) => {
			await expect(updateItemFields('fries', { [field]: 1 })).rejects.toThrow(
				'dedicated inventory'
			);
			expect(mocks.updateDoc).not.toHaveBeenCalled();
		}
	);
	it('keeps ordinary metadata editing', async () => {
		await updateItemFields('fries', { name: 'New fries' });
		expect(mocks.updateDoc).toHaveBeenCalledWith(
			expect.objectContaining({ path: 'groups/test-group/items/fries' }),
			{ name: 'New fries' }
		);
	});
});

const row = (id, data) => ({ id, data: () => data });

describe('catalog reads', () => {
	it('getItems reads the active group items and keeps doc ids', async () => {
		mocks.getDocs.mockResolvedValue({ docs: [row('a', { name: 'A', count: 2 })] });
		expect(await getItems()).toEqual([{ id: 'a', name: 'A', count: 2 }]);
		expect(mocks.getDocs).toHaveBeenCalledWith({ path: 'groups/test-group/items' });
	});
	it('getItems returns [] for an empty catalog', async () => {
		expect(await getItems()).toEqual([]);
	});
	it('getItems surfaces read failures', async () => {
		mocks.getDocs.mockRejectedValue(
			Object.assign(new Error('denied'), { code: 'permission-denied' })
		);
		await expect(getItems()).rejects.toMatchObject({ code: 'permission-denied' });
	});
	it('refuses to read with no active group', async () => {
		setActiveGroupId(null);
		await expect(getItems()).rejects.toThrow();
		expect(mocks.getDocs).not.toHaveBeenCalled();
	});
});

describe('subscribeToItems', () => {
	it('listens to the active group and maps each snapshot to items', () => {
		const stop = vi.fn();
		mocks.onSnapshot.mockReturnValue(stop);
		const seen = [];
		const unsubscribe = subscribeToItems((items) => seen.push(items));
		expect(mocks.onSnapshot.mock.calls[0][0]).toEqual({ path: 'groups/test-group/items' });
		const emit = mocks.onSnapshot.mock.calls[0][1];
		emit({ docs: [row('a', { name: 'A' }), row('b', { name: 'B' })] });
		emit({ docs: [row('a', { name: 'A2' }), row('b', { name: 'B' })] });
		expect(seen).toEqual([
			[
				{ id: 'a', name: 'A' },
				{ id: 'b', name: 'B' }
			],
			[
				{ id: 'a', name: 'A2' },
				{ id: 'b', name: 'B' }
			]
		]);
		// Each snapshot replaces the list, so a new doc never appears twice
		// (TESTING.md finding #1, each_key_duplicate).
		emit({ docs: [row('a', {}), row('b', {}), row('c', {})] });
		expect(seen.at(-1).map((item) => item.id)).toEqual(['a', 'b', 'c']);
		unsubscribe();
		expect(stop).toHaveBeenCalledTimes(1);
	});
	it('forwards listener errors', () => {
		const onError = vi.fn();
		vi.spyOn(console, 'error').mockImplementation(() => {});
		subscribeToItems(() => {}, onError);
		const error = Object.assign(new Error('denied'), { code: 'permission-denied' });
		mocks.onSnapshot.mock.calls[0][2](error);
		expect(onError).toHaveBeenCalledWith(error);
	});
	it('does not subscribe with no active group', () => {
		setActiveGroupId(null);
		expect(() => subscribeToItems(() => {})).toThrow();
		expect(mocks.onSnapshot).not.toHaveBeenCalled();
	});
});

describe('stock entry validation', () => {
	it.each([
		['NaN', Number.NaN],
		['a fraction', 1.5],
		['Infinity', Number.POSITIVE_INFINITY],
		['an unsafe integer', Number.MAX_SAFE_INTEGER + 2]
	])('adjust rejects %s before queueing', async (_label, delta) => {
		await expect(adjustItemCount('fries', delta, 'user', 'Freezer')).rejects.toThrow();
		expect(mocks.enqueue).not.toHaveBeenCalled();
	});
	it('adjust passes negative deltas through as deltas', async () => {
		await adjustItemCount('fries', -3, 'user', 'Freezer');
		expect(mocks.enqueue.mock.calls[0][0]).toMatchObject({ kind: 'adjust', delta: -3 });
	});
	it.each([-1, 1.5, Number.NaN, 'abc'])('set rejects %s before queueing', async (count) => {
		await expect(setItemCount('fries', count, 'user', 'Freezer')).rejects.toThrow();
		expect(mocks.enqueue).not.toHaveBeenCalled();
	});
	it.each([-2, 0.5, 'two'])('transfer rejects quantity %s before queueing', async (quantity) => {
		await expect(
			transferItemStock('fries', 'Freezer', 'Refrigerator', quantity, 'user')
		).rejects.toThrow();
		expect(mocks.enqueue).not.toHaveBeenCalled();
	});
	it('transfer queues the locations and quantity, never a balance', async () => {
		await transferItemStock('fries', 'Freezer', 'Refrigerator', 4, 'user');
		const queued = mocks.enqueue.mock.calls[0][0];
		expect(queued).toEqual({
			itemId: 'fries',
			kind: 'transfer',
			fromLocation: 'Freezer',
			toLocation: 'Refrigerator',
			quantity: 4,
			user: 'user'
		});
		expect(queued).not.toHaveProperty('count');
		expect(queued).not.toHaveProperty('stockByStorage');
	});
	it('surfaces a queue failure instead of swallowing it', async () => {
		mocks.enqueue.mockRejectedValue(new Error('Sign in before changing stock.'));
		await expect(adjustItemCount('fries', 1, 'user', 'Freezer')).rejects.toThrow('Sign in');
	});
});

describe('addItemWithTransaction', () => {
	const base = { name: 'Curds', count: 0, storageType: 'Freezer' };
	it('trims the name and fills metadata defaults', async () => {
		await addItemWithTransaction({ ...base, name: '  Curds  ' }, 'user');
		expect(mocks.enqueue.mock.calls[0][0]).toMatchObject({
			itemId: 'new-id',
			kind: 'create',
			user: 'user',
			item: { name: 'Curds', barcode: '', lowCount: 0, cost: 0, booths: [], count: 0 }
		});
	});
	it.each(['', '   ', undefined, null])(
		'rejects the empty name %j before reading',
		async (name) => {
			await expect(addItemWithTransaction({ ...base, name }, 'user')).rejects.toThrow('item name');
			expect(mocks.getDocs).not.toHaveBeenCalled();
			expect(mocks.enqueue).not.toHaveBeenCalled();
		}
	);
	it.each([-1, Number.NaN, 'abc', Number.POSITIVE_INFINITY])('rejects cost %s', async (cost) => {
		await expect(addItemWithTransaction({ ...base, cost }, 'user')).rejects.toThrow('cost');
		expect(mocks.enqueue).not.toHaveBeenCalled();
	});
	it('keeps decimal costs (money) but refuses decimal low-stock thresholds', async () => {
		await addItemWithTransaction({ ...base, cost: 12.5 }, 'user');
		expect(mocks.enqueue.mock.calls[0][0].item.cost).toBe(12.5);
		await expect(
			addItemWithTransaction({ ...base, name: 'B', lowCount: 1.5 }, 'user')
		).rejects.toThrow();
	});
	it('rejects negative opening stock', async () => {
		await expect(
			addItemWithTransaction({ ...base, count: -1, stockByStorage: { Freezer: -1 } }, 'user')
		).rejects.toThrow();
		expect(mocks.enqueue).not.toHaveBeenCalled();
	});
	it('surfaces a failed duplicate-name read and queues nothing', async () => {
		mocks.getDocs.mockRejectedValue(new Error('offline'));
		await expect(addItemWithTransaction(base, 'user')).rejects.toThrow('offline');
		expect(mocks.enqueue).not.toHaveBeenCalled();
	});
	it('checks duplicates in the active group only', async () => {
		await addItemWithTransaction(base, 'user');
		expect(mocks.getDocs).toHaveBeenCalledWith({ path: 'groups/test-group/items' });
	});
});

describe('resetAllItemCounts', () => {
	it('resets every stocked item to zero through the queue', async () => {
		mocks.getDocs.mockResolvedValue({
			docs: [row('a', { name: 'A', count: 2 }), row('b', { name: 'B', count: 5 })]
		});
		const outcome = await resetAllItemCounts('user');
		expect(mocks.enqueue.mock.calls.map(([a]) => [a.itemId, a.kind, a.quantity])).toEqual([
			['a', 'reset', 0],
			['b', 'reset', 0]
		]);
		expect(outcome.status).toBe('queued');
	});
	it('reports applied when every reset was applied', async () => {
		mocks.getDocs.mockResolvedValue({ docs: [row('a', { name: 'A', count: 2 })] });
		mocks.enqueue.mockResolvedValue({ status: 'applied' });
		expect((await resetAllItemCounts('user')).status).toBe('applied');
	});
	it('includes items still waiting to be created offline', async () => {
		mocks.pending = [{ kind: 'create', itemId: 'new', item: { name: 'New', count: 3 } }];
		await resetAllItemCounts('user');
		expect(mocks.enqueue.mock.calls.map(([a]) => a.itemId)).toEqual(['new']);
	});
	it('also resets a zero item that still has a pending action', async () => {
		mocks.getDocs.mockResolvedValue({ docs: [row('z', { name: 'Z', count: 0 })] });
		mocks.pending = [{ kind: 'adjust', itemId: 'z', delta: 4 }];
		await resetAllItemCounts('user');
		expect(mocks.enqueue).toHaveBeenCalledTimes(1);
	});
	it('stops when the workspace changes partway through', async () => {
		mocks.getDocs.mockResolvedValue({
			docs: [row('a', { name: 'A', count: 2 }), row('b', { name: 'B', count: 5 })]
		});
		mocks.enqueue.mockImplementationOnce(async () => {
			setActiveGroupId('other-group');
			return { status: 'queued' };
		});
		await expect(resetAllItemCounts('user')).rejects.toThrow('Workspace changed');
		expect(mocks.enqueue).toHaveBeenCalledTimes(1);
	});
	it('does nothing for an empty catalog', async () => {
		expect(await resetAllItemCounts('user')).toEqual({ status: 'applied', results: [] });
		expect(mocks.enqueue).not.toHaveBeenCalled();
	});
});

describe('updateItemFields', () => {
	it('writes only to the active group', async () => {
		setActiveGroupId('group-b');
		await updateItemFields('fries', { lowCount: 3, booths: ['main'] });
		expect(mocks.updateDoc).toHaveBeenCalledWith(
			expect.objectContaining({ path: 'groups/group-b/items/fries' }),
			{ lowCount: 3, booths: ['main'] }
		);
	});
	it('rejects a mixed edit that sneaks in a stock field, writing nothing', async () => {
		await expect(updateItemFields('fries', { name: 'X', count: 99 })).rejects.toThrow();
		expect(mocks.updateDoc).not.toHaveBeenCalled();
	});
	it('surfaces write failures', async () => {
		mocks.updateDoc.mockRejectedValue(
			Object.assign(new Error('no'), { code: 'permission-denied' })
		);
		await expect(updateItemFields('fries', { name: 'X' })).rejects.toMatchObject({
			code: 'permission-denied'
		});
	});
	it('refuses with no active group', async () => {
		setActiveGroupId(null);
		await expect(updateItemFields('fries', { name: 'X' })).rejects.toThrow();
		expect(mocks.updateDoc).not.toHaveBeenCalled();
	});
});

describe('sortForDisplay', () => {
	const dry = (name, count, cost = 1) => ({
		id: name,
		name,
		count,
		cost,
		storageType: 'Dry Storage',
		stockByStorage: { Freezer: 0, Refrigerator: 0, 'Dry Storage': count }
	});
	const cold = (name, freezer, fridge, cost = 1) => ({
		id: name,
		name,
		count: freezer + fridge,
		cost,
		storageType: 'Freezer',
		stockByStorage: { Freezer: freezer, Refrigerator: fridge, 'Dry Storage': 0 }
	});
	const names = (list) => list.map((item) => item.name);
	const pantry = [dry('water', 16), dry('#100', 0), dry('grill bricks', 4), dry('#200', 0)];

	it('keeps Count ascending starting at 0 under a location filter', () => {
		expect(names(sortForDisplay(pantry, 'count', true, 'Dry Storage'))).toEqual([
			'#100',
			'#200',
			'grill bricks',
			'water'
		]);
	});

	it('keeps Count descending ending at 0 under a location filter', () => {
		expect(names(sortForDisplay(pantry, 'count', false, 'Dry Storage'))).toEqual([
			'water',
			'grill bricks',
			'#100',
			'#200'
		]);
	});

	it('lists stocked items first when sorted by name under a location filter', () => {
		expect(names(sortForDisplay(pantry, 'name', true, 'Dry Storage'))).toEqual([
			'grill bricks',
			'water',
			'#100',
			'#200'
		]);
		expect(names(sortForDisplay(pantry, 'name', false, 'Dry Storage'))).toEqual([
			'water',
			'grill bricks',
			'#200',
			'#100'
		]);
	});

	it('judges stock by the filtered location, not the item total', () => {
		const items = [cold('bacon', 0, 3), cold('beef', 0, 0), cold('wings', 5, 0)];
		expect(names(sortForDisplay(items, 'name', true, 'Freezer'))).toEqual([
			'wings',
			'bacon',
			'beef'
		]);
		expect(names(sortForDisplay(items, 'name', true, 'Refrigerator'))).toEqual([
			'bacon',
			'beef',
			'wings'
		]);
	});

	it('puts running-low items first, furthest below their alert leading', () => {
		const withAlert = (name, count, lowCount) => ({ ...dry(name, count), lowCount });
		const items = [
			withAlert('apples', 10, 4),
			withAlert('bread', 3, 3),
			withAlert('cups', 1, 4),
			withAlert('dates', 0, 0)
		];
		expect(names(sortForDisplay(items, 'lowFirst', true, 'all'))).toEqual([
			'cups',
			'bread',
			'apples',
			'dates'
		]);
	});

	it('sorts by name alone with no filter', () => {
		expect(names(sortForDisplay(pantry, 'name', true, 'all'))).toEqual([
			'#100',
			'#200',
			'grill bricks',
			'water'
		]);
	});

	it('sorts Value by count × cost with ties by name, whatever the filter', () => {
		const items = [dry('b', 2, 5), dry('a', 0, 9), dry('c', 1, 10), dry('d', 0, 1)];
		expect(names(sortForDisplay(items, 'totalValue', true, 'Dry Storage'))).toEqual([
			'a',
			'd',
			'b',
			'c'
		]);
		expect(names(sortForDisplay(items, 'totalValue', false, 'all'))).toEqual(['b', 'c', 'a', 'd']);
	});

	it('does not change the array it is given', () => {
		const copy = [...pantry];
		sortForDisplay(pantry, 'count', true, 'Dry Storage');
		expect(pantry).toEqual(copy);
	});

	it('returns an empty list for a missing list', () => {
		expect(sortForDisplay(undefined, 'name', true)).toEqual([]);
	});
});
