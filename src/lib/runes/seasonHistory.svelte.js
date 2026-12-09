import { createSeasonHistoryFeed } from '../transactions';
import { currentSeasonYear, isMissingIndexError } from '../transactionHistory';
import { authStore } from '../../stores/authStore';
import { groupStore } from '../../stores/groupStore';

/**
 * @typedef {import('../../types').Transaction} Transaction
 */

/**
 * Reactive state for the history page's live season feed: the rows on screen and
 * whether the latest query has answered, failed, or is waiting on an index.
 *
 * `received` flips once the current query's first snapshot lands, so an empty
 * state only shows after real data has come back, not during the wait.
 * @returns {{
 *   readonly transactions: Transaction[],
 *   readonly received: boolean,
 *   readonly indexPending: boolean,
 *   readonly loadFailed: boolean,
 *   readonly started: boolean,
 *   show: function({ year: number, filter?: string }): void,
 *   stop: function(): void,
 *   reset: function(): void
 * }} The feed state and its controls.
 */
export function createSeasonHistory() {
	// $state.raw because the rows are only ever reassigned wholesale from a
	// snapshot, never mutated — deep proxying would cost per-property access traps
	// on every filter, stats pass and sort comparison, and buy nothing.
	let transactions = $state.raw([]);
	let received = $state(false);
	// Set when a query fails because its composite index is still building. Index
	// builds are asynchronous, so a fresh deploy can fail this way for a few
	// minutes and then start working on its own — worth saying, since retrying is
	// genuinely the right response.
	let indexPending = $state(false);
	let loadFailed = $state(false);
	/** @type {ReturnType<typeof createSeasonHistoryFeed> | null} */
	let feed = null;
	// Whether show() has run since the last reset, so a background preload never
	// overrides the season or filter the page asked for.
	let started = false;

	const fail = (/** @type {boolean} */ missingIndex) => {
		indexPending = missingIndex;
		loadFailed = !missingIndex;
		transactions = [];
		received = true;
	};

	return {
		get transactions() {
			return transactions;
		},
		get received() {
			return received;
		},
		get indexPending() {
			return indexPending;
		},
		get loadFailed() {
			return loadFailed;
		},
		get started() {
			return started;
		},
		/**
		 * Point the feed at a season and filter. A new season re-queries; a new
		 * filter narrows the loaded season at once, with no new read. The feed keeps
		 * its history-review listener across these switches.
		 * @param {{ year: number, filter?: string }} options - The season and view filter.
		 */
		show(options) {
			started = true;
			// The rows on screen answer the previous query. Leave them visible so the
			// list doesn't blank out mid-switch, but don't let `received` claim the new
			// snapshot has landed.
			received = false;
			indexPending = false;
			loadFailed = false;
			try {
				feed ??= createSeasonHistoryFeed(
					(rows) => {
						transactions = rows;
						received = true;
						indexPending = false;
						loadFailed = false;
					},
					// "The index is still building, try again shortly" fixes itself; a real
					// failure doesn't.
					(error) => fail(isMissingIndexError(error))
				);
				feed.show(options);
			} catch (error) {
				console.error('Error setting up transactions subscription:', error);
				fail(false);
			}
		},
		stop() {
			feed?.stop();
		},
		/** Close the listeners and drop the rows, so nothing from this scope can show in another. */
		reset() {
			feed?.stop();
			started = false;
			transactions = [];
			received = false;
			indexPending = false;
			loadFailed = false;
		}
	};
}

/** @type {ReturnType<typeof createSeasonHistory> | null} */
let shared = null;

/**
 * The history page's season feed, shared across visits like the item catalog
 * (itemStore): leaving the page keeps its listeners open, so coming back shows
 * the loaded season at once (with any rows added meanwhile) instead of reading
 * and processing it again. An account or group change resets it, so one
 * scope's rows never show in another.
 * @returns {ReturnType<typeof createSeasonHistory>} The shared feed.
 */
export function getSeasonHistory() {
	if (shared) return shared;
	const history = createSeasonHistory();
	shared = history;
	/** @type {string | null | undefined} */
	let uid;
	/** @type {string | null | undefined} */
	let groupId;
	authStore.subscribe((user) => {
		if (user?.uid !== uid) {
			history.reset();
			uid = user?.uid;
		}
	});
	groupStore.subscribe((group) => {
		if (group.groupId !== groupId) {
			history.reset();
			groupId = group.groupId;
		}
	});
	return history;
}

const PRELOAD_DELAY_MS = 3000;

/**
 * Open History's season feed in the background shortly after a signed-in user's
 * workspace is ready, once the browser is idle, so the first visit to History
 * shows the season at once instead of waiting on the full read. It opens the
 * page's default view (latest season, no type filter) and never touches a feed
 * the page has already started. Call once, in the browser.
 * @returns {function(): void} Stops watching and cancels a pending preload.
 */
export function preloadSeasonHistory() {
	/** @type {string | null} */
	let uid = null;
	/** @type {string | null} */
	let groupId = null;
	/** @type {string | null} */
	let scheduled = null;
	/** @type {ReturnType<typeof setTimeout> | null} */
	let timer = null;
	/** @type {number | null} */
	let idle = null;

	const cancel = () => {
		if (timer) clearTimeout(timer);
		if (idle !== null && typeof cancelIdleCallback === 'function') cancelIdleCallback(idle);
		timer = null;
		idle = null;
		scheduled = null;
	};

	const run = (/** @type {string} */ scope) => {
		idle = null;
		// The account or workspace changed while waiting: its own schedule runs.
		if (scheduled !== scope) return;
		const history = getSeasonHistory();
		if (history.started) return;
		history.show({ year: currentSeasonYear(), filter: '' });
	};

	// Re-checked on every auth or workspace change; one preload per scope.
	const evaluate = () => {
		const scope = uid && groupId ? `${uid}:${groupId}` : null;
		if (scope === scheduled) return;
		cancel();
		if (!scope) return;
		scheduled = scope;
		timer = setTimeout(() => {
			timer = null;
			if (typeof requestIdleCallback === 'function') {
				idle = requestIdleCallback(() => run(scope), { timeout: 5000 });
			} else {
				run(scope);
			}
		}, PRELOAD_DELAY_MS);
	};

	const stopAuth = authStore.subscribe((user) => {
		uid = user?.uid ?? null;
		evaluate();
	});
	const stopGroup = groupStore.subscribe((group) => {
		groupId = group.status === 'ready' ? group.groupId : null;
		evaluate();
	});

	return () => {
		cancel();
		stopAuth();
		stopGroup();
	};
}
