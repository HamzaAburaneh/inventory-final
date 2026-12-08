<script>
	import Icon from './Icon.svelte';
	import { STORAGE_LOCATIONS, locationLabel } from '../lib/stockLocations.js';
	import { getStorageTypeIcon } from '../lib/tableUtils.js';
	import { slidingIndicator } from '../lib/slidingIndicator.js';
	// `variant="calm"` is the Manage Items toolbar look: a soft tray with location
	// icons always in colour and a shorter "All" label.
	let { value = 'all', onchange, variant = 'default' } = $props();
	const calm = $derived(variant === 'calm');

	// The calm tray's highlight glides to the pressed segment, in that segment's colour.
	const ACCENTS = {
		all: 'var(--add-item-color)',
		Freezer: 'var(--location-freezer)',
		Refrigerator: 'var(--location-fridge)',
		'Dry Storage': 'var(--location-dry)'
	};
</script>

<div
	class={['location-filter', { calm }]}
	role="group"
	aria-label="Filter by stock location"
	style:--active-accent={calm ? (ACCENTS[value] ?? ACCENTS.all) : undefined}
	{@attach calm && slidingIndicator('.segment[aria-pressed="true"]', value)}
>
	{#if calm}
		<span class="tray-indicator" data-sliding-indicator aria-hidden="true"></span>
	{/if}
	{#each ['all', ...STORAGE_LOCATIONS] as location (location)}
		<button
			type="button"
			class="segment"
			data-location={location}
			aria-pressed={value === location}
			onclick={() => onchange(location)}
		>
			{#if location !== 'all'}
				<Icon name={getStorageTypeIcon(location)} size={14} class="segment-icon" />
			{/if}
			{location === 'all' ? (calm ? 'All' : 'All locations') : locationLabel(location)}
		</button>
	{/each}
</div>

<style>
	/* Segmented control: one bordered pill, buttons separated by hairlines, the
	   active segment tinted with its location accent. Height matches the toolbar
	   sort buttons it sits beside. */
	.location-filter {
		display: inline-flex;
		flex-wrap: wrap;
		padding: 0.2rem;
		gap: 0.2rem;
		border: 1.5px solid var(--table-border-color);
		border-radius: 999px;
		background: var(--container-bg);
	}
	.segment {
		--segment-accent: var(--add-item-color);
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		min-height: 2.25rem;
		padding: 0 0.8rem;
		border: 1.5px solid transparent;
		border-radius: 999px;
		color: var(--text-color-dimmed);
		background: transparent;
		cursor: pointer;
		font: inherit;
		font-size: 0.82rem;
		font-weight: 700;
		white-space: nowrap;
		transition:
			background-color 0.15s ease-out,
			color 0.15s ease-out,
			border-color 0.15s ease-out,
			box-shadow 0.15s ease-out;
	}
	.segment[data-location='Freezer'] {
		--segment-accent: var(--location-freezer);
	}
	.segment[data-location='Refrigerator'] {
		--segment-accent: var(--location-fridge);
	}
	.segment[data-location='Dry Storage'] {
		--segment-accent: var(--location-dry);
	}
	.segment :global(.segment-icon) {
		flex-shrink: 0;
	}
	.segment:hover {
		color: var(--text-color);
		background: var(--hover-bg-color);
	}
	.segment[aria-pressed='true'] {
		color: var(--text-color);
		border-color: color-mix(in srgb, var(--segment-accent) 45%, transparent);
		background: color-mix(in srgb, var(--segment-accent) 14%, var(--container-bg));
	}
	.segment[aria-pressed='true'] :global(.segment-icon) {
		color: var(--segment-accent);
	}
	.segment:focus-visible {
		outline: 2px solid var(--add-item-color);
		outline-offset: 1px;
	}
	.segment:active {
		background: var(--hover-bg-color);
	}
	@media (pointer: coarse) {
		.segment {
			min-height: 2.5rem;
		}
	}

	/* Calm variant: soft tray, quiet segments, pressed one takes its colour's tag. */
	.calm {
		position: relative;
		padding: 3px;
		gap: 2px;
		border: none;
		border-radius: 10px;
		background: var(--calm-soft);
	}
	.calm .segment {
		position: relative;
		z-index: 1;
		gap: 6px;
		min-height: 34px;
		height: 34px;
		padding: 0 12px;
		border: none;
		border-radius: 8px;
		color: var(--calm-muted);
		font-size: 13px;
		font-weight: 500;
	}
	.calm .segment :global(.segment-icon) {
		color: var(--segment-accent);
	}
	.calm .segment:hover:not([aria-pressed='true']) {
		color: var(--text-color);
		background: color-mix(in srgb, var(--text-color) 5%, var(--calm-soft));
	}
	/* Pressing a segment keeps the tray's soft hover instead of the default
	   variant's darker press colour, which flashed before the highlight arrived. */
	.calm .segment:active:not([aria-pressed='true']) {
		background: color-mix(in srgb, var(--text-color) 5%, var(--calm-soft));
	}
	.calm .segment[aria-pressed='true'] {
		color: color-mix(in srgb, var(--segment-accent) var(--shade-pct), var(--shade-base));
		background: var(
			--tray-pill-bg,
			color-mix(in srgb, var(--segment-accent) var(--tint-pct), var(--container-bg))
		);
		box-shadow: var(
			--tray-pill-ring,
			0 0 0 1px color-mix(in srgb, var(--segment-accent) 35%, var(--container-bg))
		);
	}
	/* Once the indicator has landed ([data-gliding], set by slidingIndicator) it
	   draws the pressed fill, so the segment drops its own. */
	.calm:global([data-gliding]) .segment[aria-pressed='true'] {
		background: transparent;
		box-shadow: none;
	}

	.tray-indicator {
		position: absolute;
		top: 0;
		left: 0;
		z-index: 0;
		opacity: 0;
		pointer-events: none;
		border-radius: 8px;
		background: var(
			--tray-pill-bg,
			color-mix(in srgb, var(--active-accent) var(--tint-pct), var(--container-bg))
		);
		box-shadow: var(
			--tray-pill-ring,
			0 0 0 1px color-mix(in srgb, var(--active-accent) 35%, var(--container-bg))
		);
		transition:
			transform 280ms cubic-bezier(0.2, 0.8, 0.2, 1),
			width 280ms cubic-bezier(0.2, 0.8, 0.2, 1),
			background-color 200ms ease-out,
			box-shadow 200ms ease-out,
			opacity 160ms ease;
	}

	.tray-indicator:not([data-ready]) {
		transition: opacity 160ms ease;
	}

	@media (prefers-reduced-motion: reduce) {
		.tray-indicator {
			transition: none;
		}
	}
	@media (max-width: 30rem) {
		.calm .segment {
			gap: 5px;
			padding: 0 8px;
			font-size: 12px;
		}
	}
</style>
