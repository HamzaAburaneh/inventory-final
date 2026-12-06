<script>
	import {
		formatCost,
		formatTotalValue,
		formatBooths,
		boothTagColor,
		isLowStock
	} from '../lib/tableUtils.js';
	import LowStockIcon from './LowStockIcon.svelte';
	import StockLocationChips from './StockLocationChips.svelte';

	let {
		type,
		value,
		item,
		boothsById = {},
		onEdit,
		onDelete,
		onTooltipShow,
		onTooltipHide
	} = $props();

	const low = $derived(isLowStock(item));
	const countValue = $derived(parseFloat(item.count) || 0);
	const lowValue = $derived(parseFloat(item.lowCount) || 0);
	const totalIsZero = $derived(countValue * (parseFloat(item.cost) || 0) === 0);
	const lowLabel = $derived(`Low stock: ${countValue} left (alert at ${lowValue})`);

	function handleEdit(field, currentValue) {
		onEdit(item.id, field, currentValue);
	}

	function handleDelete() {
		onDelete(item.id, item.name);
	}
</script>

{#if type === 'name'}
	<td class="name-col" data-label="Name">
		<div class="cell-content">
			<button
				class="cell-value-btn name-btn"
				data-tooltip="Edit Name"
				aria-label="Edit Name"
				onclick={(e) => {
					e.preventDefault();
					e.stopPropagation();
					handleEdit('name', value);
				}}
				onmouseenter={onTooltipShow}
				onmouseleave={onTooltipHide}
			>
				<span class="name-text">{value}</span>
			</button>
			{#if low}
				<!-- A button so keyboard users can reach the explanation; it does nothing
				     on click. The tooltip sits to the right so the scroller can't clip it. -->
				<button type="button" class="low-flag" aria-label={lowLabel}>
					<LowStockIcon size={18} />
					<span class="low-tip" aria-hidden="true">{lowLabel}</span>
				</button>
			{/if}
		</div>
	</td>
{:else if type === 'count'}
	<td class="count-col num" data-label="Count">
		<span class={['count-text', { 'is-zero': countValue === 0, 'is-low': low }]}>{value}</span>
	</td>
{:else if type === 'lowCount'}
	<td class="lowcount-col num" data-label="Low alert">
		<button
			class="cell-value-btn"
			data-tooltip="Edit Low Count"
			aria-label="Edit Low Count"
			onclick={(e) => {
				e.preventDefault();
				e.stopPropagation();
				handleEdit('lowCount', value);
			}}
			onmouseenter={onTooltipShow}
			onmouseleave={onTooltipHide}
		>
			<span>{lowValue === 0 ? '' : value}</span>
		</button>
	</td>
{:else if type === 'cost'}
	<td class="cost-col num" data-label="Unit cost">
		<button
			class="cell-value-btn muted"
			data-tooltip="Edit Cost"
			aria-label="Edit Cost"
			onclick={(e) => {
				e.preventDefault();
				e.stopPropagation();
				handleEdit('cost', value);
			}}
			onmouseenter={onTooltipShow}
			onmouseleave={onTooltipHide}
		>
			<span>{formatCost(value)}</span>
		</button>
	</td>
{:else if type === 'totalValue'}
	<td class="totalvalue-col num" data-label="Value">
		<span class="value-text">{totalIsZero ? '' : formatTotalValue(item.count, item.cost)}</span>
	</td>
{:else if type === 'stockByStorage'}
	<td class="storage-col" data-label="Location"><StockLocationChips {item} variant="tag" /></td>
{:else if type === 'booths'}
	<td class="booths-col" data-label="Booths">
		<div class="booths-container">
			{#each value || [] as boothId (boothId)}
				<button
					class="booth-tag-btn"
					data-tooltip="Edit Booths"
					aria-label="Edit Booths"
					onclick={(e) => {
						e.preventDefault();
						e.stopPropagation();
						handleEdit('booths', value);
					}}
					onmouseenter={onTooltipShow}
					onmouseleave={onTooltipHide}
				>
					<span class="booth-tag" style:--booth-color={boothTagColor(boothId, boothsById)}>
						{formatBooths([boothId], boothsById)[0]}
					</span>
				</button>
			{/each}
		</div>
	</td>
{:else if type === 'action'}
	<td class="action-col" data-label="">
		<button
			class="delete-button"
			data-tooltip="Delete Item"
			aria-label="Delete Item"
			onclick={handleDelete}
			onmouseenter={onTooltipShow}
			onmouseleave={onTooltipHide}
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
		</button>
	</td>
{/if}

<style>
	td {
		padding: 12px 16px;
		text-align: left;
		vertical-align: middle;
		border-bottom: 1px solid var(--calm-row-line);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-size: 14px;
		color: var(--text-color);
	}

	/* Numbers: right-aligned, tabular figures. */
	.num {
		text-align: right;
		font-variant-numeric: tabular-nums;
	}

	.count-text {
		font-weight: 600;
		color: var(--text-color);
	}

	.count-text.is-zero {
		font-weight: 400;
		color: var(--calm-faint);
	}

	.count-text.is-low {
		color: var(--low-text);
	}

	.value-text {
		font-weight: 600;
		color: var(--text-color);
	}

	/* The name cell lets the low-stock tooltip spill past it. */
	.name-col {
		overflow: visible;
	}

	.cell-content {
		display: flex;
		align-items: center;
		gap: 8px;
		min-width: 0;
	}

	/* Cell value button — clickable cell text for inline edit */
	.cell-value-btn {
		display: inline-flex;
		align-items: center;
		gap: 0.375rem;
		background: none;
		border: none;
		padding: 0.125rem 0.25rem;
		margin: -0.125rem -0.25rem;
		border-radius: 0.25rem;
		cursor: pointer;
		color: inherit;
		font: inherit;
		line-height: inherit;
		min-height: 1.5rem;
		min-width: 0;
		max-width: calc(100% + 0.5rem);
		overflow: hidden;
		white-space: nowrap;
		transition:
			background-color 0.15s ease-out,
			transform 0.12s ease-out;
	}

	.num .cell-value-btn {
		justify-content: flex-end;
		width: calc(100% + 0.5rem);
		text-align: right;
	}

	.cell-value-btn.muted {
		color: var(--calm-muted);
	}

	.cell-value-btn > span {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.name-btn {
		flex: 0 1 auto;
		font-weight: 500;
		text-align: left;
	}

	.cell-value-btn:hover {
		background-color: var(--calm-soft);
	}

	.cell-value-btn:active {
		transform: scale(0.97);
	}

	.cell-value-btn:focus-visible {
		outline: 2px solid var(--add-item-color);
		outline-offset: 1px;
	}

	.cell-value-btn::after {
		content: '\f044';
		font-family: 'Font Awesome 6 Free';
		font-weight: 900;
		font-size: 0.65rem;
		opacity: 0;
		transition: opacity 0.15s ease-out;
		flex-shrink: 0;
		color: var(--calm-faint);
	}

	/* Numbers keep their right edge: the pencil goes on the left of them. */
	.num .cell-value-btn::after {
		order: -1;
	}

	:global(.table-row:hover) .cell-value-btn::after {
		opacity: 1;
	}

	:global(.table-row:hover) .cell-value-btn:hover::after {
		color: var(--add-item-color);
	}

	/* Low-stock flag + its tooltip (to the right, vertically centred). */
	.low-flag {
		position: relative;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex-shrink: 0;
		margin: 0;
		padding: 0;
		min-height: 0;
		border: none;
		border-radius: 4px;
		background: none;
		cursor: help;
	}

	.low-flag:focus {
		outline: none;
	}

	.low-flag:focus-visible {
		outline: 2px solid var(--low-solid);
		outline-offset: 2px;
	}

	.low-tip {
		position: absolute;
		left: calc(100% + 8px);
		top: 50%;
		z-index: 5;
		transform: translateY(-50%);
		padding: 5px 9px;
		border-radius: 7px;
		background: var(--tooltip-bg);
		color: var(--tooltip-text);
		box-shadow: 0 4px 12px var(--tooltip-shadow);
		font-size: 12px;
		font-weight: 500;
		line-height: 1.3;
		white-space: nowrap;
		pointer-events: none;
		opacity: 0;
		visibility: hidden;
		transition:
			opacity 150ms ease-out,
			visibility 0s linear 150ms;
	}

	.low-flag:hover .low-tip,
	.low-flag:focus-visible .low-tip {
		opacity: 1;
		visibility: visible;
		transition:
			opacity 150ms ease-out,
			visibility 0s;
	}

	/* Booth pills — soft tint of the booth colour, shaded text. */
	.booths-col {
		white-space: normal;
	}

	.booths-container {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
		align-items: center;
		min-width: 0;
	}

	.booth-tag-btn {
		display: inline-flex;
		margin: 0;
		padding: 0;
		min-height: 0;
		border: none;
		border-radius: 999px;
		background: none;
		cursor: pointer;
	}

	.booth-tag-btn:focus-visible {
		outline: 2px solid var(--add-item-color);
		outline-offset: 1px;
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
		transition: background-color 0.15s ease-out;
	}

	.booth-tag-btn:hover .booth-tag {
		background: color-mix(
			in srgb,
			var(--booth-color) calc(var(--tint-pct) + 8%),
			var(--container-bg)
		);
	}

	/* Delete button */
	.action-col {
		padding-left: 4px;
		padding-right: 12px;
		text-align: center;
	}

	.delete-button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		background: none;
		border: none;
		cursor: pointer;
		opacity: 0;
		transition:
			opacity 0.15s ease-out,
			transform 0.12s ease-out,
			color 0.15s ease-out,
			background-color 0.15s ease-out;
		padding: 0.3rem;
		border-radius: 6px;
		color: var(--low-text);
		min-height: 0;
	}

	.delete-button svg {
		width: 1rem;
		height: 1rem;
	}

	:global(.table-row:hover) .delete-button,
	.delete-button:focus-visible {
		opacity: 1;
	}

	.delete-button:hover {
		background-color: color-mix(in srgb, var(--low-solid) var(--tint-pct), transparent);
	}

	.delete-button:focus-visible {
		outline: 2px solid var(--low-solid);
		outline-offset: 1px;
	}

	.delete-button:active {
		transform: scale(0.97);
	}

	/* Disable the tactile press for reduced-motion users. */
	@media (prefers-reduced-motion: reduce) {
		.cell-value-btn:active,
		.delete-button:active {
			transform: none;
		}
	}
</style>
