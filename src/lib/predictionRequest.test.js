import { describe, it, expect, vi } from 'vitest';
import {
	createRateLimiter,
	mayUseAI,
	sanitizePredictionRequest,
	MAX_ITEMS,
	MAX_LEDGER_ITEMS,
	MAX_TRANSACTIONS
} from './predictionRequest';

const now = Date.parse('2026-08-25T12:00:00Z');

describe('sanitizePredictionRequest', () => {
	it('drops rows outside the history window and clamps options', () => {
		const result = sanitizePredictionRequest(
			{
				items: [{ id: 'a' }],
				transactions: [
					{ timestamp: '2026-08-24T12:00:00Z' },
					{ timestamp: '1900-01-01T00:00:00Z' },
					{ timestamp: '2030-01-01T00:00:00Z' },
					{ timestamp: 'nonsense' },
					null
				],
				forecastDays: 100000,
				sampleItemIds: Array(50).fill('a')
			},
			now
		);
		expect(result.transactions).toHaveLength(1);
		expect(result.forecastDays).toBe(31);
		expect(result.sampleItemIds).toHaveLength(8);
	});

	it.each([
		[{ items: [], transactions: 'x' }, 400],
		[{ items: [{ id: 'a' }, { id: 'a' }], transactions: [] }, 400],
		[{ items: [{ id: 'a', name: 'n'.repeat(201) }], transactions: [] }, 400],
		[{ items: Array(MAX_ITEMS + 1).fill({ id: 'a' }), transactions: [] }, 413],
		[{ items: [], transactions: Array(MAX_TRANSACTIONS + 1).fill({}) }, 413]
	])('rejects bad input %#', (body, status) => {
		expect(sanitizePredictionRequest(body, now)).toMatchObject({ status });
	});
});

it('rejects a ledger spread across too many product ids', () => {
	const transactions = Array.from({ length: MAX_LEDGER_ITEMS + 1 }, (_, i) => ({
		itemId: `x${i}`,
		timestamp: now
	}));
	expect(sanitizePredictionRequest({ items: [], transactions }, now)).toMatchObject({
		status: 413
	});
});

describe('createRateLimiter', () => {
	it('limits per key and resets after the window', () => {
		const allow = createRateLimiter(2, 1000);
		expect([allow('u', 0), allow('u', 1), allow('u', 2)]).toEqual([true, true, false]);
		expect(allow('other', 2)).toBe(true);
		expect(allow('u', 1000)).toBe(true);
	});
});

describe('mayUseAI', () => {
	const base = { groupId: 'g1', uid: 'u1', idToken: 't', projectId: 'p', allowedGroups: 'g1, g2' };

	it('needs an allowed group and a readable member row', async () => {
		const fetchImpl = vi.fn(async () => ({ ok: true }));
		expect(await mayUseAI({ ...base, fetchImpl })).toBe(true);
		expect(fetchImpl.mock.calls[0][0]).toContain('/documents/groups/g1/members/u1');
		expect(await mayUseAI({ ...base, fetchImpl: async () => ({ ok: false }) })).toBe(false);
	});

	it.each([{ allowedGroups: undefined }, { groupId: 'mine' }, { groupId: undefined }])(
		'fails closed without reading Firestore for %j',
		async (override) => {
			const fetchImpl = vi.fn();
			expect(await mayUseAI({ ...base, ...override, fetchImpl })).toBe(false);
			expect(fetchImpl).not.toHaveBeenCalled();
		}
	);
});
