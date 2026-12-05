import { describe, it, expect, vi, beforeEach } from 'vitest';

// In-memory Firestore for the stock transport. Transactions stage their writes
// and only copy them into `docs` when the callback resolves, so a thrown plan
// or scope check proves that nothing landed.
const mocks = vi.hoisted(() => ({
	docs: new Map(),
	committed: [],
	groupId: 'group-1',
	user: { uid: 'u1' },
	cacheMiss: false,
	failCommit: null
}));

vi.mock('../firebase', () => ({
	db: {},
	auth: {
		get currentUser() {
			return mocks.user;
		}
	}
}));
vi.mock('./activeGroup', () => ({
	requireActiveGroupId: () => {
		if (!mocks.groupId) throw new Error('No active group');
		return mocks.groupId;
	}
}));

vi.mock('firebase/firestore', () => {
	const snap = (path) => ({
		id: path.split('/').at(-1),
		exists: () => mocks.docs.has(path),
		data: () => structuredClone(mocks.docs.get(path))
	});
	return {
		doc: (_db, ...segments) => ({ path: segments.join('/') }),
		serverTimestamp: () => 'SERVER_TIME',
		Timestamp: { fromMillis: (ms) => ({ ms }) },
		getDocFromCache: vi.fn(async ({ path }) => {
			if (mocks.cacheMiss) throw new Error('not cached');
			return snap(path);
		}),
		getDocFromServer: vi.fn(async ({ path }) => snap(path)),
		runTransaction: vi.fn(async (_db, callback) => {
			const staged = [];
			const result = await callback({
				get: async ({ path }) => snap(path),
				set: (ref, data) => staged.push(['set', ref.path, data]),
				update: (ref, data) => staged.push(['update', ref.path, data]),
				delete: (ref) => staged.push(['delete', ref.path])
			});
			if (mocks.failCommit) throw mocks.failCommit;
			for (const [kind, path, data] of staged) {
				if (kind === 'delete') mocks.docs.delete(path);
				else if (kind === 'update') mocks.docs.set(path, { ...mocks.docs.get(path), ...data });
				else mocks.docs.set(path, data);
			}
			mocks.committed.push(...staged);
			return result;
		})
	};
});

import { getDocFromServer, getDocFromCache } from 'firebase/firestore';
import { applyStockAction, readStockItem, assertStockScope } from './stockActionTransport';
import { stockFingerprint } from './stockLocations';

const itemPath = 'groups/group-1/items/fries';
const fries = () => ({
	name: 'Fries',
	storageType: 'Freezer',
	count: 10,
	stockByStorage: { Freezer: 6, Refrigerator: 4, 'Dry Storage': 0 },
	stockRevision: 'rev-0'
});
const action = (overrides = {}) => ({
	id: 'op-1',
	uid: 'u1',
	groupId: 'group-1',
	itemId: 'fries',
	kind: 'adjust',
	delta: -2,
	location: 'Freezer',
	user: 'staff',
	createdAt: 1_700_000_000_000,
	predecessorId: null,
	...overrides
});
const paths = () => mocks.committed.map(([kind, path]) => `${kind} ${path}`);

beforeEach(() => {
	vi.clearAllMocks();
	mocks.docs.clear();
	mocks.committed.length = 0;
	mocks.groupId = 'group-1';
	mocks.user = { uid: 'u1' };
	mocks.cacheMiss = false;
	mocks.failCommit = null;
	mocks.docs.set(itemPath, fries());
});

describe('assertStockScope', () => {
	it('accepts the original user and workspace', () => {
		expect(() => assertStockScope(action())).not.toThrow();
	});
	it.each([
		['another user', () => (mocks.user = { uid: 'u2' })],
		['a signed-out session', () => (mocks.user = null)],
		['another workspace', () => (mocks.groupId = 'group-2')]
	])('rejects %s', (_label, change) => {
		change();
		expect(() => assertStockScope(action())).toThrow('original workspace');
	});
	it('rejects when no workspace is active', () => {
		mocks.groupId = null;
		expect(() => assertStockScope(action())).toThrow('No active group');
	});
});

