import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({ getDocs: vi.fn(), onSnapshot: vi.fn() }));

vi.mock('../firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
	collection: (_db, ...segments) => ({ path: segments.join('/') }),
	getDocs: mocks.getDocs,
	onSnapshot: mocks.onSnapshot
}));

import { getStockHistoryReviews, subscribeStockHistoryReviews } from './stockReviews';
import { setActiveGroupId } from './activeGroup';

const row = (id, data) => ({ id, data: () => data });

beforeEach(() => {
	vi.clearAllMocks();
	setActiveGroupId('test-group');
});

describe('getStockHistoryReviews', () => {
	it('reads the active group reviews by default', async () => {
		mocks.getDocs.mockResolvedValue({ docs: [row('r1', { status: 'confirmedTransfer' })] });
		expect(await getStockHistoryReviews()).toEqual([{ id: 'r1', status: 'confirmedTransfer' }]);
		expect(mocks.getDocs).toHaveBeenCalledWith({ path: 'groups/test-group/stockHistoryReviews' });
	});
	it('reads a captured group even after the active group changes', async () => {
		mocks.getDocs.mockResolvedValue({ docs: [] });
		setActiveGroupId('group-b');
		await getStockHistoryReviews('test-group');
		expect(mocks.getDocs).toHaveBeenCalledWith({ path: 'groups/test-group/stockHistoryReviews' });
	});
	it('surfaces failures instead of treating them as no exclusions', async () => {
		mocks.getDocs.mockRejectedValue(new Error('denied'));
		await expect(getStockHistoryReviews()).rejects.toThrow('denied');
	});
	it('refuses with no active group and no captured one', async () => {
		setActiveGroupId(null);
		await expect(getStockHistoryReviews()).rejects.toThrow();
		expect(mocks.getDocs).not.toHaveBeenCalled();
	});
});

describe('subscribeStockHistoryReviews', () => {
	it('maps snapshots, forwards errors and unsubscribes', () => {
		const stop = vi.fn();
		mocks.onSnapshot.mockReturnValue(stop);
		const onData = vi.fn();
		const onError = vi.fn();
		const unsubscribe = subscribeStockHistoryReviews('test-group', onData, onError);
		const [ref, emit, fail] = mocks.onSnapshot.mock.calls[0];
		expect(ref).toEqual({ path: 'groups/test-group/stockHistoryReviews' });
		emit({ docs: [row('r1', { status: 'a' })] });
		expect(onData).toHaveBeenCalledWith([{ id: 'r1', status: 'a' }]);
		const error = new Error('x');
		fail(error);
		expect(onError).toHaveBeenCalledWith(error);
		unsubscribe();
		expect(stop).toHaveBeenCalledTimes(1);
	});
});
