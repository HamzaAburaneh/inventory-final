<script>
	import { authStore } from '../../stores/authStore.js';
	import { fetchPhoneNumber } from '../../lib/userProfiles.js';
	import { goto } from '$app/navigation';
	import { fly, fade } from 'svelte/transition';
	import { cubicOut } from 'svelte/easing';
	import { MediaQuery } from 'svelte/reactivity';
	import { notificationStore } from '../../stores/notificationStore.js';
	import { sendVerificationEmail } from '../../lib/auth.js';
	import { slidingIndicator } from '../../lib/slidingIndicator.js';
	import GroupManager from '../../components/GroupManager.svelte';
	import BoothManager from '../../components/BoothManager.svelte';

	const user = $derived($authStore);

	let name = $state('');
	let email = $state('');
	let phone = $state('');
	let isUpdating = $state(false);
	let initialName = $state('');
	let initialPhone = $state('');
	let verifySending = $state(false);
	let verifyChecking = $state(false);

	// Settings sections shown in the sidebar tablist.
	const SECTIONS = [
		{ id: 'account', label: 'Account' },
		{ id: 'group', label: 'Group' },
		{ id: 'booths', label: 'Booths' }
	];
	let activeSection = $state('account');
	// Panels only rise once a tab has been switched; on first load the page's own
	// entrance already covers it, and both together looked like a double move.
	let switched = $state(false);

	/** @param {string} id */
	function selectSection(id) {
		if (id === activeSection) return;
		activeSection = id;
		switched = true;
	}
	/** @type {HTMLButtonElement[]} */
	const tabEls = [];

	// The tablist lies flat as a tray on phones.
	const narrow = new MediaQuery('max-width: 48rem');
	const reducedMotion = new MediaQuery('prefers-reduced-motion: reduce');
	// The save strip rises into place at the container's bottom edge; the
	// container's height is fixed, so nothing else moves.
	const saveRise = $derived({ y: 10, duration: reducedMotion.current ? 0 : 200, easing: cubicOut });

	// Derived: true when the form differs from the persisted baseline.
	const dirty = $derived(name !== initialName || phone !== initialPhone);

	// Format Firebase metadata timestamp ("2024-05-12T14:33:18Z") into a friendly
	// localized date. Returns null if no timestamp is available.
	function formatDate(value) {
		if (!value) return null;
		const d = value instanceof Date ? value : new Date(value);
		if (isNaN(d.getTime())) return null;
		return d.toLocaleDateString(undefined, {
			year: 'numeric',
			month: 'short',
			day: 'numeric'
		});
	}

	const joinedDate = $derived(formatDate(user?.metadata?.creationTime));
	const lastSignIn = $derived(formatDate(user?.metadata?.lastSignInTime));

	async function loadUserData(authUser) {
		if (authUser) {
			initialName = authUser.displayName || '';
			initialPhone = await fetchPhoneNumber(authUser.uid);
			name = initialName;
			email = authUser.email || '';
			phone = initialPhone;
		} else {
			initialName = '';
			initialPhone = '';
			name = '';
			email = '';
			phone = '';
		}
	}

	// Reload form data whenever the authenticated user changes.
	$effect(() => {
		loadUserData(user);
	});

	/**
	 * Roving-tabindex keyboard support: arrows move and activate, Home/End jump.
	 * @param {KeyboardEvent} event
	 */
	function handleTabKeydown(event) {
		const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
		const current = SECTIONS.findIndex((s) => s.id === activeSection);
		let next;
		if (step) next = (current + step + SECTIONS.length) % SECTIONS.length;
		else if (event.key === 'Home') next = 0;
		else if (event.key === 'End') next = SECTIONS.length - 1;
		else return;
		event.preventDefault();
		selectSection(SECTIONS[next].id);
		tabEls[next]?.focus();
	}

	async function handleSubmit() {
		isUpdating = true;
		try {
			await authStore.updateProfile(name, phone);
			// Re-sync baselines so the form goes back to a clean (non-dirty) state.
			initialName = name;
			initialPhone = phone;
			notificationStore.success('Profile updated successfully');
		} catch (error) {
			console.error('Profile update error:', error);
			notificationStore.error('Failed to update profile. Please try again.');
		} finally {
			isUpdating = false;
		}
	}

	function handleReset() {
		name = initialName;
		phone = initialPhone;
	}

	async function resendVerification() {
		if (verifySending) return;
		verifySending = true;
		try {
			await sendVerificationEmail();
			notificationStore.success('Verification email sent — check your inbox (and spam)');
		} catch (error) {
			console.error('Resend verification failed:', error);
			notificationStore.error('Could not send the email — try again shortly');
		} finally {
			verifySending = false;
		}
	}

	async function recheckVerification() {
		if (verifyChecking) return;
		verifyChecking = true;
		try {
			await authStore.refresh();
			if (user?.emailVerified) {
				notificationStore.success('Email verified — thanks!');
			} else {
				notificationStore.warning('Not verified yet — click the link in the email, then recheck');
			}
		} finally {
			verifyChecking = false;
		}
	}

	async function handleSignOut() {
		try {
			await authStore.logout();
			await goto('/login');
		} catch (error) {
			console.error('Sign out error:', error);
			notificationStore.error('Failed to sign out. Please try again.');
		}
	}
