<script>
	import { prefersReducedMotion } from 'svelte/motion';
	import { closeOnBackdrop } from '../lib/dialogBackdrop.js';
	import { formatCost, formatTotalValue, formatBooths, isLowStock } from '../lib/tableUtils.js';
	import Icon from './Icon.svelte';

	// The phone's item sheet: rises from the bottom when a row is tapped, shows
	// the item's numbers, and lists its editable fields. Editing or deleting
	// closes the sheet first, then hands over to the page's edit dialog or the
	// delete confirmation (which can't sit under a modal dialog's top layer).
	// Count is read-only here: count changes go through the stock ledger.
	let { item = null, boothsById = {}, onEdit, onDelete, onClose } = $props();

	let dialogEl = $state();
	let closing = $state(false);
	// The last item shown, so the sheet keeps its content while it slides away.
	let shown = $state(null);

	$effect.pre(() => {
		if (item) shown = item;
	});

	$effect(() => {
		if (!dialogEl) return;
		if (item && !dialogEl.open) {
			closing = false;
			dialogEl.showModal();
		} else if (!item && dialogEl.open) {
			close();
		}
	});

	/**
	 * Slide the sheet away, then close it and run `then` (skipped motion for
	 * reduced-motion preferences).
	 * @param {() => void} [then] Runs once the sheet has closed.
	 */
	function close(then) {
		if (!dialogEl?.open || closing) return;
		const dialog = dialogEl;
		/** @type {ReturnType<typeof setTimeout> | undefined} */
		let fallback;
		const finish = () => {
			clearTimeout(fallback);
			dialog.removeEventListener('animationend', onEnd);
			if (dialog.open) dialog.close();
			closing = false;
			onClose();
			then?.();
		};
		const onEnd = (/** @type {AnimationEvent} */ event) => {
			if (event.target === dialog) finish();
		};
		if (prefersReducedMotion.current) {
			finish();
			return;
		}
		closing = true;
		// In case the animation never reports its end (e.g. the tab is hidden).
		fallback = setTimeout(finish, 400);
		dialog.addEventListener('animationend', onEnd);
	}

	const count = $derived(parseFloat(shown?.count) || 0);
	const low = $derived(shown ? isLowStock(shown) : false);
	const lowCount = $derived(parseFloat(shown?.lowCount) || 0);
	const status = $derived(
		low ? `Running low: alert at ${lowCount}` : count === 0 ? 'Out of stock' : 'In stock'
	);
	const boothText = $derived(formatBooths(shown?.booths || [], boothsById).join(', '));
	const fields = $derived(
		shown
			? [
					{ field: 'name', label: 'Name', text: shown.name, value: shown.name },
					{
						field: 'lowCount',
						label: 'Low count',
						text: lowCount ? String(lowCount) : 'None',
						value: shown.lowCount
					},
					{
						field: 'cost',
						label: 'Cost',
						text: formatCost(shown.cost) || 'None',
						value: shown.cost
					},
					{ field: 'booths', label: 'Booths', text: boothText || 'None', value: shown.booths }
				]
			: []
	);

	function edit(field, value) {
		const id = shown.id;
		close(() => onEdit(id, field, value));
	}

	function remove() {
		const { id, name } = shown;
		close(() => onDelete(id, name));
	}
</script>

<dialog
	class={['sheet', { closing }]}
	aria-labelledby="item-sheet-title"
	bind:this={dialogEl}
	{@attach closeOnBackdrop(() => close())}
	oncancel={(event) => {
		event.preventDefault();
		close();
	}}
