// Real Firestore semantics for the app's database code: the actual modules in
// src/lib run in Node against the local emulators (src/firebase.js swapped for
// tests/fixtures/db-node/firebase.js). Covers what mocks cannot prove:
// transactions under contention, batch atomicity, query ordering and filters,
// rules applied to real app writes, and an end-to-end stock flow.
import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import {
	enabled,
	skipReason,
	assertEmulator,
	adminHandles,
	createAccount,
	loadAppModules,
	PASSWORD
} from './helpers/firestoreEmulator.js';

test.skip(!enabled, skipReason);
test.skip(({ browserName }) => browserName !== 'chromium', 'Node-only suite; runs once.');
test.describe.configure({ mode: 'serial' });

let admin;
let app;
let owner;
let gid;
let lib;

/** Wall-clock time inside the given CNE season (local time, like seasonRange). */
const inSeason = (year, day, hour = 12, minute = 0) => new Date(year, 7, day, hour, minute);

test.beforeAll(async () => {
	await assertEmulator();
	admin = adminHandles();
	app = await loadAppModules([
		'lib/activeGroup.js',
		'lib/groups.js',
		'lib/items.js',
		'lib/stockActionTransport.js',
		'lib/transactions.js',
		'lib/transactionAnalysis.js',
		'lib/vendorLoans.js',
		'lib/orders.js',
		'lib/booths.js',
		'lib/stockReviews.js'
	]);
	lib = (name) => app.modules[`lib/${name}.js`];
	owner = await createAccount(admin.auth);
	await app.firebase.signIn(owner.email, PASSWORD);
	// createGroup runs through the real rules: group, owner row, code, profile.
	const user = app.firebase.auth.currentUser;
	({ groupId: gid } = await lib('groups').createGroup(user, `Flows ${randomUUID()}`));
	lib('activeGroup').setActiveGroupId(gid);
});

test.afterAll(async () => {
	await app?.close();
});

const itemRef = (id) => admin.db.doc(`groups/${gid}/items/${id}`);
const ledgerFor = async (itemId) =>
	(await admin.db.collection(`groups/${gid}/transactions`).where('itemId', '==', itemId).get())
		.docs;

/** A durable action shaped like the ones stockActionQueue builds. */
function stockAction(itemId, details, createdAt = Date.now()) {
	return {
		id: randomUUID(),
		uid: app.firebase.auth.currentUser.uid,
		groupId: gid,
		itemId,
		user: owner.email,
		createdAt,
		predecessorId: null,
		...details
	};
}

async function seedItem(id, stockByStorage, storageType = 'Freezer') {
	const count = Object.values(stockByStorage).reduce((a, b) => a + b, 0);
	await itemRef(id).set({
		name: id,
		storageType,
		count,
		stockByStorage: { Freezer: 0, Refrigerator: 0, 'Dry Storage': 0, ...stockByStorage },
		stockRevision: 'seed'
	});
}

test('createGroup wrote every document through the deployed rules', async () => {
	const group = (await admin.db.doc(`groups/${gid}`).get()).data();
	const uid = app.firebase.auth.currentUser.uid;
	expect(group.ownerId).toBe(uid);
	expect((await admin.db.doc(`inviteCodes/${group.inviteCode}`).get()).data()).toMatchObject({
		groupId: gid,
		createdBy: uid
	});
	expect((await admin.db.doc(`groups/${gid}/members/${uid}`).get()).data().role).toBe('owner');
	expect((await admin.db.doc(`userProfiles/${uid}`).get()).data()).toMatchObject({
		groupId: gid,
		role: 'owner'
	});
});

