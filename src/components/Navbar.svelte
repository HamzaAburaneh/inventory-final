<script>
	import { page } from '$app/stores';
	import { browser } from '$app/environment';
	import ThemeToggle from './ThemeToggle.svelte';
	import { authStore } from '../stores/authStore.js';
	import { themeStore } from '../stores/themes.js';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { fade, fly } from 'svelte/transition';
	import { cubicOut } from 'svelte/easing';
	import { prefersReducedMotion } from 'svelte/motion';
	import { slidingIndicator } from '../lib/slidingIndicator.js';
	import { tick } from 'svelte';

	// `user` is the user to render the navbar for. The layout passes the SSR hint
	// during the brief window before Firebase confirms the session, then the real
	// authStore user — so this is correct from the first paint with no flash.
	let { user } = $props();

	// The signed-in pages, in bar order, named the same in the bar and the menu.
	const LINKS = [
		{ path: '/manageItems', label: 'Items', icon: 'items' },
		{ path: '/manageTransactions', label: 'Ledger', icon: 'ledger' },
		{ path: '/transactionHistory', label: 'History', icon: 'history' },
		{ path: '/transactionAnalysis', label: 'Analytics', icon: 'analytics' },
		{ path: '/inventoryPredictions', label: 'Forecast', icon: 'forecast' },
		{ path: '/orders', label: 'Orders', icon: 'orders' },
		{ path: '/vendorBalances', label: 'Vendors', icon: 'vendors' }
	];

	let isOpen = $state(false);
	let isDropdownOpen = $state(false);
	let dropdownNode = $state();
	let userMenuNode = $state();
	let profileBtnNode = $state();
	let menuToggleRef = $state();
	let mobileMenuRef = $state();
	let isMobile = $state(browser ? window.innerWidth < 768 : false);
	let pointerScrollY = null;

	const currentPath = $derived($page.url.pathname);

	// Menus drop in toward the bar; reduced motion shows them at once.
	const motion = $derived(prefersReducedMotion.current ? 0 : 1);
	const panelDrop = $derived({ y: -6, duration: 180 * motion, easing: cubicOut });
	const scrimFade = $derived({ duration: 180 * motion });

	// The menu's Light/Dark switch. The desktop ThemeToggle stays mounted and
	// applies the choice to the page.
	const currentTheme = $derived($themeStore);
	const THEMES = [
		{ value: 'light', label: 'Light', icon: 'sun' },
		{ value: 'dark', label: 'Dark', icon: 'moon' }
	];

	function pickTheme(theme) {
		const scrollY = pointerScrollY;
		pointerScrollY = null;
		themeStore.setTheme(theme);
		if (scrollY !== null) {
			requestAnimationFrame(() => window.scrollTo({ top: scrollY, behavior: 'instant' }));
		}
	}

	const userInitials = $derived(
		user
			? user.displayName
				? user.displayName
						.split(' ')
						.map((w) => w[0] ?? '')
						.slice(0, 2)
						.join('')
						.toUpperCase()
				: (user.email?.[0] ?? '?').toUpperCase()
			: ''
	);

	function toggleMenu() {
		const scrollY = pointerScrollY;
		pointerScrollY = null;
		isOpen = !isOpen;
		if (scrollY !== null) {
			requestAnimationFrame(() => window.scrollTo({ top: scrollY, behavior: 'instant' }));
		}
	}

	function focusWithoutScroll(event) {
		pointerScrollY = window.scrollY;
		event.preventDefault();
		event.currentTarget.focus({ preventScroll: true });
	}

	function closeMenu() {
		isOpen = false;
	}

	function openDropdown() {
		isDropdownOpen = true;
	}

	function closeDropdown() {
		isDropdownOpen = false;
	}

	// From the avatar, ArrowDown opens the menu on its first item (a click or Enter
	// goes straight to Profile). Escape anywhere in it closes it and returns focus.
	async function handleMenuKeydown(event) {
		if (event.key === 'Escape' && isDropdownOpen) {
			closeDropdown();
			profileBtnNode?.focus();
		} else if (event.key === 'ArrowDown' && event.target === profileBtnNode) {
			event.preventDefault();
			openDropdown();
			await tick();
			dropdownNode?.querySelector('[role="menuitem"]')?.focus();
		}
	}

	async function handleLogout() {
		await authStore.logout();
		closeDropdown();
		closeMenu();
		goto(resolve('/login'));
	}

	async function handleProfileClick(event) {
		event.preventDefault();
		closeDropdown();
		await goto(resolve('/profile'));
	}

	function handleClickOutside(node) {
		const handleClick = (event) => {
			if (node && !node.contains(event.target) && !event.defaultPrevented) {
				closeDropdown();
			}
		};
		document.addEventListener('click', handleClick, true);
		return {
			destroy() {
				document.removeEventListener('click', handleClick, true);
			}
		};
	}

	let timeoutId;

	function handleMouseEnter() {
		clearTimeout(timeoutId);
		openDropdown();
	}

	function handleMouseLeave() {
		timeoutId = setTimeout(() => {
			closeDropdown();
		}, 150);
	}

	$effect(() => {
		return () => {
			closeDropdown();
			clearTimeout(timeoutId);
		};
	});

	$effect(() => {
		if (!browser) return;
		function handleResize() {
			const wasMobile = isMobile;
			isMobile = window.innerWidth < 768;
			if (wasMobile && !isMobile && isOpen) closeMenu();
			if (wasMobile !== isMobile) closeDropdown();
		}
		window.addEventListener('resize', handleResize);
		return () => window.removeEventListener('resize', handleResize);
	});

	$effect(() => {
		if (!isOpen) return;
		const handleClickOutside = (event) => {
			if (
				mobileMenuRef &&
				!mobileMenuRef.contains(event.target) &&
				menuToggleRef &&
				!menuToggleRef.contains(event.target)
			) {
				closeMenu();
			}
		};
		document.addEventListener('click', handleClickOutside, true);
		return () => document.removeEventListener('click', handleClickOutside, true);
	});
