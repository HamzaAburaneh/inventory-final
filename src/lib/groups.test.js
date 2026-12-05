import { describe, it, expect, vi, beforeEach } from 'vitest';

// In-memory Firestore that records every write in order, so each test can
// assert exactly which documents changed and what a failure left behind.
const mocks = vi.hoisted(() => ({
	docs: new Map(),
	writes: [],
	failOn: null,
	counter: 0
}));

vi.mock('../firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => {
	const ref = (segments) => ({ path: segments.join('/'), id: segments.at(-1) });
	const maybeFail = (kind, path) => {
		if (mocks.failOn && mocks.failOn(kind, path))
			throw Object.assign(new Error(`refused ${kind} ${path}`), { code: 'permission-denied' });
	};
	const write = async (kind, target, data, options) => {
		maybeFail(kind, target.path);
		mocks.writes.push([kind, target.path, data]);
		if (kind === 'delete') mocks.docs.delete(target.path);
		else if (kind === 'update' || options?.merge)
			mocks.docs.set(target.path, { ...mocks.docs.get(target.path), ...data });
		else mocks.docs.set(target.path, data);
	};
	return {
		collection: (_db, ...segments) => ({ path: segments.join('/') }),
		doc: (base, ...segments) =>
			segments.length
				? ref(base.path ? [base.path, ...segments] : segments)
				: ref([base.path, `auto-${++mocks.counter}`]),
		getDoc: vi.fn(async ({ path, id }) => {
			maybeFail('get', path);
			return {
				id,
				exists: () => mocks.docs.has(path),
				data: () => mocks.docs.get(path)
			};
		}),
		getDocs: vi.fn(async ({ path }) => {
			maybeFail('list', path);
			const docs = [...mocks.docs.entries()]
				.filter(([key]) => key.startsWith(`${path}/`) && !key.slice(path.length + 1).includes('/'))
				.map(([key, data]) => ({ id: key.split('/').at(-1), data: () => data }));
			return { docs };
		}),
		setDoc: (target, data, options) => write('set', target, data, options),
		updateDoc: (target, data) => write('update', target, data),
		deleteDoc: (target) => write('delete', target),
		writeBatch: () => {
			const staged = [];
			return {
				set: (target, data, options) => staged.push(['set', target, data, options]),
				update: (target, data) => staged.push(['update', target, data]),
				delete: (target) => staged.push(['delete', target]),
				commit: async () => {
					for (const [kind, target] of staged) maybeFail(kind, target.path);
					for (const [kind, target, data, options] of staged)
						await write(kind, target, data, options);
				}
			};
		},
		serverTimestamp: () => 'SERVER_TIME'
	};
});

import {
	createGroup,
	joinGroupByCode,
	getGroup,
	isGroupMember,
	listMembers,
	removeMember,
	leaveGroup,
	regenerateInviteCode
} from './groups';

const owner = { uid: 'owner-1', displayName: 'Olive', email: 'olive@example.test' };
const joiner = { uid: 'user-2', displayName: '', email: 'sam@example.test' };
const order = () =>
	mocks.writes.map(([kind, path]) => `${kind} ${path.replace(/[A-Z2-9]{16}$/, 'CODE')}`);

beforeEach(() => {
	mocks.docs.clear();
	mocks.writes.length = 0;
	mocks.failOn = null;
	mocks.counter = 0;
});

