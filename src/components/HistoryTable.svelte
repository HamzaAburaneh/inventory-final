<script>
	import { onMount } from 'svelte';
	import { cubicOut } from 'svelte/easing';
	import { prefersReducedMotion } from 'svelte/motion';
	import { MediaQuery } from 'svelte/reactivity';
	import Icon from './Icon.svelte';
	import HistoryTypeIcon from './HistoryTypeIcon.svelte';
	import { transactionDayKey } from '../lib/transactionHistory';
	import { locationLabel } from '../lib/stockLocations.js';
	import { getStorageTypeIcon, motionDuration } from '../lib/tableUtils.js';
	import { tooltip } from '../lib/tooltip.svelte.js';
	import {
		historyChange,
		historyKind,
		historyLabel,
		historyStockAfter,
		personLabel
	} from '../lib/historyRows.js';

	// One page of the History ledger: a table on desktop, cards on phones, both
	// grouped under a row per day. `dayCounts` holds each day's total across the
	// whole filtered set (a page only holds part of a day). `viewKey` changes when
	// a different set of rows is shown, which replays the quick rise.
	let {
		transactions = [],
		dayCounts = null,
		viewKey = '',
		sortNewest = true,
		onToggleSort,
		onPickItem,
		names = new Map()
	} = $props();

	// Rows the desktop box always shows without scrolling (the default page size).
	const FIT_ROWS = 10;
	const FALLBACK_ROW_PX = 45;

	function dayLabel(date) {
		const d = new Date(date);
		const today = new Date();
		const yesterday = new Date();
		yesterday.setDate(today.getDate() - 1);
		if (transactionDayKey(d) === transactionDayKey(today)) return 'Today';
		if (transactionDayKey(d) === transactionDayKey(yesterday)) return 'Yesterday';
		return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
	}

	function formatTime(date) {
		return new Date(date).toLocaleString('en-US', {
			hour: 'numeric',
			minute: '2-digit',
			hour12: true
		});
	}

	/** Locations a row names: the move for a transfer, else the one it touched. */
	function rowLocations(transaction) {
		if (historyKind(transaction) === 'transfer') {
			return [transaction.fromLocation, transaction.toLocation].filter(Boolean);
		}
		return transaction.location ? [transaction.location] : [];
	}

	// Only the layout that matches the screen is built (the CSS breakpoint below
	// still hides the other while the query settles), so "All" rows per page
	// doesn't build every row twice.
	const phone = new MediaQuery('max-width: 48rem', false);

	// Long pages ("All" is a whole season) are added in chunks, one per frame,
	// so the first screenful shows at once instead of after every row is built.
	const FIRST_CHUNK = 60;
	const CHUNK = 200;
	let shown = $state(FIRST_CHUNK);
	$effect.pre(() => {
		void transactions;
		shown = FIRST_CHUNK;
	});
	$effect(() => {
		if (shown >= transactions.length) return;
		const frame = requestAnimationFrame(() => {
			shown += CHUNK;
		});
		return () => cancelAnimationFrame(frame);
	});

	// Rows grouped by calendar day, in the page's order, each with what it shows.
	const allGroups = $derived.by(() => {
		const out = [];
		const byKey = new Map();
		let index = 0;
		for (const transaction of transactions) {
			const key = transactionDayKey(transaction.timestamp);
			let group = byKey.get(key);
			if (!group) {
				const total = dayCounts?.get(key) ?? 0;
				group = { key, label: dayLabel(transaction.timestamp), total, rows: [] };
				byKey.set(key, group);
				out.push(group);
			}
			const kind = historyKind(transaction);
			group.rows.push({
				transaction,
				index: index++,
				kind,
				label: historyLabel(transaction),
				change: historyChange(transaction),
				after: historyStockAfter(transaction),
				locations: rowLocations(transaction),
				transfer: kind === 'transfer'
			});
		}
		// Without counts from the page, a day reports the rows it has here.
		for (const group of out) group.total ||= group.rows.length;
		return out;
	});

	// The groups as far as `shown` rows. Whole groups keep their identity, so
	// each new chunk only adds rows instead of touching the ones already built.
	const groups = $derived.by(() => {
		if (shown >= transactions.length) return allGroups;
		const out = [];
		let left = shown;
		for (const group of allGroups) {
			if (left <= 0) break;
			out.push(group.rows.length <= left ? group : { ...group, rows: group.rows.slice(0, left) });
			left -= group.rows.length;
		}
		return out;
	});

	/**
	 * Keeps the scroll box at least as tall as the header plus ten rows and the
	 * day rows among them, measured from the real rows, so 5- or 10-row pages
	 * never scroll; only longer pages do. Sets `--fit-rows` on the box's wrapper.
	 * @param {HTMLElement} node The scroll box.
	 * @returns {() => void} Cleanup.
	 */
	function fitRows(node) {
		const table = node.querySelector('table');
		const target = node.parentElement;
		if (!table || !target || typeof ResizeObserver === 'undefined') return () => {};
		const update = () => {
			// Phones show cards and hide the box: no minimum there.
			if (node.offsetParent === null) {
				target.style.removeProperty('--fit-rows');
				return;
			}
			const height = (/** @type {Element} */ el) => el.getBoundingClientRect().height;
			const head = table.tHead ? height(table.tHead) : 0;
			let body = 0;
			let dataRows = 0;
			let plainRow = Infinity;
			for (const tbody of Array.from(table.tBodies)) {
				for (const row of Array.from(tbody.rows)) {
					if (dataRows >= FIT_ROWS) break;
					const h = height(row);
					body += h;
					if (row.classList.contains('row')) {
						dataRows += 1;
						plainRow = Math.min(plainRow, h);
					}
				}
			}
			if (!Number.isFinite(plainRow)) plainRow = FALLBACK_ROW_PX;
			body += (FIT_ROWS - dataRows) * plainRow;
			const hBar = node.offsetHeight - node.clientHeight;
			target.style.setProperty('--fit-rows', `${Math.ceil(head + body + hBar)}px`);
		};
		const observer = new ResizeObserver(update);
		observer.observe(table);
		window.addEventListener('resize', update);
		update();
		return () => {
			observer.disconnect();
			window.removeEventListener('resize', update);
		};
	}

	// The staggered 10px soft rise plays on first load; a new view (filter,
	// search, season, sort, page) plays the quicker one with a brief tint, as on
	// Manage Items. `justChanged` resets on the next frame.
	let mounted = $state(false);
	onMount(() => {
		mounted = true;
	});
	let justChanged = false;
	let firstRun = true;
	$effect.pre(() => {
		void viewKey;
		if (firstRun) {
			firstRun = false;
			return;
		}
		justChanged = true;
		const frame = requestAnimationFrame(() => {
			justChanged = false;
		});
		return () => cancelAnimationFrame(frame);
	});

	const ANIMATED_ROWS = 30;

	/**
	 * @param {number} i Position on the page.
	 * @returns {{ y: number, opacity: number, duration: number, delay: number, wash: number }}
	 */
	function rowIn(i) {
		const reduce = prefersReducedMotion.current;
		// Only the rows in view animate: with "All" rows per page, thousands of
		// rows each running a rise would stall the switch.
		if (i >= ANIMATED_ROWS) return { y: 0, opacity: 0, duration: 0, delay: 0, wash: 0 };
		if (!mounted) {
			return {
				// Tight stagger: a 10-row page has fully risen by ~0.38 s, so
				// opening History feels as quick as the other pages.
				y: 10,
				opacity: 0,
				duration: motionDuration(220, reduce),
				delay: reduce ? 0 : Math.min(i * 18, 160),
				wash: 0
			};
		}
		if (justChanged) {
			return {
				y: 8,
				opacity: 0.05,
				duration: motionDuration(260, reduce),
				delay: reduce ? 0 : Math.min(i * 16, 200),
				wash: reduce ? 0 : 1
			};
		}
		return { y: 0, opacity: 0, duration: 0, delay: 0, wash: 0 };
	}

	/**
	 * Rise and fade in, with an optional tint of --row-flash that fades out.
	 * @param {Element} node The entering row or card.
	 * @param {{ y: number, opacity: number, duration: number, delay: number, wash: number }} params
	 * @returns {{ duration: number, delay: number, easing: (t: number) => number, css: (t: number, u: number) => string }}
	 */
	function rowRise(node, { y, opacity, duration, delay, wash }) {
		return {
			duration,
			delay,
			easing: cubicOut,
			css: (t, u) =>
				`transform: translateY(${u * y}px); opacity: ${1 - (1 - opacity) * u};` +
				(wash
					? ` background-color: color-mix(in oklab, var(--row-flash) ${(u * wash * 100).toFixed(1)}%, var(--row-bg));`
					: '')
		};
	}
