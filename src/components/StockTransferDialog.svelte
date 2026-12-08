<script>
	import { untrack } from 'svelte';
	import Icon from './Icon.svelte';
	import { closeOnBackdrop } from '../lib/dialogBackdrop.js';
	import { numericInput } from '../lib/numericInput.js';
	import { reveal, smoothResize } from '../lib/resizeMotion.js';
	import { inspectItemStock, locationLabel } from '../lib/stockLocations.js';
	import { getStorageTypeIcon } from '../lib/tableUtils.js';
	let { item, ontransfer, onclose } = $props();
	const other = (location) => (location === 'Freezer' ? 'Refrigerator' : 'Freezer');
	// Starts from the location that holds stock (Freezer when both do).
	let from = $state(
		untrack(() => {
			const start = inspectItemStock(item).stockByStorage;
			return start.Freezer === 0 && start.Refrigerator > 0 ? 'Refrigerator' : 'Freezer';
		})
	);
	let quantity = $state('1');
	let busy = $state(false);
	let error = $state('');
	const to = $derived(other(from));
	const stock = $derived(inspectItemStock(item));
	const have = $derived(stock.stockByStorage[from]);
	const there = $derived(stock.stockByStorage[to]);
	const amount = $derived(Number(quantity));
	const isAmount = $derived(quantity.trim() !== '' && Number.isSafeInteger(amount) && amount > 0);
	const valid = $derived(!stock.error && isAmount && amount <= have);
	const problem = $derived(
		stock.error || valid
			? ''
			: isAmount
				? `Only ${have} in ${locationLabel(from)}`
				: 'Enter an amount'
	);

	function openDialog(node) {
		const opener = document.activeElement;
		node.showModal();
		return () => {
			node.close();
			if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
		};
	}
	// A click on the dimmed backdrop cancels, like Escape, except while saving.
	function dismiss() {
		if (!busy) onclose();
	}
	// The stepper keeps the amount within 1..what the source holds.
	function step(by) {
		const base = isAmount ? amount : 1;
		quantity = String(Math.min(Math.max(1, base + by), Math.max(1, have)));
	}
	function swap() {
		const next = to;
		const available = stock.stockByStorage[next];
		from = next;
		quantity = String(Math.min(Math.max(1, isAmount ? amount : 1), Math.max(1, available)));
	}
	async function submit(event) {
		event.preventDefault();
		if (busy || !valid) return;
		busy = true;
		error = '';
		try {
			const result = await ontransfer(item.id, from, to, amount);
			if (result?.status === 'applied' || result?.status === 'queued') onclose();
			else error = result?.error || 'Transfer needs attention. Review pending changes.';
		} catch (cause) {
			error = cause instanceof Error ? cause.message : 'Could not save the transfer.';
		} finally {
			busy = false;
		}
	}
</script>

