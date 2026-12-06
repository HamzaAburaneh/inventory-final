<script>
	import ItemForm from '../../components/ItemForm.svelte';
	import SearchBar from '../../components/SearchBar.svelte';
	import Table from '../../components/Table.svelte';
	import TableSkeleton from '../../components/TableSkeleton.svelte';
	import Pagination from '../../components/Pagination.svelte';
	import StockLocationFilter from '../../components/StockLocationFilter.svelte';
	import StockQueuePanel from '../../components/StockQueuePanel.svelte';
	import { matchesStockLocation } from '../../lib/stockLocations.js';
	import { getPaginationStore } from '../../stores/paginationStore';
	import { itemStore } from '../../stores/itemStore';
	import { createSearchState } from '../../lib/runes/search.svelte.js';
	import { notificationStore } from '../../stores/notificationStore';
	import { fade, fly } from 'svelte/transition';
	import { cubicIn } from 'svelte/easing';
	import { prefersReducedMotion } from 'svelte/motion';
	import { sortForDisplay } from '../../lib/items';
	import { listBooths } from '../../lib/booths';
	import { numericInput } from '../../lib/numericInput.js';
	import { smoothResize } from '../../lib/resizeMotion.js';
	import { closeOnBackdrop } from '../../lib/dialogBackdrop.js';
	import { isLowStock } from '../../lib/tableUtils.js';
	import { onMount } from 'svelte';

	let currentSortColumn = $state('name');
	let locationFilter = $state('all');
	// "Running low" filter: the summary's link and the phone's low button toggle it.
	let lowOnly = $state(false);
	let sortMenuOpen = $state(false);
	let sortMenuEl = $state();

	// The phone's sort menu: each choice sets the same column/direction the
	// desktop headers do ('lowFirst' is phone-only; see sortForDisplay).
	const PHONE_SORTS = [
		{ id: 'name', label: 'Name A–Z', column: 'name', ascending: true },
		{ id: 'count', label: 'Count, low first', column: 'count', ascending: true },
		{ id: 'value', label: 'Value, high first', column: 'totalValue', ascending: false },
		{ id: 'low', label: 'Running low first', column: 'lowFirst', ascending: true }
	];
	let sortAscending = $state(true);
	let itemsLoaded = $state(false);
	let booths = $state([]);
	let isEditingInProgress = $state(false);
	let showEditModal = $state(false);
	let editData = $state({ id: null, field: '', value: '', title: '' });

	// Field label shown above the input in the edit modal.
	const fieldLabels = {
		name: 'Item Name',
		count: 'Count',
		lowCount: 'Low Alert',
		cost: 'Unit Cost ($)',
		booths: 'Booths'
	};

	// Fields that take a plain number: letters never reach the box, and phones show
	// a number pad.
	const numberFields = {
		cost: { rules: { decimals: 2 }, inputmode: 'decimal' },
		lowCount: { rules: {}, inputmode: 'numeric' }
	};

	const paginationStore = getPaginationStore('manageItems');
	const { currentPage, itemsPerPage, setTotalItems } = paginationStore;

	// Reactive store views ($store auto-subscription)
	const search = createSearchState();

	const items = $derived($itemStore);
	const boothsById = $derived(Object.fromEntries(booths.map((b) => [b.id, b])));
	const searchTermValue = $derived(search.term);
	const reduceMotion = $derived(prefersReducedMotion.current);
	const pageFade = $derived({ duration: reduceMotion ? 0 : 220 });

	// Global scroll preservation
	let lastScrollPosition = 0;
	let scrollPreservationActive = false;

	function preserveScroll() {
		lastScrollPosition = window.pageYOffset || document.documentElement.scrollTop;
		scrollPreservationActive = true;
	}

	function restoreScroll() {
		if (scrollPreservationActive && lastScrollPosition > 0) {
			requestAnimationFrame(() => {
				window.scrollTo(0, lastScrollPosition);
				scrollPreservationActive = false;
			});
		}
	}

	// Search and location first; the running-low count comes from this set, so the
	// low filter can't hide its own total.
	const searchedItems = $derived(
		items.filter(
			(item) =>
				item.name.toLowerCase().includes(searchTermValue.toLowerCase()) &&
				matchesStockLocation(item, locationFilter)
		)
	);
	const filteredItemsList = $derived(lowOnly ? searchedItems.filter(isLowStock) : searchedItems);

	const totalInventoryValue = $derived(
		filteredItemsList.reduce((total, item) => {
			const count = parseFloat(item.count) || 0;
			const cost = parseFloat(item.cost) || 0;
			return total + count * cost;
		}, 0)
	);

	// Page summary: "{N} items · {value} in stock · {L} running low".
	const isFiltered = $derived(searchTermValue !== '' || locationFilter !== 'all' || lowOnly);
	const lowItemsCount = $derived(searchedItems.filter(isLowStock).length);
	const itemWord = (n) => (n === 1 ? 'item' : 'items');
	const countSummary = $derived(
		isFiltered
			? `${filteredItemsList.length} of ${items.length} ${itemWord(items.length)}`
			: `${items.length} ${itemWord(items.length)}`
	);

	// "Add item" drawer: a modal <dialog> kept mounted so a failed add keeps its
	// values. Closing plays the slide-out first (skipped for reduced motion).
	let drawerEl = $state();
	let addButtonEl = $state();
	let drawerClosing = $state(false);

	function openDrawer() {
		if (!drawerEl || drawerEl.open) return;
		drawerClosing = false;
		drawerEl.showModal();
	}

	function closeDrawer() {
		if (!drawerEl?.open || drawerClosing) return;
		if (reduceMotion) {
			drawerEl.close();
			return;
		}
		drawerClosing = true;
		const dialog = drawerEl;
		const finish = () => {
			clearTimeout(fallback);
			dialog.removeEventListener('animationend', onEnd);
			if (dialog.open) dialog.close();
			drawerClosing = false;
		};
		const onEnd = (event) => {
			if (event.target === dialog) finish();
		};
		// In case the animation never reports its end (e.g. the tab is hidden).
		const fallback = setTimeout(finish, 400);
		dialog.addEventListener('animationend', onEnd);
	}

	const handleDrawerAdd = async (payload) => {
		const result = await handleItemAdd(payload);
		if (result?.status === 'applied' || result?.status === 'queued') closeDrawer();
		return result;
	};

	const formatCurrency = (value) => {
		return new Intl.NumberFormat('en-CA', {
			style: 'currency',
			currency: 'CAD',
			minimumFractionDigits: 2,
			maximumFractionDigits: 2
		}).format(value);
	};

	$effect(() => {
		setTotalItems(filteredItemsList.length);
	});

	const sortedItems = $derived(
		sortForDisplay(filteredItemsList, currentSortColumn, sortAscending, locationFilter)
	);

	const paginatedItemsList = $derived.by(() => {
		if ($itemsPerPage === 'all') {
			return sortedItems;
		}
		const startIndex = ($currentPage - 1) * $itemsPerPage;
		const endIndex = startIndex + $itemsPerPage;
		return sortedItems.slice(startIndex, endIndex);
	});

	onMount(async () => {
		try {
			await itemStore.loadItems();
		} catch {
			// No active group yet — the layout guard will redirect; nothing to do.
			return;
		}
		itemsLoaded = true;
		try {
			booths = await listBooths();
		} catch (error) {
			console.error('Failed to load booths:', error);
		}
	});

	const handleItemAdd = async ({ formData }) => {
		if (items.some((item) => item.name.toLowerCase() === formData.name.toLowerCase())) {
			notificationStore.showNotification('Item with this name already exists.', 'error');
			return { status: 'attention', error: 'Item with this name already exists.' };
		}
		try {
			const newItem = {
				...formData,
				count: formData.count ? parseInt(formData.count, 10) : 0,
				lowCount: formData.lowCount ? parseInt(formData.lowCount, 10) : 0,
				cost: formData.cost ? parseFloat(parseFloat(formData.cost).toFixed(2)) : 0,
				booths: formData.booths || []
			};
			const result = await itemStore.addItem(newItem);
			notificationStore.showNotification(
				result.status === 'applied'
					? 'Item added successfully!'
					: result.status === 'queued'
						? 'Item creation saved on this device, pending sync.'
						: 'Item creation needs attention.',
				result.status === 'attention' ? 'error' : 'success'
			);
			return result;
		} catch (error) {
			if (error instanceof Error) {
				notificationStore.showNotification(error.message, 'error');
			}
			return {
				status: 'attention',
				error: error instanceof Error ? error.message : 'Could not save item.'
			};
		}
	};

	const handleDelete = async (id) => {
		try {
			const result = await itemStore.deleteItem(id);
			notificationStore.showNotification(
				result.status === 'applied'
					? 'Item deleted successfully!'
					: result.status === 'queued'
						? 'Deletion saved on this device, pending sync.'
						: 'Deletion needs attention.',
				result.status === 'attention' ? 'error' : 'success'
			);
			return result;
		} catch (error) {
			notificationStore.showNotification(
				error instanceof Error ? error.message : 'Could not delete item.',
				'error'
			);
			return { status: 'attention' };
		}
	};

	const handleEdit = async (id, field, oldValue) => {
		// Prevent multiple simultaneous edit dialogs
		if (isEditingInProgress) {
			return;
		}

		isEditingInProgress = true;

		editData = {
			id,
			field,
			value: oldValue != null ? oldValue.toString() : '',
			title: `Edit ${String(field).charAt(0).toUpperCase() + String(field).slice(1)}`
		};

		// Handle booths field - keep as array for checkbox editing
		if (field === 'booths') {
			if (Array.isArray(oldValue)) {
				editData.value = [...oldValue];
			} else if (oldValue) {
				editData.value = [oldValue];
			} else {
				editData.value = [];
			}
			editData.title = 'Edit Booths';
		}

		showEditModal = true;
	};

	const confirmEdit = async (event) => {
		event.preventDefault();
		try {
			await updateItem(editData.id, editData.field, editData.value);
		} finally {
			closeEditModal();
		}
	};

	const closeEditModal = () => {
		showEditModal = false;
		editData = { id: null, field: '', value: '', title: '' };
		isEditingInProgress = false;
	};

	const updateItem = async (id, field, value) => {
		preserveScroll();

		try {
			const item = items.find((item) => item.id === id);
			if (!item) {
				throw new Error('Item not found');
			}

			// Convert value to appropriate type based on field.
			// Note: 'count' is intentionally not editable here — count changes must
			// go through the Ledger (itemStore.changeCount) so the transaction
			// record is written atomically; itemStore.updateItem rejects it.
			let processedValue = value;
			if (field === 'lowCount') {
				processedValue = parseInt(value, 10) || 0;
			} else if (field === 'cost') {
				processedValue = parseFloat(value) || 0;
			} else if (field === 'booths') {
				// Value is already an array from checkbox binding
				processedValue = Array.isArray(value) ? value : [];
			}

			// Only update the specific field, not the entire item
			const updateData = { [field]: processedValue };
			await itemStore.updateItem(id, updateData);
			notificationStore.showNotification('Item updated successfully!', 'success');
		} catch (error) {
			if (error instanceof Error) {
				notificationStore.showNotification(error.message, 'error');
			}
		}

		// Restore scroll after all updates complete
		setTimeout(restoreScroll, 100);
	};

	// No scroll juggling here: the table keeps a min-height, so filtering can't
	// shift the page — and a per-keystroke scrollTo fights the browser and
	// reads as input lag.
	const handleSearch = (value) => {
		search.setTerm(value);
		paginationStore.setCurrentPage(1);
	};

	const handleClearSearch = () => {
		search.clear();
	};

	function toggleLowOnly() {
		lowOnly = !lowOnly;
		paginationStore.setCurrentPage(1);
	}

	const activePhoneSort = $derived(
		PHONE_SORTS.find(
			(option) => option.column === currentSortColumn && option.ascending === sortAscending
		)
	);

	function pickPhoneSort(option) {
		currentSortColumn = option.column;
		sortAscending = option.ascending;
		sortMenuOpen = false;
		paginationStore.setCurrentPage(1);
	}

	// The sort menu closes on a press outside it or on Escape.
	$effect(() => {
		if (!sortMenuOpen) return;
		const onPointer = (/** @type {PointerEvent} */ event) => {
			if (sortMenuEl && !sortMenuEl.contains(/** @type {Node} */ (event.target))) {
				sortMenuOpen = false;
			}
		};
		const onKey = (/** @type {KeyboardEvent} */ event) => {
			if (event.key === 'Escape') sortMenuOpen = false;
		};
		document.addEventListener('pointerdown', onPointer);
		document.addEventListener('keydown', onKey);
		return () => {
			document.removeEventListener('pointerdown', onPointer);
			document.removeEventListener('keydown', onKey);
		};
	});

	const sortBy = (column) => {
		if (currentSortColumn === column) {
			sortAscending = !sortAscending;
		} else {
			currentSortColumn = column;
			sortAscending = true;
		}
	};
