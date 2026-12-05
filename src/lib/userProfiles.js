import { doc, getDoc } from 'firebase/firestore';
import { db } from '../firebase';

/**
 * Read the phone number saved on a user's profile (`userProfiles/{uid}`).
 *
 * Moved out of the profile page unchanged so it can be tested. A missing
 * profile, a missing number, or a failed read all resolve to an empty string;
 * failures are logged, not thrown.
 * @param {string} userId - The user's uid.
 * @returns {Promise<string>} The saved phone number, or ''.
 */
export async function fetchPhoneNumber(userId) {
	try {
		const userProfileDoc = await getDoc(doc(db, 'userProfiles', userId));
		if (userProfileDoc.exists()) {
			return userProfileDoc.data().phoneNumber || '';
		}
	} catch (error) {
		console.error('Error fetching phone number:', error);
	}
	return '';
}