describe('readStockItem', () => {
	it('reads the scoped item from cache first', async () => {
		const item = await readStockItem(action());
		expect(item).toMatchObject({ id: 'fries', count: 10 });
		expect(getDocFromCache).toHaveBeenCalledWith({ path: itemPath });
		expect(getDocFromServer).not.toHaveBeenCalled();
	});
	it('falls back to the server on a cache miss', async () => {
		mocks.cacheMiss = true;
		await readStockItem(action());
		expect(getDocFromServer).toHaveBeenCalledWith({ path: itemPath });
	});
	it('goes straight to the server when authoritative data is required', async () => {
		await readStockItem(action(), true);
		expect(getDocFromCache).not.toHaveBeenCalled();
		expect(getDocFromServer).toHaveBeenCalledTimes(1);
	});
	it('returns null for a missing item', async () => {
		mocks.docs.clear();
		expect(await readStockItem(action())).toBeNull();
	});
	it('reads under the action group, never the current one', async () => {
		await readStockItem(action());
		expect(getDocFromCache.mock.calls[0][0].path.startsWith('groups/group-1/')).toBe(true);
	});
	it('refuses before reading when the scope has changed', async () => {
		mocks.groupId = 'group-2';
		await expect(readStockItem(action())).rejects.toThrow('original workspace');
		expect(getDocFromCache).not.toHaveBeenCalled();
	});
	it('refuses the result if the session changed during the read', async () => {
		getDocFromCache.mockImplementationOnce(async () => {
			mocks.user = { uid: 'u2' };
			return { id: 'fries', exists: () => true, data: () => fries() };
		});
		await expect(readStockItem(action())).rejects.toThrow('original workspace');
	});
});