describe('createGroup', () => {
	it('creates the group, owner row, invite code, then points the profile at it', async () => {
		const { groupId, inviteCode } = await createGroup(owner, '  CNE Ops  ');
		expect(groupId).toBe('auto-1');
		expect(inviteCode).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{16}$/);
		expect(order()).toEqual([
			'set groups/auto-1',
			'set groups/auto-1/members/owner-1',
			'set inviteCodes/CODE',
			'update groups/auto-1',
			'set userProfiles/owner-1'
		]);
		expect(mocks.docs.get('groups/auto-1')).toEqual({
			name: 'CNE Ops',
			ownerId: 'owner-1',
			createdAt: 'SERVER_TIME',
			inviteCode
		});
		expect(mocks.docs.get('groups/auto-1/members/owner-1')).toEqual({
			role: 'owner',
			displayName: 'Olive',
			email: 'olive@example.test',
			joinedAt: 'SERVER_TIME'
		});
		expect(mocks.docs.get(`inviteCodes/${inviteCode}`)).toEqual({
			groupId: 'auto-1',
			createdBy: 'owner-1',
			createdAt: 'SERVER_TIME'
		});
		expect(mocks.docs.get('userProfiles/owner-1')).toMatchObject({
			groupId: 'auto-1',
			role: 'owner'
		});
	});

	it('creates the group doc before the invite code (rules check the group owner)', async () => {
		await createGroup(owner, 'G');
		const groupAt = order().indexOf('set groups/auto-1');
		const codeAt = order().indexOf('set inviteCodes/CODE');
		expect(groupAt).toBeLessThan(codeAt);
	});

	it('merges into the profile rather than replacing it', async () => {
		mocks.docs.set('userProfiles/owner-1', { phoneNumber: '555' });
		await createGroup(owner, 'G');
		expect(mocks.docs.get('userProfiles/owner-1')).toMatchObject({ phoneNumber: '555' });
	});

	it('retries until it finds an unused code', async () => {
		const real = crypto.getRandomValues.bind(crypto);
		const spy = vi.spyOn(crypto, 'getRandomValues');
		spy.mockImplementationOnce((bytes) => bytes.fill(0)); // all A, taken
		spy.mockImplementation(real);
		mocks.docs.set('inviteCodes/AAAAAAAAAAAAAAAA', { groupId: 'someone-else' });
		const { inviteCode } = await createGroup(owner, 'G');
		expect(inviteCode).not.toBe('AAAAAAAAAAAAAAAA');
		expect(mocks.docs.get('inviteCodes/AAAAAAAAAAAAAAAA')).toEqual({ groupId: 'someone-else' });
		spy.mockRestore();
	});

	it('gives up after eight taken codes', async () => {
		const spy = vi.spyOn(crypto, 'getRandomValues').mockImplementation((b) => b.fill(0));
		mocks.docs.set('inviteCodes/AAAAAAAAAAAAAAAA', { groupId: 'x' });
		await expect(createGroup(owner, 'G')).rejects.toThrow('unique invite code');
		spy.mockRestore();
	});

	it.each(['', '   ', undefined])('rejects the empty name %j before writing', async (name) => {
		await expect(createGroup(owner, name)).rejects.toThrow('Group name is required');
		expect(mocks.writes).toEqual([]);
	});

	it('requires a signed-in user', async () => {
		await expect(createGroup(null, 'G')).rejects.toThrow('signed in');
		expect(mocks.writes).toEqual([]);
	});

	it('surfaces a refused write and stops before later steps', async () => {
		mocks.failOn = (kind, path) => kind === 'set' && path.startsWith('inviteCodes/');
		await expect(createGroup(owner, 'G')).rejects.toMatchObject({ code: 'permission-denied' });
		expect(order()).not.toContain('set userProfiles/owner-1');
	});
});

describe('joinGroupByCode', () => {
	beforeEach(() => {
		mocks.docs.set('inviteCodes/ABC234', { groupId: 'g-1', createdBy: 'owner-1' });
	});

	it('normalizes the code, adds a member row and points the profile at the group', async () => {
		expect(await joinGroupByCode(joiner, '  abc234 ')).toEqual({ groupId: 'g-1' });
		expect(order()).toEqual(['set groups/g-1/members/user-2', 'set userProfiles/user-2']);
		expect(mocks.docs.get('groups/g-1/members/user-2')).toEqual({
			role: 'member',
			inviteCode: 'ABC234',
			displayName: 'sam@example.test',
			email: 'sam@example.test',
			joinedAt: 'SERVER_TIME'
		});
		expect(mocks.docs.get('userProfiles/user-2')).toMatchObject({ groupId: 'g-1', role: 'member' });
	});

	it('never writes a role other than member', async () => {
		await joinGroupByCode({ ...joiner, role: 'owner' }, 'ABC234');
		expect(mocks.docs.get('groups/g-1/members/user-2').role).toBe('member');
	});

	it('rejects an unknown code without writing', async () => {
		await expect(joinGroupByCode(joiner, 'ZZZZZZ')).rejects.toThrow('not valid');
		expect(mocks.writes).toEqual([]);
	});

	it.each(['', '   ', undefined])('rejects the empty code %j before reading', async (code) => {
		await expect(joinGroupByCode(joiner, code)).rejects.toThrow('required');
		expect(mocks.writes).toEqual([]);
	});

	it('requires a signed-in user', async () => {
		await expect(joinGroupByCode(null, 'ABC234')).rejects.toThrow('signed in');
	});

	it('does not update the profile when the member row is refused', async () => {
		mocks.failOn = (kind, path) => kind === 'set' && path.includes('/members/');
		await expect(joinGroupByCode(joiner, 'ABC234')).rejects.toThrow('not valid');
		expect(mocks.docs.has('userProfiles/user-2')).toBe(false);
	});
});

