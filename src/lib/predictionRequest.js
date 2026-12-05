/**
 * Limits and access checks for the stockPredictions API. The route accepts data
 * posted by any signed-in account (registration is open), so everything that
 * drives compute or paid AI calls is bounded here, on the server.
 */

export const MAX_BODY_CHARS = 8_000_000;
export const MAX_TRANSACTIONS = 40_000;
export const MAX_ITEMS = 1_000;
// Distinct ids in the ledger, deleted products included: each can cost a model fit.
export const MAX_LEDGER_ITEMS = 3_000;
export const MAX_TEXT_LENGTH = 200;
export const MAX_SAMPLE_ITEMS = 8;
export const MAX_FORECAST_DAYS = 31;
// The client posts 400 days of history; anything far outside that is not ours.
export const MAX_HISTORY_DAYS = 800;

const DAY_MS = 24 * 60 * 60 * 1000;

const tooLong = (value) => typeof value === 'string' && value.length > MAX_TEXT_LENGTH;

/**
 * Validate a posted prediction body and drop rows outside the history window,
 * which keeps every daily series short.
 * @param {object} body - Parsed request body
 * @param {number} [now=Date.now()] - Reference time
 * @returns {{error: string, status: number} | {items: object[], transactions: object[],
 *   forecastDays: number, sampleItemIds: string[] | undefined}} Result
 */
export function sanitizePredictionRequest(body, now = Date.now()) {
	const { transactions, items, forecastDays, sampleItemIds } = body ?? {};
	if (!Array.isArray(transactions) || !Array.isArray(items))
		return { error: 'transactions and items must be arrays', status: 400 };
	if (transactions.length > MAX_TRANSACTIONS || items.length > MAX_ITEMS)
		return { error: 'Too much data in one request', status: 413 };

	const ids = new Set();
	for (const item of items) {
		if (!item || typeof item.id !== 'string' || !item.id || ids.has(item.id))
			return { error: 'Every item needs a unique id', status: 400 };
		if (tooLong(item.id) || tooLong(item.name))
			return { error: 'Item id or name is too long', status: 400 };
		ids.add(item.id);
	}

	const earliest = now - MAX_HISTORY_DAYS * DAY_MS;
	const latest = now + 2 * DAY_MS;
	const recent = transactions.filter((row) => {
		const time = new Date(row?.timestamp).getTime();
		return time >= earliest && time <= latest;
	});
	if (new Set(recent.map((row) => row.itemId)).size > MAX_LEDGER_ITEMS)
		return { error: 'Too much data in one request', status: 413 };
	return {
		items,
		transactions: recent,
		forecastDays: Math.min(MAX_FORECAST_DAYS, Math.max(1, parseInt(forecastDays, 10) || 14)),
		sampleItemIds: Array.isArray(sampleItemIds)
			? sampleItemIds.slice(0, MAX_SAMPLE_ITEMS)
			: undefined
	};
}

/**
 * A fixed-window request counter per key. Per server instance, so it limits
 * bursts rather than giving a global quota.
 * @param {number} limit - Requests allowed per window
 * @param {number} windowMs - Window length
 * @returns {(key: string, now?: number) => boolean} True when the request is allowed
 */
export function createRateLimiter(limit, windowMs) {
	const windows = new Map();
	return (key, now = Date.now()) => {
		let current = windows.get(key);
		if (!current || now - current.start >= windowMs) {
			if (windows.size >= 10_000) windows.clear();
			current = { start: now, count: 0 };
			windows.set(key, current);
		}
		current.count++;
		return current.count <= limit;
	};
}

/**
 * Whether the caller may spend AI credits: the group must be on the server's
 * allowlist and the caller must be able to read their own member row in it,
 * which Firestore rules permit only for members. Fails closed.
 * @param {object} args
 * @param {string} args.groupId - Group the client says it is working in
 * @param {string} args.uid - Verified uid
 * @param {string} args.idToken - Caller's ID token
 * @param {string | undefined} args.projectId - Firebase project
 * @param {string | undefined} args.allowedGroups - Comma-separated group ids
 * @param {typeof fetch} [args.fetchImpl] - Injectable for tests
 * @returns {Promise<boolean>} True when AI calls are allowed
 */
export async function mayUseAI({
	groupId,
	uid,
	idToken,
	projectId,
	allowedGroups,
	fetchImpl = fetch
}) {
	const allowed = (allowedGroups ?? '')
		.split(',')
		.map((id) => id.trim())
		.filter(Boolean);
	if (!projectId || typeof groupId !== 'string' || !allowed.includes(groupId)) return false;
	const path = ['groups', groupId, 'members', uid].map(encodeURIComponent).join('/');
	try {
		const response = await fetchImpl(
			`https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/${path}`,
			{ headers: { Authorization: `Bearer ${idToken}` } }
		);
		return response.ok;
	} catch (error) {
		console.error('Error checking group membership:', error);
		return false;
	}
}