</script>

{#if user}
	<div
		class="profile-page"
		in:fly={{ y: 8, duration: reducedMotion.current ? 0 : 280, easing: cubicOut }}
	>
		<!-- Header like Manage Items: the title, then the account facts in one muted line. -->
		<header class="page-head">
			<h1>Profile</h1>
			<p class="meta-line">
				<span class={['status-pill', user.emailVerified ? 'verified' : 'unverified']}>
					{user.emailVerified ? 'Verified' : 'Unverified'}
				</span>
				{#if !user.emailVerified}
					<button
						type="button"
						class="verify-link"
						onclick={resendVerification}
						disabled={verifySending}
					>
						{verifySending ? 'Sending…' : 'Resend email'}
					</button>
					<span class="meta-sep" aria-hidden="true">·</span>
					<button
						type="button"
						class="verify-link"
						onclick={recheckVerification}
						disabled={verifyChecking}
					>
						{verifyChecking ? 'Checking…' : "I've verified"}
					</button>
				{/if}
				<span class="meta-sep" aria-hidden="true">·</span>
				<span>Member since {joinedDate ?? '—'}</span>
				<span class="meta-sep" aria-hidden="true">·</span>
				<span>Last sign-in {lastSignIn ?? '—'}</span>
			</p>
		</header>

		<!-- Two matched cards: the section list (Sign out at its foot) and the section. -->
		<div class="shell">
			<div class="sidebar">
				<div
					class="tablist"
					role="tablist"
					aria-label="Profile sections"
					aria-orientation={narrow.current ? 'horizontal' : 'vertical'}
					{@attach slidingIndicator('[role="tab"][aria-selected="true"]', activeSection)}
				>
					<span class="tab-indicator" data-sliding-indicator aria-hidden="true"></span>
					{#each SECTIONS as section, i (section.id)}
						<button
							type="button"
							class="tab"
							role="tab"
							id="profile-tab-{section.id}"
							aria-selected={activeSection === section.id}
							aria-controls="profile-panel-{section.id}"
							tabindex={activeSection === section.id ? 0 : -1}
							bind:this={tabEls[i]}
							onclick={() => selectSection(section.id)}
							onkeydown={handleTabKeydown}
						>
							{section.label}
						</button>
					{/each}
				</div>

				<div class="side-divider" aria-hidden="true"></div>
				<button type="button" class="signout" onclick={handleSignOut}>
					<svg
						xmlns="http://www.w3.org/2000/svg"
						width="15"
						height="15"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="2"
						stroke-linecap="round"
						stroke-linejoin="round"
						aria-hidden="true"
					>
						<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path>
						<polyline points="16 17 21 12 16 7"></polyline>
						<line x1="21" y1="12" x2="9" y2="12"></line>
					</svg>
					Sign out
				</button>
			</div>

			<div class="panels" data-switched={switched || undefined}>
				<!-- Scrolls inside the card's 4px inset, so the thin scrollbar never
				     touches the card's border or rounded corners. -->
				<div class="scroller">
					<section
						class="panel"
						role="tabpanel"
						id="profile-panel-account"
						aria-labelledby="profile-tab-account"
						hidden={activeSection !== 'account'}
					>
						<h2 class="section-title">Profile details</h2>

						<form
							class="profile-form"
							onsubmit={(e) => {
								e.preventDefault();
								handleSubmit();
							}}
						>
							<div class="fields">
								<div class="field">
									<label for="profile-name" class="field-label">Username</label>
									<input
										id="profile-name"
										type="text"
										class="field-input"
										bind:value={name}
										required
										autocomplete="name"
										placeholder="Your display name"
									/>
								</div>

								<div class="field">
									<label for="profile-phone" class="field-label">Phone</label>
									<input
										id="profile-phone"
										type="tel"
										class="field-input"
										bind:value={phone}
										autocomplete="tel"
										placeholder="Add a phone number"
									/>
								</div>
							</div>

							<!-- The email signs you in and can't be edited here, so it reads as text. -->
							<div class="email-row">
								<span class="email-label">Email</span>
								<span class="email-value">{email}</span>
								<span class="email-note">Can't be changed</span>
							</div>

							<!-- Appears only once something has changed (or while saving). -->
							{#if dirty || isUpdating}
								<div class="save-wrap" transition:fly={saveRise}>
									<div class="save-strip">
										<span class="save-note">{isUpdating ? 'Saving…' : 'Unsaved changes'}</span>
										<div class="save-actions">
											<button
												type="button"
												class="dlg-btn dlg-cancel"
												onclick={handleReset}
												disabled={isUpdating}
											>
												Discard
											</button>
											<button type="submit" class="dlg-btn dlg-primary" disabled={isUpdating}>
												{#if isUpdating}
													<!-- `animate-spin` (Tailwind) drives the rotation. -->
													<span class="spinner animate-spin" aria-hidden="true"></span>
													Saving…
												{:else}
													Save changes
												{/if}
											</button>
										</div>
									</div>
								</div>
							{/if}
						</form>
					</section>

					<section
						class="panel"
						role="tabpanel"
						id="profile-panel-group"
						aria-labelledby="profile-tab-group"
						hidden={activeSection !== 'group'}
					>
						<GroupManager {user} />
					</section>

					<section
						class="panel"
						role="tabpanel"
						id="profile-panel-booths"
						aria-labelledby="profile-tab-booths"
						hidden={activeSection !== 'booths'}
					>
						<BoothManager />
					</section>
				</div>
			</div>
		</div>
	</div>
{:else}
	<div class="login-message" in:fade={{ duration: 200 }}>
		<p>Please log in to view your profile.</p>
	</div>
{/if}

<style>
	/* ── Page ──────────────────────────────────────────────────────── */
	.profile-page {
		display: flex;
		flex-direction: column;
		gap: 20px;
		width: 100%;
		max-width: 1040px;
		margin: 0 auto;
		padding: 40px 32px 64px;
		background: var(--background-color);
		/* The save strip's soft tint. */
		--side-bg: color-mix(in srgb, var(--calm-soft) 55%, var(--container-bg));
	}

	.page-head h1 {
		margin: 0;
		font-size: 28px;
		font-weight: 600;
		letter-spacing: -0.02em;
		line-height: 1.2;
		color: var(--text-color);
	}

	.meta-line {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
		margin: 4px 0 0;
		font-size: 14px;
		color: var(--calm-muted);
	}

	.status-pill {
		display: inline-flex;
		align-items: center;
		padding: 2px 8px;
		border-radius: 999px;
		font-size: 12px;
		font-weight: 500;
	}

	.status-pill.verified {
		background: color-mix(in srgb, var(--event-add) var(--tint-pct), var(--container-bg));
		color: color-mix(in srgb, var(--event-add) var(--shade-pct), var(--shade-base));
	}

	.status-pill.unverified {
		background: color-mix(in srgb, var(--low-text) var(--tint-pct), var(--container-bg));
		color: color-mix(in srgb, var(--low-text) var(--shade-pct), var(--shade-base));
	}

	.verify-link {
		padding: 0;
		border: none;
		background: transparent;
		color: color-mix(in srgb, var(--add-item-color) var(--shade-pct), var(--shade-base));
		font: inherit;
		font-size: 13px;
		font-weight: 500;
		cursor: pointer;
		text-underline-offset: 2px;
	}

	.verify-link:hover:not(:disabled) {
		text-decoration: underline;
	}

	.verify-link:focus {
		outline: none;
	}

	.verify-link:focus-visible {
		outline: 2px solid var(--add-item-color);
		outline-offset: 2px;
		border-radius: 3px;
	}

	.verify-link:disabled {
		opacity: 0.6;
		cursor: not-allowed;
	}

	/* ── Two cards: section list + section ──────────────────────────── */
	/* A fixed height, so switching sections never resizes anything; a long member
	   or booth list scrolls inside the section card instead. */
	.shell {
		display: grid;
		grid-template-columns: 200px minmax(0, 1fr);
		grid-template-rows: minmax(0, 1fr);
		gap: 16px;
		height: 540px;
	}

	.sidebar,
	.panels {
		min-width: 0;
		background: var(--container-bg);
		border: 1px solid var(--calm-border);
		border-radius: 14px;
	}

	.sidebar {
		display: flex;
		flex-direction: column;
		padding: 6px;
	}

	.side-divider {
		height: 1px;
		margin: auto 4px 6px;
		background: var(--calm-row-line);
	}

	.tablist {
		position: relative;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.tab,
	.signout {
		display: flex;
		align-items: center;
		gap: 8px;
		width: 100%;
		height: 34px;
		padding: 0 10px;
		border: none;
		border-radius: 8px;
		background: transparent;
		color: var(--calm-muted);
		font: inherit;
		font-size: 14px;
		font-weight: 500;
		text-align: left;
		white-space: nowrap;
		cursor: pointer;
		transition:
			background-color 0.15s ease-out,
			color 0.15s ease-out;
	}

	.tab {
		position: relative;
		z-index: 1;
	}

	.tab:hover:not([aria-selected='true']) {
		color: var(--text-color);
		background: color-mix(in srgb, var(--text-color) 5%, transparent);
	}

	.tab[aria-selected='true'] {
		color: color-mix(in srgb, var(--add-item-color) var(--shade-pct), var(--shade-base));
		background: color-mix(in srgb, var(--add-item-color) var(--tint-pct), var(--container-bg));
	}

	/* Once the indicator has landed ([data-gliding], set by slidingIndicator) it
	   draws the selected fill, so the tab drops its own. */
	.tablist:global([data-gliding]) .tab[aria-selected='true'] {
		background: transparent;
	}

	.tab:focus,
	.signout:focus {
		outline: none;
	}

	.tab:focus-visible,
	.signout:focus-visible {
		outline: 2px solid var(--add-item-color);
		outline-offset: 2px;
	}

	.tab-indicator {
		position: absolute;
		top: 0;
		left: 0;
		z-index: 0;
		opacity: 0;
		pointer-events: none;
		border-radius: 8px;
		background: color-mix(in srgb, var(--add-item-color) var(--tint-pct), var(--container-bg));
		transition:
			transform 280ms cubic-bezier(0.2, 0.8, 0.2, 1),
			width 280ms cubic-bezier(0.2, 0.8, 0.2, 1),
			height 280ms cubic-bezier(0.2, 0.8, 0.2, 1),
			opacity 160ms ease;
	}

	.tab-indicator:not([data-ready]) {
		transition: opacity 160ms ease;
	}

	/* Sign out sits at the foot of the card: quiet until reached for. */
	.signout svg {
		flex-shrink: 0;
	}

	.signout:hover {
		color: var(--low-text);
		background: color-mix(in srgb, var(--low-text) var(--tint-pct), var(--container-bg));
	}

	/* ── Sections ──────────────────────────────────────────────────── */
	.panels {
		display: flex;
		min-height: 0;
		padding: 4px;
	}

	.scroller {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-width: 0;
		min-height: 0;
		overflow-y: auto;
		overscroll-behavior: contain;
		/* Space for the scrollbar is always kept, so content never shifts when a
		   long list makes it appear. */
		scrollbar-gutter: stable;
		/* Opt out of the app-wide thin standard scrollbar (which has arrow buttons
		   on Windows) so the slim one below applies. */
		scrollbar-width: auto;
		scrollbar-color: auto;
	}

	.scroller::-webkit-scrollbar {
		width: 6px;
	}

	.scroller::-webkit-scrollbar-track {
		background: transparent;
	}

	.scroller::-webkit-scrollbar-thumb {
		border-radius: 6px;
		background: var(--scrollbar-thumb);
	}

	.scroller::-webkit-scrollbar-button {
		display: none;
	}

	/* Firefox has no ::-webkit-scrollbar: a thin bar on a clear track instead. */
	@supports (-moz-appearance: none) {
		.scroller {
			scrollbar-width: thin;
			scrollbar-color: var(--scrollbar-thumb) transparent;
		}
	}

	.panel {
		display: flex;
		flex: 1 0 auto;
		flex-direction: column;
		padding: 16px 14px 16px 20px;
	}

	.panel[hidden] {
		display: none;
	}

	/* Fades (no movement, which briefly overflowed and flashed the scrollbar)
	   each time a panel stops being [hidden], after the first switch. */
	.panels[data-switched] .panel:not([hidden]) {
		animation: panel-in 180ms ease-out;
	}

	@keyframes panel-in {
		from {
			opacity: 0;
		}
	}

	.section-title {
		margin: 0 0 14px;
		font-size: 16px;
		font-weight: 600;
		color: var(--text-color);
	}

	/* ── Account form ──────────────────────────────────────────────── */
	.profile-form {
		display: flex;
		flex: 1;
		flex-direction: column;
	}

	.fields {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 12px;
	}

	.field {
		display: flex;
		flex-direction: column;
		gap: 5px;
		min-width: 0;
	}

	.field-label {
		font-size: 12.5px;
		font-weight: 500;
		color: var(--calm-muted);
	}

	.field-input {
		width: 100%;
		height: 40px;
		padding: 0 12px;
		border: 1px solid var(--calm-border);
		border-radius: 9px;
		background: var(--container-bg);
		color: var(--text-color);
		font: inherit;
		font-size: 14px;
		transition:
			border-color 0.15s ease-out,
			box-shadow 0.15s ease-out;
	}

	.field-input::placeholder {
		color: var(--placeholder-text);
	}

	.field-input:focus {
		outline: none;
		border-color: var(--input-focus-border);
		box-shadow: 0 0 0 2px color-mix(in srgb, var(--input-focus-border) 30%, transparent);
	}

	.email-row {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 4px 12px;
		margin-top: 16px;
		padding-top: 14px;
		border-top: 1px solid var(--calm-row-line);
		font-size: 14px;
	}

	.email-label {
		min-width: 56px;
		font-size: 12.5px;
		font-weight: 500;
		color: var(--calm-muted);
	}

	.email-value {
		min-width: 0;
		overflow-wrap: anywhere;
		color: var(--text-color);
	}

	.email-note {
		margin-left: auto;
		font-size: 12.5px;
		color: var(--calm-muted);
	}

	/* The save strip spans the section's bottom edge, like a dialog footer. The
	   wrapper sits at the bottom (margin-top: auto) and keeps 20px clear above it,
	   and is what rises in. */
	.save-wrap {
		margin: auto -14px -16px -20px;
		padding-top: 20px;
	}

	.save-strip {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 10px 16px;
		padding: 12px 14px 12px 20px;
		border-top: 1px solid var(--calm-border);
		border-radius: 0 0 10px 10px;
		background: var(--side-bg);
	}

	.save-note {
		font-size: 13px;
		color: var(--calm-muted);
	}

	.save-actions {
		display: flex;
		gap: 8px;
	}

	/* The dialog buttons share a row equally; here they size to their label. */
	.save-actions .dlg-btn {
		flex: none;
		min-width: 104px;
		height: 36px;
		padding: 0 16px;
	}

	/* Uses the button's text colour so it stays legible in both themes. */
	.spinner {
		width: 14px;
		height: 14px;
		border-radius: 50%;
		border: 2px solid color-mix(in srgb, currentColor 35%, transparent);
		border-top-color: currentColor;
	}

	/* ── Logged-out state ─────────────────────────────────────────── */
	.login-message {
		display: flex;
		justify-content: center;
		align-items: center;
		min-height: 60vh;
		width: 100%;
		color: var(--text-color);
		text-align: center;
		font-size: 1rem;
	}

	/* ── Phone ─────────────────────────────────────────────────────── */
	@media (max-width: 48rem) {
		.profile-page {
			gap: 16px;
			padding: 24px 16px 48px;
		}

		.meta-line {
			font-size: 13px;
		}

		/* The cards open up: the section list becomes a tray above the section's
		   card, and Sign out moves to the end of the page. */
		.shell,
		.sidebar {
			display: contents;
		}

		.side-divider {
			display: none;
		}

		.tablist {
			flex-direction: row;
			padding: 3px;
			border-radius: 10px;
			background: var(--calm-soft);
		}

		.tab {
			flex: 1;
			justify-content: center;
			height: 38px;
			text-align: center;
		}

		.tab:hover:not([aria-selected='true']) {
			background: color-mix(in srgb, var(--text-color) 5%, var(--calm-soft));
		}

		/* On phones the page scrolls instead, so the card takes its content's height. */
		.panels {
			padding: 0;
		}

		.scroller {
			overflow: visible;
		}

		.panel {
			padding: 16px;
		}

		.signout {
			order: 1;
			justify-content: center;
			height: 44px;
			border: 1px solid var(--calm-border);
			background: var(--container-bg);
		}

		.fields {
			grid-template-columns: minmax(0, 1fr);
		}

		.field-input {
			height: 44px;
		}

		.email-note {
			margin-left: 0;
			flex-basis: 100%;
		}

		.save-wrap {
			margin: auto -16px -16px;
		}

		.save-strip {
			padding: 12px 16px;
			border-radius: 0 0 13px 13px;
		}

		.save-actions {
			flex: 1;
		}

		.save-actions .dlg-btn {
			flex: 1;
			height: 44px;
		}
	}

	@media (pointer: coarse) {
		.field-input {
			height: 44px;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.tab-indicator {
			transition: none;
		}

		.panels[data-switched] .panel:not([hidden]) {
			animation: none;
		}
	}
</style>