</script>

{#snippet navIcon(name, size)}
	<svg
		xmlns="http://www.w3.org/2000/svg"
		width={size}
		height={size}
		viewBox="0 0 24 24"
		fill="none"
		stroke="currentColor"
		stroke-width="2"
		stroke-linecap="round"
		stroke-linejoin="round"
		aria-hidden="true"
	>
		{#if name === 'items'}
			<path
				d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"
			></path>
		{:else if name === 'ledger'}
			<polyline points="17 1 21 5 17 9"></polyline><path d="M3 11V9a4 4 0 0 1 4-4h14"
			></path><polyline points="7 23 3 19 7 15"></polyline><path d="M21 13v2a4 4 0 0 1-4 4H3"
			></path>
		{:else if name === 'history'}
			<circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline>
		{:else if name === 'analytics'}
			<line x1="18" y1="20" x2="18" y2="10"></line><line x1="12" y1="20" x2="12" y2="4"></line><line
				x1="6"
				y1="20"
				x2="6"
				y2="14"
			></line>
		{:else if name === 'forecast'}
			<polyline points="23 6 13.5 15.5 8.5 10.5 1 18"></polyline><polyline points="17 6 23 6 23 12"
			></polyline>
		{:else if name === 'orders'}
			<circle cx="9" cy="21" r="1"></circle><circle cx="20" cy="21" r="1"></circle><path
				d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"
			></path>
		{:else if name === 'vendors'}
			<path d="M3 9 4.5 4h15L21 9"></path><path d="M3 9h18"></path><path d="M5 9v11h14V9"
			></path><path d="M10 20v-5h4v5"></path>
		{:else if name === 'profile'}
			<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path><circle cx="12" cy="7" r="4"
			></circle>
		{:else if name === 'sun'}
			<circle cx="12" cy="12" r="4.5"></circle><path
				d="M12 1.5v2M12 20.5v2M4.6 4.6 6 6M18 18l1.4 1.4M1.5 12h2M20.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4"
			></path>
		{:else if name === 'moon'}
			<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path>
		{:else if name === 'signout'}
			<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path><polyline points="16 17 21 12 16 7"
			></polyline><line x1="21" y1="12" x2="9" y2="12"></line>
		{/if}
	</svg>
{/snippet}

<nav class="navbar" aria-label="Main navigation">
	<div class="nav-inner">
		<!-- ── Logo ── -->
		<a href={resolve('/')} class="brand">
			<svg class="brand-mark" viewBox="0 0 24 24" fill="none" aria-hidden="true">
				<path d="M12 2.9 21.2 7.5 12 12.1 2.8 7.5 12 2.9Z" fill="currentColor" />
				<path
					d="m3.4 12 8.6 4.3 8.6-4.3"
					stroke="currentColor"
					stroke-width="2.1"
					stroke-linecap="round"
					stroke-linejoin="round"
					opacity="0.7"
				/>
				<path
					d="m3.4 16.4 8.6 4.3 8.6-4.3"
					stroke="currentColor"
					stroke-width="2.1"
					stroke-linecap="round"
					stroke-linejoin="round"
					opacity="0.42"
				/>
			</svg>
			<span class="brand-text">StockSense</span>
		</a>

		<!-- ── Desktop links: the accent pill glides to the current page ── -->
		<div class="nav-links-wrap" {@attach slidingIndicator('.nav-link.active', currentPath)}>
			<span class="nav-indicator" data-sliding-indicator aria-hidden="true"></span>
			<ul class="nav-links" role="list" aria-label="Site navigation">
				{#if user}
					{#each LINKS as link (link.path)}
						<li>
							<a
								href={resolve(link.path)}
								class={['nav-link', currentPath === link.path && 'active']}
								aria-current={currentPath === link.path ? 'page' : undefined}
							>
								{link.label}
							</a>
						</li>
					{/each}
				{:else}
					<li>
						<a
							href={resolve('/login')}
							class={['nav-link', currentPath === '/login' && 'active']}
							aria-current={currentPath === '/login' ? 'page' : undefined}
						>
							Login
						</a>
					</li>
				{/if}
			</ul>
		</div>

		<!-- Flex spacer -->
		<div class="flex-1" aria-hidden="true"></div>

		<!-- ── Theme toggle — standalone utility, far from the avatar ── -->
		<div class="desktop-theme-toggle">
			<ThemeToggle />
		</div>

		<!-- ── Desktop right controls — account avatar only ── -->
		<div class="nav-controls">
			{#if user}
				<div
					class="profile-wrap"
					role="presentation"
					use:handleClickOutside
					bind:this={userMenuNode}
					onmouseenter={handleMouseEnter}
					onmouseleave={handleMouseLeave}
					onkeydown={handleMenuKeydown}
				>
					<!-- A click goes straight to Profile; hovering (or ArrowDown) opens the menu. -->
					<a
						href={resolve('/profile')}
						class="profile-btn"
						bind:this={profileBtnNode}
						onclick={closeDropdown}
						aria-current={currentPath === '/profile' ? 'page' : undefined}
						aria-label="Profile"
					>
						<span class="avatar" aria-hidden="true">{userInitials}</span>
					</a>

					{#if isDropdownOpen}
						<div
							class="dropdown"
							role="presentation"
							transition:fly={panelDrop}
							bind:this={dropdownNode}
							onmouseenter={handleMouseEnter}
							onmouseleave={handleMouseLeave}
						>
							<!-- Your own card is the Profile link; Sign out sits quietly below. -->
							<ul class="drop-list" role="menu" aria-label="User menu">
								<li role="none">
									<a
										href={resolve('/profile')}
										class="drop-item drop-me"
										role="menuitem"
										onclick={handleProfileClick}
									>
										<span class="drop-avatar" aria-hidden="true">{userInitials}</span>
										<span class="drop-id">
											<span class="drop-name">{user.displayName || 'Account'}</span>
											<span class="drop-email">{user.email ?? ''}</span>
										</span>
										<svg
											class="drop-chevron"
											viewBox="0 0 24 24"
											fill="none"
											stroke="currentColor"
											stroke-width="2"
											stroke-linecap="round"
											stroke-linejoin="round"
											aria-hidden="true"
										>
											<polyline points="9 6 15 12 9 18"></polyline>
										</svg>
									</a>
								</li>
								<li role="none" class="drop-divider" aria-hidden="true"></li>
								<li role="none">
									<button class="drop-item drop-signout" role="menuitem" onclick={handleLogout}>
										{@render navIcon('signout', 13)}
										Sign out
									</button>
								</li>
							</ul>
						</div>
					{/if}
				</div>
			{/if}
		</div>

		<!-- ── Mobile: avatar (to the profile) and the menu button ── -->
		{#if user}
			<a
				href={resolve('/profile')}
				class="mob-bar-avatar"
				aria-label="Profile"
				onclick={handleProfileClick}
			>
				<span class="avatar" aria-hidden="true">{userInitials}</span>
			</a>
		{/if}

		<button
			class="burger"
			type="button"
			onclick={toggleMenu}
			bind:this={menuToggleRef}
			aria-expanded={isOpen}
			aria-controls="mobile-nav"
			aria-label={isOpen ? 'Close menu' : 'Open menu'}
			onpointerdown={focusWithoutScroll}
		>
			<span class="burger-bars" class:open={isOpen} aria-hidden="true">
				<span></span>
				<span></span>
				<span></span>
			</span>
		</button>
	</div>

	<!-- ── Mobile panel: floats over the page and drops in toward the bar ── -->
	{#if isOpen}
		<!-- Dims the page under the open menu; a tap on it closes the menu (click outside). -->
		<div class="mob-scrim" aria-hidden="true" transition:fade={scrimFade}></div>
		<div class="mobile-panel" id="mobile-nav" transition:fly={panelDrop} bind:this={mobileMenuRef}>
			{#if user}
				<div class="mob-user-row">
					<span class="mob-avatar" aria-hidden="true">{userInitials}</span>
					<div class="mob-id">
						<p class="mob-name">{user.displayName || ''}</p>
						<p class="mob-email">{user.email ?? ''}</p>
					</div>
				</div>

				<div class="mob-tiles" {@attach slidingIndicator('.mob-tile.active', currentPath)}>
					<span class="mob-tile-indicator" data-sliding-indicator aria-hidden="true"></span>
					{#each LINKS as link (link.path)}
						<a
							href={resolve(link.path)}
							class={['mob-tile', currentPath === link.path && 'active']}
							aria-current={currentPath === link.path ? 'page' : undefined}
							onclick={closeMenu}
						>
							{@render navIcon(link.icon, 18)}
							<span>{link.label}</span>
						</a>
					{/each}
				</div>

				<div class="mob-account">
					<a
						href={resolve('/profile')}
						class="mob-action"
						onclick={(e) => {
							closeMenu();
							handleProfileClick(e);
						}}
					>
						{@render navIcon('profile', 16)}
						Profile
					</a>
					<button type="button" class="mob-action mob-signout" onclick={handleLogout}>
						{@render navIcon('signout', 16)}
						Sign out
					</button>
				</div>
			{:else}
				<a
					href={resolve('/login')}
					class={['mob-login', currentPath === '/login' && 'active']}
					aria-current={currentPath === '/login' ? 'page' : undefined}
					onclick={closeMenu}>Login</a
				>
			{/if}

			<!-- Sits above Profile / Sign out: .mob-account is ordered after it. -->
			<div class="mob-footer">
				<span class="mob-footer-label" id="mob-appearance-label">Appearance</span>
				<div class="mob-theme" role="radiogroup" aria-labelledby="mob-appearance-label">
					{#each THEMES as theme (theme.value)}
						<button
							type="button"
							role="radio"
							class="mob-theme-option"
							aria-checked={currentTheme === theme.value}
							onpointerdown={focusWithoutScroll}
							onclick={() => pickTheme(theme.value)}
						>
							{@render navIcon(theme.icon, 15)}
							{theme.label}
						</button>
					{/each}
				</div>
			</div>
		</div>
	{/if}
</nav>

<style>
	/* ── Surface tokens ────────────────────────── */
	.navbar {
		--nb-surface: var(--nav-color);
		--nb-glass: var(--nav-glass);
		--nb-border: var(--nav-border-color);
		--nb-text: var(--nav-text-color);
		--nb-muted: var(--nav-text-muted);
		--nb-hover-bg: var(--nav-hover-bg);
		--nb-accent: var(--tech-accent);
		--nb-accent-rgb: var(--tech-accent-rgb);
		--nb-raised: var(--nav-raised);
		--nb-avatar-fg: var(--nav-avatar-text);
		--nb-danger: var(--nav-danger-text);
		--nb-danger-bg: var(--nav-danger-surface);
		--nb-dropdown-shadow: var(--nav-dropdown-shadow);
		/* The current page: the accent tinted onto the card, with shaded accent text. */
		--nb-current-bg: color-mix(in srgb, var(--nb-accent) var(--tint-pct), var(--container-bg));
		--nb-current-text: color-mix(in srgb, var(--nb-accent) var(--shade-pct), var(--shade-base));
	}

	/* ── Shell: a flat, translucent bar along the top ── */
	.navbar {
		position: sticky;
		top: 0;
		z-index: 1000;
		background: var(--nb-glass);
		backdrop-filter: blur(16px);
		-webkit-backdrop-filter: blur(16px);
		border-bottom: 1px solid var(--nb-border);
		overflow: visible;
		/* No shadow — intentional */
	}

	/* Translucency is a stylistic choice, not one worth spending contrast on:
	   under a high-contrast preference the bar is solid with an edge. */
	@media (prefers-contrast: more), (prefers-contrast: high) {
		.navbar {
			background: var(--nb-surface);
			border-bottom-color: var(--nb-border);
			backdrop-filter: none;
			-webkit-backdrop-filter: none;
		}
	}

	/* ── Inner container ───────────────────────── */
	.nav-inner {
		max-width: 1280px;
		margin: 0 auto;
		padding: 0 2rem;
		height: 60px;
		display: flex;
		align-items: center;
		gap: 0;
	}

	/* ── Logo ── */
	.brand {
		color: var(--tech-title);
		font-size: 1.0625rem;
		/* Was 300 — too light to hold up against the dark hero backdrop. */
		font-weight: 600;
		letter-spacing: -0.02em;
		line-height: 1;
		text-decoration: none;
		transition: opacity 0.4s ease;
		display: flex;
		align-items: center;
		gap: 0.55rem;
		min-height: 48px;
		flex-shrink: 0;
		margin-right: 1.75rem;
	}

	.brand-mark {
		width: 1.375rem;
		height: 1.375rem;
		flex-shrink: 0;
		color: var(--nb-accent);
	}

	.brand:hover {
		opacity: 0.75;
	}

	.brand:focus-visible {
		outline: 2px solid var(--nb-accent);
		outline-offset: 4px;
		border-radius: 4px;
	}

	.brand-text {
		position: relative;
	}

	/* ── Nav links ─────────────────────────────── */
	.nav-links-wrap {
		position: relative;
		display: none;
		align-items: center;
	}

	.nav-links {
		display: flex;
		align-items: center;
		gap: 4px;
		list-style: none;
		margin: 0;
		padding: 0;
	}

	.nav-link {
		position: relative;
		z-index: 1;
		display: inline-flex;
		align-items: center;
		height: 36px;
		padding: 0 12px;
		border-radius: 8px;
		font-size: 0.875rem;
		font-weight: 500;
		color: var(--nb-muted);
		text-decoration: none;
		white-space: nowrap;
		transition:
			color 0.18s ease,
			background-color 0.18s ease;
	}

	.nav-link:hover:not(.active) {
		color: var(--nb-text);
		background: var(--nb-hover-bg);
	}

	/* The current page is a soft accent pill. The sliding indicator draws it once
	   it has landed ([data-gliding]); until then the link fills itself, so it is
	   never invisible. */
	.nav-link.active {
		color: var(--nb-current-text);
		background: var(--nb-current-bg);
	}

	/* `data-gliding` is set at runtime by slidingIndicator, hence :global. */
	.nav-links-wrap:global([data-gliding]) .nav-link.active {
		background: transparent;
	}

	.nav-link:focus-visible {
		outline: 2px solid var(--nb-accent);
		outline-offset: 2px;
	}

	.nav-indicator,
	.mob-tile-indicator {
		position: absolute;
		top: 0;
		left: 0;
		z-index: 0;
		opacity: 0;
		pointer-events: none;
		transition:
			transform 340ms cubic-bezier(0.2, 0.8, 0.2, 1),
			width 340ms cubic-bezier(0.2, 0.8, 0.2, 1),
			height 340ms cubic-bezier(0.2, 0.8, 0.2, 1),
			opacity 160ms ease;
	}

	/* Appearing (first placement, coming back from a page with no link, or after
	   being hidden) fades in where it lands; it only slides once data-ready is set. */
	.nav-indicator:not([data-ready]),
	.mob-tile-indicator:not([data-ready]) {
		transition: opacity 160ms ease;
	}

	.nav-indicator {
		background: var(--nb-current-bg);
		border-radius: 8px;
	}

	/* ── Spacer ────────────────────────────────── */
	.flex-1 {
		flex: 1;
	}

	/* ── Theme toggle — standalone utility, set apart from the avatar ── */
	.desktop-theme-toggle {
		display: none;
		align-items: center;
	}

	/* ── Right controls ────────────────────────── */
	.nav-controls {
		display: none;
		align-items: center;
		gap: 6px;
		margin-left: 0.5rem;
	}

	/* ── Profile button — bare avatar, Monday.com style ─── */
	.profile-wrap {
		position: relative;
	}

	/* While the menu is open, an invisible bridge spans the gap down to it, so
	   moving the pointer from the avatar to the menu doesn't leave the hover area. */
	.profile-wrap:has(.dropdown)::after {
		content: '';
		position: absolute;
		top: 100%;
		right: 0;
		width: 220px;
		height: 22px;
	}

	.profile-btn {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 32px;
		height: 32px;
		padding: 0;
		border-radius: 50%;
		border: none;
		background: transparent;
		cursor: pointer;
		outline: none;
		-webkit-tap-highlight-color: transparent;
	}

	/* Calm: grey at rest; hover (and the open menu) take the current-page tint. */
	.profile-btn:hover .avatar,
	.profile-btn[aria-current='page'] .avatar,
	.profile-wrap:has(.dropdown) .avatar,
	.mob-bar-avatar:hover .avatar {
		background: var(--nb-current-bg);
		color: var(--nb-current-text);
	}

	/* No ring on click — keyboard focus only, and it's a soft accent halo */
	.profile-btn:focus {
		outline: none;
	}

	.profile-btn:focus-visible {
		outline: none;
		box-shadow:
			0 0 0 2px var(--nb-surface),
			0 0 0 4px rgba(var(--nb-accent-rgb), 0.55);
	}

	/* Avatar — quiet grey circle, no outer ring */
	.avatar {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 32px;
		height: 32px;
		border-radius: 50%;
		background: var(--nav-avatar-bg);
		color: var(--nb-text);
		transition:
			background-color 0.15s ease-out,
			color 0.15s ease-out;
		font-size: 12px;
		font-weight: 600;
		line-height: 1;
		user-select: none;
	}

	/* ── Dropdown ──────────────────────────────── */
	/* Drops just below the bar's bottom edge (the avatar sits 14px above it),
	   rather than clipping the bar's border. */
	.dropdown {
		position: absolute;
		top: calc(100% + 22px);
		right: 0;
		min-width: 220px;
		border-radius: 14px;
		padding: 6px;
		margin: 0;
		overflow: hidden;
		z-index: 100;
		background: var(--nav-menu-bg);
		border: 1px solid var(--nav-menu-border);
		box-shadow: var(--nb-dropdown-shadow);
	}

	/* Your card: avatar, name and email in one row that opens Profile. */
	.drop-item.drop-me {
		gap: 10px;
		padding: 8px;
	}

	.drop-avatar {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 34px;
		height: 34px;
		border-radius: 50%;
		background: var(--nav-avatar-bg);
		color: var(--nb-text);
		font-size: 12px;
		font-weight: 600;
		flex-shrink: 0;
		user-select: none;
	}

	.drop-id {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-width: 0;
	}

	.drop-name {
		font-size: 0.8125rem;
		font-weight: 600;
		color: var(--nb-text);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.drop-email {
		font-size: 0.75rem;
		font-weight: 400;
		color: var(--nb-muted);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.drop-chevron {
		width: 15px;
		height: 15px;
		flex-shrink: 0;
		color: var(--nb-muted);
	}

	.drop-divider {
		height: 1px;
		margin: 6px 4px;
		background: var(--nav-menu-border);
	}

	.drop-list {
		list-style: none;
		margin: 0;
		padding: 0;
	}

	.drop-item {
		display: flex;
		align-items: center;
		gap: 8px;
		width: 100%;
		padding: 8px 10px;
		font-size: 0.8125rem;
		font-weight: 500;
		color: var(--nb-text);
		text-decoration: none;
		background: none;
		border: none;
		border-radius: 8px;
		cursor: pointer;
		text-align: left;
		transition:
			background-color 0.12s ease,
			color 0.12s ease;
	}

	.drop-item:hover {
		background: var(--nb-hover-bg);
		color: var(--nb-text);
	}

	.drop-item:focus-visible {
		outline: 2px solid var(--nb-accent);
		outline-offset: -2px;
	}

	/* Quiet until reached for: muted at rest, red on hover. */
	.drop-signout {
		color: var(--nb-muted);
	}

	.drop-signout:hover {
		background: var(--nb-danger-bg);
		color: var(--nb-danger);
	}

	/* ── Mobile bar: avatar and menu button ────── */
	.mob-bar-avatar {
		display: flex;
		margin-right: 10px;
		border-radius: 50%;
		text-decoration: none;
		-webkit-tap-highlight-color: transparent;
	}

	.mob-bar-avatar:focus-visible {
		outline: 2px solid var(--nb-accent);
		outline-offset: 2px;
	}

	.burger {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 44px;
		height: 44px;
		/* Override global button touch-target rules (min-height 44px + big
		   padding) that otherwise crush the icon's content box to 0 width. */
		padding: 0;
		min-height: 0;
		min-width: 0;
		border-radius: 12px;
		border: 1px solid var(--nb-border);
		background: transparent;
		cursor: pointer;
		flex-shrink: 0;
		transition:
			background-color 0.18s ease,
			border-color 0.18s ease;
	}

	/* Global button:focus draws a ring on every tap; keep the ring for
	   keyboard focus only. */
	.burger:focus {
		outline: none;
	}

	/* Hover-capable devices only — on touch, :hover sticks after a tap and
	   leaves the button with a stuck accent border. */
	@media (hover: hover) {
		.burger:hover {
			background: var(--nb-hover-bg);
			border-color: color-mix(in srgb, var(--nb-accent) 35%, var(--nb-border));
		}
	}

	.burger:focus-visible {
		outline: 2px solid var(--nb-accent);
		outline-offset: 2px;
	}

	.burger-bars {
		display: flex;
		flex-direction: column;
		justify-content: space-between;
		width: 15px;
		height: 11px;
		position: relative;
	}

	/* 2px bars at ~75% text color so they stay crisp and visible on
	   high-DPR phone screens (1.5px muted bars read as a single faint dash). */
	.burger-bars span {
		display: block;
		height: 2px;
		width: 100%;
		background: color-mix(in srgb, var(--nb-text) 75%, transparent);
		border-radius: 2px;
		transition:
			transform 0.22s ease,
			opacity 0.22s ease;
		transform-origin: center;
	}

	/* Open state: outer bars translate to the middle FIRST, then rotate into a
	   symmetric X (translate-before-rotate keeps the math exact). */
	.burger-bars.open span:nth-child(1) {
		transform: translateY(4.5px) rotate(45deg);
	}

	.burger-bars.open span:nth-child(2) {
		opacity: 0;
		transform: scaleX(0);
	}

	.burger-bars.open span:nth-child(3) {
		transform: translateY(-4.5px) rotate(-45deg);
	}

	/* ── Mobile panel: a card that drops from the bar over a dim scrim ── */
	.mob-scrim {
		position: absolute;
		top: 100%;
		left: 0;
		right: 0;
		height: 100dvh;
		z-index: 99;
		background: var(--nav-scrim);
	}

	.mobile-panel {
		position: absolute;
		top: 100%;
		left: 0;
		right: 0;
		z-index: 100;
		display: flex;
		flex-direction: column;
		gap: 14px;
		padding: 16px 16px 14px;
		background: var(--container-bg);
		border-bottom: 1px solid var(--calm-border);
		border-radius: 0 0 18px 18px;
		box-shadow: var(--nav-panel-shadow);
		max-height: calc(100dvh - 60px);
		overflow-y: auto;
		overscroll-behavior: contain;
	}

	.mob-user-row {
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 0 2px;
	}

	.mob-avatar {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 38px;
		height: 38px;
		border-radius: 50%;
		background: var(--nb-accent);
		color: var(--nb-avatar-fg);
		font-size: 0.8125rem;
		font-weight: 600;
		flex-shrink: 0;
	}

	.mob-id {
		min-width: 0;
	}

	.mob-name {
		font-size: 0.9375rem;
		font-weight: 600;
		line-height: 1.3;
		color: var(--nb-text);
		margin: 0;
	}

	.mob-email {
		font-size: 0.8125rem;
		color: var(--calm-muted);
		margin: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	/* Soft page tiles; the accent tint glides to the current page. */
	.mob-tiles {
		position: relative;
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 6px;
	}

	.mob-tile {
		position: relative;
		z-index: 1;
		display: flex;
		align-items: center;
		gap: 10px;
		height: 52px;
		padding: 0 14px;
		border-radius: 12px;
		background: var(--calm-soft);
		font-size: 0.90625rem;
		font-weight: 500;
		color: var(--nb-text);
		text-decoration: none;
		-webkit-tap-highlight-color: transparent;
		transition:
			background-color 0.15s ease,
			color 0.15s ease;
	}

	.mob-tile span {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.mob-tile :global(svg) {
		flex-shrink: 0;
		color: var(--calm-muted);
		transition: color 0.15s ease;
	}

	@media (hover: hover) {
		.mob-tile:hover:not(.active) {
			background: color-mix(in srgb, var(--calm-muted) 10%, var(--calm-soft));
		}
	}

	.mob-tile.active {
		background: var(--nb-current-bg);
		color: var(--nb-current-text);
		font-weight: 600;
	}

	.mob-tile.active :global(svg) {
		color: var(--nb-current-text);
	}

	/* While the tint glides, the tiles it leaves and lands on stay plain. */
	.mob-tiles:global([data-gliding]) .mob-tile.active {
		background: var(--calm-soft);
	}

	.mob-tile:focus-visible {
		outline: 2px solid var(--nb-accent);
		outline-offset: 2px;
	}

	.mob-tile-indicator {
		background: var(--nb-current-bg);
		border-radius: 12px;
	}

	/* Profile (soft) and Sign out (red text), side by side at the bottom */
	.mob-account {
		order: 1;
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 6px;
	}

	.mob-action {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 8px;
		height: 44px;
		min-height: 0;
		padding: 0 12px;
		margin: 0;
		font: inherit;
		font-size: 0.875rem;
		font-weight: 500;
		color: var(--nb-text);
		text-decoration: none;
		background: var(--calm-soft);
		border: none;
		border-radius: 10px;
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
		transition:
			background-color 0.15s ease,
			color 0.15s ease;
	}

	.mob-action :global(svg) {
		color: var(--calm-muted);
	}

	.mob-signout {
		background: transparent;
		color: var(--low-text);
	}

	.mob-signout :global(svg) {
		color: currentColor;
	}

	@media (hover: hover) {
		.mob-action:hover {
			background: color-mix(in srgb, var(--calm-muted) 10%, var(--calm-soft));
		}

		.mob-signout:hover {
			background: var(--nb-danger-bg);
			color: var(--nb-danger);
		}
	}

	.mob-action:focus {
		outline: none;
	}

	.mob-action:focus-visible {
		outline: 2px solid var(--nb-accent);
		outline-offset: 2px;
	}

	.mob-login {
		display: flex;
		align-items: center;
		height: 52px;
		padding: 0 14px;
		border-radius: 12px;
		background: var(--calm-soft);
		font-size: 0.90625rem;
		font-weight: 500;
		color: var(--nb-text);
		text-decoration: none;
	}

	.mob-login.active {
		background: var(--nb-current-bg);
		color: var(--nb-current-text);
		font-weight: 600;
	}

	.mob-login:focus-visible {
		outline: 2px solid var(--nb-accent);
		outline-offset: 2px;
	}

	.mob-footer {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding: 12px 2px 0;
		border-top: 1px solid var(--calm-border);
	}

	.mob-footer-label {
		font-size: 0.84375rem;
		color: var(--calm-muted);
	}

	/* Light / Dark: a soft tray with the current option raised */
	.mob-theme {
		display: inline-flex;
		gap: 2px;
		padding: 3px;
		border-radius: 10px;
		background: var(--calm-soft);
	}

	.mob-theme-option {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		height: 38px;
		min-height: 0;
		padding: 0 14px;
		margin: 0;
		border: 0;
		border-radius: 8px;
		background: transparent;
		font: inherit;
		font-size: 0.84375rem;
		font-weight: 500;
		color: var(--calm-muted);
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
		transition:
			background-color 0.15s ease,
			color 0.15s ease,
			box-shadow 0.15s ease;
	}

	.mob-theme-option[aria-checked='true'] {
		background: var(--container-bg);
		color: var(--nb-text);
		box-shadow:
			var(--nav-option-shadow),
			0 0 0 1px var(--calm-border);
	}

	.mob-theme-option:focus {
		outline: none;
	}

	.mob-theme-option:focus-visible {
		outline: 2px solid var(--nb-accent);
		outline-offset: 2px;
	}

	/* ── Responsive ────────────────────────────── */
	@media (min-width: 768px) {
		.nav-links-wrap {
			display: flex;
		}
		.nav-controls {
			display: flex;
		}
		.desktop-theme-toggle {
			display: flex;
		}
		.mob-bar-avatar,
		.burger {
			display: none;
		}
		.mobile-panel,
		.mob-scrim {
			display: none !important;
		}
	}

	/* Seven links need the full desktop width; on small tablets tighten them
	   rather than hiding any. */
	@media (min-width: 768px) and (max-width: 1099px) {
		.brand {
			margin-right: 0.75rem;
		}
		.nav-link {
			height: 34px;
			padding: 0 9px;
			font-size: 0.8125rem;
		}
	}

	@media (max-width: 767px) {
		.nav-inner {
			padding: 0 1rem;
		}
	}

	@media (orientation: landscape) and (max-height: 500px) {
		.nav-inner {
			height: 46px;
		}
		.nav-link {
			height: 32px;
		}
		.mobile-panel {
			max-height: calc(100dvh - 46px);
			overflow-y: auto;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.nav-indicator,
		.mob-tile-indicator {
			transition: none;
		}
	}
</style>