</script>

{#if itemsLoaded}
	<div class="page-container">
		<StockQueuePanel />

		<!-- The loading skeleton already holds this layout, so the header and toolbar
		     just fade in over it; the rows bring their own soft rise. -->
		<header class="page-head" in:fade|global={pageFade}>
			<div class="title-block">
				<h1>Items</h1>
				<p class="summary">
					<span class="summary-count">{countSummary}</span>
					<span class="sep first-sep" aria-hidden="true">·</span>
					<span
						><span class="summary-value">{formatCurrency(totalInventoryValue)}</span> in stock</span
					>
					{#if lowItemsCount > 0 || lowOnly}
						<span class="sep" aria-hidden="true">·</span>
						<button type="button" class="low-link" aria-pressed={lowOnly} onclick={toggleLowOnly}>
							{lowOnly ? `Showing ${lowItemsCount} running low` : `${lowItemsCount} running low`}
						</button>
					{/if}
				</p>
			</div>
			<button
				type="button"
				class="add-btn"
				aria-haspopup="dialog"
				bind:this={addButtonEl}
				onclick={openDrawer}
			>
				<svg
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="2.25"
					stroke-linecap="round"
					aria-hidden="true"
				>
					<line x1="12" y1="5" x2="12" y2="19"></line>
					<line x1="5" y1="12" x2="19" y2="12"></line>
				</svg>
				Add item
			</button>
		</header>

		<div class="toolbar" in:fade|global={pageFade}>
			<div class="toolbar-main">
				<div class="toolbar-search">
					<SearchBar
						variant="calm"
						placeholder="Search items"
						searchValue={searchTermValue}
						onSearch={handleSearch}
						onClear={handleClearSearch}
					/>
				</div>
				<!-- Phones only: the running-low filter and the sort menu, beside search. -->
				<div class="phone-tools">
					{#if lowItemsCount > 0 || lowOnly}
						<button
							type="button"
							class="low-btn"
							aria-pressed={lowOnly}
							aria-label={lowOnly
								? 'Showing running low only. Show all'
								: `Show only the ${lowItemsCount} running low`}
							onclick={toggleLowOnly}
						>
							<svg viewBox="0 0 24 24" aria-hidden="true">
								<path
									d="M10.27 3.5a2 2 0 0 1 3.46 0l8.66 15a2 2 0 0 1-1.73 3H3.34a2 2 0 0 1-1.73-3Z"
									fill="var(--low-solid)"
								></path>
								<line
									x1="12"
									y1="9"
									x2="12"
									y2="13.5"
									stroke="#ffffff"
									stroke-width="2.4"
									stroke-linecap="round"
								></line>
								<circle cx="12" cy="17.25" r="1.15" fill="#ffffff"></circle>
							</svg>
							{lowItemsCount}
						</button>
					{/if}
					<div class="sort-menu" bind:this={sortMenuEl}>
						<button
							type="button"
							class={['sort-btn', { 'is-sorted': currentSortColumn !== 'name' || !sortAscending }]}
							aria-haspopup="menu"
							aria-expanded={sortMenuOpen}
							aria-label={`Sort: ${activePhoneSort?.label ?? 'custom'}`}
							onclick={() => (sortMenuOpen = !sortMenuOpen)}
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
								<path d="m3 16 4 4 4-4"></path>
								<path d="M7 20V4"></path>
								<path d="M11 4h10"></path>
								<path d="M11 8h7"></path>
								<path d="M11 12h4"></path>
							</svg>
						</button>
						{#if sortMenuOpen}
							<div
								class="sort-list"
								role="menu"
								aria-label="Sort by"
								transition:fly={{ y: -4, duration: reduceMotion ? 0 : 160 }}
							>
								{#each PHONE_SORTS as option (option.id)}
									{@const on = activePhoneSort?.id === option.id}
									<button
										type="button"
										role="menuitemradio"
										aria-checked={on}
										class={['sort-option', { on }]}
										onclick={() => pickPhoneSort(option)}
									>
										{option.label}
										{#if on}
											<svg
												viewBox="0 0 24 24"
												fill="none"
												stroke="currentColor"
												stroke-width="2.4"
												stroke-linecap="round"
												stroke-linejoin="round"
												aria-hidden="true"
											>
												<polyline points="20 6 9 17 4 12"></polyline>
											</svg>
										{/if}
									</button>
								{/each}
							</div>
						{/if}
					</div>
				</div>
			</div>
			<StockLocationFilter
				variant="calm"
				value={locationFilter}
				onchange={(value) => {
					locationFilter = value;
					paginationStore.setCurrentPage(1);
				}}
			/>
		</div>

		<section
			class="items-card"
			aria-label="Items"
			{@attach smoothResize({ content: '.table-wrapper' })}
		>
			<Table
				paginatedItems={paginatedItemsList}
				onEdit={handleEdit}
				onDelete={handleDelete}
				{boothsById}
				{sortBy}
				{currentSortColumn}
				{sortAscending}
				viewKey={`${locationFilter}:${lowOnly}:${$currentPage}:${$itemsPerPage}:${searchTermValue}`}
				emptyText={isFiltered ? 'No items match.' : 'No items yet.'}
			/>
			<div class="pagination-row">
				<Pagination store={paginationStore} variant="calm" />
			</div>
		</section>
	</div>

	<dialog
		class={['drawer', { closing: drawerClosing }]}
		aria-labelledby="new-item-title"
		bind:this={drawerEl}
		{@attach closeOnBackdrop(closeDrawer)}
		oncancel={(event) => {
			event.preventDefault();
			closeDrawer();
		}}
		onclose={() => addButtonEl?.focus()}
	>
		<div class="drawer-head">
			<h2 id="new-item-title">New item</h2>
			<button type="button" class="drawer-close" aria-label="Close" onclick={closeDrawer}>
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
		<div class="drawer-body">
			<ItemForm variant="panel" onAdd={handleDrawerAdd} {booths} />
		</div>
	</dialog>
{:else}
	<TableSkeleton variant="items" />
{/if}

{#snippet fieldIcon(field)}
	{#if field === 'name'}
		<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
			<path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"
			></path>
			<line x1="7" y1="7" x2="7.01" y2="7"></line>
		</svg>
	{:else if field === 'count'}
		<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
			<polygon points="12 2 2 7 12 12 22 7 12 2"></polygon>
			<polyline points="2 17 12 22 22 17"></polyline>
			<polyline points="2 12 12 17 22 12"></polyline>
		</svg>
	{:else if field === 'lowCount'}
		<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
			<path
				d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"
			></path>
			<line x1="12" y1="9" x2="12" y2="13"></line>
			<line x1="12" y1="17" x2="12.01" y2="17"></line>
		</svg>
	{:else if field === 'cost'}
		<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
			<line x1="12" y1="1" x2="12" y2="23"></line>
			<path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"></path>
		</svg>
	{:else}
		<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
			<path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"></path>
			<circle cx="12" cy="10" r="3"></circle>
		</svg>
	{/if}
{/snippet}

{#if showEditModal}
	<div
		class="modal-backdrop"
		role="presentation"
		onclick={closeEditModal}
		onkeydown={(e) => e.key === 'Escape' && closeEditModal()}
		in:fade={{ duration: reduceMotion ? 0 : 240 }}
		out:fade={{ duration: reduceMotion ? 0 : 160 }}
	></div>
	<div
		class="modal-overlay"
		in:fly={{ y: 14, duration: reduceMotion ? 0 : 240 }}
		out:fly={{ y: 14, duration: reduceMotion ? 0 : 160, easing: cubicIn }}
	>
		<form
			class="edit-modal"
			onsubmit={confirmEdit}
			{@attach smoothResize({ content: '.modal-body' })}
		>
			<div class="modal-head">
				<span class="modal-icon" aria-hidden="true">{@render fieldIcon(editData.field)}</span>
				<h3>{editData.title}</h3>
			</div>
			<div class="modal-body">
				<span class="modal-label">{fieldLabels[editData.field] ?? 'Value'}</span>
				{#if editData.field === 'booths'}
					<div class="booths-container">
						{#each booths as booth (booth.id)}
							<label class="booth-option">
								<input
									type="checkbox"
									value={booth.id}
									bind:group={editData.value}
									class="booth-checkbox"
								/>
								<div class="booth-card">
									<span class="booth-name">{booth.label}</span>
									<div class="checkmark">
										<svg
											width="16"
											height="16"
											viewBox="0 0 24 24"
											fill="none"
											stroke="currentColor"
											stroke-width="3"
										>
											<polyline points="20,6 9,17 4,12"></polyline>
										</svg>
									</div>
								</div>
							</label>
						{/each}
					</div>
				{:else}
					{@const numberField = numberFields[editData.field]}
					<input
						type="text"
						bind:value={editData.value}
						class="edit-input"
						placeholder="Enter value..."
						inputmode={numberField?.inputmode}
						{@attach numberField && numericInput(numberField.rules)}
						required
					/>
				{/if}
			</div>
			<div class="modal-buttons">
				<button type="button" class="cancel-btn" onclick={closeEditModal}> Cancel </button>
				<button type="submit" class="confirm-btn"> Confirm </button>
			</div>
		</form>
	</div>
{/if}

<style>
	.page-container {
		display: flex;
		flex-direction: column;
		gap: 24px;
		width: 100%;
		max-width: 1280px;
		min-height: 100vh;
		margin: 0 auto;
		padding: 40px 32px 64px;
		background: var(--background-color);
	}

	/* Header: title + summary on the left, primary action on the right. */
	.page-head {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		justify-content: space-between;
		gap: 16px;
	}

	.title-block {
		min-width: 0;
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
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		column-gap: 6px;
		margin: 4px 0 0;
		font-size: 14px;
		color: var(--calm-muted);
		font-variant-numeric: tabular-nums;
	}

	.summary .sep {
		color: var(--calm-faint);
	}

	/* The running-low count doubles as a filter toggle. */
	.low-link {
		min-height: 0;
		padding: 0;
		border: none;
		border-radius: 0;
		background: none;
		color: var(--low-text);
		font: inherit;
		font-weight: 500;
		text-decoration: underline;
		text-decoration-color: color-mix(in srgb, var(--low-text) 35%, var(--background-color));
		text-underline-offset: 3px;
		cursor: pointer;
	}

	.low-link:focus-visible {
		outline: 2px solid var(--add-item-color);
		outline-offset: 2px;
		border-radius: 2px;
	}

	.add-btn {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		height: 40px;
		min-height: 40px;
		padding: 0 16px 0 14px;
		border: none;
		border-radius: 10px;
		background: var(--add-item-color);
		color: var(--add-item-on);
		font: inherit;
		font-size: 14px;
		font-weight: 500;
		white-space: nowrap;
		cursor: pointer;
		transition:
			background-color 0.15s ease-out,
			transform 0.12s ease-out;
	}

	.add-btn svg {
		width: 16px;
		height: 16px;
	}

	.add-btn:hover {
		background: color-mix(in srgb, var(--add-item-color) 88%, var(--shade-base));
	}

	.add-btn:active {
		transform: scale(0.98);
	}

	.add-btn:focus {
		outline: none;
	}

	.add-btn:focus-visible {
		outline: 2px solid var(--add-item-color);
		outline-offset: 2px;
	}

	/* Toolbar: search + location filter. */
	.toolbar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 12px;
	}

	.toolbar-main {
		display: flex;
		flex: 1 1 240px;
		gap: 6px;
		min-width: min(240px, 100%);
		max-width: 420px;
	}

	.toolbar-search {
		flex: 1;
		min-width: 0;
	}

	/* Phone-only tools (running low, sort): hidden from tablet up, where the
	   table's own headers sort. */
	.phone-tools {
		display: none;
	}

	/* Table card. Not overflow:hidden — the rows-per-page menu must escape it; the
	   table rounds its own top corners. */
	/* The card eases to its new height as rows come and go (smoothResize); while it
	   does, the pagination row rides its bottom edge. */
	.items-card {
		display: flex;
		flex-direction: column;
		background: var(--container-bg);
		border: 1px solid var(--calm-border);
		border-radius: 12px;
	}

	.items-card:global([data-resizing]) .pagination-row {
		position: sticky;
		bottom: 0;
		margin-top: auto;
		background: var(--container-bg);
	}

	/* Tablet and desktop: the page is at least one screen tall (below the 61px
	   navbar, 60px plus its 1px border, and <main>'s padding), and the card
	   stretches into whatever height is left, so the page doesn't scroll; only
	   the table's rows do. The table
	   never goes below ten rows (Table's --fit-rows), so a short screen scrolls
	   the page a little rather than hiding the tenth row. */
	@media (min-width: 48.0625rem) {
		/* Tighter spacing (main's own padding is the gap under the navbar) so
		   ten rows, the header and the toolbar fit one screen. */
		.page-container {
			min-height: calc(100dvh - 61px - 2rem);
			gap: 16px;
			padding-top: 0;
			padding-bottom: 16px;
		}

		.items-card {
			flex: 1 1 auto;
		}
	}

	@media (min-width: 1024px) {
		.page-container {
			min-height: calc(100dvh - 61px - 3rem);
		}
	}

	.pagination-row {
		padding: 12px 20px;
		border-top: 1px solid var(--calm-row-line);
	}

	/* Add-item drawer (right side, full height). */
	.drawer {
		position: fixed;
		inset: 0 0 0 auto;
		width: min(440px, 100vw);
		max-width: 100vw;
		height: 100dvh;
		max-height: 100dvh;
		margin: 0;
		padding: 0;
		border: none;
		border-left: 1px solid var(--calm-border);
		background: var(--container-bg);
		color: var(--text-color);
		box-shadow: var(--nav-dropdown-shadow);
	}

	.drawer[open] {
		display: flex;
		flex-direction: column;
		animation: drawer-in 260ms cubic-bezier(0.2, 0, 0, 1);
	}

	.drawer::backdrop {
		background: var(--modal-backdrop);
	}

	.drawer[open]::backdrop {
		animation: scrim-in 260ms ease-out;
	}

	.drawer.closing {
		animation: drawer-out 200ms cubic-bezier(0.4, 0, 1, 1) forwards;
	}

	.drawer.closing::backdrop {
		animation: scrim-out 200ms ease-in forwards;
	}

	@keyframes drawer-in {
		from {
			transform: translateX(100%);
		}
	}

	@keyframes drawer-out {
		to {
			transform: translateX(100%);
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
		.drawer[open],
		.drawer[open]::backdrop,
		.drawer.closing,
		.drawer.closing::backdrop {
			animation: none;
		}

		.add-btn:active {
			transform: none;
		}
	}

	.drawer-head {
		display: flex;
		flex-shrink: 0;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding: 16px 16px 16px 24px;
		border-bottom: 1px solid var(--calm-border);
	}

	.drawer-head h2 {
		margin: 0;
		font-size: 18px;
		font-weight: 600;
		letter-spacing: -0.01em;
		color: var(--text-color);
	}

	.drawer-close {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 36px;
		height: 36px;
		min-height: 0;
		padding: 0;
		border: none;
		border-radius: 8px;
		background: transparent;
		color: var(--calm-muted);
		cursor: pointer;
		transition:
			background-color 0.15s ease-out,
			color 0.15s ease-out;
	}

	.drawer-close svg {
		width: 18px;
		height: 18px;
	}

	.drawer-close:hover {
		background: var(--calm-soft);
		color: var(--text-color);
	}

	.drawer-close:focus {
		outline: none;
	}

	.drawer-close:focus-visible {
		outline: 2px solid var(--add-item-color);
		outline-offset: 1px;
	}

	.drawer-body {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		overscroll-behavior: contain;
	}

	/* Phones: tighter page, full-width drawer, cards stand on the page. */
	@media (max-width: 48rem) {
		.page-container {
			gap: 16px;
			padding: 24px 16px 48px;
		}

		/* Count on its own line, then value and the running-low link. */
		.summary {
			font-size: 13px;
		}

		.summary-count {
			flex-basis: 100%;
		}

		.first-sep {
			display: none;
		}

		.summary-value {
			color: var(--text-color);
			font-weight: 600;
		}

		/* The search row (search, running low, sort) pins under the navbar (61px:
		   60px plus its border) as the rows scroll. `display: contents` lifts it out
		   of the toolbar so it can stick within the whole page rather than the
		   toolbar's own short box; the side shadows extend its page-coloured band to
		   the screen edges so rows don't show beside it. The list's group heads pin
		   just below it (--items-sticky-top: 61px + 8 + 44 + 8). */
		.page-container {
			--items-sticky-top: 121px;
		}

		.toolbar {
			display: contents;
		}

		.toolbar-main {
			position: sticky;
			top: 61px;
			z-index: 20;
			flex-basis: auto;
			max-width: none;
			margin: -8px 0;
			padding: 8px 0;
			background: var(--background-color);
			box-shadow:
				-24px 0 0 var(--background-color),
				24px 0 0 var(--background-color);
		}

		.phone-tools {
			display: flex;
			flex: none;
			gap: 6px;
		}

		.low-btn {
			display: inline-flex;
			align-items: center;
			justify-content: center;
			gap: 5px;
			height: 44px;
			min-height: 44px;
			padding: 0 11px;
			border: 1px solid var(--calm-border);
			border-radius: 10px;
			background: var(--container-bg);
			color: var(--low-text);
			font-size: 14px;
			font-weight: 600;
			font-variant-numeric: tabular-nums;
		}

		.low-btn svg {
			width: 15px;
			height: 15px;
		}

		.low-btn[aria-pressed='true'] {
			border-color: color-mix(in srgb, var(--low-solid) 35%, var(--container-bg));
			background: color-mix(in srgb, var(--low-solid) var(--tint-pct), var(--container-bg));
			color: color-mix(in srgb, var(--low-solid) var(--shade-pct), var(--shade-base));
		}

		.sort-menu {
			position: relative;
		}

		.sort-btn {
			display: inline-flex;
			align-items: center;
			justify-content: center;
			width: 44px;
			height: 44px;
			min-height: 44px;
			padding: 0;
			border: 1px solid var(--calm-border);
			border-radius: 10px;
			background: var(--container-bg);
			color: var(--calm-muted);
		}

		.sort-btn svg {
			width: 17px;
			height: 17px;
		}

		/* Any order but the default Name A–Z tints the button, so it's never hidden. */
		.sort-btn.is-sorted {
			border-color: color-mix(in srgb, var(--add-item-color) 45%, var(--container-bg));
			color: color-mix(in srgb, var(--add-item-color) var(--shade-pct), var(--shade-base));
		}

		.low-btn:focus-visible,
		.sort-btn:focus-visible,
		.sort-option:focus-visible {
			outline: 2px solid var(--add-item-color);
			outline-offset: 1px;
		}

		.sort-list {
			position: absolute;
			top: calc(100% + 6px);
			right: 0;
			z-index: 30;
			display: flex;
			flex-direction: column;
			width: 210px;
			padding: 4px;
			border: 1px solid var(--calm-border);
			border-radius: 10px;
			background: var(--container-bg);
			box-shadow: var(--nav-dropdown-shadow);
		}

		.sort-option {
			display: flex;
			align-items: center;
			justify-content: space-between;
			gap: 12px;
			height: 44px;
			min-height: 44px;
			padding: 0 12px;
			border: none;
			border-radius: 7px;
			background: transparent;
			color: var(--text-color);
			font-size: 14px;
			font-weight: 500;
			text-align: left;
		}

		.sort-option svg {
			width: 14px;
			height: 14px;
		}

		.sort-option.on {
			background: color-mix(in srgb, var(--add-item-color) var(--tint-pct), var(--container-bg));
			color: color-mix(in srgb, var(--add-item-color) var(--shade-pct), var(--shade-base));
			font-weight: 600;
		}

		/* <main> scrolls sideways (overflow-x: auto), which also makes it a scroll
		   container and stops anything inside from sticking to the screen. Phones
		   show cards here, nothing wider than the screen, so clipping is safe. */
		:global(main.main-container:has(.items-card)) {
			overflow-x: clip;
		}

		.items-card {
			border-radius: 14px;
		}

		.pagination-row {
			padding: 12px 12px 12px 16px;
			border-top: none;
		}

		.drawer {
			width: 100vw;
			border-left: none;
		}
	}

	.booths-container {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
		gap: 0.5rem;
	}

	@media (max-width: 640px) {
		.booths-container {
			grid-template-columns: repeat(2, 1fr);
			gap: 0.5rem;
		}
	}

	@media (max-width: 480px) {
		.booths-container {
			grid-template-columns: 1fr;
			gap: 0.5rem;
		}
	}

	.booth-option {
		position: relative;
		cursor: pointer;
	}

	.booth-checkbox {
		position: absolute;
		opacity: 0;
		pointer-events: none;
	}

	/* Booths are plain grey labels: selection uses the text colour, not the booth's own. */
	.booth-card {
		--booth-color: var(--text-color);
		position: relative;
		display: flex;
		align-items: center;
		padding: 0.75rem;
		background: var(--input-bg);
		border: 2px solid var(--input-border-color);
		border-radius: var(--border-radius);
		transition:
			background-color 0.15s ease-out,
			border-color 0.15s ease-out;
		min-height: 50px;
		overflow: hidden;
		width: 100%;
		box-sizing: border-box;
	}

	@media (max-width: 640px) {
		.booth-card {
			padding: 0.5rem;
			min-height: 45px;
		}
	}

	.booth-card:hover {
		border-color: var(--input-hover-border-color);
		background: var(--input-hover-bg);
	}

	.booth-name {
		flex: 1;
		font-size: 0.85rem;
		font-weight: 600;
		color: var(--text-color);
		margin-left: 0.5rem;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		min-width: 0;
	}

	@media (max-width: 640px) {
		.booth-name {
			font-size: 0.8rem;
			margin-left: 0.4rem;
		}
	}

	@media (max-width: 480px) {
		.booth-name {
			font-size: 0.85rem;
			margin-left: 0.5rem;
		}
	}

	.checkmark {
		opacity: 0;
		color: var(--booth-color);
		transition: opacity 0.15s ease-out;
		flex-shrink: 0;
		margin-left: 0.25rem;
	}

	.checkmark svg {
		width: 14px;
		height: 14px;
	}

	@media (max-width: 640px) {
		.checkmark svg {
			width: 12px;
			height: 12px;
		}
	}

	.booth-checkbox:checked + .booth-card {
		border-color: var(--booth-color);
		background: color-mix(in srgb, var(--booth-color) 10%, var(--input-bg));
	}

	.booth-checkbox:checked + .booth-card .checkmark {
		opacity: 1;
	}

	.booth-checkbox:checked + .booth-card .booth-name {
		color: var(--booth-color);
	}

	@media (prefers-color-scheme: dark) {
		.booth-card {
			background: var(--container-bg);
			border-color: var(--table-border-color);
		}

		.booth-card:hover {
			background: var(--hover-bg-color);
			border-color: var(--input-hover-border-color);
		}

		.booth-checkbox:checked + .booth-card {
			background: color-mix(in srgb, var(--booth-color) 15%, var(--container-bg));
			border-color: var(--booth-color);
		}
	}

	/* Edit modal */
	.modal-backdrop {
		position: fixed;
		top: 0;
		left: 0;
		width: 100%;
		height: 100%;
		background-color: rgba(0, 0, 0, 0.55);
		z-index: 9999;
	}

	.modal-overlay {
		position: fixed;
		top: 50%;
		left: 50%;
		transform: translate(-50%, -50%);
		z-index: 10000;
	}

	.edit-modal {
		display: flex;
		flex-direction: column;
		background-color: var(--container-bg);
		border-radius: 0.75rem;
		padding: 1.5rem;
		max-width: min(24rem, calc(100vw - 2rem));
		width: 320px;
		box-shadow: 0 0.625rem 1.875rem rgba(0, 0, 0, 0.4);
		border: 1px solid var(--table-border-color);
		position: relative;
		z-index: 10001;
	}

	/* Icon header (field-specific glyph + title). */
	.modal-head {
		display: flex;
		align-items: center;
		gap: 0.65rem;
		margin-bottom: 1.1rem;
	}

	.modal-icon {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex-shrink: 0;
		width: 2rem;
		height: 2rem;
		border-radius: 0.5rem;
		background: color-mix(in srgb, var(--add-item-color) 18%, transparent);
		color: var(--add-item-color);
	}

	.modal-icon svg {
		width: 1.1rem;
		height: 1.1rem;
	}

	.edit-modal h3 {
		margin: 0;
		color: var(--text-color);
		font-size: 1.15rem;
		font-weight: 700;
	}

	.modal-body {
		margin-bottom: 1.25rem;
	}

	.modal-label {
		display: block;
		margin-bottom: 0.45rem;
		font-size: 0.78rem;
		font-weight: 600;
		color: var(--text-color);
	}

	.edit-input {
		width: 100%;
		padding: 0.6rem 0.85rem;
		border: 1.5px solid var(--input-border-color);
		border-radius: var(--border-radius);
		background-color: var(--input-bg);
		color: var(--input-text);
		font-size: 0.95rem;
	}

	.edit-input:focus {
		outline: none;
		border-color: var(--add-item-color);
		box-shadow: 0 0 0 2px color-mix(in srgb, var(--add-item-color) 30%, transparent);
	}

	.modal-buttons {
		display: flex;
		gap: 0.75rem;
	}

	/* While the modal eases to a new height (smoothResize), e.g. when the booth list
	   changes under it, the buttons ride its bottom edge instead of jumping. The
	   shadow paints over the bottom padding so nothing shows beneath them. */
	.edit-modal:global([data-resizing]) .modal-buttons {
		position: sticky;
		bottom: 1.5rem;
		z-index: 1;
		margin-top: auto;
		background: var(--container-bg);
		box-shadow: 0 1.5rem 0 var(--container-bg);
	}

	.modal-buttons button {
		flex: 1;
		padding: 0.6rem 1rem;
		border: none;
		border-radius: 8px;
		font-size: 0.9rem;
		font-weight: 600;
		cursor: pointer;
		transition:
			background-color 0.15s ease-out,
			color 0.15s ease-out,
			transform 0.12s ease-out;
	}

	.modal-buttons button:active {
		transform: scale(0.97);
	}

	@media (prefers-reduced-motion: reduce) {
		.modal-buttons button:active {
			transform: none;
		}
	}

	.modal-buttons button:focus {
		outline: none;
	}

	.modal-buttons button:focus-visible {
		outline: 2px solid var(--add-item-color);
		outline-offset: 2px;
	}

	/* Outline cancel + soft-tint confirm that fills solid on hover (matches the Add
	   button and ConfirmModal conventions). */
	.cancel-btn {
		background: var(--table-border-color);
		color: var(--text-color);
	}

	.cancel-btn:hover {
		background: color-mix(in srgb, var(--table-border-color) 80%, var(--text-color));
	}

	.confirm-btn {
		background: color-mix(in srgb, var(--add-item-color) 18%, transparent);
		color: var(--add-item-color);
	}

	.confirm-btn:hover {
		background: var(--add-item-color);
		color: var(--add-item-on);
	}
</style>
