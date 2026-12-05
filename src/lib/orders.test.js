import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
	getDoc: vi.fn(),
	setDoc: vi.fn(),
	deleteDoc: vi.fn(),
	onSnapshot: vi.fn()
}));

vi.mock('../firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
	doc: (_db, ...segments) => ({ path: segments.join('/') }),
	getDoc: mocks.getDoc,
	setDoc: mocks.setDoc,
	deleteDoc: mocks.deleteDoc,
	onSnapshot: mocks.onSnapshot,
	serverTimestamp: () => 'SERVER_TIME'
}));

import { getOrderDraft, saveOrderDraft, clearOrderDraft, subscribeOrderDraft } from './orders';
import { normalizeDraft } from './orderSheet';
import { setActiveGroupId } from './activeGroup';

const DAY = '2026-08-21';
const PATH = `groups/test-group/orders/${DAY}`;
const snap = (data) => ({
	exists: () => data !== null,
	data: () => data,
	metadata: { hasPendingWrites: false }
});
const draft = {
	lines: { fries: { quantity: 4 } },
	coverageDays: 3,
	leadDays: 1,
	updatedBy: 'Sam'
};

beforeEach(() => {
	vi.clearAllMocks();
	vi.restoreAllMocks();
	setActiveGroupId('test-group');
	mocks.setDoc.mockResolvedValue(undefined);
	mocks.deleteDoc.mockResolvedValue(undefined);
});

describe('getOrderDraft', () => {
	it('reads the day doc in the active group and normalizes it', async () => {
		const saved = new Date('2026-08-20T15:00:00Z');
		const stored = { ...draft, updatedAt: { toDate: () => saved } };
		mocks.getDoc.mockResolvedValue(snap(stored));
		expect(await getOrderDraft(DAY)).toEqual(normalizeDraft(stored));
		expect(mocks.getDoc).toHaveBeenCalledWith({ path: PATH });
	});
	it('returns an empty draft when nothing was saved', async () => {
		mocks.getDoc.mockResolvedValue(snap(null));
		expect(await getOrderDraft(DAY)).toEqual(normalizeDraft(null));
	});
	it('surfaces read failures', async () => {
		mocks.getDoc.mockRejectedValue(Object.assign(new Error('no'), { code: 'permission-denied' }));
		await expect(getOrderDraft(DAY)).rejects.toMatchObject({ code: 'permission-denied' });
	});
});

describe('saveOrderDraft', () => {
	it('replaces the whole draft with server time and the editor name', async () => {
		await saveOrderDraft(DAY, draft);
		expect(mocks.setDoc).toHaveBeenCalledWith(
			{ path: PATH },
			{ ...draft, updatedAt: 'SERVER_TIME' }
		);
		// No merge option: a reset line must not come back.
		expect(mocks.setDoc.mock.calls[0]).toHaveLength(2);
	});
	it('defaults missing lines and editor to empty values', async () => {
		await saveOrderDraft(DAY, { coverageDays: 2, leadDays: 0 });
		expect(mocks.setDoc.mock.calls[0][1]).toMatchObject({ lines: {}, updatedBy: '' });
	});
	it('surfaces write failures', async () => {
		mocks.setDoc.mockRejectedValue(new Error('offline'));
		await expect(saveOrderDraft(DAY, draft)).rejects.toThrow('offline');
	});
});

describe('clearOrderDraft', () => {
	it('deletes only that day in the active group', async () => {
		await clearOrderDraft(DAY);
		expect(mocks.deleteDoc).toHaveBeenCalledWith({ path: PATH });
	});
	it('surfaces delete failures', async () => {
		mocks.deleteDoc.mockRejectedValue(new Error('denied'));
		await expect(clearOrderDraft(DAY)).rejects.toThrow('denied');
	});
});

describe('subscribeOrderDraft', () => {
	it('delivers normalized drafts and flags local echoes', () => {
		const stop = vi.fn();
		mocks.onSnapshot.mockReturnValue(stop);
		const onChange = vi.fn();
		const unsubscribe = subscribeOrderDraft(DAY, onChange);
		expect(mocks.onSnapshot.mock.calls[0][0]).toEqual({ path: PATH });
		const emit = mocks.onSnapshot.mock.calls[0][1];
		emit({ ...snap(draft), metadata: { hasPendingWrites: true } });
		emit(snap(null));
		expect(onChange.mock.calls).toEqual([
			[normalizeDraft(draft), { local: true }],
			[normalizeDraft(null), { local: false }]
		]);
		unsubscribe();
		expect(stop).toHaveBeenCalledTimes(1);
	});
	it('forwards listener errors', () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const onError = vi.fn();
		subscribeOrderDraft(DAY, () => {}, onError);
		const error = new Error('detached');
		mocks.onSnapshot.mock.calls[0][2](error);
		expect(onError).toHaveBeenCalledWith(error);
	});
});

describe('day key and group guards', () => {
	it.each(['2026-8-21', '2026/08/21', '../x', '2026-08-21/items/a', '', null, 20260821])(
		'rejects the day key %j before touching Firestore',
		async (dayKey) => {
			await expect(getOrderDraft(dayKey)).rejects.toThrow('Invalid order day key');
			await expect(saveOrderDraft(dayKey, draft)).rejects.toThrow('Invalid order day key');
			await expect(clearOrderDraft(dayKey)).rejects.toThrow('Invalid order day key');
			expect(() => subscribeOrderDraft(dayKey, () => {})).toThrow('Invalid order day key');
			expect(mocks.getDoc).not.toHaveBeenCalled();
			expect(mocks.setDoc).not.toHaveBeenCalled();
			expect(mocks.deleteDoc).not.toHaveBeenCalled();
			expect(mocks.onSnapshot).not.toHaveBeenCalled();
		}
	);
	it('refuses every operation with no active group', async () => {
		setActiveGroupId(null);
		await expect(getOrderDraft(DAY)).rejects.toThrow();
		await expect(saveOrderDraft(DAY, draft)).rejects.toThrow();
		await expect(clearOrderDraft(DAY)).rejects.toThrow();
		expect(() => subscribeOrderDraft(DAY, () => {})).toThrow();
		expect(mocks.setDoc).not.toHaveBeenCalled();
		expect(mocks.deleteDoc).not.toHaveBeenCalled();
	});
	it('follows the active group when it changes', async () => {
		setActiveGroupId('group-b');
		await clearOrderDraft(DAY);
		expect(mocks.deleteDoc).toHaveBeenCalledWith({ path: `groups/group-b/orders/${DAY}` });
	});
});
