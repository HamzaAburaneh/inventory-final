// Security-rule tests for firestore.rules, run against the local emulators.
// Each run seeds a fresh random group and fresh accounts, so it never depends
// on earlier runs. The emulator loads firestore.rules from disk.
import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { collection, deleteDoc, doc, getDoc, getDocs, setDoc, updateDoc } from 'firebase/firestore';
import {
	enabled,
	skipReason,
	assertEmulator,
	adminHandles,
	createAccount,
	clientSession
} from './helpers/firestoreEmulator.js';

test.skip(!enabled, skipReason);
test.skip(({ browserName }) => browserName !== 'chromium', 'Node-only suite; runs once.');
test.describe.configure({ mode: 'serial' });

let admin;
let gid;
let otherGid;
const sessions = {};

// A well-formed invite code (16 characters, no O/0/I/1), unique per call.
const newCode = () =>
	randomUUID()
		.replaceAll('-', '')
		.slice(0, 16)
		.toUpperCase()
		.replace(/[01]/g, (digit) => (digit === '0' ? 'G' : 'H'));
const SEED_CODE = newCode();

const denied = (promise) => expect(promise).rejects.toMatchObject({ code: 'permission-denied' });
// A refused write rejects, which fails the test with the rules error.
const allowed = async (promise) => {
	await promise;
};

test.beforeAll(async () => {
	await assertEmulator();
	admin = adminHandles();
	gid = `rules-${randomUUID()}`;
	otherGid = `rules-other-${randomUUID()}`;
	const owner = await createAccount(admin.auth);
	const member = await createAccount(admin.auth);
	const outsider = await createAccount(admin.auth);
	const otherOwner = await createAccount(admin.auth);

	const db = admin.db;
	await db.doc(`groups/${gid}`).set({ name: 'G', ownerId: owner.uid, inviteCode: SEED_CODE });
	await db.doc(`groups/${gid}/members/${owner.uid}`).set({ role: 'owner' });
	await db.doc(`groups/${gid}/members/${member.uid}`).set({ role: 'member' });
	await db.doc(`inviteCodes/${SEED_CODE}`).set({ groupId: gid, createdBy: owner.uid });
	await db.doc(`groups/${gid}/items/fries`).set({ name: 'Fries', count: 10 });
	await db.doc(`groups/${gid}/transactions/t1`).set({ itemId: 'fries', user: 'owner' });
	await db.doc(`groups/${gid}/stockOperations/op1`).set({ uid: owner.uid, itemId: 'fries' });
	await db.doc(`groups/${gid}/stockHistoryReviews/r1`).set({ confirmed: true });
	await db.doc(`groups/${gid}/stockHistoryReviewAudit/a1`).set({ action: 'confirm' });
	await db.doc(`groups/${gid}/orders/2026-08-21`).set({ lines: {} });
	await db.doc(`groups/${gid}/vendorLoans/l1`).set({ vendorName: 'Compound' });
	await db.doc(`groups/${gid}/vendorLoans/l1/entries/e1`).set({ kind: 'loan' });
	await db.doc(`groups/${gid}/booths/east`).set({ label: 'East' });
	await db.doc(`userProfiles/${member.uid}`).set({ groupId: gid, role: 'member' });
	await db.doc(`groups/${otherGid}`).set({ name: 'Other', ownerId: otherOwner.uid });
	await db.doc(`groups/${otherGid}/members/${otherOwner.uid}`).set({ role: 'owner' });
	await db.doc(`groups/${otherGid}/items/secret`).set({ name: 'Secret', count: 1 });

	sessions.owner = { ...(await clientSession(owner)), account: owner };
	sessions.member = { ...(await clientSession(member)), account: member };
	sessions.outsider = { ...(await clientSession(outsider)), account: outsider };
	sessions.anon = await clientSession(null);
});

test.afterAll(async () => {
	await Promise.all(Object.values(sessions).map((session) => session.close()));
});

const SUBCOLLECTIONS = [
	['items', 'fries'],
	['transactions', 't1'],
	['stockOperations', 'op1'],
	['stockHistoryReviews', 'r1'],
	['stockHistoryReviewAudit', 'a1'],
	['orders', '2026-08-21'],
	['vendorLoans', 'l1'],
	['booths', 'east']
];

test('members can read the group, its members and every group collection', async () => {
	const { db } = sessions.member;
	await allowed(getDoc(doc(db, 'groups', gid)));
	await allowed(getDocs(collection(db, 'groups', gid, 'members')));
	for (const [name, id] of SUBCOLLECTIONS) {
		await allowed(getDoc(doc(db, 'groups', gid, name, id)));
		await allowed(getDocs(collection(db, 'groups', gid, name)));
	}
	await allowed(getDocs(collection(db, 'groups', gid, 'vendorLoans', 'l1', 'entries')));
});

