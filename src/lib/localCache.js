import { clearIndexedDbPersistence, terminate, waitForPendingWrites } from 'firebase/firestore';
import { db } from '../firebase';

const SYNC_TIMEOUT_MS = 3000;

/**
 * Whether every queued Firestore write has reached the server. Call while still
 * signed in. Unsynced work must never be discarded, so a timeout means "no".
 * @returns {Promise<boolean>} True when the local cache holds nothing unsent
 */
export async function writesAreSynced() {
	let timer;
	try {
		return await Promise.race([
			waitForPendingWrites(db).then(() => true),
			new Promise((resolve) => (timer = setTimeout(resolve, SYNC_TIMEOUT_MS, false)))
		]);
	} catch {
		return false;
	} finally {
		clearTimeout(timer);
	}
}

/**
 * Delete the on-device Firestore cache. The instance is unusable afterwards, so
 * the caller must reload the page. Fails quietly when another tab holds it. The
 * offline stock-action queue is a separate database and is kept.
 * @returns {Promise<void>}
 */
export async function clearLocalCache() {
	try {
		await terminate(db);
		await clearIndexedDbPersistence(db);
	} catch (error) {
		console.warn('Could not clear the offline cache:', error);
	}
}