</script>

{#snippet locationTags(row)}
	{#if row.locations.length}
		<span class="locs">
			{#each row.locations as location, i (i)}
				{#if i > 0}
					<svg
						class="loc-arrow"
						width="13"
						height="13"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="2.2"
						stroke-linecap="round"
						stroke-linejoin="round"
						aria-label="to"
						role="img"><path d="M5 12h14"></path><path d="m13 6 6 6-6 6"></path></svg
					>
				{/if}
				<span class="loc" data-location={location}>
					<Icon name={getStorageTypeIcon(location)} size={13} class="loc-icon" />
					{locationLabel(location)}
				</span>
			{/each}
		</span>
	{:else}
		<span class="none" aria-label="No location">—</span>
	{/if}
{/snippet}

{#snippet itemButton(row)}
	<button
		type="button"
		class="item-link"
		{@attach tooltip('Show all history')}
		onclick={() => onPickItem?.(row.transaction.itemName)}>{row.transaction.itemName}</button
	>
{/snippet}

{#if !phone.current}
	<div class="table-wrapper">
		<div class="table-scroll" {@attach fitRows}>
			<table class="history-table">
				<thead>
					<tr>
						<th class="time-col" aria-sort={sortNewest ? 'descending' : 'ascending'}>
							<button type="button" class="sort-btn" onclick={() => onToggleSort?.()}>
								Time
								<svg
									class={['sort-chevron', { up: !sortNewest }]}
									width="12"
									height="12"
									viewBox="0 0 24 24"
									fill="none"
									stroke="currentColor"
									stroke-width="2.25"
									stroke-linecap="round"
									stroke-linejoin="round"
									aria-hidden="true"><polyline points="6 9 12 15 18 9"></polyline></svg
								>
							</button>
						</th>
						<th class="item-col">Item</th>
						<th class="type-col">Type</th>
						<th class="loc-col">Location</th>
						<th class="num change-col">Change</th>
						<th class="num after-col">Stock after</th>
						<th class="by-col">By</th>
					</tr>
				</thead>
				{#key viewKey}
					{#each groups as group (group.key)}
						<tbody>
							<tr class="day-row">
								<th colspan="7" scope="colgroup" class="day-cell">
									{group.label}
									<span class="day-count"
										>{group.total} {group.total === 1 ? 'record' : 'records'}</span
									>
								</th>
							</tr>
							{#each group.rows as row (row.transaction.id)}
								<tr class="row" in:rowRise|global={rowIn(row.index)}>
									<td class="time">{formatTime(row.transaction.timestamp)}</td>
									<td class="item">{@render itemButton(row)}</td>
									<td>
										<span class="type" data-kind={row.kind}>
											<span class="type-icon"><HistoryTypeIcon kind={row.kind} /></span>
											<span class="type-label">{row.label}</span>
										</span>
									</td>
									<td>{@render locationTags(row)}</td>
									<td class={['num', 'change', row.change.tone]}>{row.change.text}</td>
									<td class={['num', 'after', { zero: row.after === 0, none: row.after === null }]}
										>{row.after ?? '—'}</td
									>
									<td class="by" {@attach tooltip(row.transaction.user)}
										>{personLabel(row.transaction.user, names)}</td
									>
								</tr>
							{/each}
						</tbody>
					{/each}
				{/key}
			</table>
		</div>
	</div>
{/if}

<!-- Phones: the same rows as cards, under a day row that pins below the
     page's sticky search box. -->
{#if phone.current}
	<div class="cards">
		{#key viewKey}
			{#each groups as group (group.key)}
				<section class="card-group" aria-label={group.label}>
					<h2 class="card-day">
						{group.label}
						<span class="day-count">{group.total} {group.total === 1 ? 'record' : 'records'}</span>
					</h2>
					{#each group.rows as row (row.transaction.id)}
						<div class="card" in:rowRise|global={rowIn(row.index)}>
							<div class="card-main">
								{@render itemButton(row)}
								<div class="card-meta">
									<span class="type" data-kind={row.kind}>
										<span class="type-icon"><HistoryTypeIcon kind={row.kind} /></span>
										<span class="type-label">{row.label}</span>
									</span>
									{@render locationTags(row)}
								</div>
								<div class="card-when">
									{formatTime(row.transaction.timestamp)}<span class="dot" aria-hidden="true"
										>·</span
									><span class="card-user" {@attach tooltip(row.transaction.user)}
										>{personLabel(row.transaction.user, names)}</span
									>
								</div>
							</div>
							<div class="card-side">
								<span class={['change', row.change.tone]}>{row.change.text}</span>
								{#if row.after !== null}
									<span class="left">{row.after} left</span>
								{/if}
							</div>
						</div>
					{/each}
				</section>
			{/each}
		{/key}
	</div>
{/if}

<style>
	/* ── Desktop table ─────────────────────────── */
	.table-wrapper {
		position: relative;
		width: 100%;
		overflow: hidden;
		border-radius: 12px 12px 0 0;
		display: flex;
		flex-direction: column;
	}

	/* Same sizing as Manage Items: the box fills the card, never shorter than
	   the header plus ten rows (--fit-rows), and only longer pages scroll. */
	@media (min-width: 48.0625rem) {
		.table-wrapper,
		.table-scroll {
			flex: 1 1 0;
			min-height: var(--fit-rows, 18.8rem);
		}
	}

	.table-scroll {
		width: 100%;
		overflow: auto;
		scrollbar-width: thin;
		scrollbar-color: var(--calm-faint) transparent;
		contain: paint;
	}

	.history-table {
		width: 100%;
		min-width: 64rem;
		table-layout: fixed;
		border-collapse: separate;
		border-spacing: 0;
		font-size: 14px;
	}

	.history-table thead th {
		position: sticky;
		top: 0;
		z-index: 3;
		padding: 10px 16px;
		background: var(--container-bg);
		border-bottom: 1px solid var(--calm-head-line);
		color: var(--calm-muted);
		font-size: 12px;
		font-weight: 500;
		line-height: 18px;
		text-align: left;
		white-space: nowrap;
	}

	.time-col {
		width: 9%;
	}
	.item-col {
		width: 27%;
	}
	.type-col {
		width: 15%;
	}
	.loc-col {
		width: 17%;
	}
	.change-col {
		width: 9%;
	}
	.after-col {
		width: 10%;
	}
	.by-col {
		width: 13%;
	}

	.history-table thead th.time-col {
		padding-left: 20px;
	}

	.history-table thead th.by-col {
		padding: 10px 20px 10px 28px;
	}

	.history-table th.num,
	.history-table td.num {
		text-align: right;
	}

	.sort-btn {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		min-height: 0;
		margin: 0;
		padding: 0;
		border: none;
		background: none;
		color: var(--text-color);
		font: inherit;
		cursor: pointer;
	}

	.sort-btn:focus {
		outline: none;
	}

	.sort-btn:focus-visible {
		outline: 2px solid var(--add-item-color);
		outline-offset: 2px;
		border-radius: 4px;
	}

	.sort-chevron {
		transition: transform 0.15s ease-out;
	}

	.sort-chevron.up {
		transform: rotate(180deg);
	}

	/* Day row: pins under the column header while its rows scroll past. Each day
	   is its own <tbody>, so the next day's row pushes it away. */
	.day-cell {
		position: sticky;
		top: 39px;
		z-index: 2;
		padding: 7px 20px;
		background: color-mix(in srgb, var(--calm-soft) 55%, var(--container-bg));
		border-bottom: 1px solid var(--calm-row-line);
		color: var(--text-color);
		font-size: 12px;
		font-weight: 600;
		line-height: 18px;
		text-align: left;
	}

	.day-count {
		padding-left: 8px;
		color: var(--calm-muted);
		font-weight: 400;
	}

	.row {
		--row-bg: var(--container-bg);
		background-color: var(--row-bg);
		transition: background-color 0.12s ease-out;
	}

	.row:hover {
		background-color: color-mix(in srgb, var(--text-color) 3%, var(--container-bg));
	}

	.row td {
		padding: 10px 16px;
		border-bottom: 1px solid var(--calm-row-line);
		color: var(--text-color);
		line-height: 24px;
		vertical-align: middle;
	}

	/* The pagination row's top border closes the table: no doubled line. */
	.history-table tbody:last-of-type .row:last-child td {
		border-bottom: none;
	}

	.row td.time {
		padding-left: 20px;
		color: var(--calm-muted);
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}

	.row td.item {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.row td.by {
		padding: 10px 20px 10px 28px;
		color: var(--calm-muted);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.change {
		font-weight: 600;
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}

	.change.pos {
		color: var(--event-add);
	}
	.change.neg {
		color: var(--event-remove);
	}
	.change.muted {
		color: var(--calm-muted);
	}

	.row td.after {
		font-variant-numeric: tabular-nums;
	}

	.row td.after.zero,
	.row td.after.none {
		color: var(--calm-faint);
	}

	/* ── Shared pieces ─────────────────────────── */
	.item-link {
		max-width: 100%;
		min-height: 0;
		margin: 0;
		padding: 0;
		border: none;
		border-radius: 4px;
		background: none;
		color: var(--text-color);
		font: inherit;
		font-weight: 500;
		text-align: left;
		text-underline-offset: 3px;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		cursor: pointer;
	}

	.item-link:hover {
		text-decoration: underline;
	}

	.item-link:focus {
		outline: none;
	}

	.item-link:focus-visible {
		outline: 2px solid var(--add-item-color);
		outline-offset: 2px;
	}

	.type {
		--kind: var(--calm-muted);
		display: inline-flex;
		align-items: center;
		gap: 7px;
		color: var(--text-color);
		font-size: 13.5px;
		white-space: nowrap;
	}

	.type[data-kind='add'] {
		--kind: var(--event-add);
	}
	.type[data-kind='remove'] {
		--kind: var(--event-remove);
	}
	.type[data-kind='created'] {
		--kind: var(--event-create);
	}
	.type[data-kind='transfer'] {
		--kind: var(--event-transfer);
	}
	.type[data-kind='vendor'] {
		--kind: var(--event-vendor);
	}

	.type-icon {
		display: inline-flex;
		flex-shrink: 0;
		color: var(--kind);
	}

	.type-label {
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.locs {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		white-space: nowrap;
	}

	.loc {
		--loc: var(--calm-muted);
		display: inline-flex;
		align-items: center;
		gap: 6px;
		height: 24px;
		padding: 0 9px 0 7px;
		border-radius: 7px;
		background: color-mix(in srgb, var(--loc) var(--tint-pct), var(--container-bg));
		color: color-mix(in srgb, var(--loc) var(--shade-pct), var(--shade-base));
		font-size: 12.5px;
		font-weight: 600;
		line-height: 1;
	}

	.loc[data-location='Freezer'] {
		--loc: var(--location-freezer);
	}
	.loc[data-location='Refrigerator'] {
		--loc: var(--location-fridge);
	}
	.loc[data-location='Dry Storage'] {
		--loc: var(--location-dry);
	}

	.loc :global(.loc-icon) {
		flex-shrink: 0;
		color: var(--loc);
	}

	.loc-arrow {
		flex-shrink: 0;
		color: var(--calm-faint);
	}

	.none {
		color: var(--calm-faint);
	}

	/* ── Phone cards ───────────────────────────── */
	.cards {
		display: none;
	}

	@media (max-width: 48rem) {
		.table-wrapper {
			display: none;
		}

		.cards {
			display: block;
		}

		/* Pins under the navbar (61px) and the page's sticky search band (56px). */
		.card-day {
			position: sticky;
			top: 117px;
			z-index: 2;
			display: flex;
			align-items: baseline;
			gap: 0;
			margin: 0;
			padding: 8px 16px;
			background: color-mix(in srgb, var(--calm-soft) 55%, var(--container-bg));
			border-bottom: 1px solid var(--calm-row-line);
			color: var(--text-color);
			font-size: 12.5px;
			font-weight: 600;
			line-height: 18px;
		}

		.card {
			--row-bg: var(--container-bg);
			display: flex;
			align-items: flex-start;
			gap: 12px;
			padding: 12px 16px;
			border-bottom: 1px solid var(--calm-row-line);
			background-color: var(--row-bg);
		}

		.card-group:last-child .card:last-child {
			border-bottom: none;
		}

		.card-main {
			flex: 1;
			min-width: 0;
			display: flex;
			flex-direction: column;
			align-items: flex-start;
			gap: 5px;
		}

		.card-main .item-link {
			font-size: 15px;
			line-height: 1.35;
		}

		.card-meta {
			display: flex;
			flex-wrap: wrap;
			align-items: center;
			gap: 6px 8px;
		}

		.card-meta .type {
			font-size: 13px;
		}

		.card-meta .loc {
			height: 22px;
			padding: 0 8px 0 6px;
			border-radius: 6px;
			font-size: 12px;
		}

		.card-when {
			max-width: 100%;
			color: var(--calm-muted);
			font-size: 12.5px;
			overflow: hidden;
			text-overflow: ellipsis;
			white-space: nowrap;
		}

		.dot {
			padding: 0 6px;
			color: var(--calm-faint);
		}

		.card-side {
			flex: none;
			display: flex;
			flex-direction: column;
			align-items: flex-end;
			gap: 3px;
			padding-top: 1px;
			font-variant-numeric: tabular-nums;
		}

		.card-side .change {
			font-size: 15px;
		}

		.left {
			color: var(--calm-muted);
			font-size: 12.5px;
			white-space: nowrap;
		}
	}
</style>
