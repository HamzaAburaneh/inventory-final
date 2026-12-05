// Test-only stand-in for src/firebase.js, loaded in Node through Vite's SSR
// loader. Never reads application credentials and only ever talks to the local
// emulators: the `demo-` project ID cannot reach a real Firebase project.
import { initializeApp } from 'firebase/app';
import {
	getAuth,
	connectAuthEmulator,
	signInWithEmailAndPassword,
	signOut as firebaseSignOut
} from 'firebase/auth';
import { getFirestore, connectFirestoreEmulator, terminate, setLogLevel } from 'firebase/firestore';

setLogLevel('silent');

export const PROJECT_ID = 'demo-stocksense';
if (!PROJECT_ID.startsWith('demo-')) throw new Error('Refusing to run outside a demo project.');

const app = initializeApp(
	{ projectId: PROJECT_ID, apiKey: 'demo-key', authDomain: 'localhost' },
	`db-node-${Math.random().toString(36).slice(2)}`
);
export const auth = getAuth(app);
connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
export const db = getFirestore(app);
connectFirestoreEmulator(db, '127.0.0.1', 8088);

/** @param {string} email @param {string} password */
export async function signIn(email, password) {
	await signInWithEmailAndPassword(auth, email, password);
	return auth.currentUser;
}

export async function signOut() {
	await firebaseSignOut(auth);
}

export async function shutdown() {
	await terminate(db);
}
