<script>
	import { onMount } from 'svelte';
	import { groupStore } from '../stores/groupStore.js';
	import { listBooths, addBooth, renameBooth, deleteBooth, BOOTH_PALETTE } from '../lib/booths.js';
	import { notificationStore } from '../stores/notificationStore.js';
	import ConfirmModal from './ConfirmModal.svelte';
	import { tooltip } from '../lib/tooltip.svelte.js';
	import { reveal } from '../lib/resizeMotion.js';

	const group = $derived($groupStore);
	const isOwner = $derived(group.role === 'owner');

	let loading = $state(true);
	let booths = $state([]);
	let busy = $state(false);

	let newLabel = $state('');
	// Booths show as plain grey labels, so there is no colour picker; new booths still
	// store a palette colour so the saved data keeps its shape.
	const newColor = BOOTH_PALETTE[0];

	let renamingId = $state(null);
	let renameValue = $state('');

	let deleteTarget = $state(null);

	function sortByLabel(list) {
		return [...list].sort((a, b) => a.label.localeCompare(b.label));
	}

	async function load() {
		if (group.status !== 'ready') return;
		loading = true;
		try {
			booths = await listBooths();
		} catch (error) {
			console.error('Failed to load booths:', error);
		} finally {
			loading = false;
		}
	}

	onMount(load);

	// Reload if the active group changes (e.g. after join elsewhere).
	$effect(() => {
		if (group.status === 'ready') load();
	});

	async function handleAdd() {
		if (!isOwner || busy) return;
		const label = newLabel.trim();
		if (!label) return;
		busy = true;
		try {
			const booth = await addBooth(label, newColor);
			booths = sortByLabel([...booths, booth]);
			newLabel = '';
			notificationStore.showNotification('Booth added', 'success');
		} catch (error) {
			console.error('Add booth failed:', error);
			notificationStore.showNotification('Could not add the booth', 'error');
		} finally {
			busy = false;
		}
	}

	/** Focuses a field as it appears and selects its text, ready to type over. */
	function focusAndSelect(/** @type {HTMLInputElement} */ node) {
		node.focus();
		node.select();
	}

	function startRename(booth) {
		if (!isOwner || busy) return;
		renamingId = booth.id;
		renameValue = booth.label;
	}

	function cancelRename() {
		renamingId = null;
		renameValue = '';
	}

	async function confirmRename(booth) {
		if (busy) return;
		const label = renameValue.trim();
		if (!label || label === booth.label) {
			cancelRename();
			return;
		}
		busy = true;
		try {
			await renameBooth(booth.id, label);
			booths = sortByLabel(booths.map((b) => (b.id === booth.id ? { ...b, label } : b)));
			notificationStore.showNotification('Booth renamed', 'success');
		} catch (error) {
			console.error('Rename booth failed:', error);
			notificationStore.showNotification('Could not rename the booth', 'error');
		} finally {
			busy = false;
			cancelRename();
		}
	}

	function askDelete(booth) {
		if (!isOwner || busy) return;
		deleteTarget = booth;
	}

	async function confirmDeleteBooth() {
		if (!deleteTarget || busy) return;
		busy = true;
		try {
			await deleteBooth(deleteTarget.id);
			booths = booths.filter((b) => b.id !== deleteTarget.id);
			notificationStore.showNotification('Booth deleted', 'success');
		} catch (error) {
			console.error('Delete booth failed:', error);
			notificationStore.showNotification('Could not delete the booth', 'error');
		} finally {
			busy = false;
			deleteTarget = null;
		}
	}
</script>

