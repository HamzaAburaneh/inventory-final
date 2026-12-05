import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({ getDoc: vi.fn() }));

vi.mock('../firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
	doc: (_db, ...segments) => ({ path: segments.join('/') }),
	getDoc: mocks.getDoc
}));

import { fetchPhoneNumber } from './userProfiles';

const snap = (data) => ({ exists: () => data !== null, data: () => data });

beforeEach(() => {
	vi.clearAllMocks();
	vi.restoreAllMocks();
});

describe('fetchPhoneNumber', () => {
	it("reads the user's own profile doc", async () => {
		mocks.getDoc.mockResolvedValue(snap({ phoneNumber: '416-555-0100' }));
		expect(await fetchPhoneNumber('u1')).toBe('416-555-0100');
		expect(mocks.getDoc).toHaveBeenCalledWith({ path: 'userProfiles/u1' });
	});

	it('returns an empty string for a missing profile or number', async () => {
		mocks.getDoc.mockResolvedValueOnce(snap(null));
		expect(await fetchPhoneNumber('u1')).toBe('');
		mocks.getDoc.mockResolvedValueOnce(snap({ groupId: 'g' }));
		expect(await fetchPhoneNumber('u1')).toBe('');
	});

	// Pinned current behavior, reported as a finding: a failed read looks the
	// same as "no number saved", and saving the form afterwards writes '' over
	// the real number.
	it('currently logs and returns an empty string when the read fails', async () => {
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		mocks.getDoc.mockRejectedValue(Object.assign(new Error('x'), { code: 'permission-denied' }));
		expect(await fetchPhoneNumber('u1')).toBe('');
		expect(log).toHaveBeenCalled();
	});
});