test('non-members and signed-out users can read nothing in the group', async () => {
	for (const who of ['outsider', 'anon']) {
		const { db } = sessions[who];
		await denied(getDoc(doc(db, 'groups', gid)));
		await denied(getDocs(collection(db, 'groups', gid, 'members')));
		for (const [name, id] of SUBCOLLECTIONS) {
			await denied(getDoc(doc(db, 'groups', gid, name, id)));
			await denied(getDocs(collection(db, 'groups', gid, name)));
		}
		await denied(getDocs(collection(db, 'groups', gid, 'vendorLoans', 'l1', 'entries')));
	}
});

test('non-members and signed-out users can write nothing in the group', async () => {
	for (const who of ['outsider', 'anon']) {
		const { db } = sessions[who];
		await denied(setDoc(doc(db, 'groups', gid, 'items', `x-${who}`), { name: 'X', count: 1 }));
		await denied(updateDoc(doc(db, 'groups', gid, 'items', 'fries'), { count: 0 }));
		await denied(deleteDoc(doc(db, 'groups', gid, 'items', 'fries')));
		await denied(setDoc(doc(db, 'groups', gid, 'transactions', `t-${who}`), { itemId: 'fries' }));
		await denied(setDoc(doc(db, 'groups', gid, 'orders', '2026-08-22'), { lines: {} }));
		await denied(setDoc(doc(db, 'groups', gid, 'vendorLoans', `l-${who}`), { vendorName: 'V' }));
		await denied(updateDoc(doc(db, 'groups', gid), { name: 'Hijacked' }));
	}
	const { count } = (await admin.db.doc(`groups/${gid}/items/fries`).get()).data();
	expect(count).toBe(10);
});

test('a member of one group cannot reach another group', async () => {
	const { db } = sessions.member;
	await denied(getDoc(doc(db, 'groups', otherGid)));
	await denied(getDocs(collection(db, 'groups', otherGid, 'items')));
	await denied(setDoc(doc(db, 'groups', otherGid, 'items', 'planted'), { name: 'P', count: 1 }));
	await denied(updateDoc(doc(db, 'groups', otherGid, 'items', 'secret'), { count: 99 }));
	await denied(
		setDoc(doc(db, 'groups', otherGid, 'members', sessions.member.uid), { role: 'member' })
	);
});

test('members can write group inventory, ledger, orders and vendor records', async () => {
	const { db, uid } = sessions.member;
	const items = doc(db, 'groups', gid, 'items', 'curds');
	await allowed(setDoc(items, { name: 'Curds', count: 3 }));
	await allowed(updateDoc(items, { count: 4 }));
	await allowed(setDoc(doc(db, 'groups', gid, 'transactions', 'tm'), { itemId: 'curds' }));
	await allowed(setDoc(doc(db, 'groups', gid, 'orders', '2026-08-23'), { lines: {} }));
	await allowed(deleteDoc(doc(db, 'groups', gid, 'orders', '2026-08-23')));
	await allowed(setDoc(doc(db, 'groups', gid, 'vendorLoans', 'lm'), { vendorName: 'Dwight' }));
	await allowed(updateDoc(doc(db, 'groups', gid, 'vendorLoans', 'lm'), { quantity: 2 }));
	await allowed(
		setDoc(doc(db, 'groups', gid, 'vendorLoans', 'lm', 'entries', 'em'), { kind: 'loan' })
	);
	await allowed(
		setDoc(doc(db, 'groups', gid, 'stockOperations', 'op-m'), { uid, itemId: 'curds' })
	);
});

test('receipts, loan entries and loans are append-only', async () => {
	const { db, uid } = sessions.member;
	await denied(updateDoc(doc(db, 'groups', gid, 'stockOperations', 'op1'), { status: 'x' }));
	await denied(deleteDoc(doc(db, 'groups', gid, 'stockOperations', 'op1')));
	// A receipt must carry the writer's own uid.
	await denied(
		setDoc(doc(db, 'groups', gid, 'stockOperations', 'op-forged'), {
			uid: sessions.owner.uid,
			itemId: 'fries'
		})
	);
	await allowed(
		setDoc(doc(db, 'groups', gid, 'stockOperations', 'op-own'), { uid, itemId: 'fries' })
	);
	await denied(
		updateDoc(doc(db, 'groups', gid, 'vendorLoans', 'l1', 'entries', 'e1'), { kind: 'x' })
	);
	await denied(deleteDoc(doc(db, 'groups', gid, 'vendorLoans', 'l1', 'entries', 'e1')));
	await denied(deleteDoc(doc(db, 'groups', gid, 'vendorLoans', 'l1')));
	// Even the owner cannot rewrite receipts or delete loans.
	await denied(deleteDoc(doc(sessions.owner.db, 'groups', gid, 'stockOperations', 'op1')));
	await denied(deleteDoc(doc(sessions.owner.db, 'groups', gid, 'vendorLoans', 'l1')));
});