{#snippet locTag(location)}
	<span class="loc" data-location={location}>
		<Icon name={getStorageTypeIcon(location)} size={14} class="loc-icon" />
		{locationLabel(location)}
	</span>
{/snippet}

{#snippet tile(location, now, after)}
	<span class="tile" data-location={location}>
		<span class="tile-label">
			<Icon name={getStorageTypeIcon(location)} size={13} class="loc-icon" />
			{locationLabel(location)}
		</span>
		<span class="tile-value">
			{now}
			<svg
				class="arrow"
				width="14"
				height="14"
				viewBox="0 0 24 24"
				fill="none"
				stroke="currentColor"
				stroke-width="2.8"
				stroke-linecap="round"
				stroke-linejoin="round"
				aria-label="becomes"
				role="img"
				><line x1="5" y1="12" x2="19" y2="12"></line><polyline points="13 6 19 12 13 18"
				></polyline></svg
			>
			<b>{after}</b>
		</span>
	</span>
{/snippet}

<dialog
	{@attach openDialog}
	{@attach smoothResize({ content: '.content' })}
	{@attach closeOnBackdrop(dismiss)}
	aria-labelledby="stock-transfer-title"
	aria-describedby="stock-transfer-sub"
	oncancel={(event) => {
		event.preventDefault();
		dismiss();
	}}
>
	<form onsubmit={submit}>
		<div class="content">
			<div class="head">
				<div class="head-main">
					<h2 id="stock-transfer-title" class="name">{item.name}</h2>
					<span id="stock-transfer-sub" class="sub">
						Freezer {stock.stockByStorage.Freezer} · Fridge {stock.stockByStorage.Refrigerator}
					</span>
				</div>
				<button type="button" class="close" aria-label="Close" disabled={busy} onclick={onclose}>
					<svg
						width="16"
						height="16"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="2"
						stroke-linecap="round"
						aria-hidden="true"
						><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"
						></line></svg
					>
				</button>
			</div>

			<div class="body">
				<div class="line">
					<span class="step">
						<button
							type="button"
							aria-label="Transfer one fewer"
							disabled={busy || !isAmount || amount <= 1}
							onclick={() => step(-1)}
						>
							<svg
								width="14"
								height="14"
								viewBox="0 0 24 24"
								fill="none"
								stroke="currentColor"
								stroke-width="2.6"
								stroke-linecap="round"
								aria-hidden="true"><line x1="5" y1="12" x2="19" y2="12"></line></svg
							>
						</button>
						<input
							type="text"
							inputmode="numeric"
							aria-label="Amount to transfer"
							bind:value={quantity}
							{@attach numericInput()}
							readonly={busy}
						/>
						<button
							type="button"
							aria-label="Transfer one more"
							disabled={busy || (isAmount && amount >= have)}
							onclick={() => step(1)}
						>
							<svg
								width="14"
								height="14"
								viewBox="0 0 24 24"
								fill="none"
								stroke="currentColor"
								stroke-width="2.6"
								stroke-linecap="round"
								aria-hidden="true"
								><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"
								></line></svg
							>
						</button>
					</span>
					<span class="dirs">
						{@render locTag(from)}
						<button
							type="button"
							class="swap"
							aria-label="Swap direction: move from {locationLabel(to)} to {locationLabel(from)}"
							disabled={busy || there === 0}
							onclick={swap}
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
								><path d="m16 3 4 4-4 4"></path><path d="M20 7H4"></path><path d="m8 21-4-4 4-4"
								></path><path d="M4 17h16"></path></svg
							>
						</button>
						{@render locTag(to)}
					</span>
				</div>

				<div class="tiles">
					{@render tile(from, have, valid ? have - amount : '–')}
					{@render tile(to, there, valid ? there + amount : '–')}
				</div>

				{#if stock.error || error}
					<p class="alert" role="alert" transition:reveal>{stock.error || error}</p>
				{/if}
			</div>
		</div>

		<div class="actions">
			<span class="problem" aria-live="polite">{problem}</span>
			<button type="button" class="quiet" disabled={busy} onclick={onclose}>Cancel</button>
			<button type="submit" class="primary" disabled={busy || !valid}>
				{busy ? 'Saving…' : valid ? `Transfer ${amount}` : 'Transfer'}
			</button>
		</div>
	</form>
</dialog>

<style>
	dialog {
		margin: auto;
		padding: 0;
		width: min(420px, calc(100vw - 2rem));
		max-height: calc(100dvh - 2rem);
		overflow-y: auto;
		color: var(--text-color);
		background: var(--container-bg);
		border: 1px solid var(--calm-border);
		border-radius: 14px;
		box-shadow: var(--nav-dropdown-shadow);
	}

	dialog::backdrop {
		background: var(--modal-backdrop);
	}

	/* While the dialog eases to a new height (smoothResize), the buttons ride its
	   bottom edge instead of jumping. */
	dialog:global([data-resizing]) form {
		min-height: 100%;
		display: flex;
		flex-direction: column;
	}

	dialog:global([data-resizing]) .actions {
		position: sticky;
		bottom: 0;
		z-index: 1;
		margin-top: auto;
		background: var(--container-bg);
	}

	.head {
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: 62px;
		padding: 11px 12px 11px 16px;
	}

	.head-main {
		flex: 1;
		min-width: 0;
	}

	.name {
		display: block;
		margin: 0;
		font-size: 15px;
		font-weight: 500;
		line-height: 1.4;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.sub {
		display: block;
		color: var(--calm-muted);
		font-size: 12.5px;
		font-variant-numeric: tabular-nums;
	}

	.close {
		display: inline-flex;
		flex: none;
		align-items: center;
		justify-content: center;
		width: 34px;
		height: 34px;
		min-height: 0;
		padding: 0;
		border: none;
		border-radius: 9px;
		background: var(--calm-soft);
		color: var(--calm-muted);
		cursor: pointer;
		transition: color 0.15s ease-out;
	}

	.close:hover:not(:disabled) {
		color: var(--text-color);
	}

	.body {
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding: 12px 14px 0 16px;
		border-top: 1px solid var(--calm-row-line);
	}

	.line {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 10px;
	}

	.step {
		display: inline-flex;
		align-items: center;
		height: 36px;
		padding: 3px;
		border-radius: 10px;
		background: var(--calm-soft);
	}

	.step button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 30px;
		height: 100%;
		min-height: 0;
		padding: 0;
		border: none;
		border-radius: 7px;
		background: transparent;
		color: var(--text-color);
		cursor: pointer;
		transition: background-color 0.12s ease-out;
	}

	.step button:hover:not(:disabled) {
		background: var(--container-bg);
	}

	.step button:disabled {
		color: var(--calm-faint);
		cursor: not-allowed;
	}

	.step input {
		width: 48px;
		height: 100%;
		min-width: 0;
		min-height: 0;
		padding: 0;
		border: 1px solid var(--input-border-color);
		border-radius: 7px;
		background: var(--container-bg);
		color: var(--text-color);
		font: inherit;
		font-size: 15px;
		font-weight: 600;
		text-align: center;
		font-variant-numeric: tabular-nums;
		transition: border-color 0.15s ease-out;
	}

	.step input:focus {
		outline: none;
		border-color: color-mix(in srgb, var(--add-item-color) 45%, var(--container-bg));
	}

	.dirs {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		font-size: 14px;
		font-weight: 500;
	}

	.loc,
	.tile {
		--loc: var(--calm-muted);
	}

	.loc[data-location='Freezer'],
	.tile[data-location='Freezer'] {
		--loc: var(--location-freezer);
	}

	.loc[data-location='Refrigerator'],
	.tile[data-location='Refrigerator'] {
		--loc: var(--location-fridge);
	}

	.loc {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		color: var(--loc);
		white-space: nowrap;
	}

	.loc :global(.loc-icon),
	.tile-label :global(.loc-icon) {
		flex-shrink: 0;
		color: var(--loc);
	}

	.swap {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 30px;
		height: 30px;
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

	.swap:hover:not(:disabled) {
		background: var(--calm-soft);
		color: var(--text-color);
	}

	.swap:disabled {
		color: var(--calm-faint);
		cursor: not-allowed;
	}

	.tiles {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 6px;
	}

	.tile {
		min-width: 0;
		padding: 8px 12px;
		border-radius: 10px;
		background: var(--calm-soft);
	}

	.tile-label {
		display: flex;
		align-items: center;
		gap: 5px;
		color: var(--calm-muted);
		font-size: 12px;
	}

	.tile-value {
		display: flex;
		align-items: center;
		gap: 6px;
		color: var(--calm-muted);
		font-size: 15px;
		line-height: 1.25;
		font-variant-numeric: tabular-nums;
	}

	.arrow {
		flex-shrink: 0;
		color: var(--calm-muted);
	}

	.tile-value b {
		color: var(--text-color);
		font-size: 17px;
		font-weight: 600;
	}

	.alert {
		margin: 0;
		color: var(--low-text);
		font-size: 13px;
	}

	.actions {
		display: flex;
		align-items: center;
		gap: 4px;
		padding: 10px 14px 14px 16px;
	}

	.problem {
		flex: 1;
		min-width: 0;
		color: var(--low-text);
		font-size: 12.5px;
	}

	.actions button {
		height: 34px;
		min-height: 0;
		border: none;
		border-radius: 9px;
		font: inherit;
		font-size: 13.5px;
		white-space: nowrap;
		cursor: pointer;
		transition:
			background-color 0.15s ease-out,
			color 0.15s ease-out;
	}

	.quiet {
		padding: 0 12px;
		background: transparent;
		color: var(--calm-muted);
		font-weight: 500;
	}

	.quiet:hover:not(:disabled) {
		background: var(--calm-soft);
		color: var(--text-color);
	}

	.primary {
		padding: 0 14px;
		background: color-mix(in srgb, var(--add-item-color) var(--tint-pct), var(--container-bg));
		color: color-mix(in srgb, var(--add-item-color) var(--shade-pct), var(--shade-base));
		font-weight: 600;
	}

	.primary:hover:not(:disabled) {
		background: color-mix(
			in srgb,
			var(--add-item-color) calc(var(--tint-pct) + 8%),
			var(--container-bg)
		);
	}

	.primary:disabled {
		background: var(--calm-soft);
		color: var(--calm-faint);
		cursor: not-allowed;
	}

	.quiet:disabled,
	.close:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}

	button:focus-visible {
		outline: 2px solid var(--add-item-color);
		outline-offset: 1px;
	}

	@media (pointer: coarse), (max-width: 48rem) {
		.close,
		.actions button {
			height: 44px;
		}

		.close {
			width: 44px;
		}

		.step {
			height: 44px;
		}

		.step button {
			width: 40px;
		}

		.step input {
			width: 56px;
			font-size: 16px;
		}

		.swap {
			width: 44px;
			height: 44px;
		}
	}

	@media (max-width: 340px) {
		.tiles {
			grid-template-columns: 1fr;
		}
	}
</style>
