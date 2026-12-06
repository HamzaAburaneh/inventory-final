<script>
	// Filled warning triangle marking a low-stock item. Decorative: the element
	// that contains it carries the accessible label.
	let { size = 18 } = $props();
</script>

<svg
	class="low-stock-icon"
	xmlns="http://www.w3.org/2000/svg"
	width={size}
	height={size}
	viewBox="0 0 24 24"
	aria-hidden="true"
>
	<path
		class="triangle"
		d="M10.27 3.5a2 2 0 0 1 3.46 0l8.66 15a2 2 0 0 1-1.73 3H3.34a2 2 0 0 1-1.73-3Z"
	/>
	<line class="mark" x1="12" y1="9" x2="12" y2="13.5" />
	<circle class="dot" cx="12" cy="17.25" r="1.15" />
</svg>

<style>
	.low-stock-icon {
		display: block;
		flex-shrink: 0;
	}
	.triangle {
		fill: var(--low-solid);
	}
	.mark {
		stroke: var(--low-on);
		stroke-width: 2.4;
		stroke-linecap: round;
	}
	.dot {
		fill: var(--low-on);
	}
</style>
