import { describe, it, expect, vi, beforeEach } from 'vitest';
import { get } from 'svelte/store';

const mocks = vi.hoisted(() => ({
	user: null,
	setDoc: vi.fn(),
	updateProfile: vi.fn()
}));

vi.mock('$app/environment', () => ({ browser: false }));
vi.mock('../firebase', () => ({
	db: {},
	auth: {
		get currentUser() {
			return mocks.user;
		}
	}
}));
vi.mock('firebase/auth', () => ({
	onAuthStateChanged: vi.fn(),
	signInWithEmailAndPassword: vi.fn(),
	signOut: vi.fn(),
	updateProfile: mocks.updateProfile
}));
vi.mock('firebase/firestore', () => ({
	doc: (_db, ...segments) => ({ path: segments.join('/') }),
	setDoc: mocks.setDoc
}));

import { authStore } from './authStore';

beforeEach(() => {
	vi.clearAllMocks();
	vi.restoreAllMocks();
	vi.useRealTimers();
	mocks.user = { uid: 'u1', email: 'a@example.test', displayName: 'Old' };
	mocks.setDoc.mockResolvedValue(undefined);
	mocks.updateProfile.mockResolvedValue(undefined);
});

describe('authStore.updateProfile', () => {
	it("saves the display name to Auth and the phone to the user's own profile", async () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-08-20T10:00:00Z'));
		await authStore.updateProfile('New Name', '416-555-0100');
		expect(mocks.updateProfile).toHaveBeenCalledWith(mocks.user, { displayName: 'New Name' });
		expect(mocks.setDoc).toHaveBeenCalledWith(
			{ path: 'userProfiles/u1' },
			{ phoneNumber: '416-555-0100', updatedAt: new Date('2026-08-20T10:00:00Z') },
			{ merge: true }
		);
		expect(get(authStore)).toMatchObject({ uid: 'u1', displayName: 'New Name' });
	});

	it('merges, so the group pointer on the profile survives', async () => {
		await authStore.updateProfile('N', '');
		expect(mocks.setDoc.mock.calls[0][2]).toEqual({ merge: true });
		expect(mocks.setDoc.mock.calls[0][1]).not.toHaveProperty('groupId');
		expect(mocks.setDoc.mock.calls[0][1]).not.toHaveProperty('role');
	});

	it('skips the profile write when no phone is given', async () => {
		await authStore.updateProfile('N');
		expect(mocks.setDoc).not.toHaveBeenCalled();
	});

	it('refuses when signed out, writing nothing', async () => {
		mocks.user = null;
		await expect(authStore.updateProfile('N', '1')).rejects.toThrow('No user logged in');
		expect(mocks.updateProfile).not.toHaveBeenCalled();
		expect(mocks.setDoc).not.toHaveBeenCalled();
	});

	it('surfaces a refused profile write and leaves the store unchanged', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const before = get(authStore);
		mocks.setDoc.mockRejectedValue(Object.assign(new Error('no'), { code: 'permission-denied' }));
		await expect(authStore.updateProfile('N', '1')).rejects.toMatchObject({
			code: 'permission-denied'
		});
		expect(get(authStore)).toBe(before);
	});

	it('does not touch the profile doc when the Auth update fails', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		mocks.updateProfile.mockRejectedValue(new Error('auth down'));
		await expect(authStore.updateProfile('N', '1')).rejects.toThrow('auth down');
		expect(mocks.setDoc).not.toHaveBeenCalled();
	});
});
