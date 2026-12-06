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
			aria-label="Delete item confirmation"
			onclick={(e) => e.stopPropagation()}
			onkeydown={(e) => e.stopPropagation()}
			in:fly={cardIn}
			out:fly={cardOut}
		>
			<h3>Delete Item</h3>
			<p>Are you sure you want to delete <strong>"{itemName}"</strong>?</p>
			<p class="warning">This action cannot be undone.</p>
			<div class="modal-buttons">
				<button class="cancel-btn" onclick={onCancel}>Cancel</button>
				<button class="confirm-btn" onclick={onConfirm}>Delete</button>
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
		background-color: var(--container-bg);
		border-radius: 0.75rem;
		padding: 2rem;
		max-width: min(25rem, calc(100vw - 2rem));
		width: 300px;
		box-shadow: 0 0.625rem 1.875rem rgba(0, 0, 0, 0.4);
		border: 0.063rem solid var(--table-border-color);
		position: relative;
	}

	.delete-modal h3 {
		margin: 0 0 1rem 0;
		color: var(--text-color);
		font-size: 1.25rem;
	}

	.delete-modal p {
		margin: 0 0 1rem 0;
		color: var(--text-color);
		line-height: 1.5;
	}

	.delete-modal .warning {
		color: var(--low-text);
		font-weight: 600;
		font-size: 0.9rem;
	}

	.modal-buttons {
		display: flex;
		gap: 1rem;
		margin-top: 1.5rem;
	}

	.modal-buttons button {
		flex: 1;
		padding: 0.75rem 1rem;
		border: none;
		border-radius: 0.5rem;
		font-size: 1rem;
		font-weight: 600;
		cursor: pointer;
		transition: background-color 0.15s ease-out;
	}

	.cancel-btn {
		background-color: var(--table-border-color);
		color: var(--text-color);
	}

	.cancel-btn:hover {
		background-color: var(--hover-bg-color);
	}

	.confirm-btn {
		background-color: var(--low-solid);
		color: var(--low-on);
	}

	.confirm-btn:hover {
		background-color: color-mix(in srgb, var(--low-solid) 88%, var(--shade-base));
	}
</style>
