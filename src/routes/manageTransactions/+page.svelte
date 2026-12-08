<script>
	import { fade } from 'svelte/transition';
	import { cubicIn, cubicInOut, cubicOut } from 'svelte/easing';
	import { prefersReducedMotion } from 'svelte/motion';
	import SearchBar from '../../components/SearchBar.svelte';
	import TableSkeleton from '../../components/TableSkeleton.svelte';
	import ConfirmModal from '../../components/ConfirmModal.svelte';
	import Pagination from '../../components/Pagination.svelte';
	import StockLocationFilter from '../../components/StockLocationFilter.svelte';
	import StockLocationControls from '../../components/StockLocationControls.svelte';
	import StockTransferDialog from '../../components/StockTransferDialog.svelte';
	import StockQueuePanel from '../../components/StockQueuePanel.svelte';
	import AnimatedCount from '../../components/AnimatedCount.svelte';
	import { flashOnChange } from '../../lib/transitions.js';
	import {
		inspectItemStock,
		mainStockLocationIndex,
		matchesStockLocation
	} from '../../lib/stockLocations.js';
	import { smoothResize } from '../../lib/resizeMotion.js';
	import { getPaginationStore } from '../../stores/paginationStore';
	import { itemStore } from '../../stores/itemStore';
	import { createSearchState } from '../../lib/runes/search.svelte.js';
	import { notificationStore } from '../../stores/notificationStore';
	import { applySorting } from '../../lib/items';
	import { motionDuration, stockStatus } from '../../lib/tableUtils.js';
	import { tooltip } from '../../lib/tooltip.svelte.js';
	import { onDestroy, onMount, tick, untrack } from 'svelte';

	// 'name' | 'count' | 'storage'
	let currentSortColumn = $state('name');
	let sortAscending = $state(true);
	let itemsLoaded = $state(false);
	// True once the first list render is done: the full staggered rise plays only
	// on initial load; later views get the quicker rise in rowIn.
	let listReady = $state(false);
	let statusFilter = $state('all');
	let locationFilter = $state('all');
	let transferId = $state(null);
	// Locations changed or opened this visit, per item: their lines stay at 0.
	/** @type {Record<string, Record<string, boolean>>} */
	let shownLocations = $state({});
	// The row showing its inline "Reset to 0?" confirmation (one at a time).
	let resettingId = $state(null);
	let resetAllOpen = $state(false);

	const paginationStore = getPaginationStore('manageTransactions');
	const { currentPage, itemsPerPage, setTotalItems } = paginationStore;

	const search = createSearchState();

	const items = $derived($itemStore);
	const searchTermValue = $derived(search.term);
	const transferItem = $derived(items.find((item) => item.id === transferId));

	// Respect the user's reduced-motion setting for every transition/animation below.
	const reduceMotion = $derived(prefersReducedMotion.current);
	const pageFade = $derived({ duration: reduceMotion ? 0 : 220 });

	const searchedItemsList = $derived.by(() => {
		if (!searchTermValue) {
			return items;
		}
		const lowerCaseSearchTerm = searchTermValue.toLowerCase();
		return items.filter((item) => item.name.toLowerCase().includes(lowerCaseSearchTerm));
	});

	// Reset all covers every item, not just the searched ones: hide it only when
	// nothing anywhere holds stock.
	const anyStock = $derived(items.some((item) => inspectItemStock(item).total > 0));

	const totalUnits = $derived(
		searchedItemsList.reduce((sum, item) => sum + (parseInt(item.count, 10) || 0), 0)
	);
	const lowStockCount = $derived(
		searchedItemsList.filter((item) => stockStatus(item) === 'low').length
	);
	const outOfStockCount = $derived(
		searchedItemsList.filter((item) => stockStatus(item) === 'out').length
	);
	const itemWord = (n) => (n === 1 ? 'item' : 'items');

	const matchesFilters = (item) =>
		(statusFilter === 'all' || stockStatus(item) === statusFilter) &&
		matchesStockLocation(item, locationFilter);

	// Bumped once a single-item reset has shown its row at 0: the held order and
	// membership below are taken again, so the row glides (animate:glide) to its
	// sorted place, or out of a filter it no longer matches.
	let reorderTick = $state(0);

	// Rows keep their place while you work, under a filter too: a row that matched
	// when the view was taken stays listed after a +/− makes it stop matching
	// (say, running low → out of stock), so it never vanishes from under the
	// cursor. The next view change, or a finished reset, drops it.
	const heldIds = $derived.by(() => {
		void viewKey;
		void itemsLoaded;
		void reorderTick;
		return new Set(untrack(() => searchedItemsList.filter(matchesFilters)).map((item) => item.id));
	});

	const filteredItemsList = $derived(
		searchedItemsList.filter((item) => heldIds.has(item.id) || matchesFilters(item))
	);

	$effect(() => {
		setTotalItems(filteredItemsList.length);
	});

	// Storage groups items by where they mainly sit (Freezer, Fridge, Dry Storage),
	// then by name; toggling reverses the group order only.
	const sortedItems = $derived.by(() => {
		if (currentSortColumn !== 'storage') {
			return applySorting(filteredItemsList, currentSortColumn, sortAscending);
		}
		const byName = applySorting(filteredItemsList, 'name', true);
		const main = new Map(byName.map((item) => [item.id, mainStockLocationIndex(item)]));
		const direction = sortAscending ? 1 : -1;
		return [...byName].sort((a, b) => (main.get(a.id) - main.get(b.id)) * direction);
	});

	// Rows hold their order while you work: the order is taken when the view
	// changes (sort, filter, search, page, rows per page) or the items first load,
	// so a reset or +/− under the Count sort leaves its row in place instead of
	// whisking it away. The next view change re-sorts (with the soft rise); a
	// finished reset re-sorts too, gliding its row to where it now belongs.
	// Items that appear meanwhile go after the held ones, in sorted order.
	const heldRank = $derived.by(() => {
		void viewKey;
		void itemsLoaded;
		void reorderTick;
		return new Map(untrack(() => sortedItems).map((item, index) => [item.id, index]));
	});
	const displayItems = $derived.by(() => {
		const rank = (item) => heldRank.get(item.id) ?? heldRank.size;
		return [...sortedItems].sort((a, b) => rank(a) - rank(b));
	});

	const paginatedItemsList = $derived.by(() => {
		if ($itemsPerPage === 'all') {
			return displayItems;
		}
		const startIndex = ($currentPage - 1) * $itemsPerPage;
		const endIndex = startIndex + $itemsPerPage;
		return displayItems.slice(startIndex, endIndex);
	});

	const emptyText = $derived(
		statusFilter === 'low'
			? 'No running-low items match.'
			: statusFilter === 'out'
				? 'No out-of-stock items match.'
				: searchTermValue || locationFilter !== 'all'
					? 'No items match.'
					: 'No items yet.'
	);

	onMount(async () => {
		try {
			await itemStore.loadItems();
		} catch {
			// No active group yet — the layout guard will redirect; nothing to do.
			return;
		}
		itemsLoaded = true;
		await tick();
		listReady = true;
	});

	// True for the update a reorder causes: rows brought onto the page by it (from
	// the next page) rise in instead of popping in. Not state, like justChanged.
	let justReordered = false;

	// Farther than this, a row fades across instead of sliding the whole way.
	const LONG_GLIDE_PX = 360;

	/**
	 * A FLIP glide (as `svelte/animate`'s `flip`), vertical only: `flip` also
	 * scales a row whose width changed, and the list's scrollbar coming or going
	 * changes every row's width, which stretched the text. Rows that start and end
	 * out of sight jump, so with All rows per page only the rows you see glide.
	 * @param {Element} node The row.
	 * @param {{ from: DOMRect, to: DOMRect }} rects Where it was and where it is.
	 * @returns {import('svelte/animate').AnimationConfig}
	 */
	function glide(node, { from, to }) {
		const dy = from.top - to.top;
		const box = node.closest('.rows-box')?.getBoundingClientRect();
		const top = Math.max(box?.top ?? 0, 0);
		const bottom = Math.min(box?.bottom ?? Infinity, window.innerHeight);
		const seen = (/** @type {DOMRect} */ r) => r.bottom > top && r.top < bottom;
		if (reduceMotion || dy === 0 || (!seen(from) && !seen(to))) return { duration: 0 };
		// A long trip (a reset row on All rows per page) would streak across the
		// list: drift a little toward the new place and fade, then fade in there.
		if (Math.abs(dy) > LONG_GLIDE_PX) {
			const drift = Math.sign(dy) * -36;
			// The jump between the two places happens while the row is fully hidden
			// (40–60%): Svelte samples css() into keyframes, which smear a jump.
			return {
				duration: 520,
				easing: (t) => t,
				css: (t) => {
					if (t < 0.5) {
						const p = cubicIn(Math.min(t / 0.4, 1));
						return `transform: translateY(${dy + drift * p}px); opacity: ${1 - p};`;
					}
					const p = cubicOut(Math.max((t - 0.6) / 0.4, 0));
					return `transform: translateY(${-drift * (1 - p) * 0.5}px); opacity: ${p};`;
				}
			};
		}
		return {
			duration: Math.min(140 + Math.sqrt(Math.abs(dy)) * 20, 520),
			easing: cubicInOut,
			css: (t, u) => `transform: translateY(${u * dy}px);`
		};
	}

	/**
	 * A row leaving the list in place (a reset took it out of the filter, or onto
	 * another page): it fades and sinks a little while the rows below close up.
	 * @param {Element} _node The leaving row.
	 * @returns {{ duration: number, easing: (t: number) => number, css: (t: number, u: number) => string }}
	 */
	function rowOut(_node) {
		return {
			duration: motionDuration(220, reduceMotion),
			easing: cubicIn,
			css: (t, u) => `transform: translateY(${u * 6}px); opacity: ${t};`
		};
	}

	// Motion matches Manage Items and History ("soft rise", see Table.svelte): a
	// sort, filter, search or page change re-keys the list, so every row plays the
	// same quick rise with a fading tint; live data updates play none.
	const viewKey = $derived(
		`${currentSortColumn}:${sortAscending}:${locationFilter}:${statusFilter}:${$currentPage}:${$itemsPerPage}:${searchTermValue}`
	);
	// Not state: entrances read it during the update the view change causes, and
	// it resets on the next frame.
	let justChanged = false;
	let firstViewRun = true;
	$effect.pre(() => {
		void viewKey;
		if (firstViewRun) {
			firstViewRun = false;
			return;
		}
		justChanged = true;
		const frame = requestAnimationFrame(() => {
			justChanged = false;
		});
		return () => cancelAnimationFrame(frame);
	});

	/**
	 * Row entrance: a staggered 10px soft rise on first load, a quicker one with a
	 * tint after a view change, none otherwise.
	 * @param {number} i Position in the list.
	 * @returns {{ y: number, opacity: number, duration: number, delay: number, easing: (t: number) => number, wash?: number }}
	 */
	function rowIn(i) {
		if (!listReady) {
			return {
				y: 10,
				opacity: 0,
				duration: motionDuration(260, reduceMotion),
				delay: reduceMotion ? 0 : Math.min(i * 45, 450),
				easing: cubicOut
			};
		}
		if (justChanged) {
			return {
				y: 8,
				opacity: 0.05,
				duration: motionDuration(260, reduceMotion),
				delay: reduceMotion ? 0 : Math.min(i * 16, 200),
				easing: cubicOut,
				wash: reduceMotion ? 0 : 1
			};
		}
		if (justReordered) {
			return {
				y: 8,
				opacity: 0,
				duration: motionDuration(260, reduceMotion),
				delay: 0,
				easing: cubicOut
			};
		}
		return { y: 0, opacity: 0, duration: 0, delay: 0, easing: cubicOut };
	}

	/**
	 * `fly`'s rise and fade, plus an optional --row-flash tint over the row's own
	 * colour (--row-bg) that fades out with it.
	 * @param {Element} node The entering row.
	 * @param {{ y: number, opacity: number, duration: number, delay: number, easing: (t: number) => number, wash?: number }} params
	 * @returns {{ duration: number, delay: number, easing: (t: number) => number, css: (t: number, u: number) => string }}
	 */
	function rowRise(node, { y, opacity, duration, delay, easing, wash = 0 }) {
		return {
			duration,
			delay,
			easing,
			css: (t, u) =>
				`transform: translateY(${u * y}px); opacity: ${1 - (1 - opacity) * u};` +
				(wash
					? ` background-color: color-mix(in oklab, var(--row-flash) ${(u * wash * 100).toFixed(1)}%, var(--row-bg));`
					: '')
		};
	}

	const sortBy = (column) => {
		if (currentSortColumn === column) {
			sortAscending = !sortAscending;
		} else {
			currentSortColumn = column;
			sortAscending = true;
		}
	};

	const handleSearch = (value) => {
		search.setTerm(value);
		paginationStore.setCurrentPage(1);
	};

	const toggleStatusFilter = (status) => {
		statusFilter = statusFilter === status ? 'all' : status;
		paginationStore.setCurrentPage(1);
	};

	function markShown(id, ...locations) {
		const current = shownLocations[id] ?? {};
		shownLocations[id] = {
			...current,
			...Object.fromEntries(locations.map((location) => [location, true]))
		};
	}

	function notifyOutcome(result, label) {
		notificationStore.showNotification(
			result.status === 'applied'
				? label
				: result.status === 'queued'
					? 'Change saved on this device, pending sync.'
					: 'Change needs attention. Review pending changes.',
			result.status === 'attention' ? 'error' : 'success'
		);
	}
	const changeCount = async (item, amount, location) => {
		const result = await itemStore.changeCount(item.id, amount, location);
		notifyOutcome(result, 'Stock updated successfully!');
		if (result.status === 'applied' || result.status === 'queued') markShown(item.id, location);
		return result;
	};
	const transferStock = async (id, from, to, quantity) => {
		const result = await itemStore.transferStock(id, from, to, quantity);
		notifyOutcome(result, 'Stock transferred successfully!');
		if (result.status === 'applied' || result.status === 'queued') markShown(id, from, to);
		return result;
	};

	/** @type {Element | null} */
	let resetOpener = null;

	/**
	 * The inline confirmation sweeps open from the row's right edge, where the
	 * reset icon sits, so it reads as coming from that button.
	 * @param {Element} _node The confirmation.
	 * @returns {{ duration: number, easing: (t: number) => number, css: (t: number, u: number) => string }}
	 */
	function sweepIn(_node) {
		return {
			duration: motionDuration(260, reduceMotion),
			easing: cubicOut,
			css: (t, u) => `clip-path: inset(0 0 0 ${(u * 100).toFixed(2)}%); opacity: ${0.4 + 0.6 * t};`
		};
	}

	/**
	 * Cancel sweeps the confirmation back to the right; a confirmed reset fades it.
	 * @param {Element} _node The confirmation.
	 * @returns {{ duration: number, easing: (t: number) => number, css: (t: number, u: number) => string }}
	 */
	function sweepOut(_node) {
		if (resetConfirmed) {
			return {
				duration: motionDuration(200, reduceMotion),
				easing: cubicOut,
				css: (t) => `opacity: ${t};`
			};
		}
		return {
			duration: motionDuration(180, reduceMotion),
			easing: cubicIn,
			css: (t, u) => `clip-path: inset(0 0 0 ${(u * 100).toFixed(2)}%); opacity: ${0.4 + 0.6 * t};`
		};
	}

	// The total when the question was asked, so the sub-line can't change mid-save.
	let resetTotal = $state(0);

	const askResetCount = (item) => {
		resetTotal = inspectItemStock(item).total;
		resetOpener = document.activeElement;
		resettingId = item.id;
	};

	// How the open confirmation leaves: Cancel sweeps it back into the reset icon;
	// Reset fades it while the counts roll to 0 underneath.
	let resetConfirmed = false;
	// The row whose reset is saving: its confirmation stays up, buttons locked,
	// so the old counts never flash back before the new ones arrive.
	let resetSavingId = $state(null);
	// The row just reset: a red wash replaces the usual blue flash.
	let justResetId = $state(null);
	/** @type {ReturnType<typeof setTimeout> | undefined} */
	let justResetTimer;

	const cancelReset = () => {
		if (resetSavingId) return;
		resetConfirmed = false;
		resettingId = null;
		if (resetOpener instanceof HTMLElement && resetOpener.isConnected) resetOpener.focus();
		resetOpener = null;
	};

	/**
	 * Resolves once the catalog listener shows the item at 0 (or gone), or after
	 * `ms`. The save can answer before the listener delivers the new count; the
	 * row must not be revealed or re-sorted on its old count.
	 * @param {string} id Item ID.
	 * @param {number} ms Longest wait.
	 * @returns {Promise<boolean>} Whether the row shows 0.
	 */
	const untilShowsZero = (id, ms) =>
		new Promise((resolve) => {
			/** @type {(() => void) | undefined} */
			let unsubscribe;
			let settled = false;
			const finish = (/** @type {boolean} */ zero) => {
				if (settled) return;
				settled = true;
				clearTimeout(timer);
				queueMicrotask(() => unsubscribe?.());
				resolve(zero);
			};
			const timer = setTimeout(() => finish(false), ms);
			unsubscribe = itemStore.subscribe((list) => {
				const current = list.find((row) => row.id === id);
				if (!current || (parseInt(current.count, 10) || 0) === 0) finish(true);
			});
		});

	// Reset stays covered until the save answers and the row's count reads 0, then
	// the confirmation fades to reveal the row at 0, washed red once.
	const confirmReset = async (item) => {
		if (resetSavingId) return;
		resetSavingId = item.id;
		const applied = await doResetCount(item);
		const zero = applied ? await untilShowsZero(item.id, 4000) : false;
		resetConfirmed = true;
		resetSavingId = null;
		resettingId = null;
		resetOpener = null;
		clearTimeout(justResetTimer);
		justResetId = item.id;
		justResetTimer = setTimeout(() => (justResetId = null), 1000);
		// Once the confirmation has faded, re-sort: the row glides to its new place
		// (or out of the filter) while the wash fades. A reset still waiting to sync
		// shows its old confirmed count, so it stays where it is.
		clearTimeout(reorderTimer);
		if (zero) reorderTimer = setTimeout(reorder, reduceMotion ? 0 : 280);
	};

	/** @type {ReturnType<typeof setTimeout> | undefined} */
	let reorderTimer;

	const reorder = async () => {
		justReordered = true;
		reorderTick += 1;
		await tick();
		justReordered = false;
	};

	onDestroy(() => {
		clearTimeout(reorderTimer);
		clearTimeout(justResetTimer);
	});

	// Escape closes the inline confirmation.
	$effect(() => {
		if (!resettingId) return;
		const onKey = (/** @type {KeyboardEvent} */ event) => {
			if (event.key === 'Escape') cancelReset();
		};
		document.addEventListener('keydown', onKey);
		return () => document.removeEventListener('keydown', onKey);
	});

	const handleResetAll = async () => {
		resetAllOpen = false;
		await doResetAll();
	};

	const doResetCount = async (item) => {
		try {
			const result = await itemStore.resetItemCount(item.id);
			notifyOutcome(result, 'All locations reset successfully!');
			return result.status === 'applied';
		} catch (error) {
			notificationStore.showNotification(
				error instanceof Error ? error.message : 'Could not reset the count. Please try again.',
				'error'
			);
		}
	};

	const doResetAll = async () => {
		// Each item's count reset and its ledger record are paired in the same
		// atomic batch by the data layer.
		try {
			const result = await itemStore.resetAllCounts();
			notifyOutcome(result, 'All counts have been reset successfully!');
		} catch (error) {
			notificationStore.showNotification(
				error instanceof Error ? error.message : 'Could not reset all counts. Please try again.',
				'error'
			);
		}
	};
