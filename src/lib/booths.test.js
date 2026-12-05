import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
	docs: new Map(),
	getDocs: vi.fn(),
	getDoc: vi.fn(),
	setDoc: vi.fn(),
	updateDoc: vi.fn(),
	deleteDoc: vi.fn()
}));

vi.mock('../firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
	collection: (_db, ...segments) => ({ path: segments.join('/') }),
	doc: (_db, ...segments) => ({ path: segments.join('/') }),
	getDocs: mocks.getDocs,
	getDoc: mocks.getDoc,
	setDoc: mocks.setDoc,
	updateDoc: mocks.updateDoc,
	deleteDoc: mocks.deleteDoc,
	serverTimestamp: () => 'SERVER_TIME'
}));

import {
	slugify,
	listBooths,
	addBooth,
	renameBooth,
	setBoothColor,
	deleteBooth,
	BOOTH_PALETTE
} from './booths';
import { setActiveGroupId } from './activeGroup';

const BOOTHS = 'groups/test-group/booths';
const row = (id, data) => ({ id, data: () => data });

beforeEach(() => {
	vi.clearAllMocks();
	setActiveGroupId('test-group');
	mocks.docs.clear();
	mocks.getDoc.mockImplementation(async ({ path }) => ({ exists: () => mocks.docs.has(path) }));
	mocks.getDocs.mockResolvedValue({ docs: [] });
	for (const fn of [mocks.setDoc, mocks.updateDoc, mocks.deleteDoc])
		fn.mockResolvedValue(undefined);
});

describe('listBooths', () => {
	it('reads the active group booths sorted by label', async () => {
		mocks.getDocs.mockResolvedValue({
			docs: [row('west', { label: 'West' }), row('east', { label: 'East' })]
		});
		expect(await listBooths()).toEqual([
			{ id: 'east', label: 'East' },
			{ id: 'west', label: 'West' }
		]);
		expect(mocks.getDocs).toHaveBeenCalledWith({ path: BOOTHS });
	});
	it('returns [] for a group with no booths', async () => {
		expect(await listBooths()).toEqual([]);
	});
	it('surfaces read failures', async () => {
		mocks.getDocs.mockRejectedValue(new Error('denied'));
		await expect(listBooths()).rejects.toThrow('denied');
	});
});

describe('addBooth', () => {
	it('writes a slug-keyed booth with server time and returns it', async () => {
		const color = BOOTH_PALETTE[0];
		const booth = await addBooth('  Food Hall  ', color);
		expect(booth).toEqual({ id: 'food-hall', label: 'Food Hall', color, createdAt: 'SERVER_TIME' });
		expect(mocks.setDoc).toHaveBeenCalledWith(
			{ path: `${BOOTHS}/food-hall` },
			{ label: 'Food Hall', color, createdAt: 'SERVER_TIME' }
		);
	});
	it('picks the next free suffix instead of overwriting a taken slug', async () => {
		mocks.docs.set(`${BOOTHS}/food-hall`, {});
		mocks.docs.set(`${BOOTHS}/food-hall-2`, {});
		const booth = await addBooth('Food Hall!', '#000');
		expect(booth.id).toBe('food-hall-3');
		expect(mocks.setDoc.mock.calls[0][0]).toEqual({ path: `${BOOTHS}/food-hall-3` });
	});
	it('falls back to "booth" for a label with no letters or digits', async () => {
		expect((await addBooth('!!!', '#000')).id).toBe('booth');
	});
	it.each(['', '   ', undefined, null])(
		'rejects the empty label %j before any read',
		async (label) => {
			await expect(addBooth(label, '#000')).rejects.toThrow('Booth name is required');
			expect(mocks.getDoc).not.toHaveBeenCalled();
			expect(mocks.setDoc).not.toHaveBeenCalled();
		}
	);
	it('surfaces a failed slug check without writing', async () => {
		mocks.getDoc.mockRejectedValue(new Error('offline'));
		await expect(addBooth('East', '#000')).rejects.toThrow('offline');
		expect(mocks.setDoc).not.toHaveBeenCalled();
	});
	it('surfaces write failures', async () => {
		mocks.setDoc.mockRejectedValue(Object.assign(new Error('no'), { code: 'permission-denied' }));
		await expect(addBooth('East', '#000')).rejects.toMatchObject({ code: 'permission-denied' });
	});
});

