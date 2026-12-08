<script>
	import { themeStore } from '../stores/themes.js';

	const currentTheme = $derived($themeStore);
	let pointerScrollY = null;

	function toggleTheme() {
		const scrollY = pointerScrollY;
		pointerScrollY = null;
		themeStore.setTheme(currentTheme === 'light' ? 'dark' : 'light');
		if (scrollY !== null) {
			requestAnimationFrame(() => window.scrollTo({ top: scrollY, behavior: 'instant' }));
		}
	}

	function focusWithoutScroll(event) {
		pointerScrollY = window.scrollY;
		event.preventDefault();
		// Focusing from code after preventDefault reads as keyboard focus to the
		// browser, which then draws the :focus-visible ring after a click.
		// focusVisible: false keeps the ring for keyboard use only.
		event.currentTarget.focus({ preventScroll: true, focusVisible: false });
	}

	$effect(() => {
		const root = document.documentElement;
		// Suppress transitions for the instant of the switch, then restore them a
		// frame later. Without this, transitions on var()-derived colors stick at
		// the old theme's value in Chromium (borders/backgrounds don't repaint).
		root.classList.add('theme-switching');
		root.setAttribute('data-theme', currentTheme);
		const id = requestAnimationFrame(() =>
			requestAnimationFrame(() => root.classList.remove('theme-switching'))
		);
		return () => cancelAnimationFrame(id);
	});

	const isDark = $derived(currentTheme === 'dark');
</script>

<!-- One icon button, as in the calm redesign: a moon in light mode (switch to
     dark), a sun in dark mode. Both icons are rendered and [data-theme] picks the
     visible one, so the right icon shows from the first paint (see below). -->
<button
	onclick={toggleTheme}
	class="theme-toggle"
	aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
	role="switch"
	aria-checked={isDark}
	onpointerdown={focusWithoutScroll}
>
	<svg
		class="toggle-icon moon-icon"
		width="18"
		height="18"
		viewBox="0 0 24 24"
		fill="none"
		stroke="currentColor"
		stroke-width="2"
		stroke-linecap="round"
		stroke-linejoin="round"
		aria-hidden="true"
	>
		<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path>
	</svg>
	<svg
		class="toggle-icon sun-icon"
		width="18"
		height="18"
		viewBox="0 0 24 24"
		fill="none"
		stroke="currentColor"
		stroke-width="2"
		stroke-linecap="round"
		stroke-linejoin="round"
		aria-hidden="true"
	>
		<circle cx="12" cy="12" r="5" />
		<line x1="12" y1="1" x2="12" y2="3" />
		<line x1="12" y1="21" x2="12" y2="23" />
		<line x1="4.22" y1="4.22" x2="5.64" y2="5.64" />
		<line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
		<line x1="1" y1="12" x2="3" y2="12" />
		<line x1="21" y1="12" x2="23" y2="12" />
		<line x1="4.22" y1="19.78" x2="5.64" y2="18.36" />
		<line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
	</svg>
</button>

<style>
	.theme-toggle {
		position: relative;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 44px;
		height: 44px;
		min-height: 44px;
		padding: 0;
		border: none;
		border-radius: 10px;
		background: transparent;
		color: var(--calm-muted);
		cursor: pointer;
		transition:
			background-color 0.15s ease-out,
			color 0.15s ease-out;
	}

	.theme-toggle:hover {
		background: var(--calm-soft);
		color: var(--text-color);
	}

	.theme-toggle:focus {
		outline: none;
	}

	.theme-toggle:focus-visible {
		outline: 2px solid var(--add-item-color);
		outline-offset: 2px;
	}

	/* Icons stack in the same spot and cross-fade with a slight turn. */
	.toggle-icon {
		position: absolute;
		transition:
			opacity 0.2s ease-out,
			transform 0.2s ease-out;
	}

	/*
	 * Which icon shows is driven by the [data-theme] attribute on <html> — which
	 * the inline script in app.html sets before first paint — NOT by the JS theme
	 * store. Binding to the store would render the light state during SSR and the
	 * first client frame (the store can't read localStorage on the server), then
	 * flip to dark after hydration: a split-second icon flash.
	 */
	.sun-icon {
		opacity: 0;
		transform: rotate(-30deg);
	}

	:global([data-theme='dark']) .sun-icon {
		opacity: 1;
		transform: none;
	}

	:global([data-theme='dark']) .moon-icon {
		opacity: 0;
		transform: rotate(30deg);
	}

	@media (prefers-reduced-motion: reduce) {
		.theme-toggle,
		.toggle-icon {
			transition: none;
		}
	}
</style>