</script>

{#snippet rowBody(item)}
	{@const stock = inspectItemStock(item)}
	{@const stockedLocations = stock.locations.filter(
		(location) => stock.stockByStorage[location] > 0
	).length}
	<div class="c-item">
		<span
			class={['name', { muted: stock.total === 0 }]}
			{@attach tooltip(item.name, { overflowOnly: true })}>{item.name}</span
		>
		{#if stockedLocations > 1}
			<span class="sub">{stock.total} in total</span>
		{/if}
	</div>
	<StockLocationControls
		{item}
		shown={shownLocations[item.id]}
		onshow={(location) => markShown(item.id, location)}
		onchange={changeCount}
		ontransfer={(target) => (transferId = target.id)}
		onreset={askResetCount}
	/>
	{#if resettingId === item.id}
		<div
			class="rconf"
			role="alertdialog"
			aria-labelledby="reset-title-{item.id}"
			aria-describedby="reset-sub-{item.id}"
			in:sweepIn
			out:sweepOut
		>
			<div class="rconf-main">
				<span id="reset-title-{item.id}" class="rconf-title">Reset {item.name} to 0?</span>
				<span id="reset-sub-{item.id}" class="rconf-sub">
					{resetTotal}
					{resetTotal === 1 ? 'unit' : 'units'} · saved to the ledger
				</span>
			</div>
			<div class="rconf-btns">
				<button
					type="button"
					class="quiet-btn"
					disabled={resetSavingId === item.id}
					{@attach (node) => node.focus()}
					onclick={cancelReset}>Cancel</button
				>
				<button
					type="button"
					class="stop-btn"
					disabled={resetSavingId === item.id}
					aria-busy={resetSavingId === item.id}
					onclick={() => confirmReset(item)}
					>{resetSavingId === item.id ? 'Resetting…' : 'Reset'}</button
				>
			</div>
		</div>
	{/if}
{/snippet}

{#snippet sortArrow(column)}
	{#if currentSortColumn === column}
		<svg
			width="12"
			height="12"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			stroke-width="2.6"
			stroke-linecap="round"
			stroke-linejoin="round"
			aria-hidden="true"
		>
			{#if sortAscending}
				<polyline points="6 15 12 9 18 15"></polyline>
			{:else}
				<polyline points="6 9 12 15 18 9"></polyline>
			{/if}
		</svg>
	{/if}
{/snippet}

{#snippet sortButton(column, label)}
	<button
		type="button"
		class="th-btn"
		aria-pressed={currentSortColumn === column}
		aria-label={currentSortColumn === column
			? `Sorted by ${label}, ${sortAscending ? 'ascending' : 'descending'}. Reverse`
			: `Sort by ${label}`}
		onclick={() => sortBy(column)}
	>
		{label}{@render sortArrow(column)}
	</button>
{/snippet}

{#snippet resetIcon()}
	<svg
		width="15"
		height="15"
		viewBox="0 0 24 24"
		fill="none"
		stroke="currentColor"
		stroke-width="2"
		stroke-linecap="round"
		stroke-linejoin="round"
		aria-hidden="true"
		><path d="M20 11a8.1 8.1 0 0 0-15.5-2m-.5-4v4h4"></path><path
			d="M4 13a8.1 8.1 0 0 0 15.5 2m.5 4v-4h-4"
		></path></svg
	>
{/snippet}

{#if itemsLoaded}
	<div class="page-container">
		<StockQueuePanel />

		<header class="page-head" in:fade|global={pageFade}>
			<h1>Adjust stock</h1>
			<p class="summary">
				<span class="summary-count">
					{searchedItemsList.length}
					{itemWord(searchedItemsList.length)}
				</span>
				<span class="sep first-sep" aria-hidden="true">·</span>
				<span
					><span class="summary-units"><AnimatedCount value={totalUnits} /></span> units in stock</span
				>
				{#if lowStockCount > 0 || statusFilter === 'low'}
					<span class="sep" aria-hidden="true">·</span>
					<button
						type="button"
						class="status-link"
						aria-pressed={statusFilter === 'low'}
						{@attach tooltip(
							statusFilter === 'low' ? 'Show all items' : 'Show only items running low'
						)}
						onclick={() => toggleStatusFilter('low')}
					>
						{statusFilter === 'low'
							? `Showing ${lowStockCount} running low`
							: `${lowStockCount} running low`}
					</button>
				{/if}
				{#if outOfStockCount > 0 || statusFilter === 'out'}
					<span class="sep" aria-hidden="true">·</span>
					<button
						type="button"
						class="status-link"
						aria-pressed={statusFilter === 'out'}
						{@attach tooltip(
							statusFilter === 'out' ? 'Show all items' : 'Show only items out of stock'
						)}
						onclick={() => toggleStatusFilter('out')}
					>
						{statusFilter === 'out'
							? `Showing ${outOfStockCount} out of stock`
							: `${outOfStockCount} out of stock`}
					</button>
				{/if}
			</p>
		</header>

		<div class="toolbar" in:fade|global={pageFade}>
			<div class="toolbar-search">
				<SearchBar
					variant="calm"
					placeholder="Search items"
					searchValue={searchTermValue}
					onSearch={handleSearch}
					onClear={() => search.clear()}
				/>
			</div>
			<StockLocationFilter
				variant="calm"
				value={locationFilter}
				onchange={(value) => {
					locationFilter = value;
					paginationStore.setCurrentPage(1);
				}}
			/>
		</div>

		<section
			class="adjust-card"
			aria-label="Items"
			{@attach smoothResize({ content: '.rows-box' })}
		>
			<div class="list-head">
				<span>{@render sortButton('name', 'Item')}</span>
				<span>{@render sortButton('storage', 'Storage')}</span>
				<span class="c-mid">{@render sortButton('count', 'Count')}</span>
				<span class="head-blank"></span>
				<span class="head-blank"></span>
			</div>

			<div class="rows-box">
				<div class="rows-list">
					{#if paginatedItemsList.length === 0}
						<div class="empty" in:fade={{ duration: reduceMotion ? 0 : 150 }}>
							<p>{emptyText}</p>
							{#if statusFilter !== 'all'}
								<button
									type="button"
									class="empty-action"
									onclick={() => toggleStatusFilter(statusFilter)}
								>
									Clear filter
								</button>
							{/if}
						</div>
					{:else}
						{#key viewKey}
							<!-- Rows glide to new places on every page size; `glide` skips rows that
							     stay out of sight, so All rows per page doesn't stutter. -->
							{#each paginatedItemsList as item, i (item.id)}
								<div
									class={['adjust-row', { 'just-reset': justResetId === item.id }]}
									use:flashOnChange={item.count}
									in:rowRise|global={rowIn(i)}
									out:rowOut
									animate:glide
								>
									{@render rowBody(item)}
								</div>
							{/each}
						{/key}
					{/if}
				</div>
			</div>

			<div class="pagination-row">
				<Pagination store={paginationStore} variant="calm" />
				<div class="after">
					{#if anyStock}
						<button type="button" class="reset-all" onclick={() => (resetAllOpen = true)}>
							{@render resetIcon()}
							Reset all counts…
						</button>
					{/if}
				</div>
			</div>
		</section>
	</div>
{:else}
	<TableSkeleton />
{/if}

{#if transferItem}<StockTransferDialog
		item={transferItem}
		ontransfer={transferStock}
		onclose={() => (transferId = null)}
	/>{/if}

<ConfirmModal
	visible={resetAllOpen}
	title="Reset all counts?"
	confirmText="Reset all"
	cancelText="Cancel"
	variant="danger"
	chipIcon="ti-stack-2"
	chipLabel="All items"
	chipFrom={items.length}
	chipTo={0}
	onConfirm={handleResetAll}
	onCancel={() => (resetAllOpen = false)}
>
	This clears every storage location for every item. Offline resets wait to sync; intervening stock
	changes require confirmation again.
</ConfirmModal>

<style>
	.page-container {
		display: flex;
		flex-direction: column;
		gap: 24px;
		width: 100%;
		max-width: 1280px;
		min-height: 100vh;
		margin: 0 auto;
		padding: 40px 32px 64px;
		background: var(--background-color);
	}

	.page-head h1 {
		margin: 0;
		font-size: 28px;
		font-weight: 600;
		letter-spacing: -0.02em;
		line-height: 1.2;
		color: var(--text-color);
	}

	.summary {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		column-gap: 6px;
		margin: 4px 0 0;
		font-size: 14px;
		color: var(--calm-muted);
		font-variant-numeric: tabular-nums;
	}

	.summary .sep {
		color: var(--calm-faint);
	}

	.summary-units {
		color: var(--text-color);
		font-weight: 600;
	}

	/* The running-low and out-of-stock counts double as filter toggles. */
	.status-link {
		min-height: 0;
		padding: 0;
		border: none;
		border-radius: 0;
		background: none;
		color: var(--low-text);
		font: inherit;
		font-weight: 500;
		text-decoration: underline;
		text-decoration-color: color-mix(in srgb, var(--low-text) 35%, var(--background-color));
		text-underline-offset: 3px;
		cursor: pointer;
	}

	.status-link[aria-pressed='true'] {
		text-decoration-thickness: 2px;
		text-decoration-color: var(--low-text);
	}

	.status-link:focus-visible {
		outline: 2px solid var(--add-item-color);
		outline-offset: 2px;
		border-radius: 2px;
	}

	.toolbar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 12px;
	}

	.toolbar-search {
		flex: 1 1 240px;
		min-width: min(240px, 100%);
		max-width: 420px;
	}

	/* Not overflow:hidden — the rows-per-page menu must escape it. */
	.adjust-card {
		display: flex;
		flex-direction: column;
		background: var(--container-bg);
		border: 1px solid var(--calm-border);
		border-radius: 12px;
	}

	.adjust-card:global([data-resizing]) .pagination-row {
		position: sticky;
		bottom: 0;
		margin-top: auto;
		background: var(--container-bg);
	}

	/* Header and rows share one column grid. */
	.list-head,
	.adjust-row {
		display: grid;
		grid-template-columns:
			minmax(0, 26fr) minmax(0, 14fr) minmax(0, 12fr) minmax(0, 24fr)
			minmax(0, 24fr);
		column-gap: 16px;
	}

	.list-head {
		position: relative;
		z-index: 1;
		align-items: center;
		height: 42px;
		padding: 0 20px;
		border-bottom: 1px solid var(--calm-head-line);
		border-radius: 12px 12px 0 0;
		box-shadow: 0 1px 2px var(--calm-head-shadow);
		color: var(--calm-muted);
		font-size: 12.5px;
		font-weight: 500;
	}

	.c-mid {
		display: flex;
		justify-content: center;
	}

	.th-btn {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		min-height: 0;
		padding: 0;
		border: none;
		background: none;
		color: inherit;
		font: inherit;
		cursor: pointer;
	}

	.th-btn[aria-pressed='true'],
	.th-btn:hover {
		color: var(--text-color);
	}

	.th-btn:focus {
		outline: none;
	}

	.th-btn:focus-visible {
		outline: 2px solid var(--add-item-color);
		outline-offset: 2px;
		border-radius: 4px;
	}

	.rows-box {
		overflow-y: auto;
		scrollbar-width: thin;
		scrollbar-color: var(--calm-faint) transparent;
		/* Keep row-glide repaints contained to this box instead of the page. */
		contain: paint;
		/* When rows above the view shift, the browser would scroll to compensate
		   after the glide had measured them, so edge rows jumped. Only the glide
		   moves rows. */
		overflow-anchor: none;
	}

	.rows-list {
		overflow-anchor: none;
	}

	.adjust-row {
		--row-bg: var(--container-bg);
		position: relative;
		align-items: start;
		padding: 8px 20px;
		background: var(--row-bg);
		border-bottom: 1px solid var(--calm-row-line);
	}

	.adjust-row:last-child {
		border-bottom: none;
	}

	/* A just-adjusted row washes once and settles. */
	.adjust-row:global(.is-flashing) {
		animation: row-flash 900ms ease-out;
	}

	@keyframes row-flash {
		from {
			background-color: var(--row-flash);
		}
	}

	/* After a reset: a soft red wash that fades as the row settles at 0, glides to
	   its new place, or leaves. The wash plays on an overlay, not the row: Svelte
	   lifts a leaving row out of the flow (so the rows below glide up under it)
	   only when the row itself has no animation running. Declared after the flash
	   above so it replaces it. The row rides over the rows it passes. */
	.adjust-row.just-reset {
		z-index: 2;
	}

	.adjust-row.just-reset:global(.is-flashing) {
		animation: none;
	}

	.adjust-row.just-reset::after {
		content: '';
		position: absolute;
		inset: 0;
		background: color-mix(in srgb, var(--low-solid) 12%, transparent);
		opacity: 0;
		pointer-events: none;
		animation: row-reset-wash 1000ms cubic-bezier(0.2, 0.8, 0.2, 1);
	}

	@keyframes row-reset-wash {
		from {
			opacity: 1;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.adjust-row:global(.is-flashing),
		.adjust-row.just-reset::after {
			animation: none;
		}
	}

	/* Centred on the row: level with a single location line, and between the lines
	   on a two-location row, like Transfer and reset (the name and "N in total"
	   describe the whole item). */
	.c-item {
		align-self: center;
		min-width: 0;
	}

	.name {
		display: block;
		color: var(--text-color);
		font-size: 15px;
		font-weight: 500;
		line-height: 1.35;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	/* Not `.empty`: that is the empty-state block's class. */
	.name.muted {
		color: var(--calm-muted);
	}

	.sub {
		display: block;
		margin-top: 2px;
		color: var(--calm-muted);
		font-size: 12.5px;
		font-variant-numeric: tabular-nums;
	}

	/* Inline reset confirmation, covering its row. */
	.rconf {
		position: absolute;
		inset: 0;
		z-index: 2;
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 0 20px;
		/* A faint red wash marks it as a destructive question. */
		background: color-mix(in srgb, var(--low-solid) 5%, var(--container-bg));
	}

	/* The text and buttons settle in just behind the sweep. */
	.rconf-main,
	.rconf-btns {
		animation: rconf-rise 240ms 60ms cubic-bezier(0.2, 0.8, 0.2, 1) backwards;
	}

	@keyframes rconf-rise {
		from {
			opacity: 0;
			transform: translateY(6px);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.rconf-main,
		.rconf-btns {
			animation: none;
		}
	}

	.rconf-main {
		flex: 1;
		min-width: 0;
	}

	.rconf-title {
		display: block;
		color: var(--text-color);
		font-size: 15px;
		font-weight: 500;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.rconf-sub {
		display: block;
		color: var(--calm-muted);
		font-size: 12.5px;
		font-variant-numeric: tabular-nums;
	}

	.rconf-btns {
		display: flex;
		flex: none;
		gap: 4px;
	}

	.quiet-btn,
	.stop-btn {
		height: 34px;
		min-height: 0;
		border: none;
		border-radius: 9px;
		font: inherit;
		font-size: 13.5px;
		cursor: pointer;
		transition:
			background-color 0.15s ease-out,
			color 0.15s ease-out;
	}

	.quiet-btn {
		padding: 0 12px;
		background: transparent;
		color: var(--calm-muted);
		font-weight: 500;
	}

	.quiet-btn:hover {
		background: var(--calm-soft);
		color: var(--text-color);
	}

	.stop-btn {
		padding: 0 14px;
		background: color-mix(in srgb, var(--low-solid) 10%, var(--container-bg));
		color: var(--low-text);
		font-weight: 600;
	}

	.stop-btn:hover {
		background: color-mix(in srgb, var(--low-solid) var(--tint-pct), var(--container-bg));
	}

	.quiet-btn:focus-visible,
	.stop-btn:focus-visible,
	.empty-action:focus-visible,
	.reset-all:focus-visible {
		outline: 2px solid var(--add-item-color);
		outline-offset: 1px;
	}

	.empty {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 10px;
		padding: 48px 20px;
		text-align: center;
	}

	.empty p {
		margin: 0;
		color: var(--calm-muted);
		font-size: 14px;
	}

	.empty-action {
		height: 34px;
		min-height: 0;
		padding: 0 12px;
		border: none;
		border-radius: 9px;
		background: var(--calm-soft);
		color: var(--text-color);
		font: inherit;
		font-size: 13.5px;
		font-weight: 500;
		cursor: pointer;
	}

	/* "Reset all counts…" sits centred in the pager row, between the page buttons
	   and the rows-per-page picker, so it costs the page no extra height. */
	.pagination-row {
		position: relative;
		padding: 12px 20px;
		border-top: 1px solid var(--calm-row-line);
	}

	.after {
		position: absolute;
		top: 50%;
		left: 50%;
		transform: translate(-50%, -50%);
	}

	.reset-all {
		display: inline-flex;
		align-items: center;
		gap: 7px;
		height: 36px;
		min-height: 0;
		padding: 0 10px;
		border: none;
		border-radius: 8px;
		background: transparent;
		color: var(--low-text);
		font: inherit;
		font-size: 13px;
		font-weight: 500;
		cursor: pointer;
		transition: background-color 0.15s ease-out;
	}

	.reset-all:hover {
		background: color-mix(in srgb, var(--low-solid) var(--tint-pct), var(--container-bg));
	}

	/* Tablet and desktop: tighter spacing below the navbar (61px) and <main>'s
	   padding, and a rows box fixed at ten one-line rows: longer content scrolls
	   inside it, and a screen too short for it scrolls the page. */
	@media (min-width: 48.0625rem) {
		.page-container {
			min-height: calc(100dvh - 61px - 2rem);
			gap: 16px;
			padding-top: 0;
			padding-bottom: 16px;
		}

		/* A fixed height, whatever the filter, page or row content: ten one-line
		   rows (8px padding top and bottom, a 34px line, a 1px rule). Anything
		   taller, such as two-location items, a newly opened line or a longer
		   page, scrolls inside the box. */
		.rows-box {
			flex: none;
			height: calc(10 * 51px);
		}
	}

	@media (min-width: 1024px) {
		.page-container {
			min-height: calc(100dvh - 61px - 3rem);
		}
	}

	/* Narrow tablets: tighter gutters so the five columns keep their content. */
	@media (min-width: 48.0625rem) and (max-width: 64rem) {
		.page-container {
			padding-left: 20px;
			padding-right: 20px;
		}

		.list-head,
		.adjust-row {
			column-gap: 10px;
			padding-left: 14px;
			padding-right: 14px;
		}
	}

	/* Phones: stacked rows (name, location lines, actions) in a calm card. */
	@media (max-width: 48rem) {
		.page-container {
			gap: 14px;
			padding: 24px 16px 48px;
		}

		.page-head h1 {
			font-size: 24px;
			letter-spacing: -0.025em;
		}

		.summary {
			font-size: 13px;
		}

		.summary-count {
			flex-basis: 100%;
		}

		.first-sep {
			display: none;
		}

		/* The search box pins under the navbar (61px) as the rows scroll; its
		   page-coloured band runs to the screen edges. */
		.toolbar {
			display: contents;
		}

		.toolbar-search {
			position: sticky;
			top: 61px;
			z-index: 20;
			flex: none;
			max-width: none;
			min-width: 0;
			margin: -8px 0;
			padding: 8px 0;
			background: var(--background-color);
			box-shadow:
				-24px 0 0 var(--background-color),
				24px 0 0 var(--background-color);
		}

		:global(main.main-container:has(.adjust-card)) {
			overflow-x: clip;
		}

		.adjust-card {
			border-radius: 14px;
			overflow: clip;
		}

		/* The header becomes a row of sort buttons. */
		.list-head {
			display: flex;
			gap: 20px;
			height: 44px;
			padding: 0 16px;
			box-shadow: none;
			border-bottom-color: var(--calm-row-line);
			border-radius: 14px 14px 0 0;
		}

		.list-head .c-mid {
			display: block;
		}

		.head-blank {
			display: none;
		}

		.th-btn {
			height: 44px;
		}

		.adjust-row {
			display: flex;
			flex-direction: column;
			gap: 8px;
			padding: 12px 16px;
		}

		.c-item {
			align-self: stretch;
		}

		.name {
			white-space: normal;
			overflow-wrap: anywhere;
		}

		.rconf {
			flex-wrap: wrap;
			align-content: center;
			padding: 12px 16px;
		}

		.rconf-title {
			white-space: normal;
			overflow-wrap: anywhere;
		}

		.rconf-btns {
			margin-left: auto;
		}

		.quiet-btn,
		.stop-btn,
		.empty-action {
			height: 44px;
		}

		.pagination-row {
			padding: 12px 12px 12px 16px;
		}

		.after {
			position: static;
			display: flex;
			justify-content: center;
			margin-top: 8px;
			transform: none;
		}

		.reset-all {
			height: 44px;
			padding: 0 14px;
		}
	}
</style>
