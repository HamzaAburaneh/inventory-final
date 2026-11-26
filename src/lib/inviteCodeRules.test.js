// Firestore security-rule tests for the invite-code flow. They run against the
// local Auth + Firestore emulators (firebase.stock-tests.json), so they are
// skipped unless STOCK_EMULATOR_TESTS=1. Run with:
//
//   firebase emulators:exec --only auth,firestore --config firebase.stock-tests.json \
//     --project demo-stocksense "npx vitest run src/lib/inviteCodeRules.test.js"
//
// (set STOCK_EMULATOR_TESTS=1 in the environment first)
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { initializeApp, deleteApp } from 'firebase/app';
import { getAuth, connectAuthEmulator, createUserWithEmailAndPassword } from 'firebase/auth';
import {
	getFirestore,
	connectFirestoreEmulator,
	collection,
	doc,
	getDoc,
	getDocs,
	setDoc,
	updateDoc
} from 'firebase/firestore';

const enabled = process.env.STOCK_EMULATOR_TESTS === '1';
const apps = [];

/** Sign up a fresh user against the emulators and return their Firestore handle. */
async function newUser() {
	const app = initializeApp({ projectId: 'demo-stocksense', apiKey: 'fake' }, randomUUID());
	apps.push(app);
	const auth = getAuth(app);
	connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
	const db = getFirestore(app);
	connectFirestoreEmulator(db, '127.0.0.1', 8088);
	const cred = await createUserWithEmailAndPassword(
		auth,
		`${randomUUID()}@rules.test`,
		'pw-123456'
	);
	return { db, uid: cred.user.uid };
}

/** Same order as createGroup() in groups.js. */
async function createGroupAs({ db, uid }) {
	const groupRef = doc(collection(db, 'groups'));
	await setDoc(groupRef, { name: 'g', ownerId: uid });
	await setDoc(doc(db, 'groups', groupRef.id, 'members', uid), { role: 'owner' });
	const code = `CODE${randomUUID().slice(0, 8).toUpperCase()}`;
	await setDoc(doc(db, 'inviteCodes', code), { groupId: groupRef.id, createdBy: uid });
	await updateDoc(groupRef, { inviteCode: code });
	return { groupId: groupRef.id, code };
}

(enabled ? describe : describe.skip)('inviteCodes rules', () => {
	let owner;
	let attacker;
	let group;

	beforeAll(async () => {
		owner = await newUser();
		attacker = await newUser();
		group = await createGroupAs(owner);
	});

	afterAll(async () => {
		await Promise.all(apps.map((app) => deleteApp(app)));
	});

	it('lets an owner create a group and reserve its code', () => {
		expect(group.code).toBeTruthy();
	});

	it('lets a signed-in user resolve a code by exact id', async () => {
		const snap = await getDoc(doc(attacker.db, 'inviteCodes', group.code));
		expect(snap.data().groupId).toBe(group.groupId);
	});

	it('denies listing invite codes', async () => {
		await expect(getDocs(collection(attacker.db, 'inviteCodes'))).rejects.toMatchObject({
			code: 'permission-denied'
		});
	});

	it("denies creating a code for someone else's group", async () => {
		await expect(
			setDoc(doc(attacker.db, 'inviteCodes', 'FORGED01'), {
				groupId: group.groupId,
				createdBy: attacker.uid
			})
		).rejects.toMatchObject({ code: 'permission-denied' });
	});

	it('denies joining without a valid code for that group', async () => {
		await expect(
			setDoc(doc(attacker.db, 'groups', group.groupId, 'members', attacker.uid), {
				role: 'member',
				inviteCode: 'FORGED01'
			})
		).rejects.toMatchObject({ code: 'permission-denied' });
	});

	it('still lets an invitee join with the real code', async () => {
		const invitee = await newUser();
		await setDoc(doc(invitee.db, 'groups', group.groupId, 'members', invitee.uid), {
			role: 'member',
			inviteCode: group.code
		});
		const items = await getDocs(collection(invitee.db, 'groups', group.groupId, 'items'));
		expect(items.empty).toBe(true);
	});
});
