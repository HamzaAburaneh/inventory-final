<script>
	import { csvCell } from '../../lib/csv.js';
	import { getEarliestTransactionYear } from '../../lib/transactions';
	import {
		availableYears,
		combineHistoricalTransfers,
		countTransactionsByDay,
		currentSeasonYear
	} from '../../lib/transactionHistory';
	import HistoryTable from '../../components/HistoryTable.svelte';
	import HistoryTypeIcon from '../../components/HistoryTypeIcon.svelte';
	import { formatSigned, memberNames } from '../../lib/historyRows.js';
	import { listMembers } from '../../lib/groups.js';
	import { groupStore } from '../../stores/groupStore.js';
	import { authStore } from '../../stores/authStore.js';
	import { isInventoryMovement } from '../../lib/stockHistory.js';
	import TableSkeleton from '../../components/TableSkeleton.svelte';
	import Pagination from '../../components/Pagination.svelte';
	import SearchBar from '../../components/SearchBar.svelte';
	import { slidingIndicator } from '../../lib/slidingIndicator.js';
	import { tooltip } from '../../lib/tooltip.svelte.js';
	import { getPaginationStore } from '../../stores/paginationStore';
	import { createSearchState } from '../../lib/runes/search.svelte.js';
	import { getSeasonHistory } from '../../lib/runes/seasonHistory.svelte.js';
	import { itemStore } from '../../stores/itemStore';
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { fade } from 'svelte/transition';
	import { prefersReducedMotion } from 'svelte/motion';

	function transactionEvent(transaction) {
		return transaction.event ?? 'countChange';
	}

	// The page shows one CNE season at a time, loaded whole. That keeps the query
	// bounded without truncating anything — every figure below covers the selected
	// season completely, so there is no "these numbers only describe the latest N
	// rows" caveat to explain. It also stays flat as the ledger grows: the largest
	// season on record is ~2,250 rows, and next season's view carries none of this
	// season's.
	// Shared across visits and kept open on leaving (see getSeasonHistory), so a
	// return visit shows the season at once.
	const history = getSeasonHistory();

	// Between fairs this resolves to the last season that actually ran, so opening
	// the page in February shows real data instead of an empty current season.
	const LATEST_SEASON = currentSeasonYear();
	let selectedYear = $state(LATEST_SEASON);
	/** @type {number | null} */
	let earliestYear = $state(null);
	// Until the oldest row is known this offers the latest season alone, so the
	// picker renders immediately rather than popping in.
	const yearOptions = $derived(availableYears(earliestYear, LATEST_SEASON));

	// `ready` reveals the page chrome as soon as the listener is attached (mirrors
	// manageItems' `itemsLoaded`).
	let ready = $state(false);
	let sortNewest = $state(true);
	// View filter: '' (all) | stock add/remove | item lifecycle events.
	let typeFilter = $state('');

	const paginationStore = getPaginationStore('transactionHistory');
	const { currentPage, itemsPerPage, setTotalItems, setCurrentPage } = paginationStore;

	const search = createSearchState();
	const searchTermValue = $derived(search.term);

	// Each filter carries the icon and colour of the rows it produces (`kind`, as
	// historyKind in lib/historyRows.js names them).
	const typeFilters = [
		{ value: '', label: 'All', kind: '' },
		{ value: 'add', label: 'Added', kind: 'add' },
		{ value: 'remove', label: 'Removed', kind: 'remove' },
		{ value: 'itemCreated', label: 'New', kind: 'created' },
		{ value: 'itemDeleted', label: 'Deleted', kind: 'deleted' },
		{ value: 'stockTransfer', label: 'Transfers', kind: 'transfer' },
		{ value: 'vendorMovement', label: 'Vendors', kind: 'vendor' }
	];

	// The type tray's highlight glides to the pressed type, in that type's colour.
	/** @type {Record<string, string>} */
	const TYPE_ACCENTS = {
		add: 'var(--event-add)',
		remove: 'var(--event-remove)',
		created: 'var(--event-create)',
		deleted: 'var(--calm-muted)',
		transfer: 'var(--event-transfer)',
		vendor: 'var(--event-vendor)'
	};
	const typeAccent = $derived(
		TYPE_ACCENTS[typeFilters.find((option) => option.value === typeFilter)?.kind ?? ''] ??
			'var(--add-item-color)'
	);

	const pageFade = $derived({ duration: prefersReducedMotion.current ? 0 : 220 });

	// Replays the rows' quick rise whenever a different set is shown.
	const viewKey = $derived(
		`${selectedYear}:${typeFilter}:${sortNewest}:${$currentPage}:${$itemsPerPage}:${searchTermValue}`
	);

	// The feed delivers the whole season newest first, so "Oldest" is the same rows
	// reversed and switching needs no new query. It is reversed before pairs are
	// combined below, since a combined pair sits where its first side appears.
	const orderedTransactions = $derived(
		sortNewest ? history.transactions : [...history.transactions].reverse()
	);

	// Confirmed historical freezer/fridge moves were logged as two rows on items
	// that have since been merged; show each pair as one transfer of the product
	// that owns both today. The stored rows are unchanged and still go to CSV.
	const displayTransactions = $derived(combineHistoricalTransfers(orderedTransactions, $itemStore));

	// The feed already applied the season and the type filter, so only the
	// search term is left to apply here.
	const filteredTransactions = $derived.by(() => {
		if (!searchTermValue) return displayTransactions;
		const lowerSearchTerm = searchTermValue.toLowerCase();
		return displayTransactions.filter((transaction) =>
			transaction.itemName.toLowerCase().includes(lowerSearchTerm)
		);
	});

	// Summary figures shown in the stat cards, computed over the filtered set so they
	// stay in sync with the active search / type filter.
	const stats = $derived.by(() => {
		let added = 0;
		let removed = 0;
		for (const transaction of filteredTransactions) {
			if (!isInventoryMovement(transaction)) continue;
			const delta = transaction.newCount - transaction.previousCount;
			if (delta > 0) added += delta;
			else removed += delta;
		}
		return { total: filteredTransactions.length, net: added + removed, added, removed };
	});

	// What the header's totals cover, shown from its (i).
	const scopeNote = $derived(
		`Added and removed totals leave out transfers, merges and confirmed historical transfers. Figures cover ${typeFilter || searchTermValue ? 'every matching record' : 'every record'} in the ${selectedYear} season (Aug 15 – Sep 15).`
	);

	$effect(() => {
		setTotalItems(filteredTransactions.length);
	});

	const sortedTransactions = $derived(filteredTransactions);

	// Counted over the whole filtered set, not the current page, so a day header
	// reports that day's real total regardless of page size.
	const dayCounts = $derived(countTransactionsByDay(filteredTransactions));

	const paginatedTransactions = $derived.by(() => {
		if ($itemsPerPage === 'all') {
			return sortedTransactions;
		}
		const startIndex = ($currentPage - 1) * $itemsPerPage;
		const endIndex = startIndex + $itemsPerPage;
		return sortedTransactions.slice(startIndex, endIndex);
	});

	// Members' names, so the By column shows a name instead of an email. Loaded
	// once per workspace; if it fails the rows fall back to the email's name part.
	/** @type {Map<string, string>} */
	let groupNames = $state(new Map());
	$effect(() => {
		const groupId = $groupStore.groupId;
		if (!groupId) return;
		let cancelled = false;
		listMembers(groupId)
			.then((members) => {
				if (!cancelled) groupNames = memberNames(members);
			})
			.catch((error) => console.error('Failed to load member names:', error));
		return () => {
			cancelled = true;
		};
	});

	// The signed-in user's current profile name wins over the one saved at join.
	const names = $derived.by(() => {
		const me = $authStore;
		if (!me?.email || !me.displayName?.trim()) return groupNames;
		const merged = new Map(groupNames);
		merged.set(me.email.toLowerCase(), me.displayName.trim());
		return merged;
	});

	const startSubscription = () => history.show({ year: selectedYear, filter: typeFilter });

	onMount(() => {
		// Links from Analytics open a season and an item's records:
		// ?season=2026&item=Name. Read once; the page owns both afterwards.
		const linkedSeason = Number(page.url.searchParams.get('season'));
		if (Number.isInteger(linkedSeason) && linkedSeason > 0 && linkedSeason <= LATEST_SEASON) {
			selectedYear = linkedSeason;
		}
		const linkedItem = page.url.searchParams.get('item');
		if (linkedItem) search.setTerm(linkedItem);
		startSubscription();
		try {
			// Names merged pairs after their current product; without it they fall
			// back to the removal side's original name.
			itemStore.loadItems();
		} catch (error) {
			console.warn('Items unavailable for history names:', error);
		}
		// Not awaited — one document read that only populates the year picker, and
		// must never delay the rows. Offline it rejects and the picker falls back to
		// the current year alone.
		getEarliestTransactionYear()
			.then((year) => {
				earliestYear = year;
			})
			.catch((error) => {
				console.warn('Earliest transaction year unavailable:', error);
			});
		ready = true;
		// No cleanup: the feed stays open after leaving, like the item catalog, and
		// keeps receiving new rows; sign-out and group changes reset it.
	});

	// A native <select> renders its open list with the OS, not the page — on macOS
	// that is a grey panel with a system-blue highlight that ignores every theme
	// variable. This is a listbox built from ordinary elements so the open state is
	// styled like the rest of the app.
	let seasonOpen = $state(false);
	/** @type {HTMLElement | undefined} */
	let seasonEl = $state();

	/** Move focus onto an option once the list opens, so keyboard use continues. */
	function focusOption(year) {
		requestAnimationFrame(() => {
			seasonEl?.querySelector(`[data-season="${year}"]`)?.focus();
		});
	}

	function openSeasons(focusYear = selectedYear) {
		seasonOpen = true;
		focusOption(focusYear);
	}

	function closeSeasons(returnFocus = true) {
		if (!seasonOpen) return;
		seasonOpen = false;
		if (returnFocus) {
			/** @type {HTMLElement | null | undefined} */
			const trigger = seasonEl?.querySelector('.season-trigger');
			trigger?.focus();
		}
	}

	function onTriggerKeydown(event) {
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault();
			openSeasons();
		} else if (event.key === 'Escape') {
			closeSeasons();
		}
	}

	function onOptionKeydown(event) {
		const options = [...(seasonEl?.querySelectorAll('.season-option') ?? [])];
		const index = options.indexOf(event.currentTarget);
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault();
			const next = event.key === 'ArrowDown' ? index + 1 : index - 1;
			options[Math.max(0, Math.min(options.length - 1, next))]?.focus();
		} else if (event.key === 'Escape') {
			event.preventDefault();
			closeSeasons();
		} else if (event.key === 'Tab') {
			// Tabbing away from the list is a dismissal; don't steal focus back.
			closeSeasons(false);
		}
	}

	// Dismiss on an outside press. Bound only while open, and on pointerdown so the
	// list is gone before a click lands on whatever is underneath.
	$effect(() => {
		if (!seasonOpen) return;
		const onPointerDown = (event) => {
			if (!seasonEl?.contains(event.target)) closeSeasons(false);
		};
		document.addEventListener('pointerdown', onPointerDown);
		return () => document.removeEventListener('pointerdown', onPointerDown);
	});

	function chooseYear(year) {
		closeSeasons();
		if (year === selectedYear) return;
		selectedYear = year;
		setCurrentPage(1);
		startSubscription();
	}

	function handleSearch(value) {
		search.setTerm(value);
		setCurrentPage(1);
	}

	function handleClear() {
		search.clear();
		setCurrentPage(1);
	}

	// Clicking an item's name searches for it, listing every record of that item.
	function pickItem(name) {
		search.setTerm(name);
		setCurrentPage(1);
	}

	function setTypeFilter(value) {
		if (value === typeFilter) return;
		typeFilter = value;
		setCurrentPage(1);
		startSubscription();
	}

	function toggleSort() {
		// No new query: the whole season is already loaded, so reversing it locally
		// still makes "Oldest" mean the oldest of the season, not of a partial set.
		sortNewest = !sortNewest;
		setCurrentPage(1);
	}

	// Export the full filtered/sorted set (not just the current page) as CSV. The
	// whole selected year is already loaded, so this needs no extra reads and the
	// file matches exactly what the page is showing.
	function exportCsv() {
		const header = [
			'Item',
			'Event',
			'Type',
			'Previous',
			'New',
			'Change',
			'Timestamp',
			'User',
			'Transaction ID',
			'Item ID',
			'Location',
			'From location',
			'To location',
			'Quantity',
			'Historical transfer review'
		];
		const rows = sortedTransactions
			.flatMap((transaction) => transaction.sourceTransactions ?? [transaction])
			.map((transaction) => [
				transaction.itemName,
				transactionEvent(transaction),
				transaction.type,
				transaction.previousCount,
				transaction.newCount,
				transaction.newCount - transaction.previousCount,
				new Date(transaction.timestamp).toISOString(),
				transaction.user,
				transaction.id,
				transaction.itemId,
				transaction.location,
				transaction.fromLocation,
				transaction.toLocation,
				transaction.quantity,
				transaction.historicalTransfer ? 'Confirmed historical transfer' : ''
			]);
		const csv = [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\n');
		const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
		const url = URL.createObjectURL(blob);
		const link = document.createElement('a');
		link.href = url;
		link.download = `transaction-history-${selectedYear}.csv`;
		link.click();
		URL.revokeObjectURL(url);
	}
</script>

<svelte:head>
	<title>History</title>
</svelte:head>

{#if !ready}
	<TableSkeleton />
{:else}
	<div class="page-container">
		<header class="page-head" in:fade|global={pageFade}>
			<div class="title-block">
				<h1>History</h1>
				<p class="summary">
					<span class="summary-count">
						{#if searchTermValue || typeFilter}
							{filteredTransactions.length} of {history.transactions.length}
							records in the {selectedYear} season
						{:else}
							{history.transactions.length}
							{history.transactions.length === 1 ? 'record' : 'records'} in the {selectedYear} season
						{/if}
					</span>
					{#if history.received}
						<span class="sep count-sep" aria-hidden="true">·</span>
						<span class="net">net {formatSigned(stats.net)}</span>
						<span class="sep" aria-hidden="true">·</span>
						<span class="pos">{formatSigned(stats.added)} added</span>
						<span class="sep" aria-hidden="true">·</span>
						<span class="neg">{formatSigned(stats.removed)} removed</span>
						<button type="button" class="info-tip" aria-label={scopeNote}>
							<svg
								width="15"
								height="15"
								viewBox="0 0 24 24"
								fill="none"
								stroke="currentColor"
								stroke-width="2"
								stroke-linecap="round"
								aria-hidden="true"
								><circle cx="12" cy="12" r="9.5"></circle><path d="M12 11v5.5"></path><circle
									cx="12"
									cy="7.6"
									r="0.6"
									fill="currentColor"
								></circle></svg
							>
							<span class="tip" aria-hidden="true">{scopeNote}</span>
						</button>
					{:else}
						<span class="sep" aria-hidden="true">·</span>
						<span class="loading">Loading…</span>
					{/if}
				</p>
			</div>
			<button
				type="button"
				class="export-btn export-btn--head"
				onclick={exportCsv}
				disabled={sortedTransactions.length === 0}
			>
				<svg
					width="16"
					height="16"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="2.2"
					stroke-linecap="round"
					stroke-linejoin="round"
					aria-hidden="true"
					><path d="M12 4v11"></path><path d="m7 10 5 5 5-5"></path><path d="M5 20h14"></path></svg
				>
				Export
			</button>
		</header>

		{#if history.indexPending}
			<p class="notice" role="alert">
				This filter needs a database index that is still building. It usually takes a few minutes.
				<button type="button" class="notice-link" onclick={startSubscription}>Retry</button>
			</p>
		{:else if history.loadFailed}
			<p class="notice" role="alert">
				Couldn't load the {selectedYear} season.
				<button type="button" class="notice-link" onclick={startSubscription}>Retry</button>
			</p>
		{/if}

		<div class="toolbar" in:fade|global={pageFade}>
			<div class="toolbar-search">
				<SearchBar
					variant="calm"
					placeholder="Search items"
					searchValue={searchTermValue}
					onSearch={handleSearch}
					onClear={handleClear}
				/>
			</div>
			<div
				class="type-filter"
				role="group"
				aria-label="Filter by change type"
				style:--active-accent={typeAccent}
				{@attach slidingIndicator('.type-btn[aria-pressed="true"]', typeFilter)}
			>
				<span class="tray-indicator" data-sliding-indicator aria-hidden="true"></span>
				{#each typeFilters as option (option.value)}
					<button
						type="button"
						class="type-btn"
						data-kind={option.kind || 'all'}
						aria-pressed={typeFilter === option.value}
						onclick={() => setTypeFilter(option.value)}
					>
						{#if option.kind}
							<span class="type-btn-icon"><HistoryTypeIcon kind={option.kind} size={14} /></span>
						{/if}
						{option.label}
					</button>
				{/each}
			</div>
			<div class="toolbar-end">
				<div class="season-select" bind:this={seasonEl}>
					<button
						type="button"
						class={['season-trigger', { open: seasonOpen }]}
						aria-haspopup="listbox"
						aria-expanded={seasonOpen}
						aria-label={`Season: ${selectedYear}`}
						onclick={() => (seasonOpen = !seasonOpen)}
						onkeydown={onTriggerKeydown}
					>
						<svg
							class="muted-icon"
							width="15"
							height="15"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							stroke-width="2"
							stroke-linecap="round"
							stroke-linejoin="round"
							aria-hidden="true"
							><rect x="3" y="5" width="18" height="16" rx="2"></rect><path d="M16 3v4"></path><path
								d="M8 3v4"
							></path><path d="M3 11h18"></path></svg
						>
						<span>{selectedYear} season</span>
						<svg
							class="muted-icon chevron"
							width="12"
							height="12"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							stroke-width="2"
							aria-hidden="true"><polyline points="6 9 12 15 18 9"></polyline></svg
						>
					</button>
					{#if seasonOpen}
						<div
							class="season-list"
							role="listbox"
							aria-label="Season"
							transition:fade={{ duration: prefersReducedMotion.current ? 0 : 120 }}
						>
							{#each yearOptions as year (year)}
								<button
									type="button"
									role="option"
									class={['season-option', { selected: year === selectedYear }]}
									aria-selected={year === selectedYear}
									data-season={year}
									onclick={() => chooseYear(year)}
									onkeydown={onOptionKeydown}
								>
									<span>{year} season</span>
									{#if year === selectedYear}
										<svg
											width="14"
											height="14"
											viewBox="0 0 24 24"
											fill="none"
											stroke="currentColor"
											stroke-width="2.4"
											stroke-linecap="round"
											stroke-linejoin="round"
											aria-hidden="true"><polyline points="20 6 9 17 4 12"></polyline></svg
										>
									{/if}
								</button>
							{/each}
						</div>
					{/if}
				</div>
				<button
					type="button"
					class="sort-btn"
					onclick={toggleSort}
					aria-label={sortNewest
						? 'Sorted newest first. Switch to oldest first'
						: 'Sorted oldest first. Switch to newest first'}
				>
					<svg
						class={['muted-icon', { flipped: !sortNewest }]}
						width="15"
						height="15"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="2"
						stroke-linecap="round"
						aria-hidden="true"
						><path d="M3 6h18"></path><path d="M6 12h12"></path><path d="M10 18h4"></path></svg
					>
					{sortNewest ? 'Newest first' : 'Oldest first'}
				</button>
				<!-- Icon-only so the full toolbar still fits one desktop row; phones use the
				     header copy above. -->
				<button
					type="button"
					class="export-btn export-btn--bar"
					aria-label="Export CSV"
					{@attach tooltip('Export CSV')}
					onclick={exportCsv}
					disabled={sortedTransactions.length === 0}
				>
					<svg
						width="16"
						height="16"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="2.2"
						stroke-linecap="round"
						stroke-linejoin="round"
						aria-hidden="true"
						><path d="M12 4v11"></path><path d="m7 10 5 5 5-5"></path><path d="M5 20h14"
						></path></svg
					>
				</button>
			</div>
		</div>

		<section class="history-card" aria-label="Records" in:fade|global={pageFade}>
			{#if history.received && filteredTransactions.length === 0}
				<p class="empty-state">No records match.</p>
			{:else}
				<HistoryTable
					transactions={paginatedTransactions}
					{dayCounts}
					{viewKey}
					{sortNewest}
					onToggleSort={toggleSort}
					onPickItem={pickItem}
					{names}
				/>
			{/if}
			<div class="pagination-row">
				<Pagination store={paginationStore} variant="calm" />
			</div>
		</section>
	</div>
{/if}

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

	/* Header: title and summary on the left, Export on the right (as Manage Items). */
	.page-head {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		justify-content: space-between;
		gap: 16px;
	}

	.title-block {
		min-width: 0;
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
		align-items: center;
		column-gap: 6px;
		margin: 4px 0 0;
		font-size: 14px;
		color: var(--calm-muted);
		font-variant-numeric: tabular-nums;
	}

	.summary .sep {
		color: var(--calm-faint);
	}

	.summary .net {
		color: var(--text-color);
		font-weight: 600;
	}

	.summary .pos {
		color: var(--event-add);
		font-weight: 500;
	}

	.summary .neg {
		color: var(--event-remove);
		font-weight: 500;
	}

	/* What the totals cover, on hover or focus of the small (i). */
	.info-tip {
		position: relative;
		display: inline-flex;
		align-items: center;
		align-self: center;
		/* The global button min-height (touch target) made this 44px tall, which
		   lifted the icon above the line of text. */
		min-height: 0;
		margin-left: 2px;
		padding: 0;
		border: 0;
		background: none;
		font: inherit;
		border-radius: 50%;
		color: var(--calm-faint);
		cursor: help;
		outline: none;
	}

	.info-tip:hover,
	.info-tip:focus-visible {
		color: var(--calm-muted);
	}

	.info-tip:focus-visible {
		box-shadow: 0 0 0 2px var(--add-item-color);
	}

	.tip {
		position: absolute;
		left: 50%;
		top: calc(100% + 8px);
		z-index: 60;
		width: 300px;
		max-width: calc(100vw - 32px);
		padding: 8px 10px;
		border-radius: 8px;
		background: var(--text-color);
		color: var(--container-bg);
		font-size: 12px;
		font-weight: 500;
		line-height: 1.45;
		opacity: 0;
		pointer-events: none;
		transform: translate(-50%, -4px);
		transition:
			opacity 0.15s ease,
			transform 0.15s ease;
	}

	.info-tip:hover .tip,
	.info-tip:focus-visible .tip {
		opacity: 1;
		transform: translate(-50%, 0);
	}

	.export-btn {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		height: 40px;
		min-height: 40px;
		padding: 0 16px 0 14px;
		border: none;
		border-radius: 10px;
		/* Manage Items' soft accent tint (.add-btn), not a solid fill. */
		background: color-mix(in srgb, var(--add-item-color) var(--tint-pct), var(--container-bg));
		color: color-mix(in srgb, var(--add-item-color) var(--shade-pct), var(--shade-base));
		font: inherit;
		font-size: 14px;
		font-weight: 500;
		white-space: nowrap;
		cursor: pointer;
		transition:
			background-color 0.15s ease-out,
			transform 0.12s ease-out;
	}

	.export-btn:hover:not(:disabled) {
		background: color-mix(
			in srgb,
			var(--add-item-color) calc(var(--tint-pct) + 8%),
			var(--container-bg)
		);
	}

	/* Desktop: the toolbar's square icon button; the header copy is for phones. */
	.export-btn--head {
		display: none;
	}

	.export-btn--bar {
		flex: none;
		justify-content: center;
		width: 40px;
		padding: 0;
	}

	.export-btn:active:not(:disabled) {
		transform: scale(0.98);
	}

	.export-btn:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}

	.export-btn:focus {
		outline: none;
	}

	.export-btn:focus-visible {
		outline: 2px solid var(--add-item-color);
		outline-offset: 2px;
	}

	.notice {
		margin: 0;
		padding: 10px 14px;
		border-radius: 10px;
		background: color-mix(in srgb, var(--event-remove) var(--tint-pct), var(--container-bg));
		color: var(--low-text);
		font-size: 13px;
	}

	.notice-link {
		min-height: 0;
		margin-left: 6px;
		padding: 0;
		border: none;
		background: none;
		color: inherit;
		font: inherit;
		font-weight: 600;
		text-decoration: underline;
		cursor: pointer;
	}

	/* Toolbar: like Manage Items, it stands on the page above the records card. */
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

	/* Type filter: the Manage Items location tray; the pressed type takes its
	   colour's tint, carried by a highlight that glides between types. */
	.type-filter {
		position: relative;
		display: inline-flex;
		flex-wrap: wrap;
		gap: 2px;
		padding: 3px;
		border-radius: 10px;
		background: var(--calm-soft);
	}

	.tray-indicator {
		position: absolute;
		top: 0;
		left: 0;
		z-index: 0;
		opacity: 0;
		pointer-events: none;
		border-radius: 8px;
		background: var(
			--tray-pill-bg,
			color-mix(in srgb, var(--active-accent) var(--tint-pct), var(--container-bg))
		);
		box-shadow: var(
			--tray-pill-ring,
			0 0 0 1px color-mix(in srgb, var(--active-accent) 35%, var(--container-bg))
		);
		transition:
			transform 280ms cubic-bezier(0.2, 0.8, 0.2, 1),
			width 280ms cubic-bezier(0.2, 0.8, 0.2, 1),
			background-color 200ms ease-out,
			box-shadow 200ms ease-out,
			opacity 160ms ease;
	}

	.tray-indicator:not([data-ready]) {
		transition: opacity 160ms ease;
	}

	@media (prefers-reduced-motion: reduce) {
		.tray-indicator {
			transition: none;
		}
	}

	.type-btn {
		--kind: var(--add-item-color);
		position: relative;
		z-index: 1;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		height: 34px;
		min-height: 0;
		padding: 0 12px;
		border: none;
		border-radius: 8px;
		background: transparent;
		color: var(--calm-muted);
		font: inherit;
		font-size: 13px;
		font-weight: 500;
		white-space: nowrap;
		cursor: pointer;
		transition:
			background-color 0.15s ease-out,
			color 0.15s ease-out,
			box-shadow 0.15s ease-out;
	}

	.type-btn[data-kind='add'] {
		--kind: var(--event-add);
	}
	.type-btn[data-kind='remove'] {
		--kind: var(--event-remove);
	}
	.type-btn[data-kind='created'] {
		--kind: var(--event-create);
	}
	.type-btn[data-kind='deleted'] {
		--kind: var(--calm-muted);
	}
	.type-btn[data-kind='transfer'] {
		--kind: var(--event-transfer);
	}
	.type-btn[data-kind='vendor'] {
		--kind: var(--event-vendor);
	}

	.type-btn-icon {
		display: inline-flex;
		color: var(--kind);
	}

	.type-btn:hover:not([aria-pressed='true']) {
		color: var(--text-color);
		background: color-mix(in srgb, var(--text-color) 5%, var(--calm-soft));
	}

	.type-btn[aria-pressed='true'] {
		color: color-mix(in srgb, var(--kind) var(--shade-pct), var(--shade-base));
		background: var(
			--tray-pill-bg,
			color-mix(in srgb, var(--kind) var(--tint-pct), var(--container-bg))
		);
		box-shadow: var(
			--tray-pill-ring,
			0 0 0 1px color-mix(in srgb, var(--kind) 35%, var(--container-bg))
		);
	}

	/* Pressing keeps the tray's soft hover, so no darker flash before the
	   highlight arrives. */
	.type-btn:active:not([aria-pressed='true']) {
		background: color-mix(in srgb, var(--text-color) 5%, var(--calm-soft));
	}

	/* Once the highlight has landed (slidingIndicator sets [data-gliding]) it
	   draws the pressed fill, so the button drops its own. */
	.type-filter:global([data-gliding]) .type-btn[aria-pressed='true'] {
		background: transparent;
		box-shadow: none;
	}

	.type-btn:focus {
		outline: none;
	}

	.type-btn:focus-visible {
		outline: 2px solid var(--add-item-color);
		outline-offset: 1px;
	}

	.toolbar-end {
		display: flex;
		align-items: center;
		gap: 8px;
		margin-left: auto;
	}

	.season-select {
		position: relative;
	}

	.season-trigger,
	.sort-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 8px;
		height: 40px;
		min-height: 0;
		padding: 0 12px;
		/* The search box's soft borderless fill, so the toolbar reads as one set. */
		border: 1px solid transparent;
		border-radius: 10px;
		background: var(--calm-soft);
		/* Muted like the tray's unpressed types; full text colour on hover/open. */
		color: var(--calm-muted);
		font: inherit;
		font-size: 13px;
		font-weight: 500;
		white-space: nowrap;
		cursor: pointer;
		transition:
			background-color 0.15s ease-out,
			border-color 0.15s ease-out;
	}

	/* Fixed width, so "Oldest first" (narrower) doesn't shift the season button. */
	.sort-btn {
		width: 132px;
	}

	.season-trigger:hover,
	.season-trigger.open,
	.sort-btn:hover {
		color: var(--text-color);
	}

	.season-trigger:hover,
	.sort-btn:hover {
		background: color-mix(in srgb, var(--calm-muted) 8%, var(--calm-soft));
	}

	/* Open, it takes the focused search box's look: card fill, quiet grey edge. */
	.season-trigger.open {
		background: var(--container-bg);
		border-color: color-mix(in srgb, var(--calm-muted) 45%, var(--calm-border));
	}

	.season-trigger:focus,
	.sort-btn:focus {
		outline: none;
	}

	.season-trigger:focus-visible,
	.sort-btn:focus-visible {
		outline: 2px solid var(--add-item-color);
		outline-offset: 1px;
	}

	.muted-icon {
		flex-shrink: 0;
		color: var(--calm-muted);
		transition: transform 0.15s ease-out;
	}

	.season-trigger.open .chevron,
	.muted-icon.flipped {
		transform: rotate(180deg);
	}

	/* The list floats over the page and never pushes it. */
	.season-list {
		position: absolute;
		top: calc(100% + 6px);
		right: 0;
		z-index: 30;
		display: flex;
		flex-direction: column;
		min-width: 100%;
		padding: 4px;
		background: var(--container-bg);
		border: 1px solid var(--calm-border);
		border-radius: 10px;
		box-shadow: var(--nav-dropdown-shadow);
	}

	.season-option {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		height: 36px;
		min-height: 0;
		padding: 0 10px;
		border: none;
		border-radius: 7px;
		background: transparent;
		color: var(--text-color);
		font: inherit;
		font-size: 13px;
		font-weight: 500;
		text-align: left;
		white-space: nowrap;
		cursor: pointer;
	}

	.season-option:hover,
	.season-option:focus-visible {
		outline: none;
		background: var(--calm-soft);
	}

	.season-option.selected {
		background: color-mix(in srgb, var(--add-item-color) var(--tint-pct), var(--container-bg));
		color: color-mix(in srgb, var(--add-item-color) var(--shade-pct), var(--shade-base));
		font-weight: 600;
	}

	/* Not overflow:hidden — the rows-per-page menu must escape it. */
	.history-card {
		display: flex;
		flex-direction: column;
		background: var(--container-bg);
		border: 1px solid var(--calm-border);
		border-radius: 12px;
	}

	.history-card :global(.table-wrapper) {
		border-radius: 0;
	}

	.empty-state {
		margin: 0;
		padding: 48px 20px;
		text-align: center;
		color: var(--calm-muted);
		font-size: 14px;
	}

	.pagination-row {
		padding: 12px 20px;
		border-top: 1px solid var(--calm-row-line);
	}

	/* Tablet and desktop: like Manage Items, the page fills one screen below the
	   navbar (61px) and <main>'s padding, the card takes the height that's left,
	   and only the rows scroll. */
	@media (min-width: 48.0625rem) {
		.page-container {
			min-height: calc(100dvh - 61px - 2rem);
			gap: 16px;
			padding-top: 0;
			padding-bottom: 16px;
		}

		.history-card {
			flex: 1 1 auto;
		}
	}

	@media (min-width: 1024px) {
		.page-container {
			min-height: calc(100dvh - 61px - 3rem);
		}
	}

	/* Phones: controls stand on the page above a records card. */
	@media (max-width: 48rem) {
		.page-container {
			gap: 14px;
			padding: 24px 16px 48px;
		}

		.page-head {
			flex-wrap: nowrap;
			align-items: flex-start;
			gap: 12px;
		}

		.page-head h1 {
			font-size: 24px;
		}

		/* The count gets its own line; the totals go on the next. */
		.summary {
			font-size: 13px;
		}

		.summary-count {
			flex-basis: 100%;
		}

		.count-sep {
			display: none;
		}

		.tip {
			left: auto;
			right: -8px;
			transform: translateY(-4px);
		}

		.info-tip:hover .tip,
		.info-tip:focus-visible .tip {
			transform: none;
		}

		.export-btn--head {
			display: inline-flex;
			flex: none;
			height: 44px;
		}

		.export-btn--bar {
			display: none;
		}

		.toolbar {
			display: contents;
		}

		/* The search box pins under the navbar (61px) as the records scroll; its
		   page-coloured band runs to the screen edges. */
		.toolbar-search {
			position: sticky;
			top: 61px;
			z-index: 20;
			/* The desktop 240px basis would be a height in this column. */
			flex: none;
			max-width: none;
			margin: -8px 0;
			padding: 8px 0;
			min-width: 0;
			background: var(--background-color);
			box-shadow:
				-24px 0 0 var(--background-color),
				24px 0 0 var(--background-color);
		}

		/* Every type shows: the tray's buttons wrap instead of scrolling sideways. */
		.type-filter {
			display: flex;
		}

		.toolbar-end {
			display: grid;
			grid-template-columns: repeat(2, minmax(0, 1fr));
			margin-left: 0;
		}

		.season-trigger,
		.sort-btn {
			width: 100%;
			height: 44px;
			font-size: 14px;
		}

		.season-list {
			left: 0;
		}

		.season-option {
			height: 44px;
			font-size: 14px;
		}

		.history-card {
			overflow: clip;
		}

		.pagination-row {
			padding: 12px 12px 12px 16px;
		}

		/* <main> scrolls sideways, which would stop the search box and day rows
		   from pinning; phones show cards, nothing wider than the screen. */
		:global(main.main-container:has(.history-card)) {
			overflow-x: clip;
		}
	}
</style>