test('end to end: add item, adjust, transfer, and history reflects each step', async () => {
	const { applyStockAction } = lib('stockActionTransport');
	const year = new Date().getFullYear() - 1;
	const id = `e2e-${randomUUID()}`;
	await applyStockAction(
		stockAction(
			id,
			{
				kind: 'create',
				item: {
					name: 'E2E Fries',
					storageType: 'Freezer',
					count: 10,
					stockByStorage: { Freezer: 10, Refrigerator: 0, 'Dry Storage': 0 },
					barcode: '',
					lowCount: 2,
					cost: 30,
					booths: []
				}
			},
			inSeason(year, 20, 9).getTime()
		)
	);
	await applyStockAction(
		stockAction(
			id,
			{ kind: 'adjust', delta: 5, location: 'Freezer' },
			inSeason(year, 20, 10).getTime()
		)
	);
	await applyStockAction(
		stockAction(
			id,
			{ kind: 'transfer', fromLocation: 'Freezer', toLocation: 'Refrigerator', quantity: 6 },
			inSeason(year, 20, 11).getTime()
		)
	);

	const item = (await itemRef(id).get()).data();
	expect(item).toMatchObject({
		name: 'E2E Fries',
		count: 15,
		stockByStorage: { Freezer: 9, Refrigerator: 6, 'Dry Storage': 0 }
	});
	expect((await lib('items').getItems()).find((row) => row.id === id)).toMatchObject({ count: 15 });

	// The season feed shows all three, newest first.
	const rows = await new Promise((resolve, reject) => {
		const feed = lib('transactions').createSeasonHistoryFeed((data) => {
			const mine = data.filter((row) => row.itemId === id);
			if (mine.length === 3) {
				feed.stop();
				resolve(mine);
			}
		}, reject);
		feed.show({ year });
	});
	expect(rows.map((row) => [row.event, row.type, row.previousCount, row.newCount])).toEqual([
		['stockTransfer', 'transfer', 15, 15],
		['countChange', 'add', 10, 15],
		['itemCreated', 'add', 0, 10]
	]);
	expect(rows[0]).toMatchObject({
		fromLocation: 'Freezer',
		toLocation: 'Refrigerator',
		quantity: 6
	});
	expect(rows.every((row) => row.syncedAt instanceof Date)).toBe(true);

	// Analytics counts the creation and the addition, never the internal transfer.
	const analysed = await lib('transactionAnalysis').fetchTransactionsInRange(
		inSeason(year, 20, 0),
		inSeason(year, 20, 23)
	);
	expect(analysed.filter((row) => row.itemId === id).map((row) => row.event)).toEqual([
		'itemCreated',
		'countChange'
	]);
});

test('concurrent removals on one item all land exactly once, with no lost updates', async () => {
	const { applyStockAction } = lib('stockActionTransport');
	const id = `race-${randomUUID()}`;
	await seedItem(id, { Freezer: 10 });
	const actions = Array.from({ length: 10 }, () =>
		stockAction(id, { kind: 'adjust', delta: -1, location: 'Freezer' })
	);
	const outcomes = await Promise.all(actions.map((action) => applyStockAction(action)));
	expect(outcomes.every((outcome) => outcome.status === 'applied')).toBe(true);
	expect((await itemRef(id).get()).data()).toMatchObject({
		count: 0,
		stockByStorage: { Freezer: 0, Refrigerator: 0, 'Dry Storage': 0 }
	});
	const ledger = await ledgerFor(id);
	expect(ledger).toHaveLength(10);
	// Each ledger row's before/after chains into a consistent sequence 10 → 0.
	const pairs = ledger.map((row) => [row.data().previousCount, row.data().newCount]);
	expect(pairs.map(([before]) => before).sort((a, b) => a - b)).toEqual([
		1, 2, 3, 4, 5, 6, 7, 8, 9, 10
	]);
	expect(pairs.every(([before, after]) => before - after === 1)).toBe(true);
	const receipts = await admin.db.collection(`groups/${gid}/stockOperations`).get();
	expect(actions.every((action) => receipts.docs.some((row) => row.id === action.id))).toBe(true);

	// One more removal is refused outright: no clamp, no ledger row, no receipt.
	const extra = stockAction(id, { kind: 'adjust', delta: -1, location: 'Freezer' });
	await expect(applyStockAction(extra)).rejects.toThrow('Not enough stock');
	expect(await ledgerFor(id)).toHaveLength(10);
	expect((await admin.db.doc(`groups/${gid}/stockOperations/${extra.id}`).get()).exists).toBe(
		false
	);
});

test('the same operation replayed concurrently applies once', async () => {
	const { applyStockAction } = lib('stockActionTransport');
	const id = `dup-${randomUUID()}`;
	await seedItem(id, { Freezer: 5 });
	const action = stockAction(id, { kind: 'adjust', delta: 3, location: 'Freezer' });
	const results = await Promise.all([1, 2, 3].map(() => applyStockAction(action)));
	expect(new Set(results.map((r) => r.operationId))).toEqual(new Set([action.id]));
	expect((await itemRef(id).get()).data().count).toBe(8);
	expect(await ledgerFor(id)).toHaveLength(1);
});

test('a failed stock transaction leaves item, ledger and receipt untouched', async () => {
	const { applyStockAction } = lib('stockActionTransport');
	const id = `atomic-${randomUUID()}`;
	await seedItem(id, { Freezer: 2, Refrigerator: 1 });
	const before = (await itemRef(id).get()).data();
	await expect(
		applyStockAction(
			stockAction(id, {
				kind: 'transfer',
				fromLocation: 'Refrigerator',
				toLocation: 'Freezer',
				quantity: 2
			})
		)
	).rejects.toThrow('Not enough stock');
	expect((await itemRef(id).get()).data()).toEqual(before);
	expect(await ledgerFor(id)).toHaveLength(0);
});

