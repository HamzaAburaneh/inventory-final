<script>
	import {
		formatCost,
		formatTotalValue,
		formatBooths,
		boothTagColor,
		isLowStock
	} from '../lib/tableUtils.js';
	import Icon from './Icon.svelte';
	import LowStockIcon from './LowStockIcon.svelte';
	import StockLocationChips from './StockLocationChips.svelte';

	let { item, boothsById = {}, onEdit, onDelete } = $props();

	const low = $derived(isLowStock(item));
	const lowLabel = $derived(
		`Low stock: ${parseFloat(item.count) || 0} left (alert at ${parseFloat(item.lowCount) || 0})`
	);
	const countIsZero = $derived((parseFloat(item.count) || 0) === 0);
	const totalIsZero = $derived((parseFloat(item.count) || 0) * (parseFloat(item.cost) || 0) === 0);
	const costIsZero = $derived(!item.cost || (parseFloat(item.cost) || 0) === 0);
	const lowIsZero = $derived(!item.lowCount || (parseFloat(item.lowCount) || 0) === 0);
	const rawBooths = $derived(item.booths || []);
	const boothList = $derived(formatBooths(rawBooths, boothsById));

	function edit(field, value) {
		onEdit(item.id, field, value);
	}
</script>

<div class={['item-card', { 'is-low': low }]}>
	<!-- Read-only summary -->
	<div class="name-row">
		<button class="name-btn" onclick={() => edit('name', item.name)} aria-label="Edit name">
			<span class="name-text">{item.name}</span>
			<span class="name-pencil"><Icon name="pencil" size={15} /></span>
		</button>
		{#if low}
			<span class="low-flag" role="img" aria-label={lowLabel}><LowStockIcon size={18} /></span>
		{/if}
	</div>

	<div class="stat-row">
		<div class="stat">
			<span class="stat-label">Count</span>
			<span class={['stat-value', { 'is-zero': countIsZero, 'is-low': low }]}>{item.count}</span>
		</div>
		<div class="stat total-tile">
			<span class="stat-label">Value</span>
			<span class={['stat-value', { 'is-zero': totalIsZero }]}
				>{formatTotalValue(item.count, item.cost)}</span
			>
		</div>
	</div>

	<div class="chips-row"><StockLocationChips {item} variant="tag" /></div>
	<!-- Editable fields -->
	<span class="edit-hint">Tap to edit</span>
	<div class="edit-panel">
		<button class="edit-row" onclick={() => edit('lowCount', item.lowCount)}>
			<span class="row-label">Low count</span>
			<span class="row-value">
				<span class={['row-text', { 'is-zero': lowIsZero }]}
					>{item.lowCount != null ? item.lowCount : ''}</span
				>
				<span class="chev"><Icon name="chevron" size={16} /></span>
			</span>
		</button>

		<button class="edit-row" onclick={() => edit('cost', item.cost)}>
			<span class="row-label">Cost</span>
			<span class="row-value">
				<span class={['row-text', { 'is-zero': costIsZero }]}>{formatCost(item.cost)}</span>
				<span class="chev"><Icon name="chevron" size={16} /></span>
			</span>
		</button>

		<button class="edit-row" onclick={() => edit('booths', item.booths)}>
			<span class="row-label">Booths</span>
			<span class="row-value">
				{#if boothList.length}
					<span class="booths-tags">
						{#each rawBooths as boothId, i (boothId)}
							<span class="booth-tag" style:--booth-color={boothTagColor(boothId, boothsById)}>
								{boothList[i]}
							</span>
						{/each}
					</span>
				{:else}
					<span class="row-text is-zero">None</span>
				{/if}
				<span class="chev"><Icon name="chevron" size={16} /></span>
			</span>
		</button>
	</div>

	<div class="card-foot">
		<button
			class="delete-btn"
			onclick={() => onDelete(item.id, item.name)}
			aria-label="Delete item"
		>
			<svg
				viewBox="0 0 24 24"
				fill="none"
				stroke="currentColor"
				stroke-width="2"
				stroke-linecap="round"
				stroke-linejoin="round"
				aria-hidden="true"
			>
				<polyline points="3 6 5 6 21 6"></polyline>
				<path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"
				></path>
				<line x1="10" y1="11" x2="10" y2="17"></line>
				<line x1="14" y1="11" x2="14" y2="17"></line>
			</svg>
			Delete
		</button>
	</div>
</div>

<style>
	/* Outlined card on the calm theme tokens (same in both themes). */
	.item-card {
		background: var(--container-bg);
		border: 1px solid var(--calm-border);
		border-radius: 12px;
		padding: 0.85rem 0.9rem;
	}

	/* Low stock: faint red fill and a red left edge (inset so the corners stay round). */
	.item-card.is-low {
		background: var(--low-row-bg);
		box-shadow: inset 3px 0 0 var(--low-solid);
	}

	/* Header — item name doubles as the "edit name" control. */
	.name-row {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}

	.name-btn {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		flex: 1;
		min-width: 0;
		background: none;
		border: none;
		padding: 0;
		cursor: pointer;
		color: var(--text-color);
		text-align: left;
	}

	.name-text {
		font-size: 1.05rem;
		font-weight: 600;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		min-width: 0;
	}

	.name-pencil {
		margin-left: auto;
		display: inline-flex;
		flex-shrink: 0;
		color: var(--calm-faint);
	}

	.low-flag {
		display: inline-flex;
		flex-shrink: 0;
	}

	/* Read-only stat tiles. */
	.stat-row {
		display: flex;
		gap: 0.5rem;
		margin-top: 0.75rem;
	}

	.stat {
		flex: 1;
		min-width: 0;
		border: 1px solid var(--calm-border);
		border-radius: 10px;
		padding: 0.5rem 0.65rem;
	}

	.stat.total-tile {
		background: color-mix(in srgb, var(--add-item-color) var(--tint-pct), var(--container-bg));
		border-color: color-mix(in srgb, var(--add-item-color) 25%, var(--container-bg));
	}

	.stat-label {
		display: block;
		font-size: 12px;
		color: var(--calm-muted);
	}

	.stat-value {
		display: block;
		margin-top: 0.15rem;
		font-size: 1.05rem;
		font-weight: 600;
		font-variant-numeric: tabular-nums;
		color: var(--text-color);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.stat-value.is-low {
		color: var(--low-text);
	}

	/* De-emphasize empty / zero values so real numbers stand out. */
	.is-zero {
		color: var(--calm-faint);
		font-weight: 400;
	}

	.chips-row {
		margin-top: 0.75rem;
	}

	.edit-hint {
		display: block;
		margin: 0.9rem 0 0.4rem;
		font-size: 12px;
		font-weight: 500;
		color: var(--calm-muted);
	}

	.edit-panel {
		border: 1px solid var(--calm-border);
		border-radius: 10px;
		overflow: hidden;
	}

	.edit-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		width: 100%;
		background: none;
		border: none;
		border-bottom: 1px solid var(--calm-row-line);
		padding: 0.7rem 0.75rem;
		cursor: pointer;
		color: var(--text-color);
		text-align: left;
		transition: background-color 0.15s ease-out;
	}

	.edit-row:last-child {
		border-bottom: none;
	}

	.edit-row:active {
		background: var(--calm-soft);
	}

	.row-label {
		flex-shrink: 0;
		font-size: 0.85rem;
		color: var(--calm-muted);
	}

	.row-value {
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: 0.55rem;
		flex: 1;
		min-width: 0;
		font-size: 0.9rem;
		font-variant-numeric: tabular-nums;
	}

	.row-text {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		min-width: 0;
	}

	.chev {
		display: inline-flex;
		flex-shrink: 0;
		color: var(--calm-faint);
	}

	/* Booth pills — soft tint of the booth colour, shaded text, no dot. */
	.booths-tags {
		display: flex;
		flex-wrap: wrap;
		justify-content: flex-end;
		gap: 4px;
		min-width: 0;
	}

	.booth-tag {
		display: inline-flex;
		align-items: center;
		height: 22px;
		padding: 0 8px;
		border-radius: 999px;
		background: color-mix(in srgb, var(--booth-color) var(--tint-pct), var(--container-bg));
		color: color-mix(in srgb, var(--booth-color) var(--shade-pct), var(--shade-base));
		font-size: 12px;
		font-weight: 500;
		line-height: 1;
		white-space: nowrap;
	}

	/* Delete footer. */
	.card-foot {
		display: flex;
		justify-content: center;
		margin-top: 0.85rem;
	}

	.delete-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 0.5rem;
		padding: 0.55rem 1.4rem;
		border: 1px solid color-mix(in srgb, var(--low-solid) 45%, var(--container-bg));
		border-radius: 8px;
		font-size: 0.9rem;
		font-weight: 500;
		color: var(--low-text);
		background: transparent;
		cursor: pointer;
		transition:
			transform 0.12s ease-out,
			background-color 0.15s ease-out;
	}

	.delete-btn:hover {
		background: color-mix(in srgb, var(--low-solid) var(--tint-pct), transparent);
	}

	.delete-btn svg {
		width: 1.1rem;
		height: 1.1rem;
	}

	.delete-btn:active {
		transform: scale(0.97);
	}

	@media (prefers-reduced-motion: reduce) {
		.delete-btn:active {
			transform: none;
		}
	}
</style>
