<script>
	import { fly } from 'svelte/transition';
	import { cubicOut } from 'svelte/easing';
	import { prefersReducedMotion } from 'svelte/motion';
	import { tick } from 'svelte';
	import Icon from './Icon.svelte';
	import AnimatedCount from './AnimatedCount.svelte';
	import { numericInput } from '../lib/numericInput.js';
	import { reveal } from '../lib/resizeMotion.js';
	import { inspectItemStock, locationLabel } from '../lib/stockLocations.js';
	import { getStorageTypeIcon } from '../lib/tableUtils.js';
	import { tooltip } from '../lib/tooltip.svelte.js';

	// Two cells of an Adjust Stock row: the location lines (desktop columns 2-4,
	// through subgrid) and the actions (column 5). `shown` marks locations changed
	// or opened this session, which keep their line even at 0.
	let { item, shown = {}, onshow, onchange, ontransfer, onreset } = $props();
	let amounts = $state({});
	// Clicks made while a change is saving wait here, summed per location, and go
	// out as one change when it answers: rapid clicks all count and none blocks.
	/** @type {Record<string, number>} */
	let queued = $state({});
	let busy = $state(false);
	let error = $state('');
	/** @type {HTMLElement | undefined} */
	let root = $state();
	// The change a click just sent, shown beside the confirmed balance until that
	// balance rolls over (or the action ends up queued/needing attention). It gives
	// instant feedback without displaying an unconfirmed number as the balance.
	// Raw state keeps object identity, so `inflight === sent` checks below hold.
	let inflight = $state.raw(null);
	const stock = $derived(inspectItemStock(item));
	const visible = $derived(
		stock.locations.filter(
			(location) =>
				stock.stockByStorage[location] > 0 ||
				shown?.[location] ||
				(stock.total === 0 && location === stock.storageType)
		)
	);
	const hidden = $derived(stock.locations.filter((location) => !visible.includes(location)));
	const ghost = $derived(
		inflight && stock.stockByStorage[inflight.location] === inflight.base ? inflight : null
	);
	const ms = (base) => (prefersReducedMotion.current ? 0 : base);
	// Everything clicked but not yet in the confirmed balance, for the ghost.
	const pendingFor = (location) =>
		(ghost?.location === location ? ghost.delta : 0) + (queued[location] ?? 0);

	// An empty box means 1.
	const amountFor = (location) => {
		const raw = String(amounts[location] ?? '').trim();
		return raw === '' ? 1 : Number(raw);
	};
	const isAmount = (amount) => Number.isSafeInteger(amount) && amount > 0;
	const canAdd = (location) => isAmount(amountFor(location));
	// Removing more than the location will hold (after the changes still on their
	// way) is blocked here, never clamped; the data layer checks again.
	const canRemove = (location) => {
		const amount = amountFor(location);
		return isAmount(amount) && amount <= stock.stockByStorage[location] + pendingFor(location);
	};

	function adjust(location, sign) {
		if (sign > 0 ? !canAdd(location) : !canRemove(location)) return;
		queued[location] = (queued[location] ?? 0) + amountFor(location) * sign;
		amounts[location] = '';
		error = '';
		send();
	}

	// Sends the waiting clicks one change at a time. A change that fails or needs
	// attention drops the clicks still waiting, so nothing lands after a problem.
	async function send() {
		if (busy) return;
		busy = true;
		try {
			for (;;) {
				const location = Object.keys(queued).find((key) => queued[key] !== 0);
				if (!location) break;
				const delta = queued[location];
				queued[location] = 0;
				const sent = { location, delta, base: stock.stockByStorage[location] };
				inflight = sent;
				// Safety net: if the confirmed balance never moves (a concurrent change
				// netted it out), do not leave the ghost hanging around.
				const expire = setTimeout(() => {
					if (inflight === sent) inflight = null;
				}, 4000);
				let ok = false;
				try {
					const result = await onchange(item, delta, location);
					ok = result?.status === 'applied' || result?.status === 'queued';
					if (!ok)
						error = result?.error || 'This change needs attention. Review the pending changes.';
					if (result?.status !== 'applied' && inflight === sent) inflight = null;
				} catch (cause) {
					error = cause instanceof Error ? cause.message : 'Could not save the change.';
					if (inflight === sent) inflight = null;
				}
				if (inflight !== sent) clearTimeout(expire);
				if (!ok) {
					queued = {};
					break;
				}
			}
		} finally {
			busy = false;
		}
	}

	async function showLocation(location) {
		onshow?.(location);
		await tick();
		/** @type {HTMLInputElement | null | undefined} */
		const input = root?.querySelector(`input[data-location="${location}"]`);
		input?.focus();
	}
