// Shared setup for the Node-side Firestore emulator suites. Every suite that
// imports this refuses to run unless it can prove it is pointed at the local
// emulators (firebase.stock-tests.json): a `demo-` project ID, loopback hosts,
// and both emulators answering. Nothing here can reach production.
import { createRequire } from 'node:module';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { initializeApp as initializeClientApp, deleteApp } from 'firebase/app';
import { getAuth, connectAuthEmulator, signInWithEmailAndPassword } from 'firebase/auth';
import { getFirestore, connectFirestoreEmulator, terminate, setLogLevel } from 'firebase/firestore';

// Expected permission-denied writes would otherwise flood the output.
setLogLevel('silent');

export const PROJECT_ID = 'demo-stocksense';
export const FIRESTORE_HOST = '127.0.0.1:8088';
export const AUTH_HOST = '127.0.0.1:9099';
export const PASSWORD = 'emulator-test-password';
export const enabled = process.env.STOCK_EMULATOR_TESTS === '1';
export const skipReason =
	'Requires the local Auth/Firestore emulators: STOCK_EMULATOR_TESTS=1 and firebase emulators:start --config firebase.stock-tests.json';

/**
 * Prove the suite is talking to the emulators before any test runs. Throws on
 * anything that could mean a real project.
 */
export async function assertEmulator() {
	if (!PROJECT_ID.startsWith('demo-')) throw new Error('Refusing to run outside a demo project.');
	for (const [name, value] of [
		['FIRESTORE_EMULATOR_HOST', process.env.FIRESTORE_EMULATOR_HOST],
		['FIREBASE_AUTH_EMULATOR_HOST', process.env.FIREBASE_AUTH_EMULATOR_HOST]
	]) {
		if (value && !/^(127\.0\.0\.1|localhost):\d+$/.test(value))
			throw new Error(`Refusing to run: ${name}=${value} is not a local emulator.`);
	}
	// The admin SDK reads these; pin them so it can only reach the emulators.
	process.env.FIRESTORE_EMULATOR_HOST = FIRESTORE_HOST;
	process.env.FIREBASE_AUTH_EMULATOR_HOST = AUTH_HOST;
	const firestore = await fetch(`http://${FIRESTORE_HOST}/`).then(
		(response) => response.text(),
		() => ''
	);
	if (!firestore.trim().startsWith('Ok'))
		throw new Error(`No Firestore emulator at ${FIRESTORE_HOST}. ${skipReason}`);
	const authInfo = await fetch(`http://${AUTH_HOST}/`).then(
		(response) => response.json(),
		() => null
	);
	if (!authInfo?.authEmulator) throw new Error(`No Auth emulator at ${AUTH_HOST}. ${skipReason}`);
}

const scriptsRequire = createRequire(path.resolve('src/scripts/package.json'));

/** Admin SDK handles (rules bypassed) for seeding and checking state. */
export function adminHandles() {
	const { initializeApp } = scriptsRequire('firebase-admin/app');
	const {
		getFirestore: getAdminFirestore,
		FieldValue,
		Timestamp
	} = scriptsRequire('firebase-admin/firestore');
	const { getAuth: getAdminAuth } = scriptsRequire('firebase-admin/auth');
	const app = initializeApp({ projectId: PROJECT_ID }, `admin-${randomUUID()}`);
	return { db: getAdminFirestore(app), auth: getAdminAuth(app), FieldValue, Timestamp };
}

/** Create an emulator account and return its uid and email. */
export async function createAccount(adminAuth) {
	const email = `${randomUUID()}@emulator-test.example`;
	const user = await adminAuth.createUser({ email, password: PASSWORD });
	return { uid: user.uid, email };
}

/**
 * A signed-in client SDK session for one account (rules enforced), or a
 * signed-out one when no account is given.
 * @param {{ email: string } | null} account
 */
export async function clientSession(account) {
	const app = initializeClientApp(
		{ projectId: PROJECT_ID, apiKey: 'demo-key', authDomain: 'localhost' },
		`client-${randomUUID()}`
	);
	const auth = getAuth(app);
	connectAuthEmulator(auth, `http://${AUTH_HOST}`, { disableWarnings: true });
	const db = getFirestore(app);
	connectFirestoreEmulator(db, '127.0.0.1', 8088);
	if (account) await signInWithEmailAndPassword(auth, account.email, PASSWORD);
	return {
		db,
		auth,
		uid: auth.currentUser?.uid ?? null,
		async close() {
			await terminate(db);
			await deleteApp(app);
		}
	};
}

/**
 * Load real application modules in Node with src/firebase.js swapped for the
 * emulator-only fixture, so app code runs against real Firestore semantics.
 * @param {string[]} modules - Paths under src/, e.g. 'lib/groups.js'.
 */
export async function loadAppModules(modules) {
	const { createServer } = await import('vite');
	const fixture = path.resolve('tests/fixtures/db-node/firebase.js').replaceAll('\\', '/');
	const realFirebase = path.resolve('src/firebase').replaceAll('\\', '/');
	const server = await createServer({
		configFile: false,
		logLevel: 'error',
		appType: 'custom',
		server: { middlewareMode: true, hmr: false, watch: null },
		plugins: [
			{
				name: 'emulator-firebase',
				enforce: 'pre',
				async resolveId(source, importer) {
					if (!importer || !/firebase(\.js)?$/.test(source)) return null;
					const resolved = path
						.resolve(path.dirname(importer), source)
						.replaceAll('\\', '/')
						.replace(/\.js$/, '');
					return resolved === realFirebase ? fixture : null;
				}
			}
		]
	});
	const loaded = {};
	for (const name of modules) loaded[name] = await server.ssrLoadModule(`/src/${name}`);
	const firebase = await server.ssrLoadModule(fixture);
	return {
		modules: loaded,
		firebase,
		async close() {
			await firebase.shutdown();
			await server.close();
		}
	};
}