test('concurrent vendor actions: same operation once, different operations both apply', async () => {
	const { recordVendorAction } = lib('vendorLoans');
	const id = `vend-${randomUUID()}`;
	await seedItem(id, { Freezer: 10 });
	const lend = {
		kind: 'loan',
		direction: 'lent',
		vendorName: 'Compound',
		itemId: id,
		productName: 'Fries',
		quantity: 2,
		unitPriceCents: 1000,
		location: 'Freezer'
	};
	const loanId = `loan-${randomUUID()}`;
	const [a, b] = await Promise.all([
		recordVendorAction({ ...lend, loanId }, 'op-same'),
		recordVendorAction({ ...lend, loanId }, 'op-same')
	]);
	expect([a.status, b.status].sort()).toEqual(['applied', 'duplicate']);
	expect((await itemRef(id).get()).data().count).toBe(8);

	await Promise.all([
		recordVendorAction({ ...lend, loanId: `loan-${randomUUID()}` }),
		recordVendorAction({ ...lend, loanId: `loan-${randomUUID()}` })
	]);
	expect((await itemRef(id).get()).data().count).toBe(4);
	expect((await ledgerFor(id)).map((row) => row.data().event)).toEqual([
		'vendorMovement',
		'vendorMovement',
		'vendorMovement'
	]);

	const entries = await lib('vendorLoans').getVendorLoanEntries(loanId);
	expect(entries.map((entry) => entry.id)).toEqual(['op-same']);
	expect(entries[0].timestamp).toBeInstanceOf(Date);
});

test('an oversized vendor loan writes nothing at all', async () => {
	const { recordVendorAction } = lib('vendorLoans');
	const id = `vend-big-${randomUUID()}`;
	const loanId = `loan-${randomUUID()}`;
	await seedItem(id, { Freezer: 1 });
	await expect(
		recordVendorAction(
			{
				kind: 'loan',
				loanId,
				direction: 'lent',
				vendorName: 'Compound',
				itemId: id,
				productName: 'Fries',
				quantity: 5,
				unitPriceCents: 1000,
				location: 'Freezer'
			},
			'op-big'
		)
	).rejects.toThrow();
	expect((await admin.db.doc(`groups/${gid}/vendorLoans/${loanId}`).get()).exists).toBe(false);
	expect((await itemRef(id).get()).data().count).toBe(1);
	expect(await ledgerFor(id)).toHaveLength(0);
});

test('loan entries come back oldest first', async () => {
	const loanId = `loan-order-${randomUUID()}`;
	const base = admin.db.doc(`groups/${gid}/vendorLoans/${loanId}`);
	await base.set({ vendorName: 'Dwight' });
	for (const [id, minute] of [
		['c', 30],
		['a', 10],
		['b', 20]
	])
		await base
			.collection('entries')
			.doc(id)
			.set({ timestamp: admin.Timestamp.fromDate(new Date(2026, 7, 20, 12, minute)) });
	expect((await lib('vendorLoans').getVendorLoanEntries(loanId)).map((e) => e.id)).toEqual([
		'a',
		'b',
		'c'
	]);
});

