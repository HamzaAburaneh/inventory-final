<script>
	import { fade, fly } from 'svelte/transition';
	import { prefersReducedMotion } from 'svelte/motion';
	import { smoothResize } from '../lib/resizeMotion.js';

	let {
		visible = false,
		title = 'Are you sure?',
		confirmText = 'Confirm',
		cancelText = 'Cancel',
		variant = 'warning',
		chipIcon = 'ti-cube',
		chipLabel = null,
		chipFrom = null,
		chipTo = null,
		onConfirm,
		onCancel,
		children
	} = $props();

	const fadeParams = $derived({ duration: prefersReducedMotion.current ? 0 : 200 });
	const flyParams = $derived({ y: 30, duration: prefersReducedMotion.current ? 0 : 250 });
	function containFocus(node) {
		const opener = document.activeElement;
		const buttons = () => [
			...node.querySelectorAll('button:not(:disabled), input:not(:disabled), [tabindex="0"]')
		];
		buttons()[0]?.focus();
		const keydown = (event) => {
			if (event.key === 'Escape') {
				event.preventDefault();
				onCancel();
			}
			if (event.key !== 'Tab') return;
			const controls = buttons();
			const first = controls[0],
				last = controls[controls.length - 1];
			if (event.shiftKey && document.activeElement === first) {
				event.preventDefault();
				last?.focus();
			} else if (!event.shiftKey && document.activeElement === last) {
				event.preventDefault();
				first?.focus();
			}
		};
		node.addEventListener('keydown', keydown);
		return () => {
			node.removeEventListener('keydown', keydown);
			if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
		};
	}
</script>

{#if visible}
	<div
		class="modal-backdrop"
		role="presentation"
		onclick={onCancel}
		onkeydown={(e) => e.key === 'Escape' && onCancel()}
		in:fade={fadeParams}
		out:fade={fadeParams}
	></div>
	<div class="modal-overlay" in:fade={fadeParams} out:fade={fadeParams}>
		<div
			class="confirm-modal"
			{@attach containFocus}
			{@attach smoothResize({ content: '.modal-body' })}
			role="dialog"
			tabindex="-1"
			aria-modal="true"
			aria-label={title}
			onclick={(e) => e.stopPropagation()}
			onkeydown={(e) => e.stopPropagation()}
			in:fly={flyParams}
			out:fade={fadeParams}
		>
			<div class="dlg-head modal-head">
				<div class="dlg-titles">
					<h3 class="dlg-title">{title}</h3>
				</div>
				<button type="button" class="dlg-close" aria-label="Close" onclick={onCancel}>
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
			<div class="modal-body">
				<div class="modal-message">{@render children?.()}</div>
				{#if chipLabel}
					<div class="modal-chip">
						<i class="ti {chipIcon}" aria-hidden="true"></i>
						<span class="modal-chip-name">{chipLabel}</span>
						{#if chipFrom != null && chipTo != null}
							<span class="modal-chip-change">
								<span>{chipFrom}</span>
								<i class="ti ti-arrow-right" aria-hidden="true"></i>
								<span>{chipTo}</span>
							</span>
						{/if}
					</div>
				{/if}
			</div>
			<div class="dlg-actions modal-buttons">
				<button type="button" class="dlg-btn dlg-cancel" onclick={onCancel}>{cancelText}</button>
				<button
					type="button"
					class={['dlg-btn', variant === 'primary' ? 'dlg-primary' : 'dlg-danger']}
					onclick={onConfirm}>{confirmText}</button
				>
			</div>
		</div>
	</div>
{/if}

<style>
	/* Plain semi-opaque overlay (no backdrop blur): fading a blurred layer recomputes
	   the blur every frame and stutters — animating opacity on a solid fill is
	   composited and stays smooth. */
	.modal-backdrop {
		position: fixed;
		inset: 0;
		background-color: var(--modal-backdrop);
		z-index: 9999;
	}

	.modal-overlay {
		position: fixed;
		top: 50%;
		left: 50%;
		transform: translate(-50%, -50%);
		z-index: 10000;
		width: min(380px, calc(100vw - 2rem));
	}

	.confirm-modal {
		display: flex;
		flex-direction: column;
		gap: 16px;
		background-color: var(--container-bg);
		border-radius: 14px;
		padding: 20px;
		box-shadow: var(--nav-dropdown-shadow);
		border: 1px solid var(--calm-border);
	}

	.modal-message {
		margin: 0;
		color: var(--text-color);
		line-height: 1.55;
		font-size: 14px;
	}

	/* Inline emphasis passed by callers (e.g. the word "ALL"). */
	.modal-message :global(strong) {
		font-weight: 600;
	}

	.modal-message :global(.emphasis) {
		color: var(--low-text);
	}

	/* Item summary chip with a before → after count badge. */
	.modal-chip {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		margin-top: 12px;
		padding: 10px 12px;
		border-radius: 10px;
		background: var(--calm-soft);
	}

	.modal-chip > i {
		font-size: 1rem;
		color: var(--calm-muted);
		flex-shrink: 0;
	}

	.modal-chip-name {
		font-size: 13.5px;
		font-weight: 600;
		color: var(--text-color);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		min-width: 0;
	}

	.modal-chip-change {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		margin-left: auto;
		flex-shrink: 0;
		font-size: 12.5px;
		font-weight: 600;
		font-variant-numeric: tabular-nums;
		padding: 3px 9px;
		border-radius: 999px;
		color: color-mix(in srgb, var(--low-text) var(--shade-pct), var(--shade-base));
		background: color-mix(in srgb, var(--low-text) var(--tint-pct), var(--container-bg));
	}

	.modal-chip-change i {
		font-size: 1rem;
		line-height: 1;
	}

	.modal-buttons {
		margin-top: 2px;
	}

	/* While the card eases to a new height (smoothResize) because live content in
	   the message changed, the buttons ride its bottom edge instead of jumping. The
	   shadow paints over the card's bottom padding so nothing shows beneath them. */
	.confirm-modal:global([data-resizing]) .modal-buttons {
		position: sticky;
		bottom: 20px;
		z-index: 1;
		margin-top: auto;
		background: var(--container-bg);
		box-shadow: 0 20px 0 var(--container-bg);
	}
</style>
