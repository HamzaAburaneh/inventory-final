<script>
	import { onMount } from 'svelte';
	import { fly } from 'svelte/transition';
	import { flip } from 'svelte/animate';
	import { cubicIn, cubicOut } from 'svelte/easing';
	import { prefersReducedMotion } from 'svelte/motion';
	import { motionDuration, rowExitDuration, isLowStock } from '../lib/tableUtils.js';
	import TableHeader from './TableHeader.svelte';
	import TableCell from './TableCell.svelte';
	import ItemCardMobile from './ItemCardMobile.svelte';
	import ItemSheetMobile from './ItemSheetMobile.svelte';
	import DeleteModal from './DeleteModal.svelte';
	import Tooltip from './Tooltip.svelte';

	let {
		paginatedItems = [],
		onEdit,
		onDelete,
		boothsById = {},
		sortBy,
		currentSortColumn,
		sortAscending,
		viewKey = '',
		emptyText = 'No items match.'
	} = $props();

	let deletingItemId = $state(null);
	let visibleItems = $derived(paginatedItems.filter((item) => item.id !== deletingItemId));
	let isDeleting = $derived(deletingItemId !== null);
	let showDeleteConfirm = $state(false);
	let itemToDelete = $state(null);
	let tooltipText = $state('');
	let tooltipX = $state(0);
	let tooltipY = $state(0);
	let showTooltip = $state(false);

	// Rows the box always shows without scrolling (the default page size).
	const FIT_ROWS = 10;
	const FALLBACK_ROW_PX = 52;

	/**
	 * Keeps the scroll box at least as tall as the header plus ten rows, measured
	 * from the real rows (booth tags can wrap a row taller), so 5- or 10-row pages
	 * never scroll; only longer pages do. Sets `--fit-rows` on the box's wrapper,
	 * which both use as their minimum height.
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
			// Exact (fractional) heights: rounded offsetHeights could add up a pixel
			// short and leave a scrollbar on a page of exactly ten rows.
			const height = (/** @type {Element} */ el) => el.getBoundingClientRect().height;
			const head = table.tHead ? height(table.tHead) : 0;
			const rows = Array.from(table.tBodies[0]?.rows ?? [])
				.slice(0, FIT_ROWS)
				.map(height);
			// Fewer than ten rows (5 per page, a search): pad with single-line rows,
			// so 5 per page is exactly as tall as the same page at 10.
			const plainRow = rows.length ? Math.min(...rows) : FALLBACK_ROW_PX;
			const body = rows.reduce((sum, h) => sum + h, 0) + (FIT_ROWS - rows.length) * plainRow;
			// Include a horizontal scrollbar, if the table is wider than the box.
			const hBar = node.offsetHeight - node.clientHeight;
			target.style.setProperty('--fit-rows', `${Math.ceil(head + body + hBar)}px`);
		};
		const observer = new ResizeObserver(update);
		observer.observe(table);
		// Crossing the phone breakpoint shows or hides the box.
		window.addEventListener('resize', update);
		update();
		return () => {
			observer.disconnect();
			window.removeEventListener('resize', update);
		};
	}

	// The full staggered 10px rise plays only on the initial mount; later views
	// get the quicker rise in rowIn (see the {#each} comment).
	let mounted = $state(false);
	onMount(() => {
		mounted = true;
	});

	// Every sort plays the same short soft rise over the rows in their new order
	// (the list is re-keyed by the sort, below). Letting rows glide to their new
	// places instead looked different per column: a column full of ties (Count,
	// Booths) leaves most rows where they were, one with distinct values (Unit
	// cost) moves them all. Rows start part-visible so the table never blanks.
	// `justSorted` is not state: entrances read it during the update the sort
	// causes, and it resets on the next frame.
	// `viewKey` comes from the page: the other switches that show a different set
	// of rows (location filter, page number) play the same rise.
	const sortKey = $derived(`${currentSortColumn}:${sortAscending}:${viewKey}`);
	let justSorted = false;
	let firstSortRun = true;
	$effect.pre(() => {
		void sortKey;
		if (firstSortRun) {
			firstSortRun = false;
			return;
		}
		justSorted = true;
		const frame = requestAnimationFrame(() => {
			justSorted = false;
		});
		return () => cancelAnimationFrame(frame);
	});

	/**
	 * Entrance for a row or card: a staggered soft rise on first load, a quicker
	 * one after a sort, filter, search or page change (all re-key the list), and
	 * none otherwise (e.g. a live data update).
	 * @param {number} i Position in the list.
	 * @returns {{ y: number, opacity: number, duration: number, delay: number, easing: (t: number) => number, wash?: number }}
	 */
	function rowIn(i) {
		const reduce = prefersReducedMotion.current;
		if (!mounted) {
			return {
				y: 10,
				opacity: 0,
				duration: motionDuration(260, reduce),
				delay: reduce ? 0 : Math.min(i * 45, 450),
				easing: cubicOut
			};
		}
		if (justSorted) {
			return {
				// Starts near-transparent and a little lower, with a soft tint
				// (--row-flash: blue in light mode, neutral grey in dark) that shows
				// at once and fades out. The instant tint is what makes the change
				// feel quick; without it the rows seem to lag in.
				y: 8,
				opacity: 0.05,
				duration: motionDuration(260, reduce),
				delay: reduce ? 0 : Math.min(i * 16, 200),
				easing: cubicOut,
				wash: reduce ? 0 : 1
			};
		}
		return { y: 0, opacity: 0, duration: 0, delay: 0, easing: cubicOut };
	}

	/**
	 * Row entrance: `fly`'s rise and fade, plus an optional tint (`wash`, 0–1) of
	 * --row-flash over the row's own colour (--row-bg) that fades out with it.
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

	/**
	 * How long a row glides to its new place within one view (e.g. after an edit).
	 * @param {number} distance Pixels the row moves.
	 * @returns {number} Duration in ms.
	 */
	function flipDuration(distance) {
		return prefersReducedMotion.current ? 0 : Math.min(Math.sqrt(distance) * 30, 300);
	}

	// Phones: rows sit under group heads, a pinned first letter when sorted by
	// name (like History's day rows), otherwise one head naming the order. Groups
	// split wherever the letter changes, so a location filter's stocked-first
	// order can list a letter twice; ids stay unique for the keyed each.
	const SORT_HEADS = {
		count: ['Sorted by count, lowest first', 'Sorted by count, highest first'],
		totalValue: ['Sorted by value, lowest first', 'Sorted by value, highest first'],
		lowCount: ['Sorted by low alert, lowest first', 'Sorted by low alert, highest first'],
		cost: ['Sorted by unit cost, lowest first', 'Sorted by unit cost, highest first'],
		stockByStorage: ['Sorted by location', 'Sorted by location'],
		booths: ['Sorted by booths', 'Sorted by booths'],
		lowFirst: ['Running low first', 'Running low first']
	};
	const letterOf = (/** @type {string} */ name) => {
		const first = String(name ?? '')
			.trim()
			.charAt(0)
			.toUpperCase();
		return /[A-Z]/.test(first) ? first : '#';
	};
	const mobileGroups = $derived.by(() => {
		/** @type {{ id: string, label: string, rows: { item: any, i: number }[] }[]} */
		const groups = [];
		const byName = currentSortColumn === 'name';
		const head = byName ? '' : (SORT_HEADS[currentSortColumn]?.[sortAscending ? 0 : 1] ?? 'Sorted');
		visibleItems.forEach((item, i) => {
			const label = byName ? letterOf(item.name) : head;
			let group = groups.at(-1);
			if (!group || group.label !== label) {
				group = { id: `${label}:${groups.length}`, label, rows: [] };
				groups.push(group);
			}
			group.rows.push({ item, i });
		});
		return groups;
	});

	// The item sheet follows the live item, so an edit shows at once; it closes
	// if the item leaves the page.
	let sheetId = $state(null);
	const sheetItem = $derived(
		sheetId == null ? null : (paginatedItems.find((item) => item.id === sheetId) ?? null)
	);

	function handleTooltipShow(event) {
		// Hover tooltips don't make sense on touch screens — mouseenter fires on
		// tap but mouseleave never comes, leaving the tooltip stuck on screen.
		if (window.matchMedia('(hover: none)').matches) return;
		const button = event.currentTarget;
		const rect = button.getBoundingClientRect();
		const scrollX = window.pageXOffset || document.documentElement.scrollLeft;
		const scrollY = window.pageYOffset || document.documentElement.scrollTop;

		tooltipX = rect.left + scrollX + rect.width / 2;
		tooltipY = rect.top + scrollY - 8;
		tooltipText = button.dataset.tooltip;
		showTooltip = true;
	}

	function handleTooltipHide() {
		showTooltip = false;
	}

	function handleDelete(id, itemName) {
		itemToDelete = { id, name: itemName };
		showDeleteConfirm = true;
	}

	function handleEdit(id, field, oldValue) {
		onEdit(id, field, oldValue);
	}

	async function confirmDelete() {
		const scrollPos = window.pageYOffset || document.documentElement.scrollTop;

		if (itemToDelete) {
			deletingItemId = itemToDelete.id;
			await onDelete(itemToDelete.id);
			deletingItemId = null;
		}
		showDeleteConfirm = false;
		itemToDelete = null;

		setTimeout(() => {
			window.scrollTo(0, scrollPos);
		}, 100);
	}

	function cancelDelete() {
		showDeleteConfirm = false;
		itemToDelete = null;
	}
