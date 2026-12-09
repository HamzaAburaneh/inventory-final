<script>
	import { onMount } from 'svelte';
	import { fade } from 'svelte/transition';
	import { prefersReducedMotion } from 'svelte/motion';
	import { addDays, fairWindowForYear, toDayKey, torontoDayKey } from '../../lib/cneCalendar.js';
	import {
		fetchSeasonMovement,
		isSettledSeason,
		loadMovementContext,
		peekSeasonMovement
	} from '../../lib/transactionAnalysis';
	import { availableYears } from '../../lib/transactionHistory';
	import { getEarliestTransactionYear } from '../../lib/transactions';
	import {
		dailyMovement,
		hourLabel,
		hourlyRecords,
		itemMovement,
		longDate,
		movementOf,
		peakWindow,
		percentChange,
		quietStockedItems,
		rowsInDays,
		seasonDays,
		shortDate,
		storageMovement,
		summarizeMovement
	} from '../../lib/analyticsOverview.js';
	import { csvCell } from '../../lib/csv.js';
	import { reveal } from '../../lib/resizeMotion.js';
	import { slidingIndicator } from '../../lib/slidingIndicator.js';
	import { tooltip } from '../../lib/tooltip.svelte.js';
	import { notificationStore } from '../../stores/notificationStore';
	import { itemStore } from '../../stores/itemStore';

	/**
	 * @typedef {import('../../types.js').Transaction} Transaction
	 * @typedef {import('../../types.js').SeasonDay} SeasonDay
	 * @typedef {import('../../types.js').DayMovement} DayMovement
	 * @typedef {import('../../types.js').ItemMovement} ItemMovement
	 */

	// The latest season that has started: before this year's opening day that is
	// last year's fair, so the page never opens on an empty season.
	function defaultSeason(today = new Date()) {
		const year = today.getFullYear();
		return today < fairWindowForYear(year).start ? year - 1 : year;
	}

	const LATEST_SEASON = defaultSeason();
	// Season days are keyed by date; "today" means today at the fair, in Toronto.
	const TODAY_KEY = torontoDayKey(new Date());
	const ITEMS_SHOWN = 10;
	const QUIET_SHOWN = 12;

	const RANGE_OPTIONS = [
		{ value: 'season', label: 'Whole season' },
		{ value: 'last3', label: 'Last 3 days' },
		{ value: 'today', label: 'Today' },
		{ value: 'custom', label: 'Custom…' }
	];

	/** @type {Record<string, { label: string, subject: string, color: string }>} */
	const LOCATION_INFO = {
		Freezer: { label: 'Freezer', subject: 'The freezer', color: 'var(--location-freezer)' },
		Refrigerator: { label: 'Fridge', subject: 'The fridge', color: 'var(--location-fridge)' },
		'Dry Storage': { label: 'Dry storage', subject: 'Dry storage', color: 'var(--location-dry)' }
	};
	const UNRECORDED = {
		label: 'Not recorded',
		subject: 'Unrecorded storage',
		color: 'var(--calm-faint)'
	};

	/** @param {string | null} location */
	function locationInfo(location) {
		return (location && LOCATION_INFO[location]) || UNRECORDED;
	}

	/** @param {number} n @param {string} word */
	function plural(n, word) {
		return n === 1 ? word : `${word}s`;
	}

	// Numbers never take thousands separators on this page.
	/** @param {number} n */
	function signed(n) {
		if (n > 0) return `+${n}`;
		if (n < 0) return `−${-n}`;
		return '0';
	}

	/** @param {number | null} pct */
	function pctText(pct) {
		return pct === null ? null : `${signed(pct)}%`;
	}

	/**
	 * "4 and 6 pm" / "11 am and 1 pm" style hour span.
	 * @param {{ start: number, end: number }} window
	 * @param {string} joiner
	 */
	function hourSpan(window, joiner) {
		const start = hourLabel(window.start);
		const end = hourLabel(window.end);
		const [startNumber, startHalf] = start.split(' ');
		return startHalf === end.split(' ')[1]
			? `${startNumber}${joiner}${end}`
			: `${start}${joiner}${end}`;
	}

	/** @param {DayMovement} day */
	function dayTip(day) {
		return `Day ${day.day} · ${shortDate(day)}: ${signed(day.added)} / −${day.removed}`;
	}

	const pageFade = $derived({ duration: prefersReducedMotion.current ? 0 : 220 });

	// ---- Season and data ---------------------------------------------------

	let selectedYear = $state(LATEST_SEASON);
	/** @type {number | null} */
	let earliestYear = $state(null);
	const yearOptions = $derived(availableYears(earliestYear, LATEST_SEASON));

	/** @type {{ year: number, rows: Transaction[], previous: Transaction[] | null } | null} */
	let data = $state.raw(null);
	/** @type {'loading' | 'ready' | 'error'} */
	let status = $state('loading');
	let loadId = 0;

	// One read per season (plus last season for comparison); every range, day and
	// item view below is sliced from these rows in the browser. Seasons read
	// earlier this session show at once: a finished season isn't read again, and
	// a live one refreshes quietly behind the cached figures. The comparison
	// never holds up the page; it fills in when last season arrives.
	async function loadSeason() {
		const id = ++loadId;
		const seasonYear = selectedYear;
		const cached = peekSeasonMovement(seasonYear);
		/** @type {Transaction[] | null} */
		let previous = peekSeasonMovement(seasonYear - 1);
		const current = () => id === loadId && data?.year === seasonYear;

		if (cached) {
			data = { year: seasonYear, rows: cached, previous: previous?.length ? previous : null };
			status = 'ready';
		} else {
			status = 'loading';
		}

		/** @type {ReturnType<typeof loadMovementContext> | undefined} */
		let context;
		const sharedContext = () => (context ??= loadMovementContext());

		if (!previous || !isSettledSeason(seasonYear - 1)) {
			Promise.resolve()
				.then(() => fetchSeasonMovement(seasonYear - 1, sharedContext()))
				.then((rows) => {
					previous = rows;
					if (current()) data = { ...data, previous: rows.length ? rows : null };
				})
				.catch((error) => console.warn('Previous season unavailable for comparison:', error));
		}

		if (cached && isSettledSeason(seasonYear)) return;
		try {
			const rows = await fetchSeasonMovement(seasonYear, sharedContext());
			if (id !== loadId) return;
			data = { year: seasonYear, rows, previous: previous?.length ? previous : null };
			status = 'ready';
		} catch (error) {
			if (id !== loadId) return;
			if (cached) {
				// The cached figures stay up; only the background refresh failed.
				console.warn('Analytics refresh failed; showing earlier figures:', error);
				return;
			}
			console.error('Failed to load analytics:', error);
			// Another season's figures under this season's label would mislead.
			if (data && data.year !== seasonYear) data = null;
			status = 'error';
			notificationStore.showNotification("Couldn't load analytics", 'error');
		}
	}

	const year = $derived(data?.year ?? selectedYear);
	const seasonRows = $derived(data?.rows ?? []);
	const allDays = $derived(seasonDays(year));
	const todayIndex = $derived(allDays.findIndex((day) => day.key === TODAY_KEY));

	// ---- Range ---------------------------------------------------------------

	/** @type {'season' | 'last3' | 'today' | 'custom'} */
	let rangeMode = $state('season');
	let customFrom = $state(1);
	let customTo = $state(18);

	const rangeOptions = $derived(
		RANGE_OPTIONS.filter((option) => option.value !== 'today' || todayIndex >= 0)
	);
	const mode = $derived(rangeMode === 'today' && todayIndex < 0 ? 'season' : rangeMode);
	const fromDay = $derived(Math.min(Math.max(customFrom, 1), allDays.length));
	const toDay = $derived(Math.min(Math.max(customTo, fromDay), allDays.length));

	/** @type {SeasonDay[]} */
	const rangeDays = $derived.by(() => {
		if (mode === 'last3') {
			return todayIndex >= 0
				? allDays.slice(Math.max(0, todayIndex - 2), todayIndex + 1)
				: allDays.slice(-3);
		}
		if (mode === 'today') return [allDays[todayIndex]];
		if (mode === 'custom') return allDays.slice(fromDay - 1, toDay);
		return allDays;
	});

	const rangeRows = $derived(rowsInDays(seasonRows, rangeDays));
	const totals = $derived(summarizeMovement(rangeRows));

	// Last season over the same day numbers; null when there is nothing to compare.
	const prevRangeRows = $derived.by(() => {
		if (!data?.previous) return null;
		const numbers = new Set(rangeDays.map((day) => day.day));
		const days = seasonDays(year - 1).filter((day) => numbers.has(day.day));
		const rows = rowsInDays(data.previous, days);
		return rows.length ? rows : null;
	});
	const prevTotals = $derived(prevRangeRows ? summarizeMovement(prevRangeRows) : null);

	function dropDayOutsideRange() {
		if (selectedDayKey && !rangeDays.some((day) => day.key === selectedDayKey)) {
			selectedDayKey = null;
		}
	}

	/** @param {'season' | 'last3' | 'today' | 'custom'} value */
	function setRange(value) {
		if (value === 'custom' && mode !== 'custom') {
			customFrom = rangeDays[0].day;
			customTo = rangeDays[rangeDays.length - 1].day;
		}
		rangeMode = value;
		dropDayOutsideRange();
	}

	/** @param {Event & { currentTarget: HTMLSelectElement }} event */
	function setFrom(event) {
		const value = Number(event.currentTarget.value);
		customFrom = value;
		if (customTo < value) customTo = value;
		dropDayOutsideRange();
	}

	/** @param {Event & { currentTarget: HTMLSelectElement }} event */
	function setTo(event) {
		const value = Number(event.currentTarget.value);
		customTo = value;
		if (customFrom > value) customFrom = value;
		dropDayOutsideRange();
	}

	// ---- Focus: item and day -------------------------------------------------

	/** @type {string | null} */
	let focusItemId = $state(null);
	/** @type {string | null} */
	let selectedDayKey = $state(null);

	const focusName = $derived(
		focusItemId
			? (seasonRows.find((row) => row.itemId === focusItemId)?.itemName ?? 'This item')
			: null
	);
	const scopedRows = $derived(
		focusItemId ? rangeRows.filter((row) => row.itemId === focusItemId) : rangeRows
	);
	const scopedDaily = $derived(dailyMovement(scopedRows, rangeDays));
	const selectedIndex = $derived(rangeDays.findIndex((day) => day.key === selectedDayKey));
	const selectedDay = $derived(selectedIndex >= 0 ? scopedDaily[selectedIndex] : null);

	/** @param {string} itemId */
	function pickItem(itemId) {
		focusItemId = focusItemId === itemId ? null : itemId;
	}

	/** @param {number} step */
	function stepDay(step) {
		const next = selectedIndex + step;
		if (next >= 0 && next < rangeDays.length) selectedDayKey = rangeDays[next].key;
	}

	// ---- Header and totals ---------------------------------------------------

	const netPhrase = $derived.by(() => {
		const size = Math.abs(totals.net);
		if (!size) return 'even';
		return `${size} ${plural(size, 'unit')} ${totals.net < 0 ? 'down' : 'up'}`;
	});

	const totalCells = $derived.by(() => {
		const t = totals;
		const p = prevTotals;
		return [
			{
				label: 'Added',
				value: signed(t.added),
				tone: 'pos',
				delta: p ? pctText(percentChange(t.added, p.added)) : null,
				note: 'into storage'
			},
			{
				label: 'Removed',
				value: signed(-t.removed),
				tone: 'neg',
				delta: p ? pctText(percentChange(t.removed, p.removed)) : null,
				note: 'to booths'
			},
			{
				label: 'Net',
				value: signed(t.net),
				tone: '',
				delta: p ? signed(t.net - p.net) : null,
				note: `${t.records} ${plural(t.records, 'record')}`
			},
			{
				label: 'Items moved',
				value: String(t.itemsMoved),
				tone: '',
				delta: p ? signed(t.itemsMoved - p.itemsMoved) : null,
				note: `${t.created} new · ${t.deleted} deleted`
			}
		];
	});

	// ---- Findings (range-wide) -----------------------------------------------

	const rangeDaily = $derived(dailyMovement(rangeRows, rangeDays));

	const pace = $derived.by(() => {
		/** @type {DayMovement | null} */
		let busiest = null;
		for (const day of rangeDaily) {
			if (day.added + day.removed > (busiest ? busiest.added + busiest.removed : 0)) busiest = day;
		}
		if (!busiest) return null;
		const top = busiest.added + busiest.removed;
		const busiestKey = busiest.key;
		return {
			busiest,
			moved: top,
			bars: rangeDaily.map((day) => {
				const moved = day.added + day.removed;
				return {
					key: day.key,
					height: moved ? Math.max((moved / top) * 100, 4) : 2,
					busy: day.key === busiestKey,
					idle: moved === 0
				};
			})
		};
	});

	const rangeItems = $derived(itemMovement(rangeRows));
	const drains = $derived(
		rangeItems
			.filter((item) => item.net < 0)
			.sort((a, b) => a.net - b.net || a.itemName.localeCompare(b.itemName))
	);
	const drainTop = $derived(drains.length ? -drains[0].net : 1);
	const drainHeadline = $derived(
		drains.length === 1
			? '1 item went out faster than it came back in'
			: `${drains.length} items went out faster than they came back in`
	);

	const compare = $derived.by(() => {
		if (!prevTotals) return null;
		const issued = percentChange(totals.removed, prevTotals.removed);
		if (issued === null) return null;
		const received = percentChange(totals.added, prevTotals.added);
		const gapChange =
			Math.abs(totals.removed - totals.added) - Math.abs(prevTotals.removed - prevTotals.added);
		const top = Math.max(totals.removed, prevTotals.removed) || 1;
		return {
			issued,
			received,
			gapChange,
			previous: prevTotals.removed,
			previousWidth: (prevTotals.removed / top) * 100,
			currentWidth: (totals.removed / top) * 100
		};
	});

	const compareNote = $derived.by(() => {
		if (!compare) return '';
		const gap =
			compare.gapChange > 0
				? `the gap widened by ${compare.gapChange} ${plural(compare.gapChange, 'unit')}`
				: compare.gapChange < 0
					? `the gap narrowed by ${-compare.gapChange} ${plural(-compare.gapChange, 'unit')}`
					: 'the gap held steady';
		if (compare.received === null) return `${gap[0].toUpperCase()}${gap.slice(1)}.`;
		const received =
			compare.received === 0
				? 'Received was flat'
				: `Received was ${compare.received > 0 ? 'up' : 'down'} ${Math.abs(compare.received)}%`;
		return `${received}, so ${gap}.`;
	});

	const removalHours = $derived(hourlyRecords(rangeRows.filter((row) => movementOf(row) < 0)));
	const removalPeak = $derived(peakWindow(removalHours));
	const removalMax = $derived(Math.max(1, ...removalHours));

	const storageShare = $derived.by(() => {
		const rows = storageMovement(rangeRows);
		const total = rows.reduce((sum, row) => sum + row.removed, 0);
		const recorded = rows.filter((row) => row.location !== null && row.removed > 0);
		const recordedTotal = recorded.reduce((sum, row) => sum + row.removed, 0);
		// Older ledger rows carry no location; a share of a sliver of the issues
		// would mislead, so the card waits until most issued units say where from.
		if (!total || !recorded.length || recordedTotal < total / 2) return null;
		const top = recorded.reduce((a, b) => (b.removed > a.removed ? b : a));
		return {
			subject: locationInfo(top.location).subject,
			pct: Math.round((top.removed / total) * 100),
			segments: rows
				.filter((row) => row.removed > 0)
				.map((row) => ({
					key: row.location ?? 'none',
					...locationInfo(row.location),
					removed: row.removed,
					pct: Math.round((row.removed / total) * 100)
				}))
		};
	});

	// Stock counts are today's, so this only speaks for the latest season, and only
	// over days that have happened (a live season's range runs into future days).
	const quiet = $derived(
		year === LATEST_SEASON
			? quietStockedItems(
					rangeRows,
					$itemStore ?? [],
					rangeDays.filter((day) => day.key <= TODAY_KEY)
				)
			: null
	);

	const hasFindings = $derived(
		Boolean(pace || drains.length || compare || removalPeak || storageShare || quiet?.length)
	);

	// ---- Each day (scoped) ---------------------------------------------------

	/** @type {'chart' | 'calendar'} */
	let view = $state('chart');

	const chart = $derived.by(() => {
		const n = scopedDaily.length;
		const top = Math.max(1, ...scopedDaily.flatMap((day) => [day.added, day.removed])) * 1.08;
		/** @param {number} index */
		const x = (index) => ((index + 0.5) * 1000) / n;
		/** @param {number} value */
		const y = (value) => (200 - (value / top) * 200).toFixed(1);
		/** @param {'added' | 'removed'} key */
		const line = (key) =>
			n === 1
				? `0,${y(scopedDaily[0][key])} 1000,${y(scopedDaily[0][key])}`
				: scopedDaily.map((day, index) => `${x(index).toFixed(1)},${y(day[key])}`).join(' ');
		return {
			added: line('added'),
			removed: line('removed'),
			selectedX: selectedIndex >= 0 ? x(selectedIndex).toFixed(1) : null
		};
	});

	const ticks = $derived.by(() => {
		const n = rangeDays.length;
		const indexes =
			n <= 4
				? rangeDays.map((_, index) => index)
				: [...new Set([0, Math.round((n - 1) / 3), Math.round((2 * (n - 1)) / 3), n - 1])];
		return indexes.map((index) => rangeDays[index]);
	});

	const calendarCells = $derived.by(() => {
		const byKey = new Map(scopedDaily.map((day) => [day.key, day]));
		const first = rangeDays[0].date;
		const last = rangeDays[rangeDays.length - 1].date;
		const start = addDays(first, -((first.getDay() + 6) % 7));
		const end = addDays(last, 6 - ((last.getDay() + 6) % 7));
		const top = Math.max(1, ...scopedDaily.map((day) => day.added + day.removed));
		const cells = [];
		for (let date = start; date <= end; date = addDays(date, 1)) {
			const key = toDayKey(date);
			const entry = byKey.get(key) ?? null;
			cells.push({
				key,
				date: date.getDate(),
				entry,
				mix: entry ? Math.round(5 + ((entry.added + entry.removed) / top) * 25) : 0
			});
		}
		return cells;
	});

	// ---- Right panel ---------------------------------------------------------

	const panelRows = $derived(selectedDay ? rowsInDays(scopedRows, [selectedDay]) : scopedRows);
	const panelHours = $derived(hourlyRecords(panelRows));
	const panelPeak = $derived(peakWindow(panelHours));
	const panelMax = $derived(Math.max(1, ...panelHours));
	const panelStorage = $derived(
		storageMovement(panelRows).filter((row) => row.location !== null || row.added || row.removed)
	);

	// ---- Items table ---------------------------------------------------------

	let showAllItems = $state(false);
	const visibleItems = $derived(showAllItems ? rangeItems : rangeItems.slice(0, ITEMS_SHOWN));
	const itemTop = $derived(
		Math.max(1, ...rangeItems.map((item) => Math.max(item.added, item.removed)))
	);

	/** @param {ItemMovement} item */
	function historyHref(item) {
		return `/transactionHistory?season=${year}&item=${encodeURIComponent(item.itemName)}`;
	}

	// ---- Export --------------------------------------------------------------

	function exportCsv() {
		const header = ['Day', 'Date', 'Added', 'Removed', 'Net', 'Records'];
		const rows = rangeDaily.map((day) => [
			day.day,
			day.key,
			day.added,
			day.removed,
			day.net,
			day.records
		]);
		const csv = [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\n');
		const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
		const url = URL.createObjectURL(blob);
		const link = document.createElement('a');
		link.href = url;
		link.download = `analytics-${year}-day${rangeDays[0].day}-day${rangeDays[rangeDays.length - 1].day}.csv`;
		link.click();
		URL.revokeObjectURL(url);
	}

	// ---- Season dropdown (as History) ----------------------------------------

	let seasonOpen = $state(false);
	/** @type {HTMLElement | undefined} */
	let seasonEl = $state();

	/** @param {number} focusYear */
	function focusOption(focusYear) {
		requestAnimationFrame(() => {
			/** @type {HTMLElement | null | undefined} */
			const option = seasonEl?.querySelector(`[data-season="${focusYear}"]`);
			option?.focus();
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

	/** @param {KeyboardEvent} event */
	function onTriggerKeydown(event) {
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault();
			openSeasons();
		} else if (event.key === 'Escape') {
			closeSeasons();
		}
	}

	/** @param {KeyboardEvent & { currentTarget: HTMLElement }} event */
	function onOptionKeydown(event) {
		/** @type {HTMLElement[]} */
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
			closeSeasons(false);
		}
	}

	$effect(() => {
		if (!seasonOpen) return;
		/** @param {PointerEvent} event */
		const onPointerDown = (event) => {
			if (!seasonEl?.contains(/** @type {Node} */ (event.target))) closeSeasons(false);
		};
		document.addEventListener('pointerdown', onPointerDown);
		return () => document.removeEventListener('pointerdown', onPointerDown);
	});

	/** @param {number} nextYear */
	function chooseYear(nextYear) {
		closeSeasons();
		if (nextYear === selectedYear) return;
		selectedYear = nextYear;
		focusItemId = null;
		selectedDayKey = null;
		loadSeason();
	}

	onMount(() => {
		loadSeason();
		try {
			itemStore.loadItems();
		} catch (error) {
			console.warn('Items unavailable for quiet-stock check:', error);
		}
		getEarliestTransactionYear()
			.then((first) => {
				earliestYear = first;
			})
			.catch((error) => {
				console.warn('Earliest transaction year unavailable:', error);
			});
	});
</script>

<svelte:head>
	<title>Analytics - StockSense</title>
</svelte:head>

<div class="page-container">
	<header class="page-head" in:fade|global={pageFade}>
		<h1>Analytics</h1>
		{#if data}
			<p class="summary">
				Over {rangeDays.length}
				{plural(rangeDays.length, 'day')} you issued <span class="neg">{totals.removed}</span> and
				took in <span class="pos">{totals.added}</span>, ending
				<span class="net">{netPhrase}</span>.
			</p>
		{:else if status === 'loading'}
			<span class="skeleton sk-summary" aria-hidden="true"></span>
		{/if}
	</header>

	{#if status === 'error'}
		<p class="notice" role="alert" transition:reveal>
			Couldn't load the {selectedYear} season.
			<button type="button" class="notice-link" onclick={loadSeason}>Retry</button>
		</p>
	{/if}

	<div class="toolbar" in:fade|global={pageFade}>
		<div
			class="tray range-tray"
			role="group"
			aria-label="Date range"
			{@attach slidingIndicator('.tray-btn[aria-pressed="true"]', `${mode}:${rangeOptions.length}`)}
		>
			<span class="tray-indicator" data-sliding-indicator aria-hidden="true"></span>
			{#each rangeOptions as option (option.value)}
				<button
					type="button"
					class="tray-btn"
					aria-pressed={mode === option.value}
					onclick={() => setRange(/** @type {any} */ (option.value))}
				>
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
						{#each yearOptions as option (option)}
							<button
								type="button"
								role="option"
								class={['season-option', { selected: option === selectedYear }]}
								aria-selected={option === selectedYear}
								data-season={option}
								onclick={() => chooseYear(option)}
								onkeydown={onOptionKeydown}
							>
								<span>{option} season</span>
								{#if option === selectedYear}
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
			<button type="button" class="export-btn" onclick={exportCsv} disabled={!data}>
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
				Export CSV
			</button>
		</div>
	</div>

	{#if mode === 'custom'}
		<div class="custom-range" transition:reveal>
			<label class="field">
				<span class="field-label">From</span>
				<select class="day-select" value={fromDay} onchange={setFrom}>
					{#each allDays as day (day.key)}
						<option value={day.day}>Day {day.day} · {shortDate(day)}</option>
					{/each}
				</select>
			</label>
			<label class="field">
				<span class="field-label">To</span>
				<select class="day-select" value={toDay} onchange={setTo}>
					{#each allDays as day (day.key)}
						<option value={day.day} disabled={day.day < fromDay}
							>Day {day.day} · {shortDate(day)}</option
						>
					{/each}
				</select>
			</label>
		</div>
	{/if}

	{#if data}
		<div
			class={['content', { dim: status === 'loading' }]}
			aria-busy={status === 'loading'}
			in:fade|global={pageFade}
		>
			<section class="card totals" aria-label="Totals">
				{#each totalCells as cell (cell.label)}
					<div class="total">
						<div class="total-label">{cell.label}</div>
						<div class={['total-value', cell.tone]}>{cell.value}</div>
						<div class="total-note">
							{#if cell.delta}<span class="delta">{cell.delta}</span> vs {year - 1} ·
							{/if}{cell.note}
						</div>
					</div>
				{/each}
			</section>

			<section class="findings" aria-labelledby="findings-title">
				<h2 id="findings-title" class="section-title">What stood out</h2>
				{#if hasFindings}
					<div class="finding-grid">
						{#if pace}
							<article class="card finding">
								<div class="kicker">Pace</div>
								<h3 class="headline">
									Day {pace.busiest.day} was the busiest day, with {pace.moved}
									{plural(pace.moved, 'unit')} moved
								</h3>
								<div class="pace-bars" aria-hidden="true">
									{#each pace.bars as bar (bar.key)}
										<span
											class={['pace-bar', { busy: bar.busy, idle: bar.idle }]}
											style:height="{bar.height}%"
										></span>
									{/each}
								</div>
								<div class="axis">
									<span>Day {rangeDays[0].day}</span>
									<span>Day {rangeDays[rangeDays.length - 1].day}</span>
								</div>
								<button
									type="button"
									class="finding-link"
									onclick={() => (selectedDayKey = pace.busiest.key)}
								>
									Show Day {pace.busiest.day} ›
								</button>
							</article>
						{/if}

						{#if drains.length}
							<article class="card finding">
								<div class="kicker">Items</div>
								<h3 class="headline">{drainHeadline}</h3>
								<ul class="drain-list">
									{#each drains.slice(0, 4) as item (item.itemId)}
										<li class="drain-row">
											<span class="drain-name">{item.itemName}</span>
											<span class="drain-track" aria-hidden="true">
												<span class="drain-fill" style:width="{(-item.net / drainTop) * 100}%"
												></span>
											</span>
											<span class="drain-net">{signed(item.net)}</span>
										</li>
									{/each}
								</ul>
								<button
									type="button"
									class="finding-link"
									onclick={() => (focusItemId = drains[0].itemId)}
								>
									Focus on {drains[0].itemName} ›
								</button>
							</article>
						{/if}

						{#if compare}
							<article class="card finding">
								<div class="kicker">Compared with {year - 1}</div>
								<h3 class="headline">
									{#if compare.issued === 0}
										You issued the same amount as last CNE
									{:else}
										You issued {Math.abs(compare.issued)}% {compare.issued > 0 ? 'more' : 'less'} than
										last CNE
									{/if}
								</h3>
								<div class="vs-rows">
									<div class="vs-row">
										<span class="vs-year">{year - 1}</span>
										<span class="vs-track" aria-hidden="true">
											<span class="vs-fill last" style:width="{compare.previousWidth}%"></span>
										</span>
										<span class="vs-num">{compare.previous}</span>
									</div>
									<div class="vs-row">
										<span class="vs-year">{year}</span>
										<span class="vs-track" aria-hidden="true">
											<span class="vs-fill now" style:width="{compare.currentWidth}%"></span>
										</span>
										<span class="vs-num">{totals.removed}</span>
									</div>
								</div>
								<p class="footnote">{compareNote}</p>
							</article>
						{/if}

						{#if removalPeak}
							<article class="card finding">
								<div class="kicker">Timing</div>
								<h3 class="headline">
									Most stock leaves between {hourSpan(removalPeak, ' and ')}
								</h3>
								<div class="hour-grid" aria-hidden="true">
									{#each removalHours as count, hour (hour)}
										<span
											class={['hour-dot', { empty: count === 0 }]}
											style:--mix="{Math.round(10 + (count / removalMax) * 28)}%"
										></span>
									{/each}
								</div>
								<div class="axis">
									<span>Top row: midnight – 11 am</span>
									<span>Bottom row: noon – 11 pm</span>
								</div>
							</article>
						{/if}

						{#if storageShare}
							<article class="card finding">
								<div class="kicker">Storage</div>
								<h3 class="headline">
									{storageShare.subject} carried {storageShare.pct}% of everything issued
								</h3>
								<div class="segments" aria-hidden="true">
									{#each storageShare.segments as segment (segment.key)}
										<span class="segment" style:flex={segment.removed} style:--loc={segment.color}
											>{segment.pct >= 8 ? `${segment.pct}%` : ''}</span
										>
									{/each}
								</div>
								<div class="legend">
									{#each storageShare.segments as segment (segment.key)}
										<span class="legend-item">
											<span class="legend-swatch" style:--loc={segment.color}></span>
											{segment.label}
											{segment.pct}%
										</span>
									{/each}
								</div>
							</article>
						{/if}

						{#if quiet?.length}
							<article class="card finding">
								<div class="kicker">Items</div>
								<h3 class="headline">
									{quiet.length}
									{quiet.length === 1 ? "item hasn't" : "items haven't"} moved in the last 3 days
								</h3>
								<ul class="chips">
									{#each quiet.slice(0, QUIET_SHOWN) as item (item.id)}
										<li class="chip">{item.name}</li>
									{/each}
									{#if quiet.length > QUIET_SHOWN}
										<li class="chip more">+{quiet.length - QUIET_SHOWN} more</li>
									{/if}
								</ul>
								<p class="footnote">Worth a count before the next order.</p>
							</article>
						{/if}
					</div>
				{:else}
					<p class="empty">No stock moved in this range.</p>
				{/if}
			</section>

			<div class="columns">
				<section class="card days-card" aria-labelledby="days-title">
					<div class="card-head">
						<h2 id="days-title" class="card-title">Each day</h2>
						{#if focusItemId}
							<button
								type="button"
								class="focus-chip"
								aria-label={`Stop focusing on ${focusName}`}
								onclick={() => (focusItemId = null)}
								transition:reveal
							>
								<span class="focus-chip-name">{focusName}</span>
								<svg
									width="10"
									height="10"
									viewBox="0 0 24 24"
									fill="none"
									stroke="currentColor"
									stroke-width="3"
									aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"></path></svg
								>
							</button>
						{/if}
						<div
							class="tray view-tray"
							role="group"
							aria-label="View"
							{@attach slidingIndicator('.tray-btn[aria-pressed="true"]', view)}
						>
							<span class="tray-indicator" data-sliding-indicator aria-hidden="true"></span>
							<button
								type="button"
								class="tray-btn small"
								aria-pressed={view === 'chart'}
								onclick={() => (view = 'chart')}>Chart</button
							>
							<button
								type="button"
								class="tray-btn small"
								aria-pressed={view === 'calendar'}
								onclick={() => (view = 'calendar')}>Calendar</button
							>
						</div>
					</div>

					{#if view === 'chart'}
						<div class="chart">
							<svg
								class="chart-svg"
								viewBox="0 0 1000 200"
								preserveAspectRatio="none"
								role="img"
								aria-label="Units added and removed each day"
							>
								<line class="grid-line" x1="0" x2="1000" y1="66.7" y2="66.7"></line>
								<line class="grid-line" x1="0" x2="1000" y1="133.3" y2="133.3"></line>
								<line class="base-line" x1="0" x2="1000" y1="200" y2="200"></line>
								{#if chart.selectedX !== null}
									<line
										class="selected-line"
										x1={chart.selectedX}
										x2={chart.selectedX}
										y1="0"
										y2="200"
									></line>
								{/if}
								<polyline class="added-line" points={chart.added}></polyline>
								<polyline class="removed-line" points={chart.removed}></polyline>
							</svg>
							<div class="chart-hits">
								{#each scopedDaily as day (day.key)}
									<button
										type="button"
										class="chart-hit"
										aria-label={dayTip(day)}
										aria-pressed={day.key === selectedDayKey}
										onclick={() => (selectedDayKey = day.key)}
										{@attach tooltip(dayTip(day))}
									></button>
								{/each}
							</div>
						</div>
						<div class="ticks">
							{#each ticks as day (day.key)}
								<span class="tick">
									<span class="tick-day">Day {day.day}</span>
									<span class="tick-date">{shortDate(day)}</span>
								</span>
							{/each}
						</div>
					{:else}
						<div class="calendar">
							{#each ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as weekday (weekday)}
								<div class="weekday">{weekday}</div>
							{/each}
							{#each calendarCells as cell (cell.key)}
								{#if cell.entry}
									{@const entry = cell.entry}
									<button
										type="button"
										class={['tile', { selected: entry.key === selectedDayKey }]}
										style:--mix="{cell.mix}%"
										aria-pressed={entry.key === selectedDayKey}
										aria-label={dayTip(entry)}
										onclick={() => (selectedDayKey = entry.key)}
									>
										<span class="tile-top">
											<span class="tile-date">{cell.date}</span>
											<span class="tile-day">D{entry.day}</span>
										</span>
										<span class="tile-net">{signed(entry.net)}</span>
									</button>
								{:else}
									<div class="tile off" aria-hidden="true">{cell.date}</div>
								{/if}
							{/each}
						</div>
					{/if}

					<div class="chart-legend">
						<span class="legend-item"><span class="legend-line added"></span>Added</span>
						<span class="legend-item"><span class="legend-line removed"></span>Removed</span>
						<span>Click a day for details</span>
					</div>
				</section>

				<aside class="card panel" aria-label="Details">
					{#if selectedDay}
						<div class="panel-head">
							<div class="panel-titles">
								<div class="muted-label">Day {selectedDay.day} of {allDays.length}</div>
								<h2 class="panel-title">{longDate(selectedDay)}</h2>
							</div>
							<button
								type="button"
								class="icon-btn"
								aria-label="Previous day"
								disabled={selectedIndex <= 0}
								onclick={() => stepDay(-1)}
							>
								<svg
									width="13"
									height="13"
									viewBox="0 0 24 24"
									fill="none"
									stroke="currentColor"
									stroke-width="2.2"
									aria-hidden="true"><polyline points="15 6 9 12 15 18"></polyline></svg
								>
							</button>
							<button
								type="button"
								class="icon-btn"
								aria-label="Next day"
								disabled={selectedIndex >= rangeDays.length - 1}
								onclick={() => stepDay(1)}
							>
								<svg
									width="13"
									height="13"
									viewBox="0 0 24 24"
									fill="none"
									stroke="currentColor"
									stroke-width="2.2"
									aria-hidden="true"><polyline points="9 6 15 12 9 18"></polyline></svg
								>
							</button>
							<button
								type="button"
								class="icon-btn plain"
								aria-label="Clear selected day"
								onclick={() => (selectedDayKey = null)}
							>
								<svg
									width="13"
									height="13"
									viewBox="0 0 24 24"
									fill="none"
									stroke="currentColor"
									stroke-width="2.4"
									aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"></path></svg
								>
							</button>
						</div>
						<div class="mini-stats">
							<div class="mini">
								<div class="mini-label">Added</div>
								<div class="mini-value pos">{signed(selectedDay.added)}</div>
							</div>
							<div class="mini">
								<div class="mini-label">Removed</div>
								<div class="mini-value neg">{signed(-selectedDay.removed)}</div>
							</div>
							<div class="mini">
								<div class="mini-label">Net</div>
								<div class="mini-value">{signed(selectedDay.net)}</div>
							</div>
						</div>
					{:else}
						<div class="muted-label">{focusName ?? 'All items'}</div>
						<h2 class="panel-title">{mode === 'season' ? 'Whole season' : 'Selected range'}</h2>
					{/if}

					<div class="panel-section-head">
						<h3 class="panel-subtitle">{selectedDay ? 'Through the day' : 'Busiest hours'}</h3>
						{#if panelPeak}
							<span class="soft-tag">Busiest {hourSpan(panelPeak, '–')}</span>
						{/if}
					</div>
					<div class="hour-bars" aria-hidden="true">
						{#each panelHours as count, hour (hour)}
							<span
								class={['hour-bar', { empty: count === 0 }]}
								style:height="{count ? Math.max((count / panelMax) * 100, 4) : 2}%"
								style:--mix="{Math.round(10 + (count / panelMax) * 28)}%"
							></span>
						{/each}
					</div>
					<div class="axis hours-axis">
						<span>12 am</span><span>12 pm</span><span>11 pm</span>
					</div>

					<h3 class="panel-subtitle storage-title">By storage</h3>
					<ul class="storage-list">
						{#each panelStorage as row (row.location ?? 'none')}
							{@const info = locationInfo(row.location)}
							<li class={['storage-row', { unrecorded: row.location === null }]}>
								<span class="legend-swatch" style:--loc={info.color}></span>
								<span class="storage-name">{info.label}</span>
								<span class="storage-num pos">{signed(row.added)}</span>
								<span class="storage-num neg">{signed(-row.removed)}</span>
							</li>
						{/each}
					</ul>
				</aside>
			</div>

			<section class="card items-card" aria-labelledby="items-title">
				<div class="card-head baseline">
					<h2 id="items-title" class="card-title">Top moving items</h2>
					<span class="card-sub">Pick one to focus the charts above</span>
				</div>
				{#if rangeItems.length}
					<div class="items-scroll">
						<div class="items-table">
							<div class="items-row items-header" aria-hidden="true">
								<span class="col-name">Item</span>
								<span class="col-split">Received · Issued</span>
								<span class="col-records">Records</span>
								<span class="col-net">Net</span>
								<span class="col-link"></span>
							</div>
							<ul class="items-list">
								{#each visibleItems as item (item.itemId)}
									<li class={['items-row', { focused: item.itemId === focusItemId }]}>
										<button
											type="button"
											class="col-name item-btn"
											aria-pressed={item.itemId === focusItemId}
											onclick={() => pickItem(item.itemId)}
											{@attach tooltip(item.itemName, { overflowOnly: true })}
										>
											{item.itemName}
										</button>
										<span class="col-split split">
											<span class="side side-in">
												<span class="side-num pos">+{item.added}</span>
												<span class="side-bar in" style:width="{(item.added / itemTop) * 80}%"
												></span>
											</span>
											<span class="split-axis" aria-hidden="true"></span>
											<span class="side side-out">
												<span class="side-bar out" style:width="{(item.removed / itemTop) * 80}%"
												></span>
												<span class="side-num neg">−{item.removed}</span>
											</span>
										</span>
										<span class="col-records">{item.records}</span>
										<span class="col-net">{signed(item.net)}</span>
										<a
											class="col-link history-link"
											href={historyHref(item)}
											aria-label={`Open ${item.itemName} in History`}
											{@attach tooltip('Open in History')}
										>
											<svg
												width="14"
												height="14"
												viewBox="0 0 24 24"
												fill="none"
												stroke="currentColor"
												stroke-width="2"
												stroke-linecap="round"
												aria-hidden="true"
												><path d="M3 12a9 9 0 1 0 3-6.7"></path><path d="M3 4v5h5"></path><path
													d="M12 8v4l3 2"
												></path></svg
											>
										</a>
									</li>
								{/each}
							</ul>
						</div>
					</div>
					{#if rangeItems.length > ITEMS_SHOWN}
						<div class="more-row">
							<button
								type="button"
								class="more-btn"
								aria-expanded={showAllItems}
								onclick={() => (showAllItems = !showAllItems)}
							>
								{showAllItems ? 'Show fewer' : 'Show more'}
							</button>
						</div>
					{/if}
				{:else}
					<p class="empty">No items moved in this range.</p>
				{/if}
			</section>
		</div>
	{:else if status === 'loading'}
		<div class="content" aria-busy="true">
			<div class="card totals">
				{#each [0, 1, 2, 3] as index (index)}
					<div class="total">
						<span class="skeleton sk-small"></span>
						<span class="skeleton sk-value"></span>
						<span class="skeleton sk-note"></span>
					</div>
				{/each}
			</div>
			<div class="finding-grid">
				{#each [0, 1, 2] as index (index)}
					<div class="card finding">
						<span class="skeleton sk-small"></span>
						<span class="skeleton sk-headline"></span>
						<span class="skeleton sk-block"></span>
					</div>
				{/each}
			</div>
			<div class="columns">
				<div class="card days-card"><span class="skeleton sk-chart"></span></div>
				<div class="card panel"><span class="skeleton sk-chart"></span></div>
			</div>
			<div class="card items-card">
				{#each [0, 1, 2, 3, 4] as index (index)}
					<span class="skeleton sk-row"></span>
				{/each}
			</div>
		</div>
	{/if}
</div>

<style>
	.page-container {
		display: flex;
		flex-direction: column;
		gap: 20px;
		width: 100%;
		max-width: 1280px;
		min-height: 100vh;
		margin: 0 auto;
		padding: 40px 32px 64px;
		background: var(--background-color);
		color: var(--text-color);
		font-size: 14px;
		font-variant-numeric: tabular-nums;
	}

	/* ---- Header ---- */
	.page-head {
		max-width: 820px;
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
		margin: 6px 0 0;
		font-size: 16px;
		line-height: 1.5;
		color: var(--calm-muted);
	}

	.summary .pos,
	.summary .neg,
	.summary .net {
		font-weight: 600;
	}

	.pos {
		color: var(--event-add);
	}

	.neg {
		color: var(--event-remove);
	}

	.net {
		color: var(--text-color);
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

	/* ---- Shared focus ring ---- */
	.page-container :is(button, a, select):focus {
		outline: none;
	}

	.page-container :is(button, a, select):focus-visible {
		outline: 2px solid var(--add-item-color);
		outline-offset: 2px;
	}

	/* ---- Toolbar ---- */
	.toolbar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 12px;
	}

	.toolbar-end {
		display: flex;
		align-items: center;
		gap: 8px;
		margin-left: auto;
	}

	/* Trays: History's type tray with a gliding accent highlight. */
	.tray {
		--active-accent: var(--add-item-color);
		position: relative;
		display: inline-flex;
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

	.tray-btn {
		position: relative;
		z-index: 1;
		display: inline-flex;
		align-items: center;
		justify-content: center;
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

	.tray-btn.small {
		height: 30px;
	}

	.tray-btn:hover:not([aria-pressed='true']),
	.tray-btn:active:not([aria-pressed='true']) {
		color: var(--text-color);
		background: color-mix(in srgb, var(--text-color) 5%, var(--calm-soft));
	}

	.tray-btn[aria-pressed='true'] {
		color: color-mix(in srgb, var(--active-accent) var(--shade-pct), var(--shade-base));
		background: var(
			--tray-pill-bg,
			color-mix(in srgb, var(--active-accent) var(--tint-pct), var(--container-bg))
		);
		box-shadow: var(
			--tray-pill-ring,
			0 0 0 1px color-mix(in srgb, var(--active-accent) 35%, var(--container-bg))
		);
	}

	.tray:global([data-gliding]) .tray-btn[aria-pressed='true'] {
		background: transparent;
		box-shadow: none;
	}

	.page-container .tray-btn:focus-visible {
		outline-offset: 1px;
	}

	/* Season dropdown: History's listbox. */
	.season-select {
		position: relative;
	}

	.season-trigger {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 8px;
		height: 40px;
		min-height: 0;
		padding: 0 12px;
		border: 1px solid transparent;
		border-radius: 10px;
		background: var(--calm-soft);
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

	.season-trigger:hover,
	.season-trigger.open {
		color: var(--text-color);
	}

	.season-trigger:hover {
		background: color-mix(in srgb, var(--calm-muted) 8%, var(--calm-soft));
	}

	.season-trigger.open {
		background: var(--container-bg);
		border-color: color-mix(in srgb, var(--calm-muted) 45%, var(--calm-border));
	}

	.muted-icon {
		flex-shrink: 0;
		color: var(--calm-muted);
		transition: transform 0.15s ease-out;
	}

	.season-trigger.open .chevron {
		transform: rotate(180deg);
	}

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

	.page-container .season-option:hover,
	.page-container .season-option:focus-visible {
		outline: none;
		background: var(--calm-soft);
	}

	.season-option.selected {
		background: color-mix(in srgb, var(--add-item-color) var(--tint-pct), var(--container-bg));
		color: color-mix(in srgb, var(--add-item-color) var(--shade-pct), var(--shade-base));
		font-weight: 600;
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

	.export-btn:active:not(:disabled) {
		transform: scale(0.98);
	}

	.export-btn:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}

	/* Custom range */
	.custom-range {
		display: flex;
		flex-wrap: wrap;
		gap: 12px;
	}

	.field {
		display: flex;
		align-items: center;
		gap: 8px;
	}

	.field-label {
		font-size: 13px;
		color: var(--calm-muted);
	}

	.day-select {
		height: 40px;
		min-height: 0;
		padding: 0 10px;
		border: 1px solid transparent;
		border-radius: 10px;
		background: var(--calm-soft);
		color: var(--text-color);
		font: inherit;
		font-size: 13px;
		cursor: pointer;
	}

	.day-select option {
		background: var(--container-bg);
		color: var(--text-color);
	}

	/* ---- Content ---- */
	.content {
		display: flex;
		flex-direction: column;
		gap: 20px;
		transition: opacity 0.2s ease;
	}

	.content.dim {
		opacity: 0.6;
	}

	.card {
		background: var(--container-bg);
		border: 1px solid var(--calm-border);
		border-radius: 14px;
	}

	.empty {
		margin: 0;
		padding: 16px 0;
		color: var(--calm-muted);
		font-size: 13px;
	}

	.axis {
		display: flex;
		justify-content: space-between;
		gap: 8px;
		font-size: 12px;
		color: var(--calm-muted);
	}

	/* Totals strip */
	.totals {
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		overflow: hidden;
	}

	.total {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
		padding: 14px 20px;
	}

	.total + .total {
		border-left: 1px solid var(--calm-row-line);
	}

	.total-label,
	.total-note {
		font-size: 12px;
		color: var(--calm-muted);
	}

	.total-value {
		font-size: 24px;
		font-weight: 600;
		letter-spacing: -0.01em;
		color: var(--text-color);
	}

	.total-value.pos {
		color: var(--event-add);
	}

	.total-value.neg {
		color: var(--event-remove);
	}

	.delta {
		color: var(--text-color);
		font-weight: 500;
	}

	/* Findings */
	.findings {
		display: flex;
		flex-direction: column;
		gap: 12px;
	}

	.section-title,
	.card-title {
		margin: 0;
		font-size: 15px;
		font-weight: 600;
		color: var(--text-color);
	}

	.finding-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(320px, 1fr));
		gap: 16px;
		align-items: stretch;
	}

	.finding {
		display: flex;
		flex-direction: column;
		gap: 12px;
		min-width: 0;
		padding: 18px 20px;
	}

	.kicker {
		font-size: 12px;
		color: var(--calm-muted);
	}

	.headline {
		margin: 0;
		font-size: 17px;
		font-weight: 600;
		line-height: 1.35;
		color: var(--text-color);
	}

	.finding-link {
		align-self: flex-start;
		margin-top: auto;
		height: 30px;
		min-height: 0;
		padding: 0;
		border: none;
		background: transparent;
		color: var(--link-color);
		font: inherit;
		font-size: 13px;
		font-weight: 500;
		cursor: pointer;
	}

	.finding-link:hover {
		text-decoration: underline;
	}

	.footnote {
		margin: auto 0 0;
		font-size: 13px;
		color: var(--calm-muted);
	}

	.pace-bars {
		display: flex;
		align-items: flex-end;
		gap: 3px;
		height: 56px;
	}

	.pace-bar {
		flex: 1;
		border-radius: 3px 3px 0 0;
		background: color-mix(in srgb, var(--add-item-color) 18%, var(--container-bg));
	}

	.pace-bar.busy {
		background: color-mix(in srgb, var(--add-item-color) 58%, var(--container-bg));
	}

	.pace-bar.idle {
		background: var(--calm-soft);
	}

	.drain-list,
	.chips,
	.storage-list,
	.items-list {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.drain-row {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 6px 0;
		border-bottom: 1px solid var(--calm-row-line);
		font-size: 13px;
	}

	.drain-name {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		font-weight: 500;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.drain-track {
		flex: none;
		width: 90px;
		height: 6px;
		border-radius: 3px;
		background: var(--calm-soft);
	}

	.drain-fill {
		display: block;
		height: 100%;
		border-radius: 3px;
		background: color-mix(in srgb, var(--event-remove) 60%, var(--container-bg));
	}

	.drain-net {
		flex: none;
		width: 44px;
		text-align: right;
		font-weight: 600;
		color: var(--event-remove);
	}

	.vs-rows {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.vs-row {
		display: flex;
		align-items: center;
		gap: 10px;
		font-size: 13px;
	}

	.vs-year {
		width: 40px;
		color: var(--calm-muted);
	}

	.vs-track {
		flex: 1;
		height: 10px;
		border-radius: 5px;
		background: var(--calm-soft);
	}

	.vs-fill {
		display: block;
		height: 100%;
		border-radius: 5px;
	}

	.vs-fill.last {
		background: color-mix(in srgb, var(--event-remove) 28%, var(--container-bg));
	}

	.vs-fill.now {
		background: color-mix(in srgb, var(--event-remove) 60%, var(--container-bg));
	}

	.vs-num {
		width: 56px;
		text-align: right;
		font-weight: 500;
	}

	.hour-grid {
		display: grid;
		grid-template-columns: repeat(12, minmax(0, 1fr));
		gap: 4px;
	}

	.hour-dot {
		aspect-ratio: 1;
		border-radius: 4px;
		background: color-mix(in srgb, var(--add-item-color) var(--mix), var(--container-bg));
	}

	.hour-dot.empty,
	.hour-bar.empty {
		background: var(--calm-soft);
	}

	.segments {
		display: flex;
		gap: 3px;
		height: 28px;
	}

	.segment {
		display: flex;
		align-items: center;
		min-width: 0;
		padding: 0 8px;
		overflow: hidden;
		border-radius: 6px;
		background: color-mix(in srgb, var(--loc) 22%, var(--container-bg));
		color: var(--text-color);
		font-size: 12px;
		font-weight: 600;
		white-space: nowrap;
	}

	.legend {
		display: flex;
		flex-wrap: wrap;
		gap: 12px;
		font-size: 12px;
		color: var(--calm-muted);
	}

	.legend-item {
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}

	.legend-swatch {
		flex: none;
		width: 8px;
		height: 8px;
		border-radius: 2px;
		background: var(--loc);
	}

	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}

	.chip {
		padding: 4px 10px;
		border-radius: 8px;
		background: var(--calm-soft);
		font-size: 13px;
	}

	.chip.more {
		color: var(--calm-muted);
	}

	/* Two columns */
	.columns {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		gap: 16px;
	}

	.days-card {
		flex: 3 1 560px;
		min-width: 0;
		padding: 16px 20px 18px;
	}

	.panel {
		flex: 2 1 340px;
		min-width: 0;
		padding: 16px 20px 18px;
	}

	.card-head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
	}

	.card-head.baseline {
		align-items: baseline;
	}

	.card-sub {
		font-size: 12px;
		color: var(--calm-muted);
	}

	.view-tray {
		margin-left: auto;
	}

	.focus-chip {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		max-width: 260px;
		height: 28px;
		min-height: 0;
		padding: 0 10px;
		border: none;
		border-radius: 8px;
		background: color-mix(in srgb, var(--add-item-color) var(--tint-pct), var(--container-bg));
		color: color-mix(in srgb, var(--add-item-color) var(--shade-pct), var(--shade-base));
		font: inherit;
		font-size: 12px;
		font-weight: 500;
		cursor: pointer;
	}

	.focus-chip-name {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.chart {
		position: relative;
		margin-top: 14px;
	}

	.chart-svg {
		display: block;
		width: 100%;
		height: 230px;
		overflow: visible;
	}

	.chart-svg line,
	.chart-svg polyline {
		vector-effect: non-scaling-stroke;
	}

	.grid-line {
		stroke: var(--calm-row-line);
	}

	.base-line {
		stroke: var(--calm-border);
	}

	.selected-line {
		stroke: color-mix(in srgb, var(--add-item-color) var(--shade-pct), var(--shade-base));
		stroke-width: 2;
		opacity: 0.5;
	}

	.added-line,
	.removed-line {
		fill: none;
		stroke-width: 2.5;
		stroke-linejoin: round;
		stroke-linecap: round;
	}

	.added-line {
		stroke: var(--event-add);
	}

	.removed-line {
		stroke: var(--event-remove);
	}

	.chart-hits {
		position: absolute;
		inset: 0;
		display: flex;
	}

	.chart-hit {
		flex: 1;
		min-width: 0;
		min-height: 0;
		padding: 0;
		border: none;
		border-radius: 6px;
		background: transparent;
		cursor: pointer;
	}

	.chart-hit:hover {
		background: color-mix(in srgb, var(--add-item-color) 6%, transparent);
	}

	.page-container .chart-hit:focus-visible {
		outline-offset: -2px;
	}

	.ticks {
		display: flex;
		justify-content: space-between;
		gap: 8px;
		margin-top: 8px;
		font-size: 12px;
	}

	.tick {
		display: flex;
		flex-direction: column;
	}

	.tick:last-child {
		text-align: right;
	}

	.tick-day {
		font-weight: 500;
	}

	.tick-date {
		color: var(--calm-muted);
	}

	.calendar {
		display: grid;
		grid-template-columns: repeat(7, minmax(0, 1fr));
		gap: 6px;
		margin-top: 14px;
	}

	.weekday {
		padding: 0 4px;
		font-size: 12px;
		color: var(--calm-muted);
	}

	.tile {
		display: flex;
		flex-direction: column;
		gap: 3px;
		min-width: 0;
		min-height: 76px;
		padding: 7px 8px;
		border: none;
		border-radius: 10px;
		font: inherit;
		text-align: left;
		color: var(--text-color);
	}

	button.tile {
		background: color-mix(in srgb, var(--add-item-color) var(--mix), var(--container-bg));
		cursor: pointer;
	}

	.tile.selected {
		box-shadow: 0 0 0 2px
			color-mix(in srgb, var(--add-item-color) var(--shade-pct), var(--shade-base));
	}

	.tile.off {
		border: 1px dashed var(--calm-row-line);
		font-size: 12px;
		color: var(--calm-faint);
	}

	.tile-top {
		display: flex;
		justify-content: space-between;
		width: 100%;
		font-size: 12px;
	}

	.tile-date {
		font-weight: 600;
	}

	.tile-day {
		color: var(--calm-muted);
	}

	.tile-net {
		margin-top: auto;
		font-size: 15px;
		font-weight: 600;
	}

	.chart-legend {
		display: flex;
		flex-wrap: wrap;
		gap: 16px;
		margin-top: 10px;
		font-size: 12px;
		color: var(--calm-muted);
	}

	.legend-line {
		width: 14px;
		height: 3px;
		border-radius: 2px;
	}

	.legend-line.added {
		background: var(--event-add);
	}

	.legend-line.removed {
		background: var(--event-remove);
	}

	/* Right panel */
	.panel-head {
		display: flex;
		align-items: center;
		gap: 6px;
	}

	.panel-titles {
		flex: 1;
		min-width: 0;
	}

	.muted-label {
		overflow: hidden;
		font-size: 12px;
		color: var(--calm-muted);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.panel-title {
		margin: 2px 0 0;
		font-size: 18px;
		font-weight: 600;
		color: var(--text-color);
	}

	.icon-btn {
		display: flex;
		flex: none;
		align-items: center;
		justify-content: center;
		width: 34px;
		height: 34px;
		min-height: 0;
		padding: 0;
		border: none;
		border-radius: 10px;
		background: var(--calm-soft);
		color: var(--text-color);
		cursor: pointer;
	}

	.icon-btn:hover:not(:disabled) {
		background: color-mix(in srgb, var(--calm-muted) 8%, var(--calm-soft));
	}

	.icon-btn:disabled {
		opacity: 0.4;
		cursor: not-allowed;
	}

	.icon-btn.plain {
		background: transparent;
		color: var(--calm-muted);
	}

	.icon-btn.plain:hover {
		color: var(--text-color);
	}

	.mini-stats {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 8px;
		margin-top: 14px;
	}

	.mini {
		padding: 8px 10px;
		border-radius: 10px;
		background: var(--calm-soft);
	}

	.mini-label {
		font-size: 12px;
		color: var(--calm-muted);
	}

	.mini-value {
		font-size: 18px;
		font-weight: 600;
	}

	.panel-section-head {
		display: flex;
		align-items: center;
		gap: 8px;
		margin: 18px 0 8px;
	}

	.panel-subtitle {
		margin: 0;
		font-size: 13px;
		font-weight: 600;
		color: var(--text-color);
	}

	.soft-tag {
		margin-left: auto;
		padding: 2px 8px;
		border-radius: 6px;
		background: color-mix(in srgb, var(--add-item-color) var(--tint-pct), var(--container-bg));
		color: color-mix(in srgb, var(--add-item-color) var(--shade-pct), var(--shade-base));
		font-size: 12px;
		font-weight: 500;
		white-space: nowrap;
	}

	.hour-bars {
		display: flex;
		align-items: flex-end;
		gap: 2px;
		height: 64px;
		border-bottom: 1px solid var(--calm-border);
	}

	.hour-bar {
		flex: 1;
		border-radius: 2px 2px 0 0;
		background: color-mix(in srgb, var(--add-item-color) var(--mix), var(--container-bg));
	}

	.hours-axis {
		margin-top: 4px;
	}

	.storage-title {
		margin: 18px 0 4px;
	}

	.storage-row {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 6px 0;
		border-bottom: 1px solid var(--calm-row-line);
		font-size: 13px;
	}

	.storage-name {
		flex: 1;
	}

	.storage-row.unrecorded .storage-name {
		color: var(--calm-muted);
	}

	.storage-num {
		width: 56px;
		text-align: right;
	}

	/* Items table */
	.items-card {
		padding: 16px 20px 18px;
	}

	.items-scroll {
		margin-top: 8px;
		overflow-x: auto;
	}

	.items-table {
		min-width: 640px;
	}

	.items-row {
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 4px 8px;
		border-bottom: 1px solid var(--calm-row-line);
	}

	.items-header {
		padding: 6px 8px;
		border-bottom-color: var(--calm-border);
		font-size: 12px;
		font-weight: 500;
		color: var(--calm-muted);
	}

	.col-name {
		flex: 0 0 220px;
		min-width: 0;
	}

	.col-split {
		flex: 1;
		min-width: 0;
		text-align: center;
	}

	.col-records {
		width: 64px;
		text-align: right;
		color: var(--calm-muted);
	}

	.items-header .col-records {
		color: inherit;
	}

	.col-net {
		width: 56px;
		text-align: right;
		font-weight: 600;
	}

	.items-header .col-net {
		font-weight: inherit;
	}

	.col-link {
		flex: none;
		width: 28px;
	}

	.item-btn {
		min-height: 36px;
		padding: 0 10px;
		margin-left: -10px;
		overflow: hidden;
		border: none;
		border-radius: 8px;
		background: transparent;
		color: var(--text-color);
		font: inherit;
		font-weight: 500;
		text-align: left;
		text-overflow: ellipsis;
		white-space: nowrap;
		cursor: pointer;
	}

	.item-btn:hover:not([aria-pressed='true']) {
		background: var(--calm-soft);
	}

	.item-btn[aria-pressed='true'] {
		background: color-mix(in srgb, var(--add-item-color) var(--tint-pct), var(--container-bg));
		color: color-mix(in srgb, var(--add-item-color) var(--shade-pct), var(--shade-base));
	}

	.split {
		display: flex;
		align-items: center;
	}

	.side {
		display: flex;
		flex: 1;
		align-items: center;
		gap: 6px;
		min-width: 0;
	}

	.side-in {
		justify-content: flex-end;
	}

	.side-num {
		font-size: 12px;
	}

	.side-bar {
		height: 8px;
	}

	.side-bar.in {
		border-radius: 4px 0 0 4px;
		background: color-mix(in srgb, var(--event-add) 60%, var(--container-bg));
	}

	.side-bar.out {
		border-radius: 0 4px 4px 0;
		background: color-mix(in srgb, var(--event-remove) 60%, var(--container-bg));
	}

	.split-axis {
		flex: none;
		width: 2px;
		height: 16px;
		background: var(--calm-border);
	}

	.history-link {
		display: flex;
		align-items: center;
		justify-content: center;
		height: 28px;
		border-radius: 8px;
		color: var(--calm-muted);
	}

	.history-link:hover {
		background: var(--calm-soft);
		color: var(--text-color);
	}

	.more-row {
		display: flex;
		justify-content: center;
		margin-top: 12px;
	}

	.more-btn {
		height: 36px;
		min-height: 0;
		padding: 0 14px;
		border: none;
		border-radius: 10px;
		background: var(--calm-soft);
		color: var(--text-color);
		font: inherit;
		font-size: 13px;
		font-weight: 500;
		cursor: pointer;
	}

	.more-btn:hover {
		background: color-mix(in srgb, var(--calm-muted) 8%, var(--calm-soft));
	}

	/* Skeletons */
	.skeleton {
		display: block;
		border-radius: 6px;
		background: var(--calm-soft);
	}

	.sk-summary {
		width: min(520px, 100%);
		height: 20px;
		margin-top: 8px;
	}

	.sk-small {
		width: 64px;
		height: 12px;
	}

	.sk-value {
		width: 90px;
		height: 26px;
		margin: 4px 0;
	}

	.sk-note {
		width: 140px;
		height: 12px;
	}

	.sk-headline {
		width: 85%;
		height: 20px;
	}

	.sk-block {
		height: 64px;
	}

	.sk-chart {
		height: 260px;
	}

	.sk-row {
		height: 36px;
		margin: 6px 0;
	}

	/* ---- Phones ---- */
	@media (max-width: 48rem) {
		.page-container {
			gap: 16px;
			padding: 24px 16px 48px;
		}

		.content {
			gap: 16px;
		}

		.page-head h1 {
			font-size: 24px;
		}

		.summary {
			font-size: 15px;
		}

		.toolbar {
			flex-direction: column;
			align-items: stretch;
		}

		.range-tray {
			display: flex;
			max-width: 100%;
			overflow-x: auto;
			flex-wrap: nowrap;
			scrollbar-width: none;
		}

		.range-tray::-webkit-scrollbar {
			display: none;
		}

		.tray-btn {
			flex: none;
			height: 44px;
		}

		.tray-btn.small {
			height: 38px;
		}

		.toolbar-end {
			display: grid;
			grid-template-columns: repeat(2, minmax(0, 1fr));
			margin-left: 0;
		}

		.season-trigger,
		.export-btn {
			justify-content: center;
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

		.field {
			flex: 1 1 140px;
		}

		.day-select {
			flex: 1;
			height: 44px;
			font-size: 14px;
		}

		.totals {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}

		.total {
			padding: 12px 14px;
		}

		.total:nth-child(odd) {
			border-left: none;
		}

		.total:nth-child(n + 3) {
			border-top: 1px solid var(--calm-row-line);
		}

		.total-value {
			font-size: 20px;
		}

		.finding-grid {
			grid-template-columns: minmax(0, 1fr);
		}

		.finding {
			padding: 16px;
		}

		.finding-link,
		.more-btn {
			height: 44px;
		}

		.columns > .card {
			flex-basis: 100%;
		}

		.days-card,
		.panel,
		.items-card {
			padding: 14px 16px 16px;
		}

		.calendar {
			gap: 4px;
		}

		.tile {
			min-height: 48px;
			padding: 5px 6px;
		}

		.tile-day {
			display: none;
		}

		.tile-top {
			font-size: 11px;
		}

		.tile-net {
			font-size: 12px;
		}

		.tile.off {
			font-size: 11px;
		}

		.icon-btn {
			width: 44px;
			height: 44px;
		}

		.focus-chip {
			height: 36px;
		}

		.item-btn {
			min-height: 44px;
		}

		.history-link {
			width: 44px;
			height: 44px;
		}

		.col-link {
			width: 44px;
		}
	}
</style>