describe('applyStockAction', () => {
	it('writes the item delta, ledger row and receipt together', async () => {
		const outcome = await applyStockAction(action());
		expect(outcome).toEqual({
			status: 'applied',
			uid: 'u1',
			itemId: 'fries',
			operationId: 'op-1',
			appliedAt: 'SERVER_TIME'
		});
		expect(paths()).toEqual([
			`update ${itemPath}`,
			'set groups/group-1/transactions/op-1',
			'set groups/group-1/stockOperations/op-1'
		]);
		expect(mocks.committed[0][2]).toEqual({
			count: 8,
			stockByStorage: { Freezer: 4, Refrigerator: 4, 'Dry Storage': 0 },
			stockRevision: 'op-1'
		});
		expect(mocks.committed[1][2]).toMatchObject({
			operationId: 'op-1',
			itemId: 'fries',
			type: 'remove',
			event: 'countChange',
			previousCount: 10,
			newCount: 8,
			location: 'Freezer',
			user: 'staff',
			timestamp: { ms: 1_700_000_000_000 },
			syncedAt: 'SERVER_TIME'
		});
	});

	it('only updates stock fields, never metadata such as name or cost', async () => {
		await applyStockAction(action());
		expect(Object.keys(mocks.committed[0][2]).sort()).toEqual([
			'count',
			'stockByStorage',
			'stockRevision'
		]);
	});

	it('applies against the current server balance (delta, not absolute)', async () => {
		// Another device removed 3 before this queued -2 replays.
		mocks.docs.set(itemPath, {
			...fries(),
			count: 7,
			stockByStorage: { Freezer: 3, Refrigerator: 4, 'Dry Storage': 0 }
		});
		await applyStockAction(action());
		expect(mocks.docs.get(itemPath).stockByStorage.Freezer).toBe(1);
		expect(mocks.docs.get(itemPath).count).toBe(5);
	});

	it('is idempotent: a second apply returns the stored receipt and writes nothing', async () => {
		const first = await applyStockAction(action());
		mocks.committed.length = 0;
		const second = await applyStockAction(action());
		expect(second).toEqual(first);
		expect(mocks.committed).toEqual([]);
		expect(mocks.docs.get(itemPath).count).toBe(8);
	});

	it('rejects a receipt that belongs to another user or item', async () => {
		mocks.docs.set('groups/group-1/stockOperations/op-1', { uid: 'u2', itemId: 'fries' });
		await expect(applyStockAction(action())).rejects.toThrow('identity mismatch');
		mocks.docs.set('groups/group-1/stockOperations/op-1', { uid: 'u1', itemId: 'other' });
		await expect(applyStockAction(action())).rejects.toThrow('identity mismatch');
		expect(mocks.committed).toEqual([]);
	});

	it('waits for an unfinished predecessor', async () => {
		await expect(applyStockAction(action({ predecessorId: 'op-0' }))).rejects.toThrow(
			'earlier action'
		);
		expect(mocks.committed).toEqual([]);
		mocks.docs.set('groups/group-1/stockOperations/op-0', { uid: 'u1', itemId: 'fries' });
		await expect(applyStockAction(action({ predecessorId: 'op-0' }))).resolves.toMatchObject({
			status: 'applied'
		});
	});

	it('fails an oversized removal with no stock, ledger or receipt write (never clamps)', async () => {
		await expect(applyStockAction(action({ delta: -7 }))).rejects.toThrow('Not enough stock');
		expect(mocks.committed).toEqual([]);
		expect(mocks.docs.get(itemPath)).toEqual(fries());
	});

	it.each([
		['a fractional delta', { delta: 1.5 }],
		['a NaN delta', { delta: Number.NaN }],
		['a non-numeric delta', { delta: '2x' }],
		['an unsafe integer', { delta: Number.MAX_SAFE_INTEGER + 2 }],
		['a location outside the storage family', { location: 'Dry Storage' }],
		['a missing location', { location: undefined }],
		['an unknown kind', { kind: 'teleport' }]
	])('rejects %s without writing', async (_label, overrides) => {
		await expect(applyStockAction(action(overrides))).rejects.toThrow();
		expect(mocks.committed).toEqual([]);
	});

	it('handles very large safe balances exactly', async () => {
		const big = Number.MAX_SAFE_INTEGER - 10;
		mocks.docs.set(itemPath, {
			...fries(),
			count: big,
			stockByStorage: { Freezer: big, Refrigerator: 0, 'Dry Storage': 0 }
		});
		await applyStockAction(action({ delta: 10 }));
		expect(mocks.docs.get(itemPath).count).toBe(Number.MAX_SAFE_INTEGER);
	});

	it('records a no-op with a receipt but no phantom ledger row', async () => {
		await applyStockAction(action({ delta: 0 }));
		expect(paths()).toEqual(['set groups/group-1/stockOperations/op-1']);
	});

	it('writes a transfer as one ledger row that keeps the total', async () => {
		await applyStockAction(
			action({ kind: 'transfer', fromLocation: 'Freezer', toLocation: 'Refrigerator', quantity: 6 })
		);
		expect(mocks.docs.get(itemPath)).toMatchObject({
			count: 10,
			stockByStorage: { Freezer: 0, Refrigerator: 10, 'Dry Storage': 0 }
		});
		expect(mocks.committed[1][2]).toMatchObject({
			type: 'transfer',
			event: 'stockTransfer',
			previousCount: 10,
			newCount: 10,
			fromLocation: 'Freezer',
			toLocation: 'Refrigerator',
			quantity: 6
		});
	});

	it('refuses an oversized transfer without writing', async () => {
		await expect(
			applyStockAction(
				action({
					kind: 'transfer',
					fromLocation: 'Freezer',
					toLocation: 'Refrigerator',
					quantity: 7
				})
			)
		).rejects.toThrow('Not enough stock');
		expect(mocks.committed).toEqual([]);
	});

	it('creates an item with set() and an itemCreated ledger row', async () => {
		mocks.docs.clear();
		await applyStockAction(
			action({
				kind: 'create',
				item: {
					name: 'Curds',
					storageType: 'Freezer',
					count: 3,
					stockByStorage: { Freezer: 3, Refrigerator: 0, 'Dry Storage': 0 }
				}
			})
		);
		expect(mocks.committed[0][0]).toBe('set');
		expect(mocks.docs.get(itemPath)).toMatchObject({
			name: 'Curds',
			count: 3,
			stockRevision: 'op-1'
		});
		expect(mocks.docs.get('groups/group-1/transactions/op-1')).toMatchObject({
			event: 'itemCreated',
			previousCount: 0,
			newCount: 3
		});
	});

	it('refuses to create over an existing item', async () => {
		await expect(applyStockAction(action({ kind: 'create', item: fries() }))).rejects.toThrow(
			'already exists'
		);
		expect(mocks.committed).toEqual([]);
	});

	it('deletes with an itemDeleted ledger row when the expected stock still matches', async () => {
		await applyStockAction(action({ kind: 'delete', expectedStock: stockFingerprint(fries()) }));
		expect(mocks.docs.has(itemPath)).toBe(false);
		expect(mocks.docs.get('groups/group-1/transactions/op-1')).toMatchObject({
			event: 'itemDeleted',
			previousCount: 10,
			newCount: 0
		});
	});

	it.each(['set', 'reset', 'delete'])(
		'refuses a %s whose expected stock is stale, writing nothing',
		async (kind) => {
			await expect(
				applyStockAction(action({ kind, quantity: 0, location: 'Freezer', expectedStock: 'stale' }))
			).rejects.toThrow('Stock changed');
			expect(mocks.committed).toEqual([]);
		}
	);

	it('needs attention when the target item was deleted', async () => {
		mocks.docs.clear();
		await expect(applyStockAction(action())).rejects.toThrow('deleted or merged');
		expect(mocks.committed).toEqual([]);
	});

	it('writes only a canceled receipt for a canceled action', async () => {
		const outcome = await applyStockAction(action({ cancelRequested: true, delta: -99 }));
		expect(outcome.status).toBe('canceled');
		expect(paths()).toEqual(['set groups/group-1/stockOperations/op-1']);
		expect(mocks.docs.get(itemPath)).toEqual(fries());
	});

	it('writes nothing when the workspace changes inside the transaction', async () => {
		const { runTransaction } = await import('firebase/firestore');
		runTransaction.mockImplementationOnce(async (_db, callback) => {
			mocks.groupId = 'group-2';
			return callback({ get: vi.fn(), set: vi.fn(), update: vi.fn(), delete: vi.fn() });
		});
		await expect(applyStockAction(action())).rejects.toThrow('original workspace');
		expect(mocks.docs.get(itemPath)).toEqual(fries());
	});

	it('refuses before opening a transaction for another account', async () => {
		const { runTransaction } = await import('firebase/firestore');
		mocks.user = { uid: 'intruder' };
		await expect(applyStockAction(action())).rejects.toThrow('original workspace');
		expect(runTransaction).not.toHaveBeenCalled();
	});

	it('surfaces a permission-denied commit and leaves nothing behind', async () => {
		mocks.failCommit = Object.assign(new Error('Missing or insufficient permissions.'), {
			code: 'permission-denied'
		});
		await expect(applyStockAction(action())).rejects.toMatchObject({ code: 'permission-denied' });
		expect(mocks.docs.get(itemPath)).toEqual(fries());
		expect(mocks.docs.has('groups/group-1/stockOperations/op-1')).toBe(false);
	});

	it('only ever touches paths under the action group', async () => {
		await applyStockAction(action());
		expect(mocks.committed.every(([, path]) => path.startsWith('groups/group-1/'))).toBe(true);
	});
});
