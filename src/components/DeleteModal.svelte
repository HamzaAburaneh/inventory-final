<script>
	import { fade, fly } from 'svelte/transition';
	import { cubicIn, cubicOut } from 'svelte/easing';
	import { prefersReducedMotion } from 'svelte/motion';

	let { visible = false, itemName = '', onConfirm, onCancel } = $props();

	// Same motion as the page's edit dialog: the backdrop fades, the card rises a
	// little on the way in and sinks on the way out.
	const reduce = $derived(prefersReducedMotion.current);
	const backdropIn = $derived({ duration: reduce ? 0 : 240 });
	const backdropOut = $derived({ duration: reduce ? 0 : 160 });
	const cardIn = $derived({ y: 14, duration: reduce ? 0 : 240, easing: cubicOut });
	const cardOut = $derived({ y: 14, duration: reduce ? 0 : 160, easing: cubicIn });
</script>

{#if visible}
	<div
		class="modal-backdrop"
		role="presentation"
		onclick={onCancel}
		onkeydown={(e) => e.key === 'Escape' && onCancel()}
		in:fade={backdropIn}
		out:fade={backdropOut}
	></div>
	<div class="modal-overlay">
		<div
			class="delete-modal"
			role="dialog"
			tabindex="-1"
			aria-modal="true"
			aria-label="Delete {itemName}?"
			onclick={(e) => e.stopPropagation()}
			onkeydown={(e) => e.stopPropagation()}
			in:fly={cardIn}
			out:fly={cardOut}
		>
			<div class="dlg-head">
				<div class="dlg-titles">
					<h3 class="dlg-title">Delete {itemName}?</h3>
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
			<p>This can’t be undone.</p>
			<div class="dlg-actions">
				<button type="button" class="dlg-btn dlg-cancel" onclick={onCancel}>Cancel</button>
				<button type="button" class="dlg-btn dlg-danger" onclick={onConfirm}>Delete item</button>
			</div>
		</div>
	</div>
{/if}

<style>
	.modal-backdrop {
		position: fixed;
		top: 0;
		left: 0;
		width: 100%;
		height: 100%;
		background-color: var(--modal-backdrop);
		z-index: 4999;
	}

	.modal-overlay {
		position: fixed;
		top: 50%;
		left: 50%;
		transform: translate(-50%, -50%);
		z-index: 5000;
	}

	.delete-modal {
		display: flex;
		flex-direction: column;
		gap: 16px;
		width: min(380px, calc(100vw - 2rem));
		box-sizing: border-box;
		padding: 20px;
		background-color: var(--container-bg);
		border: 1px solid var(--calm-border);
		border-radius: 14px;
		box-shadow: var(--nav-dropdown-shadow);
	}

	.delete-modal p {
		margin: 0;
		color: var(--text-color);
		font-size: 14px;
		line-height: 1.55;
	}
</style>
