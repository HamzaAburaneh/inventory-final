<script>
	import { formatTotalValue, formatBooths, isLowStock } from '../lib/tableUtils.js';
	import StockLocationChips from './StockLocationChips.svelte';

	// One compact phone row: name, location tags and booth labels on the left,
	// count and value (or the low alert) on the right. Tapping it opens the
	// item's sheet (ItemSheetMobile), where its fields are edited.
	let { item, boothsById = {}, onOpen } = $props();

	const count = $derived(parseFloat(item.count) || 0);
	const low = $derived(isLowStock(item));
	const lowCount = $derived(parseFloat(item.lowCount) || 0);
	const boothLabels = $derived(formatBooths(item.booths || [], boothsById));
	const label = $derived(`${item.name}, ${count} in stock${low ? ', running low' : ''}`);
</script>

<div class="item-row">
	<button type="button" class="row-hit" aria-label={label} onclick={() => onOpen(item.id)}></button>
	<div class="row-main">
		<span class="row-name">{item.name}</span>
		<div class="row-tags">
			<StockLocationChips {item} variant="tag" small />
			{#each boothLabels as booth, i (i)}
				<span class="booth-tag">{booth}</span>
			{/each}
		</div>
	</div>
	<div class="row-side">
		<span class={['row-count', { 'is-low': low, 'is-zero': count === 0 }]}>{count}</span>
		{#if low}
			<span class="row-sub is-low">alert at {lowCount}</span>
		{:else}
			<span class="row-sub">{formatTotalValue(item.count, item.cost)}</span>
		{/if}
	</div>
</div>

<style>
	/* The whole row is one tap target: a transparent button stretched over it,
	   with the content drawn above and letting taps fall through. */
	.item-row {
		position: relative;
		display: flex;
		align-items: flex-start;
		gap: 12px;
		padding: 12px 16px;
		border-bottom: 1px solid var(--calm-row-line);
		background: var(--container-bg);
		color: var(--text-color);
		transition: background-color 0.15s ease-out;
	}

	.item-row:has(.row-hit:active) {
		background: color-mix(in srgb, var(--text-color) 4%, var(--container-bg));
	}

	.row-hit {
		position: absolute;
		inset: 0;
		z-index: 0;
		width: 100%;
		min-height: 0;
		margin: 0;
		padding: 0;
		border: none;
		border-radius: 0;
		background: transparent;
		cursor: pointer;
	}

	.row-hit:focus-visible {
		outline: 2px solid var(--add-item-color);
		outline-offset: -2px;
	}

	.row-main,
	.row-side {
		position: relative;
		z-index: 1;
		pointer-events: none;
	}

	.row-main {
		display: flex;
		flex: 1;
		flex-direction: column;
		gap: 6px;
		min-width: 0;
	}

	.row-name {
		overflow: hidden;
		font-size: 15px;
		font-weight: 500;
		line-height: 1.35;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.row-tags {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
	}

	/* Booth labels: plain grey, names alone tell them apart. */
	.booth-tag {
		display: inline-flex;
		align-items: center;
		height: 22px;
		padding: 0 8px;
		border-radius: 999px;
		background: var(--calm-soft);
		color: var(--text-color);
		font-size: 12px;
		font-weight: 500;
		line-height: 1;
		white-space: nowrap;
	}

	.row-side {
		display: flex;
		flex: none;
		flex-direction: column;
		align-items: flex-end;
		gap: 3px;
		padding-top: 1px;
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}

	.row-count {
		font-size: 15px;
		font-weight: 600;
	}

	.row-count.is-zero {
		color: var(--calm-faint);
	}

	.row-sub {
		font-size: 12.5px;
		color: var(--calm-muted);
	}

	/* After .is-zero so an empty item with an alert still reads as low. */
	.row-count.is-low,
	.row-sub.is-low {
		color: var(--low-text);
	}
</style>
