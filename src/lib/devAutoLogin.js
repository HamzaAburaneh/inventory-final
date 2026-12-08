// Dev-server-only sign-in, so localhost opens straight into the app.
//
// The auth store imports this module only under `import.meta.env.DEV`, so a
// production build (including `vite preview` and the Playwright runs) never
// contains it or the account below. Firestore rules still need a real signed-in
// group member, so this signs in a real account rather than skipping auth.
//
// Set both in `.env.local` (gitignored), then restart the dev server:
//   VITE_DEV_LOGIN_EMAIL=you@example.com
//   VITE_DEV_LOGIN_PASSWORD=...

import { signInWithEmailAndPassword } from 'firebase/auth';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * True for this machine or a private home-network address (10.x, 172.16–31.x,
 * 192.168.x), so a phone on the same Wi-Fi reaching `npm run dev -- --host`
 * signs in too. Anyone on that network who opens the dev server is signed in.
 * @param {string} hostname - `location.hostname`
 * @returns {boolean}
 */
function isLocalOrPrivate(hostname) {
	if (LOCAL_HOSTS.has(hostname)) return true;
	const parts = hostname.split('.').map(Number);
	if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
		return false;
	}
	const [a, b] = parts;
	return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

// Set on sign-out so the login page it lands on isn't signed straight back in
// (to try another account). Used once: the next load after that signs in again.
const PAUSE_KEY = 'ss_dev_auto_login_paused';

/**
 * Signs in with the dev account from `.env.local` when the app runs on this
 * machine or the home network, except on the one load right after a sign-out.
 * @param {import('firebase/auth').Auth} auth - The app's Firebase Auth instance
 * @returns {Promise<boolean>} True when it signed in
 */
export async function devAutoLogin(auth) {
	const skip = (/** @type {string} */ reason) => {
		console.info(`Dev auto sign-in skipped: ${reason}`);
		return false;
	};
	if (!isLocalOrPrivate(window.location.hostname)) {
		return skip(`${window.location.hostname} is not localhost or a home-network address`);
	}
	if (sessionStorage.getItem(PAUSE_KEY)) {
		sessionStorage.removeItem(PAUSE_KEY);
		return skip('you just signed out (reload to sign in again)');
	}
	const email = import.meta.env.VITE_DEV_LOGIN_EMAIL;
	const password = import.meta.env.VITE_DEV_LOGIN_PASSWORD;
	if (!email || !password) {
		return skip(
			'VITE_DEV_LOGIN_EMAIL or VITE_DEV_LOGIN_PASSWORD is not set (restart the dev server after editing .env)'
		);
	}
	try {
		await signInWithEmailAndPassword(auth, email, password);
		console.info('Dev auto sign-in: signed in');
		return true;
	} catch (error) {
		console.warn('Dev auto sign-in failed:', error?.code ?? error);
		return false;
	}
}

/**
 * Skips dev auto sign-in on this tab's next load, the one after signing out.
 * @returns {void}
 */
export function pauseDevAutoLogin() {
	sessionStorage.setItem(PAUSE_KEY, '1');
}
