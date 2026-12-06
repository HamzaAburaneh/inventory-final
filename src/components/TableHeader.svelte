<script>
	import { TABLE_COLUMNS, getColumnDisplayName } from '../lib/tableUtils.js';

	let { sortBy, currentSortColumn, sortAscending } = $props();

	function handleSort(columnName) {
		if (columnName) {
			const scrollPos = window.pageYOffset || document.documentElement.scrollTop;
			sortBy(columnName);
			setTimeout(() => {
				window.scrollTo(0, scrollPos);
			}, 50);
		}
	}
</script>

<thead>
	<tr class="table-header">
		{#each TABLE_COLUMNS as column (column.name)}
			{@const active = column.name !== '' && currentSortColumn === column.name}
			<th
				class={[`${column.name}-col`, { numeric: column.numeric }]}
				style:width={column.width}
				style:min-width={column.minWidth}
				aria-sort={active ? (sortAscending ? 'ascending' : 'descending') : undefined}
			>
				{#if column.name}
					<button
						type="button"
						class={['sort-btn', { active }]}
						onclick={() => handleSort(column.name)}
					>
						<span class="header-label">{getColumnDisplayName(column.name)}</span>
						<svg
							class={['sort-chevron', { desc: active && !sortAscending }]}
							width="12"
							height="12"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							stroke-width="2.25"
							stroke-linecap="round"
							stroke-linejoin="round"
							aria-hidden="true"
						>
							<polyline points="6 15 12 9 18 15"></polyline>
						</svg>
					</button>
				{:else}
					<span class="visually-hidden">Actions</span>
				{/if}
			</th>
		{/each}
	</tr>
</thead>

<style>
	.table-header th {
		position: sticky;
		top: 0;
		z-index: 10;
		background-color: var(--container-bg);
		color: var(--calm-muted);
		padding: 10px 16px;
		text-align: left;
		/* Darker than the row lines so the header reads as its own band. */
		border-bottom: 1px solid var(--calm-head-line);
		/* Soft shadow so rows read as sliding under the header. */
		font-size: 12px;
		font-weight: 500;
		line-height: 18px;
		white-space: nowrap;
		vertical-align: middle;
	}

	.table-header th.numeric {
		text-align: right;
	}

	.sort-btn {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		margin: 0;
		padding: 0;
		min-height: 0;
		border: none;
		background: none;
		color: inherit;
		font: inherit;
		line-height: 18px;
		vertical-align: middle;
		cursor: pointer;
		white-space: nowrap;
		transition: color 0.15s ease-out;
	}

	/* Number columns: the label alone sets the button's width so its right edge
	   always lines up with the numbers; the chevron hangs to its left. (In the
	   flow, the hidden chevron made "Low alert" wider than its column, and the
	   overflow pushed the label past the column's edge.) */
	.numeric .sort-btn {
		position: relative;
	}

	.numeric .sort-chevron {
		position: absolute;
		right: calc(100% + 4px);
		top: 50%;
		margin-top: -6px;
	}

	.sort-btn:hover,
	.sort-btn.active {
		color: var(--text-color);
	}

	.sort-btn:focus {
		outline: none;
	}

	.sort-btn:focus-visible {
		outline: 2px solid var(--add-item-color);
		outline-offset: 2px;
		border-radius: 4px;
	}

	/* Chevron only shows on the sorted column; it flips for descending. */
	.sort-chevron {
		flex-shrink: 0;
		opacity: 0;
		transition:
			opacity 0.15s ease-out,
			transform 0.15s ease-out;
	}

	.sort-btn.active .sort-chevron {
		opacity: 1;
	}

	.sort-chevron.desc {
		transform: rotate(180deg);
	}

	.visually-hidden {
		position: absolute;
		width: 1px;
		height: 1px;
		margin: -1px;
		padding: 0;
		overflow: hidden;
		clip: rect(0, 0, 0, 0);
		white-space: nowrap;
		border: 0;
	}

	@media (prefers-reduced-motion: reduce) {
		.sort-chevron {
			transition: none;
		}
	}
</style>
