import { describe, it, expect, vi, beforeEach } from 'vitest';

// A tiny in-memory Firestore: documents keyed by path, and a transaction that
// records its writes so a test can assert exactly what landed together.
const mocks = vi.hoisted(() => ({
	docs: new Map(),
	writes: [],
	groupId: 'group-1',
	user: { uid: 'u1', email: 'staff@example.com' },
	commitError: null,
	onGet: null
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
	let counter = 0;
	const ref = (path) => ({ path, id: path.split('/').at(-1) });
	return {
		collection: (base, ...segments) => ref([base.path, ...segments].filter(Boolean).join('/')),
		doc: (base, ...segments) =>
			ref(
				[base.path, ...(segments.length ? segments : [`auto-${++counter}`])]
					.filter(Boolean)
					.join('/')
			),
		serverTimestamp: () => 'SERVER_TIME',
		Timestamp: { fromMillis: (ms) => ({ ms }) },
		getDocs: vi.fn(),
		onSnapshot: vi.fn(),
		orderBy: vi.fn((field, direction) => ({ orderBy: [field, direction] })),
		query: vi.fn((target, ...constraints) => ({ path: target.path, constraints })),
		// Writes are staged and only kept when the callback and commit succeed,
		// like a real transaction.
		runTransaction: async (_db, callback) => {
			const staged = [];
			const result = await callback({
				get: async ({ path }) => {
					mocks.onGet?.(path);
					return {
						id: path.split('/').at(-1),
						exists: () => mocks.docs.has(path),
						data: () => mocks.docs.get(path)
					};
				},
				set: (target, data) => staged.push(['set', target.path, data]),
				update: (target, data) => staged.push(['update', target.path, data])
			});
			if (mocks.commitError) throw mocks.commitError;
			mocks.writes.push(...staged);
			return result;
		}
	};
});

import { getDocs, onSnapshot } from 'firebase/firestore';
import { recordVendorAction, subscribeToVendorLoans, getVendorLoanEntries } from './vendorLoans';

const itemPath = 'groups/group-1/items/fries';

beforeEach(() => {
	vi.clearAllMocks();
	vi.unstubAllGlobals();
	mocks.docs.clear();
	mocks.writes.length = 0;
	mocks.groupId = 'group-1';
	mocks.user = { uid: 'u1', email: 'staff@example.com' };
	mocks.commitError = null;
	mocks.onGet = null;
	mocks.docs.set(itemPath, {
		name: 'Fries',
		storageType: 'Freezer',
		count: 10,
		stockByStorage: { Freezer: 10, Refrigerator: 0, 'Dry Storage': 0 }
	});
});

const lend = {
	kind: 'loan',
	loanId: 'loan-1',
	direction: 'lent',
	vendorName: 'Compound',
	itemId: 'fries',
	productName: 'Fries',
	quantity: 4,
	unitPriceCents: 3400,
	location: 'Freezer'
};

describe('recordVendorAction', () => {
	it('writes the loan, its entry, the item and a vendor ledger row together', async () => {
		const result = await recordVendorAction(lend, 'op-1');
		expect(result).toEqual({ status: 'applied', loanId: 'loan-1', operationId: 'op-1' });
		const paths = mocks.writes.map(([kind, path]) => `${kind} ${path}`);
		expect(paths).toEqual([
			'set groups/group-1/vendorLoans/loan-1',
			'set groups/group-1/vendorLoans/loan-1/entries/op-1',
			`update ${itemPath}`,
			'set groups/group-1/transactions/op-1'
		]);
		expect(mocks.writes[0][2]).toMatchObject({
			vendorName: 'Compound',
			quantity: 4,
			createdBy: 'staff@example.com',
			reviewStatus: 'needsReview',
			createdAt: 'SERVER_TIME'
		});
		expect(mocks.writes[2][2]).toMatchObject({
			count: 6,
			stockByStorage: { Freezer: 6, Refrigerator: 0, 'Dry Storage': 0 },
			stockRevision: 'op-1'
		});
		expect(mocks.writes[3][2]).toMatchObject({
			event: 'vendorMovement',
			vendorAction: 'lend',
			previousCount: 10,
			newCount: 6,
			syncedAt: 'SERVER_TIME'
		});
	});

	it('does nothing when the operation was already applied', async () => {
		mocks.docs.set('groups/group-1/vendorLoans/loan-1/entries/op-1', { kind: 'loan' });
		const result = await recordVendorAction(lend, 'op-1');
		expect(result.status).toBe('duplicate');
		expect(mocks.writes).toEqual([]);
	});

	it('writes nothing when the plan is refused', async () => {
		await expect(recordVendorAction({ ...lend, quantity: 11 }, 'op-2')).rejects.toThrow(
			'Not enough stock'
		);
		expect(mocks.writes).toEqual([]);
	});

	it('records cash against an existing loan without touching stock', async () => {
		mocks.docs.set('groups/group-1/vendorLoans/loan-1', {
			vendorId: 'compound',
			vendorName: 'Compound',
			direction: 'lent',
			itemId: 'fries',
			productName: 'Fries',
			unitPriceCents: 3400,
			quantity: 4,
			adjustedQuantity: 0,
			returnedQuantity: 0,
			cashSettledQuantity: 0,
			cashPaidCents: 0,
			reviewStatus: 'reviewed',
			reviewedBy: 'owner'
		});
		await recordVendorAction(
			{ kind: 'cash', loanId: 'loan-1', quantity: 2, amountCents: 6800 },
			'op-3'
		);
		expect(mocks.writes.map(([, path]) => path)).toEqual([
			'groups/group-1/vendorLoans/loan-1',
			'groups/group-1/vendorLoans/loan-1/entries/op-3'
		]);
		expect(mocks.writes[0][2]).toMatchObject({
			cashSettledQuantity: 2,
			cashPaidCents: 6800,
			reviewStatus: 'needsReview'
		});
	});

	it('refuses while offline before opening a transaction', async () => {
		vi.stubGlobal('navigator', { onLine: false });
		await expect(recordVendorAction(lend, 'op-4')).rejects.toThrow('need a connection');
		expect(mocks.writes).toEqual([]);
	});

	it('refuses when signed out', async () => {
		mocks.user = null;
		await expect(recordVendorAction(lend, 'op-4')).rejects.toThrow('Sign in again');
		expect(mocks.writes).toEqual([]);
	});

	it('refuses with no active workspace', async () => {
		mocks.groupId = null;
		await expect(recordVendorAction(lend, 'op-4')).rejects.toThrow('No active group');
		expect(mocks.writes).toEqual([]);
	});

	it('requires a loan for every kind except a new loan', async () => {
		await expect(recordVendorAction({ kind: 'return', quantity: 1 }, 'op-4')).rejects.toThrow(
			'Choose a loan'
		);
		expect(mocks.writes).toEqual([]);
	});

	it('writes nothing if the workspace changes during the transaction', async () => {
		mocks.onGet = () => (mocks.groupId = 'group-2');
		await expect(recordVendorAction(lend, 'op-4')).rejects.toThrow('Workspace changed');
		expect(mocks.writes).toEqual([]);
	});

	it('translates permission-denied into a clear message and keeps nothing', async () => {
		mocks.commitError = Object.assign(new Error('Missing permissions'), {
			code: 'permission-denied'
		});
		await expect(recordVendorAction(lend, 'op-4')).rejects.toThrow('database refused');
		expect(mocks.writes).toEqual([]);
	});

	it('passes any other failure through unchanged', async () => {
		mocks.commitError = Object.assign(new Error('contention'), { code: 'aborted' });
		await expect(recordVendorAction(lend, 'op-4')).rejects.toMatchObject({ code: 'aborted' });
	});

	it('generates an operation id when none is given, and names the actor', async () => {
		const result = await recordVendorAction(lend);
		expect(result.operationId).toMatch(/^auto-/);
		expect(mocks.writes[1][1]).toBe(
			`groups/group-1/vendorLoans/loan-1/entries/${result.operationId}`
		);
		expect(mocks.writes[1][2].timestamp).toBe('SERVER_TIME');
	});

	it('falls back to the uid when the user has no email', async () => {
		mocks.user = { uid: 'u9' };
		await recordVendorAction(lend, 'op-5');
		expect(mocks.writes[0][2].createdBy).toBe('u9');
	});

	it('keeps createdAt on an existing loan and refreshes updatedAt', async () => {
		await recordVendorAction(lend, 'op-6');
		mocks.docs.set('groups/group-1/vendorLoans/loan-1', mocks.writes[0][2]);
		mocks.writes.length = 0;
		await recordVendorAction(
			{ kind: 'cash', loanId: 'loan-1', quantity: 1, amountCents: 3400 },
			'op-7'
		);
		expect(mocks.writes[0][2]).not.toHaveProperty('createdAt', undefined);
		expect(mocks.writes[0][2].updatedAt).toBe('SERVER_TIME');
	});

	it('only ever writes inside the active group', async () => {
		await recordVendorAction(lend, 'op-8');
		expect(mocks.writes.every(([, path]) => path.startsWith('groups/group-1/'))).toBe(true);
	});
});

describe('subscribeToVendorLoans', () => {
	it('listens to the active group loans and converts timestamps to dates', () => {
		const stop = vi.fn();
		onSnapshot.mockReturnValue(stop);
		const onData = vi.fn();
		const unsubscribe = subscribeToVendorLoans(onData);
		const [target, emit] = onSnapshot.mock.calls[0];
		expect(target.path).toBe('groups/group-1/vendorLoans');
		const created = new Date('2026-08-20T10:00:00Z');
		emit({
			docs: [
				{
					id: 'loan-1',
					data: () => ({ vendorName: 'Compound', createdAt: { toDate: () => created } })
				},
				{ id: 'loan-2', data: () => ({ vendorName: 'Dwight' }) }
			]
		});
		expect(onData).toHaveBeenCalledWith([
			{ id: 'loan-1', vendorName: 'Compound', createdAt: created, updatedAt: null },
			{ id: 'loan-2', vendorName: 'Dwight', createdAt: null, updatedAt: null }
		]);
		unsubscribe();
		expect(stop).toHaveBeenCalledTimes(1);
	});

	it('forwards listener errors', () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const onError = vi.fn();
		subscribeToVendorLoans(() => {}, onError);
		const error = new Error('denied');
		onSnapshot.mock.calls[0][2](error);
		expect(onError).toHaveBeenCalledWith(error);
	});

	it('does not subscribe with no active group', () => {
		mocks.groupId = null;
		expect(() => subscribeToVendorLoans(() => {})).toThrow();
		expect(onSnapshot).not.toHaveBeenCalled();
	});
});

describe('getVendorLoanEntries', () => {
	it('reads one loan entries oldest first', async () => {
		const at = new Date('2026-08-21T12:00:00Z');
		getDocs.mockResolvedValue({
			docs: [{ id: 'e1', data: () => ({ kind: 'loan', timestamp: { toDate: () => at } }) }]
		});
		expect(await getVendorLoanEntries('loan-1')).toEqual([
			{ id: 'e1', kind: 'loan', timestamp: at }
		]);
		expect(getDocs.mock.calls[0][0]).toEqual({
			path: 'groups/group-1/vendorLoans/loan-1/entries',
			constraints: [{ orderBy: ['timestamp', 'asc'] }]
		});
	});

	it('returns [] for a loan with no entries and surfaces failures', async () => {
		getDocs.mockResolvedValueOnce({ docs: [] });
		expect(await getVendorLoanEntries('loan-1')).toEqual([]);
		getDocs.mockRejectedValueOnce(new Error('denied'));
		await expect(getVendorLoanEntries('loan-1')).rejects.toThrow('denied');
	});
});