>
	{#if shown}
		<span class="grabber" aria-hidden="true"></span>
		<div class="sheet-head">
			<div class="sheet-title">
				<h2 id="item-sheet-title">{shown.name}</h2>
				<p class={['status', { 'is-low': low }]}>{status}</p>
			</div>
			<button type="button" class="close-btn" aria-label="Close" onclick={() => close()}>
				<svg
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="2"
					stroke-linecap="round"
					aria-hidden="true"
				>
					<line x1="18" y1="6" x2="6" y2="18"></line>
					<line x1="6" y1="6" x2="18" y2="18"></line>
				</svg>
			</button>
		</div>

		<div class="tiles">
			<div class="tile">
				<span class="tile-label">Count</span>
				<span class={['tile-value', { 'is-low': low }]}>{count}</span>
			</div>
			<div class="tile">
				<span class="tile-label">Each</span>
				<span class="tile-value">{formatCost(shown.cost) || '—'}</span>
			</div>
			<div class="tile value-tile">
				<span class="tile-label">Value</span>
				<span class="tile-value">{formatTotalValue(shown.count, shown.cost) || '—'}</span>
			</div>
		</div>

		<div class="fields">
			{#each fields as f (f.field)}
				<button type="button" class="field-row" onclick={() => edit(f.field, f.value)}>
					<span class="field-label">{f.label}</span>
					<span class="field-value">
						<span class={['field-text', { 'is-none': f.text === 'None' }]}>{f.text}</span>
						<span class="chev"><Icon name="chevron" size={16} /></span>
					</span>
				</button>
			{/each}
		</div>

		<button type="button" class="delete-btn" onclick={remove}>
			<svg
				viewBox="0 0 24 24"
				fill="none"
				stroke="currentColor"
				stroke-width="2"
				stroke-linecap="round"
				stroke-linejoin="round"
				aria-hidden="true"
			>
				<path d="M3 6h18"></path>
				<path d="M8 6V4h8v2"></path>
				<path d="m19 6-1 14H6L5 6"></path>
			</svg>
			Delete item
		</button>
	{/if}
</dialog>

<style>
	.sheet {
		position: fixed;
		inset: auto 0 0 0;
		width: 100%;
		max-width: 100%;
		max-height: 88dvh;
		margin: 0;
		padding: 8px 16px calc(20px + env(safe-area-inset-bottom, 0px));
		overflow-y: auto;
		overscroll-behavior: contain;
		border: none;
		border-radius: 18px 18px 0 0;
		background: var(--container-bg);
		color: var(--text-color);
		box-shadow: var(--sheet-shadow);
	}

	.sheet[open] {
		display: flex;
		flex-direction: column;
		gap: 14px;
		animation: sheet-in 260ms cubic-bezier(0.2, 0.8, 0.2, 1);
	}

	.sheet::backdrop {
		background: var(--nav-scrim);
	}

	.sheet[open]::backdrop {
		animation: scrim-in 220ms ease-out;
	}

	.sheet.closing {
		animation: sheet-out 200ms cubic-bezier(0.4, 0, 1, 1) forwards;
	}

	.sheet.closing::backdrop {
		animation: scrim-out 200ms ease-in forwards;
	}

	@keyframes sheet-in {
		from {
			transform: translateY(100%);
		}
	}

	@keyframes sheet-out {
		to {
			transform: translateY(100%);
		}
	}

	@keyframes scrim-in {
		from {
			opacity: 0;
		}
	}

	@keyframes scrim-out {
		to {
			opacity: 0;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.sheet[open],
		.sheet[open]::backdrop,
		.sheet.closing,
		.sheet.closing::backdrop {
			animation: none;
		}
	}

	.grabber {
		align-self: center;
		width: 36px;
		height: 4px;
		border-radius: 2px;
		background: var(--calm-border);
	}

	.sheet-head {
		display: flex;
		align-items: center;
		gap: 10px;
	}

	.sheet-title {
		flex: 1;
		min-width: 0;
	}

	.sheet-title h2 {
		margin: 0;
		overflow: hidden;
		font-size: 18px;
		font-weight: 600;
		letter-spacing: -0.01em;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.status {
		margin: 2px 0 0;
		font-size: 13px;
		color: var(--calm-muted);
	}

	.close-btn {
		display: inline-flex;
		flex: none;
		align-items: center;
		justify-content: center;
		width: 40px;
		height: 40px;
		min-height: 0;
		padding: 0;
		border: none;
		border-radius: 10px;
		background: var(--calm-soft);
		color: var(--calm-muted);
	}

	.close-btn svg {
		width: 16px;
		height: 16px;
	}

	.close-btn:focus-visible,
	.field-row:focus-visible,
	.delete-btn:focus-visible {
		outline: 2px solid var(--add-item-color);
		outline-offset: -2px;
	}

	.tiles {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 6px;
	}

	.tile {
		min-width: 0;
		padding: 9px 12px;
		border-radius: 10px;
		background: var(--calm-soft);
	}

	.value-tile {
		background: color-mix(in srgb, var(--add-item-color) var(--tint-pct), var(--container-bg));
	}

	.tile-label {
		display: block;
		font-size: 12px;
		color: var(--calm-muted);
	}

	.tile-value {
		display: block;
		overflow: hidden;
		font-size: 17px;
		font-weight: 600;
		font-variant-numeric: tabular-nums;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.fields {
		display: flex;
		flex-direction: column;
		overflow: hidden;
		border: 1px solid var(--calm-border);
		border-radius: 12px;
	}

	.field-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		width: 100%;
		min-height: 48px;
		padding: 0 12px 0 14px;
		border: none;
		border-bottom: 1px solid var(--calm-row-line);
		border-radius: 0;
		background: none;
		color: var(--text-color);
		font-size: 14px;
		text-align: left;
		transition: background-color 0.15s ease-out;
	}

	.field-row:last-child {
		border-bottom: none;
	}

	.field-row:active {
		background: var(--calm-soft);
	}

	.field-label {
		flex: none;
		color: var(--calm-muted);
	}

	.field-value {
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: 8px;
		min-width: 0;
		font-size: 14.5px;
		font-variant-numeric: tabular-nums;
	}

	.field-text {
		overflow: hidden;
		min-width: 0;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.field-text.is-none {
		color: var(--calm-faint);
	}

	.chev {
		display: inline-flex;
		flex: none;
		color: var(--calm-faint);
	}

	.delete-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 8px;
		height: 44px;
		min-height: 44px;
		padding: 0;
		border: none;
		border-radius: 10px;
		background: transparent;
		color: var(--low-text);
		font-size: 14px;
		font-weight: 500;
	}

	.delete-btn svg {
		width: 16px;
		height: 16px;
	}

	.delete-btn:active {
		background: color-mix(in srgb, var(--low-solid) 8%, var(--container-bg));
	}

	.is-low {
		color: var(--low-text);
	}
</style>
