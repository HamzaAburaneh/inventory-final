<script>
	import { fade } from 'svelte/transition';
	import { prefersReducedMotion } from 'svelte/motion';
	import { tooltipState, TOOLTIP_ID } from '../lib/tooltip.svelte.js';

	// Rendered once, in the root layout. Elements opt in with the `tooltip`
	// attachment from src/lib/tooltip.svelte.js.
	const quick = $derived({ duration: prefersReducedMotion.current ? 0 : 150 });

	/**
	 * Puts the tooltip in the top layer so it shows over open dialogs too.
	 * @param {HTMLElement} node
	 */
	function raise(node) {
		if (typeof node.showPopover === 'function' && !node.matches(':popover-open')) {
			node.showPopover();
		}
	}
</script>

{#if tooltipState.visible}
	<div
		id={TOOLTIP_ID}
		class={['tooltip', { below: tooltipState.below }]}
		role="tooltip"
		popover="manual"
		style:left="{tooltipState.x}px"
		style:top="{tooltipState.y}px"
		{@attach raise}
		in:fade={quick}
		out:fade={quick}
	>
		{tooltipState.text}
	</div>
{/if}

<style>
	/* "Paper": the same surface, hairline and soft shadow as the calm cards. */
	.tooltip {
		position: fixed;
		inset: auto;
		margin: 0;
		overflow: visible;
		transform: translate(-50%, -100%);
		box-sizing: border-box;
		max-width: min(18rem, calc(100vw - 2rem));
		padding: 6px 10px;
		border: 1px solid var(--tooltip-border);
		border-radius: 8px;
		background: var(--tooltip-bg);
		color: var(--tooltip-text);
		box-shadow: var(--tooltip-elevation);
		font-size: 12.5px;
		font-weight: 500;
		line-height: 16px;
		z-index: 2000;
		pointer-events: none;
	}

	.tooltip.below {
		transform: translate(-50%, 0);
	}
</style>