</script>

<div class="locs" bind:this={root}>
	{#if stock.error}
		<p class="error" role="alert">{stock.error}</p>
	{:else}
		{#each visible as location (location)}
			{@const balance = stock.stockByStorage[location]}
			{@const pending = pendingFor(location)}
			<div class="line" data-location={location} transition:reveal>
				<span class="loc-label">
					<Icon name={getStorageTypeIcon(location)} size={14} class="loc-icon" />
					<span class="loc-text">{locationLabel(location)}</span>
				</span>
				<span class="loc-count">
					<span class={['count', { zero: balance === 0 }]}>
						<AnimatedCount value={balance} />
						{#if pending !== 0}
							<span
								class={['ghost', { 'ghost-minus': pending < 0 }]}
								aria-hidden="true"
								in:fly={{ y: 6, duration: ms(180), easing: cubicOut }}
								out:fly={{ y: -6, duration: ms(220), easing: cubicOut }}
							>
								{pending > 0 ? '+' : '−'}{Math.abs(pending)}
							</span>
						{/if}
					</span>
				</span>
				<span class="loc-step">
					<span class={['step', { busy: busy && inflight?.location === location }]}>
						<button
							type="button"
							class="st-btn"
							disabled={!canRemove(location)}
							aria-label="Remove from {locationLabel(location)} for {item.name}"
							onclick={() => adjust(location, -1)}>−</button
						>
						<input
							class="st-in"
							type="text"
							inputmode="numeric"
							placeholder="by 1"
							data-location={location}
							bind:value={amounts[location]}
							{@attach numericInput()}
							aria-label="Amount for {item.name} in {locationLabel(location)}"
							onkeydown={(event) => {
								if (event.key === 'Enter') {
									event.preventDefault();
									adjust(location, 1);
								}
							}}
						/>
						<button
							type="button"
							class="st-btn"
							disabled={!canAdd(location)}
							aria-label="Add to {locationLabel(location)} for {item.name}"
							onclick={() => adjust(location, 1)}>+</button
						>
					</span>
				</span>
			</div>
		{/each}
	{/if}
	{#if error}<p class="error" role="alert" transition:reveal>{error}</p>{/if}
</div>

<div class="acts">
	{#if stock.locations.length === 2 && stock.total > 0}
		<button
			type="button"
			class="txt-btn"
			disabled={busy}
			aria-haspopup="dialog"
			onclick={() => ontransfer(item)}
		>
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
				><path d="M4 8h15"></path><path d="m15 4 4 4-4 4"></path><path d="M20 16H5"></path><path
					d="m9 20-4-4 4-4"
				></path></svg
			>
			Transfer
		</button>
	{/if}
	{#if hidden.length}
		<span class="adds">
			{#each hidden as location (location)}
				<button
					type="button"
					class="add-loc"
					data-location={location}
					aria-label="Add stock to {locationLabel(location)} for {item.name}"
					onclick={() => showLocation(location)}
				>
					<svg
						width="12"
						height="12"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="2.4"
						stroke-linecap="round"
						aria-hidden="true"
						><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"
						></line></svg
					>
					<Icon name={getStorageTypeIcon(location)} size={13} class="loc-icon" />
					{locationLabel(location)}
				</button>
			{/each}
		</span>
	{/if}
	<!-- Nothing to reset at 0: the slot stays empty so the other actions don't shift. -->
	{#if stock.total > 0}
		<button
			type="button"
			class="reset-btn"
			disabled={busy}
			aria-label="Reset {item.name} to 0"
			{@attach tooltip('Reset to 0')}
			onclick={() => onreset(item)}
		>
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
		</button>
	{/if}
</div>

<style>
	/* ── Location lines ─────────────────────────── */
	/* Desktop: the lines span the row's columns 2-4 and share them through
	   subgrid, so label, count and stepper line up from row to row. */
	.locs {
		grid-column: 2 / 5;
		display: grid;
		grid-template-columns: subgrid;
		align-content: start;
		row-gap: 6px;
		min-width: 0;
	}

	.line {
		--loc: var(--calm-muted);
		grid-column: 1 / -1;
		display: grid;
		grid-template-columns: subgrid;
		align-items: center;
		min-height: 34px;
	}

	.line[data-location='Freezer'],
	.add-loc[data-location='Freezer'] {
		--loc: var(--location-freezer);
	}
	.line[data-location='Refrigerator'],
	.add-loc[data-location='Refrigerator'] {
		--loc: var(--location-fridge);
	}
	.line[data-location='Dry Storage'],
	.add-loc[data-location='Dry Storage'] {
		--loc: var(--location-dry);
	}

	.loc-label {
		display: inline-flex;
		align-items: center;
		gap: 7px;
		min-width: 0;
		color: var(--calm-muted);
		font-size: 13px;
		white-space: nowrap;
	}

	.loc-text {
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.loc-label :global(.loc-icon),
	.add-loc :global(.loc-icon) {
		flex-shrink: 0;
		color: var(--loc);
	}

	.loc-count {
		display: flex;
		justify-content: center;
	}

	/* The ghost hangs off the count's right edge, so the count stays centred. */
	.count {
		position: relative;
		display: inline-block;
		color: var(--text-color);
		font-size: 14px;
		font-weight: 600;
		font-variant-numeric: tabular-nums;
	}

	.count.zero {
		color: var(--calm-faint);
	}

	.ghost {
		position: absolute;
		top: 50%;
		left: calc(100% + 6px);
		margin-top: -0.55em;
		padding: 0 0.35rem;
		border-radius: 999px;
		color: var(--event-add);
		background: var(--event-add-bg);
		font-size: 11.5px;
		font-weight: 700;
		line-height: 1.4;
		white-space: nowrap;
	}

	.ghost-minus {
		color: var(--event-remove);
		background: var(--event-remove-bg);
	}

	.loc-step {
		display: flex;
		justify-content: center;
	}

	.step {
		display: inline-flex;
		align-items: center;
		gap: 2px;
		height: 34px;
		padding: 2px;
		border-radius: 10px;
		background: var(--calm-soft);
		box-shadow: 0 0 0 1px transparent;
		transition: box-shadow 0.2s ease-out;
	}

	/* While a change saves, the pill picks up an accent edge until the balance rolls. */
	.step.busy {
		box-shadow: 0 0 0 1px var(--add-item-color);
	}

	/* min-height/padding reset the global button and input rules. */
	.st-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 32px;
		height: 100%;
		min-height: 0;
		padding: 0;
		border: none;
		border-radius: 8px;
		background: transparent;
		color: var(--text-color);
		font: inherit;
		font-size: 17px;
		font-weight: 600;
		line-height: 1;
		cursor: pointer;
		transition:
			background-color 0.12s ease-out,
			color 0.12s ease-out,
			transform 0.1s ease-out;
	}

	.st-btn:hover:not(:disabled) {
		background: var(--container-bg);
	}

	/* Greyed, not hidden, so every stepper keeps its shape. The faint colour does
	   the dimming; the global disabled opacity would wash it out further. */
	.st-btn:disabled {
		color: var(--calm-faint);
		opacity: 1;
		cursor: not-allowed;
	}

	.st-in {
		width: 64px;
		height: 100%;
		min-width: 0;
		min-height: 0;
		padding: 0;
		border: 1px solid var(--calm-border);
		border-radius: 7px;
		background: var(--container-bg);
		color: var(--text-color);
		font: inherit;
		font-size: 14px;
		font-weight: 600;
		text-align: center;
		font-variant-numeric: tabular-nums;
		transition: border-color 0.15s ease-out;
	}

	.st-in:hover {
		background: var(--container-bg);
	}

	.st-in::placeholder {
		color: var(--calm-faint);
		font-size: 12.5px;
		font-weight: 400;
	}

	.st-in:focus {
		outline: none;
		border-color: color-mix(in srgb, var(--add-item-color) 45%, var(--container-bg));
	}

	@media (prefers-reduced-motion: no-preference) {
		.st-btn:active:not(:disabled) {
			transform: scale(0.9);
		}
	}

	/* "+ Fridge": opens a hidden location so stock can be added there. It sits in
	   the actions cell, so it never adds a line to the row. */
	.adds {
		display: flex;
		flex-wrap: nowrap;
		gap: 6px;
	}

	.add-loc {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		height: 28px;
		min-height: 0;
		padding: 0 9px 0 7px;
		border: 1px dashed var(--calm-head-line);
		border-radius: 8px;
		background: transparent;
		color: var(--calm-muted);
		font: inherit;
		font-size: 12.5px;
		font-weight: 500;
		cursor: pointer;
		transition:
			color 0.15s ease-out,
			border-color 0.15s ease-out;
	}

	.add-loc:hover {
		color: var(--text-color);
		border-style: solid;
	}

	.error {
		grid-column: 1 / -1;
		margin: 0;
		color: var(--low-text);
		font-size: 12.5px;
	}

	/* ── Actions ─────────────────────────────────── */
	/* Fixed slots, so every row's actions line up down the column: Transfer, then
	   the "+ Location" link, then reset at the right edge. A missing action leaves
	   its slot empty instead of shifting the others. */
	/* Transfer and reset act on the whole item, so on a two-location row they sit
	   centred between the lines rather than on the first one. As a line opens or
	   closes (transition:reveal), the row's height eases and they glide with it. */
	.acts {
		grid-column: 5;
		align-self: center;
		display: grid;
		grid-template-columns: 96px 108px minmax(0, 1fr) 34px;
		align-items: center;
		column-gap: 6px;
		min-height: 34px;
	}

	.acts .txt-btn {
		grid-column: 1;
		justify-self: start;
	}

	.acts .adds {
		grid-column: 2;
		justify-self: start;
	}

	.acts .reset-btn {
		grid-column: 4;
	}

	/* Narrow tablets: the cell can't hold all three side by side, so the link
	   drops under Transfer. */
	@media (min-width: 48.0625rem) and (max-width: 64rem) {
		.acts {
			grid-template-columns: auto minmax(0, 1fr) 34px;
			row-gap: 6px;
		}

		.acts .adds {
			grid-column: 1 / 3;
			grid-row: 2;
		}

		.acts .reset-btn {
			grid-column: 3;
			grid-row: 1;
		}
	}

	.txt-btn {
		display: inline-flex;
		flex: none;
		align-items: center;
		gap: 6px;
		height: 34px;
		min-height: 0;
		padding: 0 10px;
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
			color 0.15s ease-out;
	}

	.txt-btn:hover:not(:disabled) {
		background: var(--calm-soft);
		color: var(--text-color);
	}

	/* Hidden until the row is hovered or holds focus; always shown on touch. */
	.reset-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 34px;
		height: 34px;
		min-height: 0;
		padding: 0;
		border: none;
		border-radius: 8px;
		background: transparent;
		color: var(--calm-muted);
		cursor: pointer;
		opacity: 0;
		transition:
			opacity 0.15s ease-out,
			background-color 0.15s ease-out,
			color 0.15s ease-out;
	}

	:global(.adjust-row:hover) .reset-btn,
	:global(.adjust-row:focus-within) .reset-btn,
	.reset-btn:focus-visible {
		opacity: 1;
	}

	.reset-btn:hover:not(:disabled) {
		background: color-mix(in srgb, var(--low-solid) var(--tint-pct), var(--container-bg));
		color: var(--low-text);
	}

	.txt-btn:disabled,
	.reset-btn:disabled {
		color: var(--calm-faint);
		cursor: not-allowed;
	}

	@media (pointer: coarse) {
		.reset-btn {
			opacity: 1;
		}
	}

	.st-btn:focus-visible,
	.add-loc:focus-visible,
	.txt-btn:focus-visible,
	.reset-btn:focus-visible {
		outline: 2px solid var(--add-item-color);
		outline-offset: 1px;
	}

	/* ── Phones: stacked lines, 44px targets ─────── */
	@media (max-width: 48rem) {
		.locs {
			display: flex;
			flex-direction: column;
		}

		.line {
			display: flex;
			gap: 8px;
			min-height: 44px;
		}

		.loc-label {
			font-size: 14px;
		}

		.loc-count {
			display: block;
		}

		.loc-step {
			margin-left: auto;
		}

		.step {
			height: 44px;
			padding: 3px;
		}

		.st-btn {
			width: 40px;
			font-size: 19px;
		}

		.st-in {
			font-size: 16px;
		}

		.add-loc {
			height: 44px;
			padding: 0 12px 0 10px;
			font-size: 13px;
		}

		.acts {
			display: flex;
			justify-content: flex-end;
			gap: 6px;
			min-height: 0;
		}

		.acts:not(:has(.txt-btn, .add-loc, .reset-btn:not(:disabled))) {
			display: none;
		}

		.txt-btn {
			height: 44px;
			padding: 0 12px;
		}

		.reset-btn {
			width: 44px;
			height: 44px;
			opacity: 1;
		}
	}
</style>
