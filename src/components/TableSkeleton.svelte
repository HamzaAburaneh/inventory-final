<script>
	import { prefersReducedMotion } from 'svelte/motion';

	// Placeholder rows shown while items load. Mirrors the real page chrome
	// (collapsed form bar + inventory section) so the layout doesn't jump in.
	// `variant="items"` mirrors the Manage Items layout (page header, toolbar, card).
	let { rows = 8, variant = 'default' } = $props();

	const rowList = $derived(Array.from({ length: rows }, (_, i) => i));
</script>

{#if variant === 'items'}
	<div class={['items-skeleton', { reduced: prefersReducedMotion.current }]} aria-hidden="true">
		<div class="it-head">
			<div class="it-title">
				<span class="sk" style="width: 5.5rem; height: 1.75rem"></span>
				<span class="sk" style="width: 15rem; height: 0.9rem"></span>
			</div>
			<span class="sk it-add it-add--head"></span>
		</div>
		<div class="it-toolbar">
			<span class="sk it-search"></span>
			<span class="sk it-filter"></span>
			<span class="sk it-add it-add--toolbar"></span>
		</div>
		<div class="it-card">
			<div class="it-row it-row--head">
				{#each Array.from({ length: 7 }, (_, i) => i) as i (i)}
					<span class="sk it-line" style="width: 3.5rem; height: 0.7rem"></span>
				{/each}
			</div>
			{#each rowList as i (i)}
				<div class="it-row">
					<span class="sk it-line" style="width: 70%"></span>
					<span class="sk it-line it-num"></span>
					<span class="sk it-line it-num"></span>
					<span class="sk it-line it-num"></span>
					<span class="sk it-line it-num"></span>
					<span class="sk it-tag"></span>
					<span class="sk it-pill"></span>
				</div>
			{/each}
			<div class="it-foot">
				<span class="sk it-line" style="width: 7rem"></span>
				<span class="sk it-line" style="width: 8rem"></span>
			</div>
		</div>
	</div>
{:else}
	<div class={['skeleton', { reduced: prefersReducedMotion.current }]} aria-hidden="true">
		<!-- Collapsed "Add New Item" bar -->
		<div class="sk-formbar">
			<span class="sk sk-square"></span>
			<span class="sk sk-line" style="width: 9rem"></span>
		</div>

		<div class="sk-section">
			<!-- Inventory header -->
			<div class="sk-header">
				<span class="sk sk-line" style="width: 8rem"></span>
				<span class="sk sk-pill" style="width: 7rem"></span>
			</div>

			<!-- Search -->
			<div class="sk-search">
				<span class="sk sk-line" style="width: min(100%, 30rem); height: 1.6rem"></span>
			</div>

			<!-- Column head -->
			<div class="sk-row sk-row--head">
				{#each Array.from({ length: 6 }, (_, i) => i) as i (i)}
					<span class="sk sk-line"></span>
				{/each}
			</div>

			<!-- Body rows -->
			{#each rowList as i (i)}
				<div class="sk-row">
					<span class="sk sk-line col-name"></span>
					<span class="sk sk-line col-num"></span>
					<span class="sk sk-line col-num"></span>
					<span class="sk sk-line col-num"></span>
					<span class="sk sk-line col-num"></span>
					<span class="sk sk-pill col-badge"></span>
				</div>
			{/each}
		</div>
	</div>
{/if}

<style>
	.skeleton {
		max-width: 95%;
		width: 100%;
		margin: 0 auto;
		padding: 1rem;
	}

	.sk-formbar {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		padding: 0.7rem 1.25rem;
		margin-bottom: 1rem;
		background: var(--container-bg);
		border: 1px solid var(--table-border-color);
		border-radius: var(--border-radius);
	}

	.sk-section {
		background: var(--container-bg);
		border: 1px solid var(--table-border-color);
		border-radius: var(--border-radius);
		overflow: hidden;
	}

	.sk-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 0.85rem 1.25rem;
		background: var(--table-header-bg);
		border-bottom: 1px solid var(--table-border-color);
	}

	.sk-search {
		padding: 0.9rem 1.25rem;
		border-bottom: 1px solid var(--table-border-color);
	}

	.sk-row {
		display: grid;
		grid-template-columns: 2.4fr 1fr 1fr 1fr 1.2fr 1.4fr;
		align-items: center;
		gap: 1rem;
		padding: 0.65rem 1.25rem;
		border-bottom: 1px solid var(--table-border-color);
	}

	.sk-row--head {
		background: var(--table-header-bg);
	}

	.sk-row:last-child {
		border-bottom: none;
	}

	/* Base shimmer block */
	.sk {
		position: relative;
		overflow: hidden;
		border-radius: 6px;
		background: color-mix(in srgb, var(--text-color) 9%, transparent);
	}

	.sk-line {
		height: 0.85rem;
		width: 100%;
	}

	.sk-pill {
		height: 1.4rem;
		border-radius: 9999px;
	}

	.sk-square {
		width: 1.75rem;
		height: 1.75rem;
		border-radius: var(--border-radius);
		flex-shrink: 0;
	}

	.col-name {
		width: 70%;
	}
	.col-num {
		width: 45%;
	}
	.col-badge {
		width: 6rem;
	}

	.sk::after {
		content: '';
		position: absolute;
		inset: 0;
		transform: translateX(-100%);
		background: linear-gradient(
			90deg,
			transparent,
			color-mix(in srgb, var(--text-color) 12%, transparent),
			transparent
		);
		animation: sk-shimmer 1.4s ease-in-out infinite;
	}

	@keyframes sk-shimmer {
		100% {
			transform: translateX(100%);
		}
	}

	/* Respect reduced-motion: hold a static placeholder, no sweep. */
	.skeleton.reduced .sk::after,
	.items-skeleton.reduced .sk::after {
		animation: none;
	}

	/* Manage Items variant — same container, header, toolbar and card as the page. */
	.items-skeleton {
		display: flex;
		flex-direction: column;
		gap: 24px;
		width: 100%;
		max-width: 1280px;
		margin: 0 auto;
		padding: 40px 32px 64px;
	}

	.items-skeleton .sk {
		display: block;
	}

	.it-head {
		display: flex;
		align-items: flex-end;
		justify-content: space-between;
		gap: 16px;
	}

	.it-title {
		display: flex;
		flex-direction: column;
		gap: 10px;
		max-width: 100%;
	}

	.it-toolbar {
		display: flex;
		flex-wrap: wrap;
		gap: 12px;
	}

	.it-search {
		flex: 1 1 240px;
		max-width: 420px;
		height: 40px;
		border-radius: 10px;
	}

	.it-filter {
		width: 22rem;
		max-width: 100%;
		height: 40px;
		border-radius: 10px;
	}

	/* Add item: after the filter from tablet up, beside the title on phones. */
	.items-skeleton .it-add {
		width: 6.5rem;
		height: 40px;
		border-radius: 10px;
	}

	.items-skeleton .it-add--head {
		display: none;
	}

	.it-card {
		background: var(--container-bg);
		border: 1px solid var(--calm-border);
		border-radius: 12px;
		overflow: hidden;
	}

	.it-row {
		display: grid;
		grid-template-columns: 2.1fr 0.7fr 0.8fr 0.9fr 1fr 2.2fr 1.9fr;
		align-items: center;
		gap: 16px;
		height: 51px;
		padding: 0 16px;
		border-bottom: 1px solid var(--calm-row-line);
	}

	.it-row--head {
		height: 37px;
		border-bottom-color: var(--calm-border);
	}

	.it-line {
		height: 0.8rem;
	}

	.it-num {
		width: 60%;
		justify-self: end;
	}

	.it-tag {
		width: 5.5rem;
		height: 26px;
		border-radius: 7px;
	}

	.it-pill {
		width: 4rem;
		height: 22px;
		border-radius: 999px;
	}

	.it-foot {
		display: flex;
		justify-content: space-between;
		align-items: center;
		height: 57px;
		padding: 0 20px;
	}

	@media (max-width: 48rem) {
		.items-skeleton {
			padding: 24px 16px 48px;
			gap: 16px;
		}

		.it-row {
			grid-template-columns: 1.6fr 1fr 1.2fr;
		}

		.it-row > :nth-child(n + 4) {
			display: none;
		}

		.items-skeleton .it-add--head {
			display: block;
		}

		.items-skeleton .it-add--toolbar {
			display: none;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.sk::after {
			animation: none;
		}
	}

	@media (min-width: 768px) {
		.skeleton {
			max-width: 96%;
			padding: 2rem;
		}
	}

	@media (max-width: 48rem) {
		.sk-row {
			grid-template-columns: 1.6fr 1fr 1.2fr;
		}

		.sk-row .col-num:nth-of-type(n + 4),
		.sk-row .col-badge {
			display: none;
		}
	}
</style>