</script>

<div class="table-wrapper">
	<div class="table-scroll" {@attach fitRows}>
		<table class="custom-table">
			<TableHeader {sortBy} {currentSortColumn} {sortAscending} />
			<tbody>
				<!--
					Within one view the each is keyed by item id, so a row that only
					changes or moves glides to its new position via animate:flip. Rows
					leave in 0ms (rowExitDuration — a visible exit would make Svelte pin
					the outroing <tr> with position: absolute, blockifying it and
					collapsing its columns mid-flip). A sort, filter, search or page change
					re-keys the list ({#key sortKey}, viewKey includes the search text) so
					each plays the same quick soft rise (rowIn).
					Deletes are the only animated exit (sink + fade, ease-in).

					Motion system: "soft rise" — on first load rows fade in while rising
					10px into place (ease-out), staggered 45ms apart (capped at 450ms).
					After mount, entering rows appear at once: the rows they replace leave
					in 0ms, so fading the newcomers in from nothing made the whole table
					blink on every filter, search or page change. The card eases to its
					new height instead (smoothResize on the page). |global is required so
					the entrance plays on initial load, when the rows are created together
					with the parent {#if itemsLoaded} block (a local transition stays
					silent on a parent's creation).
				-->
				{#key sortKey}
					{#each visibleItems as item, i (item.id)}
						<tr
							class={['table-row', { 'is-low': isLowStock(item) }]}
							in:rowRise|global={rowIn(i)}
							out:fly={{
								y: 10,
								duration: rowExitDuration(isDeleting, prefersReducedMotion.current),
								easing: cubicIn
							}}
							animate:flip={{
								duration: flipDuration,
								easing: cubicOut
							}}
						>
							<TableCell
								type="name"
								value={item.name}
								{item}
								onEdit={handleEdit}
								onDelete={handleDelete}
								onTooltipShow={handleTooltipShow}
								onTooltipHide={handleTooltipHide}
							/>
							<TableCell
								type="count"
								value={item.count}
								{item}
								onEdit={handleEdit}
								onDelete={handleDelete}
								onTooltipShow={handleTooltipShow}
								onTooltipHide={handleTooltipHide}
							/>
							<TableCell
								type="lowCount"
								value={item.lowCount}
								{item}
								onEdit={handleEdit}
								onDelete={handleDelete}
								onTooltipShow={handleTooltipShow}
								onTooltipHide={handleTooltipHide}
							/>
							<TableCell
								type="cost"
								value={item.cost}
								{item}
								onEdit={handleEdit}
								onDelete={handleDelete}
								onTooltipShow={handleTooltipShow}
								onTooltipHide={handleTooltipHide}
							/>
							<TableCell
								type="totalValue"
								value={item.totalValue}
								{item}
								onEdit={handleEdit}
								onDelete={handleDelete}
								onTooltipShow={handleTooltipShow}
								onTooltipHide={handleTooltipHide}
							/>
							<TableCell
								type="stockByStorage"
								value={item.stockByStorage}
								{item}
								onEdit={handleEdit}
								onDelete={handleDelete}
								onTooltipShow={handleTooltipShow}
								onTooltipHide={handleTooltipHide}
							/>
							<TableCell
								type="booths"
								value={item.booths}
								{item}
								{boothsById}
								onEdit={handleEdit}
								onDelete={handleDelete}
								onTooltipShow={handleTooltipShow}
								onTooltipHide={handleTooltipHide}
							/>
							<TableCell
								type="action"
								value=""
								{item}
								onEdit={handleEdit}
								onDelete={handleDelete}
								onTooltipShow={handleTooltipShow}
								onTooltipHide={handleTooltipHide}
							/>
						</tr>
					{/each}
				{/key}
			</tbody>
		</table>
	</div>

	<!--
		Phone list (shown below the 48rem breakpoint; the table above is hidden
		there): compact rows under pinned group heads, each opening the item
		sheet. Same keyed rows and motion system as the desktop table: soft rise
		on first mount, quick rise after a sort/filter/page change, flip on
		reorder within a group, animated sink only on delete.
	-->
	<div class="mobile-list">
		{#key sortKey}
			{#each mobileGroups as group (group.id)}
				<div class="m-group">
					<div class="m-group-head">{group.label}</div>
					{#each group.rows as row (row.item.id)}
						<div
							class="m-row-wrap"
							in:fly|global={rowIn(row.i)}
							out:fly={{
								y: 10,
								duration: rowExitDuration(isDeleting, prefersReducedMotion.current),
								easing: cubicIn
							}}
							animate:flip={{
								duration: flipDuration,
								easing: cubicOut
							}}
						>
							<ItemCardMobile item={row.item} {boothsById} onOpen={(id) => (sheetId = id)} />
						</div>
					{/each}
				</div>
			{/each}
		{/key}
		{#if visibleItems.length === 0}
			<p class="m-empty">{emptyText}</p>
		{/if}
	</div>
</div>

<ItemSheetMobile
	item={sheetItem}
	{boothsById}
	onEdit={handleEdit}
	onDelete={handleDelete}
	onClose={() => (sheetId = null)}
/>

<Tooltip text={tooltipText} x={tooltipX} y={tooltipY} visible={showTooltip} />

<DeleteModal
	visible={showDeleteConfirm}
	itemName={itemToDelete?.name || ''}
	onConfirm={confirmDelete}
	onCancel={cancelDelete}
/>

<style>
	/* Rounds the top to match the page's card (which can't clip: the pagination
	   menu below has to escape it). */
	.table-wrapper {
		position: relative;
		width: 100%;
		overflow: hidden;
		border-radius: 12px 12px 0 0;
		display: flex;
		flex-direction: column;
	}

	/* One size whatever the row count (5, All, a search): the box fills the card
	   the page stretches to the screen, so the page itself doesn't scroll; rows
	   scroll inside, under the sticky column header. It is never shorter than
	   the header plus ten rows (--fit-rows, measured by fitRows): on a short
	   screen the page scrolls a little instead. Basis 0 so a long page (All)
	   doesn't stretch the box to its full length; the wrapper repeats the minimum
	   because its overflow:hidden would otherwise let it shrink and clip the box. */
	@media (min-width: 48.0625rem) {
		.table-wrapper,
		.table-scroll {
			flex: 1 1 0;
			min-height: var(--fit-rows, 18.8rem);
		}
	}

	.table-scroll {
		width: 100%;
		overflow-x: auto;
		overflow-y: auto;
		scrollbar-gutter: stable;
		scrollbar-width: thin;
		scrollbar-color: var(--calm-faint) transparent;
		will-change: scroll-position;
		transform: translateZ(0);
		/* Keep row-glide repaints contained to the scroller instead of the page. */
		contain: paint;
		-webkit-overflow-scrolling: touch;
		padding-right: 0;
	}

	.custom-table {
		border-collapse: separate;
		border-spacing: 0;
		width: 100%;
		table-layout: fixed;
		min-width: 64rem;
	}

	.custom-table tbody tr {
		/* --row-bg: the row's resting colour, which rowRise's wash fades back to. */
		--row-bg: var(--container-bg);
		background-color: var(--row-bg);
		transition: background-color 0.15s ease-out;
	}

	.custom-table tbody tr:hover {
		background-color: color-mix(in srgb, var(--text-color) 3%, var(--container-bg));
	}

	/* The pagination row's top border already closes the table: no doubled line. */
	.custom-table tbody tr:last-child :global(td) {
		border-bottom: none;
	}

	/* Low-stock rows: faint red fill and a red left edge. */
	.custom-table tbody tr.is-low {
		--row-bg: var(--low-row-bg);
	}

	.custom-table tbody tr.is-low:hover {
		background-color: color-mix(in srgb, var(--low-solid) 5%, var(--low-row-bg));
	}

	.custom-table tbody tr.is-low :global(td:first-child) {
		box-shadow: inset 3px 0 0 var(--low-solid);
	}

	/* Phone list — hidden on desktop, where the table above is used. */
	.mobile-list {
		display: none;
	}

	@media (max-width: 48rem) {
		.table-wrapper {
			overflow: visible;
			border-radius: 0;
		}

		.table-scroll {
			display: none;
		}

		/* Clips the rows to the card's rounded top (clip, not hidden, so the
		   group heads can still pin). */
		.mobile-list {
			display: block;
			overflow: clip;
			border-radius: 14px 14px 0 0;
		}

		/* Pinned under the navbar and the page's sticky search row
		   (--items-sticky-top, set by the page). */
		.m-group-head {
			position: sticky;
			top: var(--items-sticky-top, 121px);
			z-index: 2;
			padding: 4px 16px;
			border-bottom: 1px solid var(--calm-row-line);
			background: color-mix(in srgb, var(--calm-soft) 55%, var(--container-bg));
			color: var(--calm-muted);
			font-size: 11.5px;
			font-weight: 600;
			letter-spacing: 0.04em;
		}

		.m-empty {
			margin: 0;
			padding: 40px 16px;
			text-align: center;
			color: var(--calm-muted);
			font-size: 14px;
		}
	}
</style>