test('only the owner manages booths, reviews and the group itself', async () => {
	const member = sessions.member.db;
	const owner = sessions.owner.db;
	await denied(setDoc(doc(member, 'groups', gid, 'booths', 'west'), { label: 'West' }));
	await denied(updateDoc(doc(member, 'groups', gid, 'booths', 'east'), { label: 'X' }));
	await denied(deleteDoc(doc(member, 'groups', gid, 'booths', 'east')));
	await denied(
		setDoc(doc(member, 'groups', gid, 'stockHistoryReviews', 'rm'), { confirmed: true })
	);
	await denied(setDoc(doc(member, 'groups', gid, 'stockHistoryReviewAudit', 'am'), { a: 1 }));
	await denied(updateDoc(doc(member, 'groups', gid), { name: 'Renamed' }));
	await denied(deleteDoc(doc(member, 'groups', gid)));

	await allowed(setDoc(doc(owner, 'groups', gid, 'booths', 'west'), { label: 'West' }));
	await allowed(
		setDoc(doc(owner, 'groups', gid, 'stockHistoryReviews', 'ro'), { confirmed: false })
	);
	await allowed(setDoc(doc(owner, 'groups', gid, 'stockHistoryReviewAudit', 'ao'), { a: 1 }));
	await denied(updateDoc(doc(owner, 'groups', gid, 'stockHistoryReviewAudit', 'ao'), { a: 2 }));
	await allowed(updateDoc(doc(owner, 'groups', gid), { name: 'Renamed by owner' }));
});

test('members cannot escalate their role or rewrite memberships', async () => {
	const { db, uid } = sessions.member;
	await denied(updateDoc(doc(db, 'groups', gid, 'members', uid), { role: 'owner' }));
	await denied(setDoc(doc(db, 'groups', gid, 'members', uid), { role: 'owner' }));
	await denied(
		updateDoc(doc(db, 'groups', gid, 'members', sessions.owner.uid), { role: 'member' })
	);
	await denied(deleteDoc(doc(db, 'groups', gid, 'members', sessions.owner.uid)));
	// Claiming an owner row needs group.ownerId to be you.
	const outsider = sessions.outsider;
	await denied(setDoc(doc(outsider.db, 'groups', gid, 'members', outsider.uid), { role: 'owner' }));
	// A member row for someone else is never allowed, even with a valid code.
	await denied(
		setDoc(doc(outsider.db, 'groups', gid, 'members', sessions.owner.uid), {
			role: 'member',
			inviteCode: SEED_CODE
		})
	);
	const row = (await admin.db.doc(`groups/${gid}/members/${uid}`).get()).data();
	expect(row.role).toBe('member');
});

test('the owner can change roles and remove members', async () => {
	const owner = sessions.owner.db;
	const extra = await createAccount(admin.auth);
	await admin.db.doc(`groups/${gid}/members/${extra.uid}`).set({ role: 'member' });
	await allowed(updateDoc(doc(owner, 'groups', gid, 'members', extra.uid), { role: 'member' }));
	await allowed(deleteDoc(doc(owner, 'groups', gid, 'members', extra.uid)));
	expect((await admin.db.doc(`groups/${gid}/members/${extra.uid}`).get()).exists).toBe(false);
});

test('anyone signed in can create their own group, but not as someone else', async () => {
	const { db, uid } = sessions.outsider;
	await allowed(setDoc(doc(db, 'groups', `own-${randomUUID()}`), { name: 'Mine', ownerId: uid }));
	await denied(
		setDoc(doc(db, 'groups', `fake-${randomUUID()}`), { name: 'X', ownerId: sessions.owner.uid })
	);
	// Creating over an existing group is an update, which only its owner may do.
	await denied(setDoc(doc(db, 'groups', gid), { name: 'Taken', ownerId: uid }));
	await denied(setDoc(doc(sessions.anon.db, 'groups', `anon-${randomUUID()}`), { ownerId: null }));
});

test('profiles are private to their owner', async () => {
	const member = sessions.member;
	await allowed(getDoc(doc(member.db, 'userProfiles', member.uid)));
	await allowed(
		setDoc(doc(member.db, 'userProfiles', member.uid), { phoneNumber: '1' }, { merge: true })
	);
	await denied(getDoc(doc(member.db, 'userProfiles', sessions.owner.uid)));
	await denied(setDoc(doc(member.db, 'userProfiles', sessions.owner.uid), { groupId: 'x' }));
	await denied(getDoc(doc(sessions.anon.db, 'userProfiles', member.uid)));
});