describe('renameBooth, setBoothColor and deleteBooth', () => {
	it('renames with a trimmed label, keeping the id', async () => {
		await renameBooth('east', '  East Gate ');
		expect(mocks.updateDoc).toHaveBeenCalledWith(
			{ path: `${BOOTHS}/east` },
			{ label: 'East Gate' }
		);
	});
	it.each(['', '  ', undefined])('refuses to rename to %j', async (label) => {
		await expect(renameBooth('east', label)).rejects.toThrow('Booth name is required');
		expect(mocks.updateDoc).not.toHaveBeenCalled();
	});
	it('changes only the color', async () => {
		await setBoothColor('east', '#123456');
		expect(mocks.updateDoc).toHaveBeenCalledWith({ path: `${BOOTHS}/east` }, { color: '#123456' });
	});
	it('deletes the booth doc only (tagged items are left alone)', async () => {
		await deleteBooth('east');
		expect(mocks.deleteDoc).toHaveBeenCalledWith({ path: `${BOOTHS}/east` });
		expect(mocks.updateDoc).not.toHaveBeenCalled();
	});
	it('surfaces update and delete failures', async () => {
		mocks.updateDoc.mockRejectedValue(new Error('gone'));
		mocks.deleteDoc.mockRejectedValue(new Error('denied'));
		await expect(renameBooth('east', 'E')).rejects.toThrow('gone');
		await expect(setBoothColor('east', '#000')).rejects.toThrow('gone');
		await expect(deleteBooth('east')).rejects.toThrow('denied');
	});
});

describe('booth group isolation', () => {
	it('refuses every operation with no active group', async () => {
		setActiveGroupId(null);
		await expect(listBooths()).rejects.toThrow();
		await expect(addBooth('East', '#000')).rejects.toThrow();
		await expect(renameBooth('east', 'E')).rejects.toThrow();
		await expect(setBoothColor('east', '#000')).rejects.toThrow();
		await expect(deleteBooth('east')).rejects.toThrow();
		for (const fn of [mocks.getDocs, mocks.setDoc, mocks.updateDoc, mocks.deleteDoc])
			expect(fn).not.toHaveBeenCalled();
	});
	it('targets the newly active group after a switch', async () => {
		setActiveGroupId('group-b');
		await deleteBooth('east');
		expect(mocks.deleteDoc).toHaveBeenCalledWith({ path: 'groups/group-b/booths/east' });
	});
});

describe('slugify', () => {
	it('lowercases a simple label', () => {
		expect(slugify('Freshly')).toBe('freshly');
	});

	it('collapses spaces to a single hyphen', () => {
		expect(slugify('Jakes Corner')).toBe('jakes-corner');
	});

	it('collapses punctuation and repeated separators to a single hyphen', () => {
		expect(slugify('B1 -- East!!')).toBe('b1-east');
	});

	it('trims leading and trailing hyphens', () => {
		expect(slugify('  --Epic--  ')).toBe('epic');
	});

	it('keeps numbers', () => {
		expect(slugify('Booth 42')).toBe('booth-42');
	});

	it('returns an empty string for a label with no alphanumerics', () => {
		expect(slugify('***')).toBe('');
	});

	it('returns an empty string for empty/undefined input', () => {
		expect(slugify('')).toBe('');
		expect(slugify(undefined)).toBe('');
	});

	it('produces the same slug for labels that only differ by case/punctuation (collision case)', () => {
		expect(slugify('B1')).toBe(slugify('b1!!'));
	});
});