test.describe('ledger queries', () => {
	const year = 2019;
	let seeded;

	test.beforeAll(async () => {
		const tx = (id, at, fields) => [
			id,
			{
				itemId: `q-${id}`,
				itemName: id,
				user: 'seed',
				timestamp: admin.Timestamp.fromDate(at),
				...fields
			}
		];
		const { start, end } = { start: new Date(year, 7, 15), end: new Date(year, 8, 16) };
		seeded = [
			tx('before', new Date(start.getTime() - 1), { event: 'countChange', type: 'add' }),
			tx('first', start, { event: 'countChange', type: 'add' }),
			tx('removal', inSeason(year, 20, 10), { event: 'countChange', type: 'remove' }),
			tx('created', inSeason(year, 21, 10), { event: 'itemCreated', type: 'add' }),
			tx('deleted', inSeason(year, 22, 10), { event: 'itemDeleted', type: 'remove' }),
			tx('vendor', inSeason(year, 23, 10), { event: 'vendorMovement', type: 'remove' }),
			tx('moved', inSeason(year, 24, 10), { event: 'stockTransfer', type: 'transfer' }),
			tx('legacy', inSeason(year, 25, 10), { type: 'add' }),
			tx('last', new Date(end.getTime() - 1), { event: 'countChange', type: 'add' }),
			tx('after', end, { event: 'countChange', type: 'add' })
		];
		const batch = admin.db.batch();
		for (const [id, data] of seeded)
			batch.set(admin.db.doc(`groups/${gid}/transactions/q-${id}`), data);
		await batch.commit();
	});

	const showFirst = (filter) =>
		new Promise((resolve, reject) => {
			const feed = lib('transactions').createSeasonHistoryFeed((rows) => {
				feed.stop();
				resolve(rows.filter((row) => row.id.startsWith('q-')).map((row) => row.id.slice(2)));
			}, reject);
			feed.show({ year, filter });
		});

	test('a season loads whole, newest first, with half-open edges', async () => {
		expect(await showFirst('')).toEqual([
			'last',
			'legacy',
			'moved',
			'vendor',
			'deleted',
			'created',
			'removal',
			'first'
		]);
	});

	test('each type filter is applied by the query', async () => {
		expect(await showFirst('add')).toEqual(['last', 'first']);
		expect(await showFirst('remove')).toEqual(['removal']);
		expect(await showFirst('itemCreated')).toEqual(['created']);
		expect(await showFirst('itemDeleted')).toEqual(['deleted']);
		expect(await showFirst('vendorMovement')).toEqual(['vendor']);
		expect(await showFirst('stockTransfer')).toEqual(['moved']);
	});

	test('the earliest year comes from the oldest row', async () => {
		const earliest = await lib('transactions').getEarliestTransactionYear();
		expect(earliest).toBeLessThanOrEqual(year);
	});

	test('analytics ranges include both ends and come back oldest first', async () => {
		const rows = await lib('transactionAnalysis').fetchTransactionsInRange(
			new Date(year, 7, 15),
			inSeason(year, 25, 10)
		);
		// Transfers and vendor movements are not demand, so they are dropped.
		expect(rows.filter((row) => row.id.startsWith('q-')).map((row) => row.id.slice(2))).toEqual([
			'first',
			'removal',
			'created',
			'deleted',
			'legacy'
		]);
	});
});

test('getHistoricalTransactions reads a trailing window oldest first', async () => {
	const now = Date.now();
	const batch = admin.db.batch();
	for (const [id, daysAgo] of [
		['h-old', 40],
		['h-mid', 5],
		['h-new', 1]
	])
		batch.set(admin.db.doc(`groups/${gid}/transactions/${id}`), {
			itemId: id,
			type: 'add',
			event: 'countChange',
			timestamp: admin.Timestamp.fromMillis(now - daysAgo * 86400000)
		});
	await batch.commit();
	const rows = await lib('transactions').getHistoricalTransactions(30);
	const ids = rows.map((row) => row.id).filter((id) => id.startsWith('h-'));
	expect(ids).toEqual(['h-mid', 'h-new']);
	const times = rows.map((row) => row.timestamp.getTime());
	expect([...times].sort((a, b) => a - b)).toEqual(times);
});

test('orders round-trip, replace wholesale and clear', async () => {
	const orders = lib('orders');
	await orders.saveOrderDraft('2026-08-21', {
		lines: { fries: { quantity: 4 } },
		coverageDays: 3,
		leadDays: 1,
		updatedBy: 'Olive'
	});
	const raw = (await admin.db.doc(`groups/${gid}/orders/2026-08-21`).get()).data();
	expect(raw).toMatchObject({ coverageDays: 3, leadDays: 1, updatedBy: 'Olive' });
	expect(raw.updatedAt.toDate()).toBeInstanceOf(Date);
	await orders.saveOrderDraft('2026-08-21', { lines: {}, coverageDays: 2, leadDays: 0 });
	const replaced = (await admin.db.doc(`groups/${gid}/orders/2026-08-21`).get()).data();
	expect(replaced.lines).toEqual({});
	expect(replaced.updatedBy).toBe('');
	await orders.clearOrderDraft('2026-08-21');
	expect((await admin.db.doc(`groups/${gid}/orders/2026-08-21`).get()).exists).toBe(false);
});

test('booths: owner adds with unique slugs, renames, recolors and deletes', async () => {
	const booths = lib('booths');
	const first = await booths.addBooth('Food Hall', '#111111');
	const second = await booths.addBooth('food hall!', '#222222');
	expect([first.id, second.id]).toEqual(['food-hall', 'food-hall-2']);
	await booths.renameBooth('food-hall', 'Food Hall East');
	await booths.setBoothColor('food-hall', '#333333');
	const listed = await booths.listBooths();
	// Sorted by label with the same locale comparison listBooths uses.
	expect(listed.map((b) => [b.id, b.label, b.color])).toEqual(
		[
			['food-hall-2', 'food hall!', '#222222'],
			['food-hall', 'Food Hall East', '#333333']
		].sort((a, b) => a[1].localeCompare(b[1]))
	);
	await booths.deleteBooth('food-hall-2');
	expect((await booths.listBooths()).map((b) => b.id)).toEqual(['food-hall']);
});

