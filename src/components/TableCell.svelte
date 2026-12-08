<script>
	import { formatCost, formatTotalValue, formatBooths, isLowStock } from '../lib/tableUtils.js';
	import LowStockIcon from './LowStockIcon.svelte';
	import StockLocationChips from './StockLocationChips.svelte';
	import { tooltip } from '../lib/tooltip.svelte.js';

	let { type, value, item, boothsById = {}, onEdit, onDelete } = $props();

	const low = $derived(isLowStock(item));
	const countValue = $derived(parseFloat(item.count) || 0);
	const lowValue = $derived(parseFloat(item.lowCount) || 0);
	const totalIsZero = $derived(countValue * (parseFloat(item.cost) || 0) === 0);
	const lowLabel = $derived(`Low stock: ${countValue} left (alert at ${lowValue})`);
	// The flag already says "low", so the visible tip only gives the numbers.
	const lowTip = $derived(`${countValue} left · alert at ${lowValue}`);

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
				aria-label="Edit name"
				{@attach tooltip('Edit name', { box: true })}
				onclick={(e) => {
					e.preventDefault();
					e.stopPropagation();
					handleEdit('name', value);
				}}
			>
				<span class="name-text">{value}</span>
			</button>
			{#if low}
				<!-- A button so keyboard users can reach the explanation; it does nothing
				     on click. It uses the shared tooltip, like every other tip. -->
				<button
					type="button"
					class="low-flag"
					aria-label={lowLabel}
					{@attach tooltip(lowTip, { tap: true })}
				>
					<LowStockIcon size={18} />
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
			aria-label="Edit low count"
			{@attach tooltip('Edit low count', { box: true })}
			onclick={(e) => {
				e.preventDefault();
				e.stopPropagation();
				handleEdit('lowCount', value);
			}}
		>
			{#if lowValue === 0}
				<span class="set-hint">+ Set</span>
			{:else}
				<span>{value}</span>
			{/if}
		</button>
	</td>
{:else if type === 'cost'}
	<td class="cost-col num" data-label="Unit cost">
		<button
			class="cell-value-btn muted"
			aria-label="Edit cost"
			{@attach tooltip('Edit cost', { box: true })}
			onclick={(e) => {
				e.preventDefault();
				e.stopPropagation();
				handleEdit('cost', value);
			}}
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
					aria-label="Edit booths"
					{@attach tooltip('Edit booths', { box: true })}
					onclick={(e) => {
						e.preventDefault();
						e.stopPropagation();
						handleEdit('booths', value);
					}}
				>
					<span class="booth-tag">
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
			aria-label="Delete item"
			{@attach tooltip('Delete item')}
			onclick={handleDelete}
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

	/* Cell value button — clickable cell text for inline edit. Under the mouse it
	   sits in a soft pill (--edit-pill-*: accent tint in light, grey with accent text in dark); the
	   padding is cancelled by a negative margin so the text doesn't move. */
	.cell-value-btn {
		--pill-bg: var(--edit-pill-bg);
		--pill-text: var(--edit-pill-text);
		display: inline-flex;
		align-items: center;
		gap: 0.375rem;
		background: none;
		border: none;
		padding: 2px 8px;
		margin: -2px -8px;
		border-radius: 6px;
		cursor: pointer;
		color: inherit;
		font: inherit;
		line-height: inherit;
		min-height: 1.5rem;
		min-width: 0;
		max-width: calc(100% + 16px);
		overflow: hidden;
		white-space: nowrap;
		transition:
			background-color 0.15s ease-out,
			color 0.15s ease-out,
			transform 0.12s ease-out;
	}

	.num .cell-value-btn {
		justify-content: flex-end;
		width: calc(100% + 16px);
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

	/* Two steps: a hovered row hints every editable value with a faint pill (a
	   third of the full tint), and the value under the mouse gets the full pill.
	   Count, value and location never get one, so the difference shows what can
	   be edited here. */
	:global(.table-row:hover) .cell-value-btn {
		background-color: var(--edit-hint-bg);
	}

	/* On a red low-stock row the accent hint turns muddy: use a neutral one. */
	:global(.table-row.is-low:hover) .cell-value-btn {
		background-color: color-mix(in srgb, var(--text-color) 7%, transparent);
	}

	.cell-value-btn:hover,
	:global(.table-row:hover) .cell-value-btn:hover {
		background-color: var(--pill-bg);
		color: var(--pill-text);
	}

	.cell-value-btn:active {
		transform: scale(0.97);
	}

	.cell-value-btn:focus-visible {
		outline: 2px solid var(--add-item-color);
		outline-offset: 1px;
	}

	/* An empty low alert says what clicking does: faint on the hovered row, in the
	   pill's colour under the mouse or keyboard focus. */
	.set-hint {
		opacity: 0;
		color: var(--calm-faint);
		transition:
			opacity 0.15s ease-out,
			color 0.15s ease-out;
	}

	:global(.table-row:hover) .set-hint,
	.cell-value-btn:focus-visible .set-hint {
		opacity: 1;
	}

	.cell-value-btn:hover .set-hint {
		opacity: 1;
		color: inherit;
	}

	/* Low-stock flag + its tooltip (to the right, vertically centred). */
	/* As tall as the name pill beside it (stretched, with the pill's -2px bleed),
	   so the two tooltips open at the same height. */
	.low-flag {
		display: inline-flex;
		align-self: stretch;
		align-items: center;
		justify-content: center;
		flex-shrink: 0;
		margin: -2px 0 -2px 4px;
		padding: 0 2px;
		min-height: 0;
		border: none;
		border-radius: 4px;
		background: none;
		cursor: help;
	}

	/* Quiet like the low row itself: a grey outline triangle at rest that fills red
	   when the row is hovered or the flag is focused. */
	.low-flag :global(.low-stock-icon .triangle) {
		fill: transparent;
		stroke: var(--calm-faint);
		stroke-width: 1.8;
		stroke-linejoin: round;
	}

	.low-flag :global(.low-stock-icon .mark) {
		stroke: var(--calm-faint);
	}

	.low-flag :global(.low-stock-icon .dot) {
		fill: var(--calm-faint);
	}

	.low-flag :global(.low-stock-icon *) {
		transition:
			fill 0.15s ease-out,
			stroke 0.15s ease-out;
	}

	:global(.table-row:hover) .low-flag :global(.low-stock-icon .triangle),
	.low-flag:focus-visible :global(.low-stock-icon .triangle) {
		fill: var(--low-solid);
		stroke: var(--low-solid);
	}

	:global(.table-row:hover) .low-flag :global(.low-stock-icon .mark),
	.low-flag:focus-visible :global(.low-stock-icon .mark) {
		stroke: var(--low-on);
	}

	:global(.table-row:hover) .low-flag :global(.low-stock-icon .dot),
	.low-flag:focus-visible :global(.low-stock-icon .dot) {
		fill: var(--low-on);
	}

	/* Touch screens have no hover to reveal it: always the red triangle there. */
	@media (hover: none) {
		.low-flag :global(.low-stock-icon .triangle) {
			fill: var(--low-solid);
			stroke: var(--low-solid);
		}

		.low-flag :global(.low-stock-icon .mark) {
			stroke: var(--low-on);
		}

		.low-flag :global(.low-stock-icon .dot) {
			fill: var(--low-on);
		}
	}

	.low-flag:focus {
		outline: none;
	}

	.low-flag:focus-visible {
		outline: 2px solid var(--low-solid);
		outline-offset: 2px;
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
		background: var(--calm-soft);
		color: var(--text-color);
		font-size: 12px;
		font-weight: 500;
		line-height: 1;
		white-space: nowrap;
		transition:
			background-color 0.15s ease-out,
			color 0.15s ease-out;
	}

	:global(.table-row:hover) .booth-tag {
		background: var(--edit-tag-hint-bg);
	}

	.booth-tag-btn:hover .booth-tag,
	:global(.table-row:hover) .booth-tag-btn:hover .booth-tag {
		background: var(--edit-pill-bg);
		color: var(--edit-pill-text);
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
		color: var(--calm-muted);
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

	/* Grey on the hovered row; red only under the mouse or keyboard focus. */
	.delete-button:hover,
	.delete-button:focus-visible {
		color: var(--low-text);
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