describe('group reads', () => {
	beforeEach(() => {
		mocks.docs.set('groups/g-1', { name: 'G', ownerId: 'owner-1' });
		mocks.docs.set('groups/g-1/members/owner-1', { role: 'owner' });
		mocks.docs.set('groups/g-1/members/user-2', { role: 'member' });
		mocks.docs.set('groups/g-2/members/stranger', { role: 'owner' });
	});

	it('getGroup returns the group with its id, or null', async () => {
		expect(await getGroup('g-1')).toEqual({ id: 'g-1', name: 'G', ownerId: 'owner-1' });
		expect(await getGroup('missing')).toBeNull();
		expect(await getGroup('')).toBeNull();
		expect(await getGroup(null)).toBeNull();
	});

	it('isGroupMember checks for the member row', async () => {
		expect(await isGroupMember('g-1', 'user-2')).toBe(true);
		expect(await isGroupMember('g-1', 'stranger')).toBe(false);
		expect(await isGroupMember('', 'user-2')).toBe(false);
		expect(await isGroupMember('g-1', '')).toBe(false);
	});

	it('listMembers lists only that group, keyed by uid', async () => {
		expect(await listMembers('g-1')).toEqual([
			{ uid: 'owner-1', role: 'owner' },
			{ uid: 'user-2', role: 'member' }
		]);
	});

	it('surfaces permission-denied reads', async () => {
		mocks.failOn = (kind) => kind === 'get' || kind === 'list';
		await expect(getGroup('g-1')).rejects.toMatchObject({ code: 'permission-denied' });
		await expect(isGroupMember('g-1', 'user-2')).rejects.toMatchObject({
			code: 'permission-denied'
		});
		await expect(listMembers('g-1')).rejects.toMatchObject({ code: 'permission-denied' });
	});
});

describe('membership changes', () => {
	beforeEach(() => {
		mocks.docs.set('groups/g-1/members/user-2', { role: 'member' });
		mocks.docs.set('userProfiles/user-2', { groupId: 'g-1', role: 'member', phoneNumber: '1' });
	});

	it('removeMember deletes the member row and replaces the invite code together', async () => {
		mocks.docs.set('groups/g-1', { ownerId: 'owner-1', inviteCode: 'OLD101' });
		const code = await removeMember(owner, 'g-1', 'user-2');
		expect(order()).toEqual([
			'set inviteCodes/CODE',
			'delete groups/g-1/members/user-2',
			'update groups/g-1'
		]);
		expect(mocks.docs.get('groups/g-1').inviteCode).toBe(code);
	});

	it('removeMember keeps the member and the code when the batch is refused', async () => {
		mocks.docs.set('groups/g-1', { ownerId: 'owner-1', inviteCode: 'OLD101' });
		mocks.failOn = (kind) => kind === 'delete';
		await expect(removeMember(owner, 'g-1', 'user-2')).rejects.toMatchObject({
			code: 'permission-denied'
		});
		expect(mocks.docs.has('groups/g-1/members/user-2')).toBe(true);
		expect(mocks.docs.get('groups/g-1').inviteCode).toBe('OLD101');
	});

	it('leaveGroup removes the membership and clears the profile pointer together', async () => {
		await leaveGroup(joiner, 'g-1');
		expect(mocks.docs.has('groups/g-1/members/user-2')).toBe(false);
		expect(mocks.docs.get('userProfiles/user-2')).toEqual({
			groupId: null,
			role: null,
			phoneNumber: '1',
			updatedAt: 'SERVER_TIME'
		});
	});

	it('leaveGroup applies nothing when the batch is refused', async () => {
		mocks.failOn = (kind, path) => kind === 'set' && path.startsWith('userProfiles/');
		await expect(leaveGroup(joiner, 'g-1')).rejects.toMatchObject({ code: 'permission-denied' });
		expect(mocks.docs.has('groups/g-1/members/user-2')).toBe(true);
		expect(mocks.docs.get('userProfiles/user-2').groupId).toBe('g-1');
	});
});

describe('regenerateInviteCode', () => {
	beforeEach(() => {
		mocks.docs.set('groups/g-1', { ownerId: 'owner-1', inviteCode: 'OLD101' });
		mocks.docs.set('inviteCodes/OLD101', { groupId: 'g-1' });
	});

	it('reserves a new code and points the group at it, keeping the old doc', async () => {
		const code = await regenerateInviteCode(owner, 'g-1');
		expect(order()).toEqual(['set inviteCodes/CODE', 'update groups/g-1']);
		expect(mocks.docs.get('groups/g-1').inviteCode).toBe(code);
		expect(mocks.docs.get(`inviteCodes/${code}`)).toMatchObject({
			groupId: 'g-1',
			createdBy: 'owner-1'
		});
		// The retired id stays taken, so no other group can claim it.
		expect(mocks.docs.has('inviteCodes/OLD101')).toBe(true);
	});

	it('does not point the group at a code that failed to save', async () => {
		mocks.failOn = (kind, path) => kind === 'set' && path.startsWith('inviteCodes/');
		await expect(regenerateInviteCode(owner, 'g-1')).rejects.toMatchObject({
			code: 'permission-denied'
		});
		expect(mocks.docs.get('groups/g-1').inviteCode).toBe('OLD101');
	});
});
