<script>
	// The icon for a History record type (see historyKind in lib/historyRows.js),
	// shared by the rows and the type filter so both carry the same mark.
	let { kind, size = 13 } = $props();
</script>

<svg
	width={size}
	height={size}
	viewBox="0 0 24 24"
	fill="none"
	stroke="currentColor"
	stroke-width="2.2"
	stroke-linecap="round"
	stroke-linejoin="round"
	aria-hidden="true"
>
	{#if kind === 'add'}
		<path d="M12 19V5"></path><path d="m5 12 7-7 7 7"></path>
	{:else if kind === 'remove'}
		<path d="M12 5v14"></path><path d="m19 12-7 7-7-7"></path>
	{:else if kind === 'created'}
		<path
			d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"
		></path><path d="m3.3 7 8.7 5 8.7-5"></path><path d="M12 22V12"></path>
	{:else if kind === 'deleted'}
		<path d="M3 6h18"></path><path d="M8 6V4h8v2"></path><path d="m19 6-1 14H6L5 6"></path>
	{:else if kind === 'transfer'}
		<path d="M4 8h15"></path><path d="m15 4 4 4-4 4"></path><path d="M20 16H5"></path><path
			d="m9 20-4-4 4-4"
		></path>
	{:else if kind === 'vendor'}
		<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"></path><circle cx="9" cy="7" r="4"
		></circle><path d="M22 21v-2a4 4 0 0 0-3-3.87"></path><path d="M16 3.13a4 4 0 0 1 0 7.75"
		></path>
	{:else}
		<path d="M8 3H5a2 2 0 0 0-2 2v3"></path><path d="M16 3h3a2 2 0 0 1 2 2v3"></path><path
			d="M12 21v-9"
		></path><path d="m8 16 4-4 4 4"></path>
	{/if}
</svg>