test('paths outside the schema are denied', async () => {
	const { db } = sessions.owner;
	await denied(getDoc(doc(db, 'adminSettings', 'config')));
	await denied(setDoc(doc(db, 'adminSettings', 'config'), { open: true }));
	await denied(setDoc(doc(db, 'groups', gid, 'unknownCollection', 'x'), { a: 1 }));
	await denied(getDocs(collection(db, 'userProfiles')));
});

test.describe('invite codes', () => {
	let group;
	let code;

	test.beforeAll(async () => {
		// Same order as createGroup() in src/lib/groups.js.
		const { db, uid } = sessions.owner;
		group = `invite-${randomUUID()}`;
		code = newCode();
		await setDoc(doc(db, 'groups', group), { name: 'Invite', ownerId: uid });
		await setDoc(doc(db, 'groups', group, 'members', uid), { role: 'owner' });
		await setDoc(doc(db, 'inviteCodes', code), { groupId: group, createdBy: uid });
		await updateDoc(doc(db, 'groups', group), { inviteCode: code });
	});

	test('a signed-in user can resolve a code by exact id', async () => {
		const snap = await getDoc(doc(sessions.outsider.db, 'inviteCodes', code));
		expect(snap.data().groupId).toBe(group);
		await denied(getDoc(doc(sessions.anon.db, 'inviteCodes', code)));
	});

	test('listing invite codes is denied', async () => {
		await denied(getDocs(collection(sessions.outsider.db, 'inviteCodes')));
		await denied(getDocs(collection(sessions.owner.db, 'inviteCodes')));
	});

	test("creating a code for someone else's group is denied", async () => {
		const { db, uid } = sessions.outsider;
		await denied(
			setDoc(doc(db, 'inviteCodes', newCode()), {
				groupId: group,
				createdBy: uid
			})
		);
		await denied(
			setDoc(doc(db, 'inviteCodes', newCode()), {
				groupId: group,
				createdBy: sessions.owner.uid
			})
		);
		// A code for a group that does not exist yet is refused too.
		await denied(
			setDoc(doc(db, 'inviteCodes', newCode()), {
				groupId: `ghost-${randomUUID()}`,
				createdBy: uid
			})
		);
	});

	test('short codes from earlier versions cannot be created or used to join', async () => {
		const { db, uid } = sessions.owner;
		await denied(setDoc(doc(db, 'inviteCodes', 'K7P2QX'), { groupId: group, createdBy: uid }));

		// A group still naming a short code admits nobody with it.
		const stale = `stale-${randomUUID()}`;
		const short = randomUUID().slice(0, 6).toUpperCase();
		await admin.db.doc(`groups/${stale}`).set({ name: 'Old', ownerId: uid, inviteCode: short });
		await admin.db.doc(`inviteCodes/${short}`).set({ groupId: stale, createdBy: uid });
		const outsider = sessions.outsider;
		await denied(
			setDoc(doc(outsider.db, 'groups', stale, 'members', outsider.uid), {
				role: 'member',
				inviteCode: short
			})
		);
	});

	test('codes cannot be edited or deleted, even by the owner', async () => {
		await denied(updateDoc(doc(sessions.owner.db, 'inviteCodes', code), { groupId: 'x' }));
		await denied(deleteDoc(doc(sessions.outsider.db, 'inviteCodes', code)));
		await denied(deleteDoc(doc(sessions.owner.db, 'inviteCodes', code)));
	});

	test('joining needs a real code for that group, as yourself, as a member', async () => {
		const { db, uid } = sessions.outsider;
		await denied(
			setDoc(doc(db, 'groups', group, 'members', uid), { role: 'member', inviteCode: 'NOPE99' })
		);
		await denied(
			setDoc(doc(db, 'groups', group, 'members', uid), { role: 'member', inviteCode: SEED_CODE })
		);
		await denied(
			setDoc(doc(db, 'groups', group, 'members', uid), { role: 'owner', inviteCode: code })
		);
		await allowed(
			setDoc(doc(db, 'groups', group, 'members', uid), { role: 'member', inviteCode: code })
		);
		await allowed(getDocs(collection(db, 'groups', group, 'items')));
	});

	test('replacing the group code stops the old one admitting anyone', async () => {
		await allowed(updateDoc(doc(sessions.owner.db, 'groups', group), { inviteCode: 'REPLACED' }));
		const late = await clientSession(await createAccount(admin.auth));
		await denied(
			setDoc(doc(late.db, 'groups', group, 'members', late.uid), {
				role: 'member',
				inviteCode: code
			})
		);
		await late.close();
	});
});

test('booth colors must be plain hex colors', async () => {
	const owner = sessions.owner.db;
	await allowed(setDoc(doc(owner, 'groups', gid, 'booths', 'hex'), { color: '#10B981' }));
	await denied(
		setDoc(doc(owner, 'groups', gid, 'booths', 'css'), { color: '#fff; position:fixed' })
	);
});