<section class="booth-card" aria-label="Booths">
	<header class="card-header">
		<h2 class="card-title">Booths</h2>
		<p class="card-subtitle">
			{isOwner ? 'Click a name to rename it.' : 'The group owner manages booths.'}
		</p>
	</header>

	{#if isOwner}
		<!-- Add sits at the top, styled like the calm search box; Enter adds. -->
		<form
			class="add-field"
			onsubmit={(e) => {
				e.preventDefault();
				handleAdd();
			}}
		>
			<span class="add-icon" aria-hidden="true">{@render icon('plus')}</span>
			<input
				class="add-input"
				type="text"
				aria-label="New booth name"
				placeholder="Add a booth"
				autocomplete="off"
				bind:value={newLabel}
				disabled={busy}
				onkeydown={(e) => e.key === 'Escape' && (newLabel = '')}
			/>
			<button type="submit" class="add-btn" disabled={busy || !newLabel.trim()}>Add</button>
		</form>
	{/if}

	{#if loading}
		<div class="skeleton-rows">
			<div class="sk"></div>
			<div class="sk"></div>
		</div>
	{:else}
		<ul class="booth-list">
			{#each booths as booth (booth.id)}
				<li transition:reveal>
					{#if renamingId === booth.id}
						<!-- Renaming: the row becomes a field. Enter or clicking away saves; Escape
						     or the undo button cancels (their pointerdown keeps focus in the field,
						     so clicking them doesn't save on blur first). -->
						<form
							class="booth-row editing"
							onsubmit={(e) => {
								e.preventDefault();
								confirmRename(booth);
							}}
						>
							<input
								class="booth-input"
								type="text"
								aria-label="Booth name"
								bind:value={renameValue}
								disabled={busy}
								onkeydown={(e) => e.key === 'Escape' && cancelRename()}
								onblur={() => renamingId === booth.id && confirmRename(booth)}
								{@attach focusAndSelect}
							/>
							<button
								type="submit"
								class="icon-btn save"
								aria-label="Save name"
								disabled={busy}
								onpointerdown={(e) => e.preventDefault()}
								{@attach tooltip('Save')}
							>
								{@render icon('check')}
							</button>
							<button
								type="button"
								class="icon-btn"
								aria-label="Cancel renaming"
								disabled={busy}
								onpointerdown={(e) => e.preventDefault()}
								onclick={cancelRename}
								{@attach tooltip('Cancel')}
							>
								{@render icon('undo')}
							</button>
						</form>
					{:else if isOwner}
						<div class="booth-row editable">
							<button
								type="button"
								class="booth-name"
								aria-label={`Rename ${booth.label}`}
								disabled={busy}
								onclick={() => startRename(booth)}
							>
								{booth.label}
							</button>
							<button
								type="button"
								class="icon-btn"
								aria-label={`Rename ${booth.label}`}
								disabled={busy}
								onclick={() => startRename(booth)}
								{@attach tooltip('Rename')}
							>
								{@render icon('pencil')}
							</button>
							<button
								type="button"
								class="icon-btn danger"
								aria-label={`Delete ${booth.label}`}
								disabled={busy}
								onclick={() => askDelete(booth)}
								{@attach tooltip('Delete')}
							>
								{@render icon('trash')}
							</button>
						</div>
					{:else}
						<div class="booth-row"><span class="booth-label">{booth.label}</span></div>
					{/if}
				</li>
			{/each}
		</ul>

		{#if !booths.length && !isOwner}
			<p class="empty">The group owner hasn’t added any booths yet.</p>
		{/if}
	{/if}
</section>

{#snippet icon(/** @type {'pencil' | 'trash' | 'check' | 'undo' | 'plus'} */ name)}
	<svg
		viewBox="0 0 24 24"
		fill="none"
		stroke="currentColor"
		stroke-width="2"
		stroke-linecap="round"
		stroke-linejoin="round"
		aria-hidden="true"
	>
		{#if name === 'pencil'}
			<path d="M4 20h4L18.5 9.5a2.12 2.12 0 0 0-4-4L4 16v4"></path>
			<path d="m13.5 6.5 4 4"></path>
		{:else if name === 'trash'}
			<path d="M4 7h16"></path>
			<path d="M10 11v6M14 11v6"></path>
			<path d="M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-12"></path>
			<path d="M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3"></path>
		{:else if name === 'check'}
			<path d="M5 12l5 5L20 7"></path>
		{:else if name === 'undo'}
			<path d="M9 14 4 9l5-5"></path>
			<path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"></path>
		{:else}
			<path d="M12 5v14M5 12h14"></path>
		{/if}
	</svg>
{/snippet}

<ConfirmModal
	visible={deleteTarget !== null}
	title="Delete booth?"
	confirmText="Delete booth"
	cancelText="Cancel"
	variant="danger"
	chipIcon="ti-tag"
	chipLabel={deleteTarget?.label}
	onConfirm={confirmDeleteBooth}
	onCancel={() => (deleteTarget = null)}
>
	Items already tagged with "{deleteTarget?.label}" will keep showing it, just as an unmanaged tag,
	until you recreate a booth with the same name.
</ConfirmModal>

<style>
	/* Flat: it sits inside the Profile page's section card. */
	.booth-card {
		min-width: 0;
	}

	.card-header {
		margin-bottom: 14px;
	}

	.card-title {
		margin: 0 0 2px;
		font-size: 16px;
		font-weight: 600;
		color: var(--text-color);
	}

	.card-subtitle {
		margin: 0;
		font-size: 13px;
		color: var(--calm-muted);
	}

	.booth-list {
		display: flex;
		flex-direction: column;
		gap: 2px;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	/* Each booth is a soft row; owners get a visible pencil and bin, and hovering
	   outlines the row like a field so it reads as editable. The selectors are
	   scoped under .booth-row to beat the app-wide button sizing. */
	.booth-row {
		display: flex;
		align-items: center;
		gap: 2px;
		height: 38px;
		padding: 0 4px;
		border-radius: 9px;
		background: transparent;
		transition:
			background-color 0.15s ease-out,
			box-shadow 0.15s ease-out;
	}

	/* Plain rows with no dividers, just a 2px gap; hover adds the soft fill.
	   Renaming washes the row in the theme accent (warm yellow in dark) with a soft
	   accent edge, and selected text takes the same tint instead of browser blue. */
	.booth-row.editable:hover {
		background: var(--calm-soft);
	}

	.booth-row.editing {
		background: color-mix(in srgb, var(--add-item-color) 7%, var(--container-bg));
		box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--add-item-color) 35%, var(--container-bg));
	}

	.booth-row .booth-input::selection,
	.add-field .add-input::selection {
		background: color-mix(in srgb, var(--add-item-color) 30%, var(--container-bg));
		color: var(--text-color);
	}

	.booth-row .booth-name,
	.booth-label {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		color: var(--text-color);
		font-size: 14px;
		font-weight: 500;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.booth-label {
		padding: 0 6px;
	}

	.booth-row .booth-name {
		height: 100%;
		min-height: 0;
		padding: 0 6px;
		border: none;
		border-radius: 7px;
		background: transparent;
		font-family: inherit;
		text-align: left;
		cursor: text;
	}

	.booth-row .booth-input,
	.add-field .add-input {
		flex: 1;
		min-width: 0;
		height: 100%;
		min-height: 0;
		padding: 0 6px;
		border: none;
		border-radius: 0;
		background: transparent;
		box-shadow: none;
		color: var(--text-color);
		font: inherit;
		font-size: 14px;
		font-weight: 500;
		outline: none;
	}

	.booth-row .booth-input:hover,
	.booth-row .booth-input:focus,
	.add-field .add-input:hover,
	.add-field .add-input:focus {
		background: transparent;
		box-shadow: none;
	}

	.booth-row .booth-input::placeholder,
	.add-field .add-input::placeholder {
		color: var(--placeholder-text);
		font-weight: 400;
	}

	.booth-row .icon-btn {
		display: inline-flex;
		flex-shrink: 0;
		align-items: center;
		justify-content: center;
		width: 30px;
		height: 30px;
		min-height: 0;
		padding: 0;
		border: none;
		border-radius: 7px;
		background: transparent;
		color: var(--calm-muted);
	}

	.booth-row .icon-btn svg {
		width: 15px;
		height: 15px;
	}

	.booth-row .icon-btn:hover:not(:disabled) {
		background: color-mix(in srgb, var(--calm-muted) 14%, var(--calm-soft));
		color: var(--text-color);
	}

	.booth-row .icon-btn.danger:hover:not(:disabled) {
		background: color-mix(in srgb, var(--low-text) var(--tint-pct), var(--container-bg));
		color: var(--low-text);
	}

	.booth-row .icon-btn.save {
		background: color-mix(in srgb, var(--add-item-color) var(--tint-pct), var(--container-bg));
		color: color-mix(in srgb, var(--add-item-color) var(--shade-pct), var(--shade-base));
	}

	.booth-row .icon-btn.save:hover:not(:disabled) {
		background: color-mix(
			in srgb,
			var(--add-item-color) calc(var(--tint-pct) + 8%),
			var(--container-bg)
		);
		color: color-mix(in srgb, var(--add-item-color) var(--shade-pct), var(--shade-base));
	}

	.booth-row .icon-btn:disabled,
	.booth-row .booth-name:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}

	.booth-row .icon-btn:focus,
	.booth-row .booth-name:focus {
		outline: none;
	}

	.booth-row .icon-btn:focus-visible,
	.booth-row .booth-name:focus-visible {
		outline: 2px solid var(--add-item-color);
		outline-offset: 1px;
	}

	/* Add field: the calm search box look, with an Add chip that tints once
	   there's a name to add. */
	.add-field {
		display: flex;
		align-items: center;
		gap: 4px;
		height: 40px;
		margin-bottom: 10px;
		padding: 0 4px 0 10px;
		border: 1px solid transparent;
		border-radius: 10px;
		background: var(--calm-soft);
		transition:
			background-color 0.15s ease-out,
			border-color 0.15s ease-out;
	}

	.add-field:hover {
		background: color-mix(in srgb, var(--calm-muted) 8%, var(--calm-soft));
	}

	.add-field:focus-within {
		background: var(--container-bg);
		border-color: color-mix(in srgb, var(--calm-muted) 45%, var(--calm-border));
	}

	.add-icon {
		display: inline-flex;
		color: var(--calm-muted);
	}

	.add-icon :global(svg) {
		width: 15px;
		height: 15px;
	}

	.add-field .add-input {
		font-weight: 400;
	}

	.add-field .add-btn {
		flex-shrink: 0;
		height: 30px;
		min-height: 0;
		padding: 0 14px;
		border: none;
		border-radius: 7px;
		background: transparent;
		color: var(--calm-muted);
		font: inherit;
		font-size: 13px;
		font-weight: 600;
		transition:
			background-color 0.15s ease-out,
			color 0.15s ease-out;
	}

	.add-field .add-btn:not(:disabled) {
		background: color-mix(in srgb, var(--add-item-color) var(--tint-pct), var(--container-bg));
		color: color-mix(in srgb, var(--add-item-color) var(--shade-pct), var(--shade-base));
	}

	.add-field .add-btn:disabled {
		cursor: default;
	}

	.add-field .add-btn:focus {
		outline: none;
	}

	.add-field .add-btn:focus-visible {
		outline: 2px solid var(--add-item-color);
		outline-offset: 1px;
	}

	.skeleton-rows {
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding-top: 10px;
	}

	.sk {
		height: 18px;
		width: 40%;
		border-radius: 6px;
		background: var(--calm-soft);
	}

	.empty {
		margin: 0;
		font-size: 13px;
		color: var(--calm-muted);
	}

	@media (pointer: coarse), (max-width: 48rem) {
		.booth-row,
		.add-field {
			height: 44px;
		}

		.booth-row .icon-btn {
			width: 38px;
			height: 38px;
		}
	}
</style>
