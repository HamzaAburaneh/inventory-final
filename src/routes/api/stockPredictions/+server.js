import { preprocessStockHistory } from '$lib/stockHistory';
import { json } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import {
	createRateLimiter,
	mayUseAI,
	MAX_BODY_CHARS,
	sanitizePredictionRequest
} from '$lib/predictionRequest';
import { predictStockLevelsDeterministic, predictStockLevelsWithAI } from '$lib/aiStockPrediction';
import { runPredictionBacktest } from '$lib/predictionBacktest';

// This route deliberately does NOT read Firestore. The server has no
// authenticated Firebase user, so once the security rules (firestore.rules,
// `request.auth != null`) are deployed, any server-side read would be denied.
// Instead the signed-in client reads its own data and POSTs it here (see
// src/lib/predictionsClient.js); the server verifies the caller's Firebase ID
// token and runs the prediction models on the posted data.
//
// Registration is open, so a valid token alone is not trust: request size and
// rate are capped, and paid AI calls need membership of a group listed in the
// AI_ALLOWED_GROUP_IDS server variable.

const allowRequest = createRateLimiter(30, 60_000);
const allowAIRequest = createRateLimiter(10, 10 * 60_000);

/**
 * Verifies a Firebase ID token using the Identity Toolkit REST API.
 * Uses the public Firebase web API key — no admin SDK dependency needed.
 * @param {string} idToken - The Firebase ID token from the client.
 * @returns {Promise<string | null>} The user's uid, or null if the token is not valid.
 */
async function verifyIdToken(idToken) {
	const apiKey = import.meta.env.VITE_FIREBASE_API_KEY;
	if (!apiKey || !idToken) {
		return null;
	}
	try {
		const response = await fetch(
			`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${apiKey}`,
			{
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ idToken })
			}
		);
		if (!response.ok) {
			return null;
		}
		const data = await response.json();
		return data.users?.[0]?.localId ?? null;
	} catch (error) {
		console.error('Error verifying ID token:', error);
		return null;
	}
}

export const POST = async ({ request }) => {
	try {
		const authHeader = request.headers.get('authorization') || '';
		const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice('Bearer '.length) : '';
		const uid = await verifyIdToken(idToken);
		if (!uid) {
			return json({ error: 'Unauthorized' }, { status: 401 });
		}
		if (!allowRequest(uid)) {
			return json({ error: 'Too many requests' }, { status: 429 });
		}

		if (Number(request.headers.get('content-length')) > MAX_BODY_CHARS) {
			return json({ error: 'Too much data in one request' }, { status: 413 });
		}
		let body;
		try {
			const raw = await request.text();
			if (raw.length > MAX_BODY_CHARS) {
				return json({ error: 'Too much data in one request' }, { status: 413 });
			}
			body = JSON.parse(raw);
		} catch {
			return json({ error: 'Invalid JSON body' }, { status: 400 });
		}

		const input = sanitizePredictionRequest(body);
		if ('error' in input) {
			return json({ error: input.error }, { status: input.status });
		}
		const { items, transactions, sampleItemIds } = input;
		const { useAI, mode, holdoutDays, includeLegacyAI, groupId } = body;
		const wantsAI = useAI === true || (mode === 'backtest' && includeLegacyAI === true);
		const aiAllowed =
			wantsAI &&
			(await mayUseAI({
				groupId,
				uid,
				idToken,
				projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
				allowedGroups: env.AI_ALLOWED_GROUP_IDS
			}));
		if (aiAllowed && !allowAIRequest(uid)) {
			return json({ error: 'Too many AI requests' }, { status: 429 });
		}

		const movement = preprocessStockHistory(transactions, items);
		const timeframe = input.forecastDays;

		// Backtest mode: hold out the tail of the most recent fair run and score
		// every prediction method against what actually happened. AI contestants
		// only run when explicitly requested (they cost OpenRouter credits).
		if (mode === 'backtest') {
			const report = await runPredictionBacktest(movement, items, {
				holdoutDays,
				sampleItemIds,
				useAI: aiAllowed && useAI === true,
				includeLegacyAI: aiAllowed && includeLegacyAI === true
			});
			return json(report);
		}

		// Both paths return the same enriched shape: prediction, reasoning,
		// confidence {score, level, basis}, factors, method, baseline, arima,
		// forecastDates, stockOut, reorderBy. Every AI failure falls back to the
		// deterministic result inside predictStockLevelsWithAI.
		if (aiAllowed && useAI === true) {
			return json(await predictStockLevelsWithAI(movement, items, timeframe));
		}
		const predictions = predictStockLevelsDeterministic(movement, items, timeframe);
		if (useAI === true) {
			for (const result of Object.values(predictions)) {
				result.method = `${result.method} (AI unavailable)`;
			}
		}
		return json(predictions);
	} catch (error) {
		console.error('Error fetching stock predictions:', error);
		return json({ error: 'Failed to fetch stock predictions' }, { status: 500 });
	}
};