test('joining, leaving and batch atomicity with a second account', async () => {
	const groups = lib('groups');
	const code = (await admin.db.doc(`groups/${gid}`).get()).data().inviteCode;
	const member = await createAccount(admin.auth);

	await app.firebase.signIn(member.email, PASSWORD);
	const memberUser = app.firebase.auth.currentUser;
	expect(await groups.joinGroupByCode(memberUser, code.toLowerCase())).toEqual({ groupId: gid });
	expect(await groups.isGroupMember(gid, memberUser.uid)).toBe(true);
	// A member cannot manage booths: the rules refuse, and nothing is written.
	await expect(lib('booths').addBooth('Sneaky', '#000')).rejects.toMatchObject({
		code: 'permission-denied'
	});

	// Back as the owner: a batch with one allowed write (remove the member) and
	// one refused write (their profile) must apply neither.
	await app.firebase.signIn(owner.email, PASSWORD);
	await expect(groups.leaveGroup({ uid: memberUser.uid }, gid)).rejects.toMatchObject({
		code: 'permission-denied'
	});
	expect((await admin.db.doc(`groups/${gid}/members/${memberUser.uid}`).get()).exists).toBe(true);
	expect((await admin.db.doc(`userProfiles/${memberUser.uid}`).get()).data().groupId).toBe(gid);

	// The member leaves for real: both writes land together.
	await app.firebase.signIn(member.email, PASSWORD);
	await groups.leaveGroup(app.firebase.auth.currentUser, gid);
	expect((await admin.db.doc(`groups/${gid}/members/${memberUser.uid}`).get()).exists).toBe(false);
	expect((await admin.db.doc(`userProfiles/${memberUser.uid}`).get()).data()).toMatchObject({
		groupId: null,
		role: null
	});
	await app.firebase.signIn(owner.email, PASSWORD);
});

test('rotating the invite code revokes the old one', async () => {
	const groups = lib('groups');
	const oldCode = (await admin.db.doc(`groups/${gid}`).get()).data().inviteCode;
	const newCode = await groups.regenerateInviteCode(app.firebase.auth.currentUser, gid);
	expect(newCode).not.toBe(oldCode);
	expect((await admin.db.doc(`groups/${gid}`).get()).data().inviteCode).toBe(newCode);
	expect((await admin.db.doc(`inviteCodes/${oldCode}`).get()).exists).toBe(true);
	const late = await createAccount(admin.auth);
	await app.firebase.signIn(late.email, PASSWORD);
	await expect(groups.joinGroupByCode(app.firebase.auth.currentUser, oldCode)).rejects.toThrow(
		'not valid'
	);
	await app.firebase.signIn(owner.email, PASSWORD);
});

test('item metadata edits land and stock fields are refused before writing', async () => {
	const items = lib('items');
	const id = `meta-${randomUUID()}`;
	await seedItem(id, { Freezer: 3 });
	await items.updateItemFields(id, { name: 'Renamed', lowCount: 2 });
	expect((await itemRef(id).get()).data()).toMatchObject({
		name: 'Renamed',
		lowCount: 2,
		count: 3
	});
	await expect(items.updateItemFields(id, { count: 99 })).rejects.toThrow('dedicated inventory');
	expect((await itemRef(id).get()).data().count).toBe(3);
});

test('the live catalog listener delivers each item once and stops on unsubscribe', async () => {
	const items = lib('items');
	const id = `live-${randomUUID()}`;
	const snapshots = [];
	let stop;
	await new Promise((resolve, reject) => {
		stop = items.subscribeToItems((rows) => {
			snapshots.push(rows);
			if (rows.some((row) => row.id === id)) resolve();
		}, reject);
		seedItem(id, { Freezer: 1 });
	});
	const latest = snapshots.at(-1);
	expect(latest.filter((row) => row.id === id)).toHaveLength(1);
	expect(new Set(latest.map((row) => row.id)).size).toBe(latest.length);
	stop();
	const seen = snapshots.length;
	await seedItem(`after-${randomUUID()}`, { Freezer: 1 });
	await new Promise((resolve) => setTimeout(resolve, 300));
	expect(snapshots.length).toBe(seen);
});
