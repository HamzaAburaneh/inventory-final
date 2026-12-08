<script>
	import { onMount } from 'svelte';
	import { groupStore } from '../stores/groupStore.js';
	import {
		getGroup,
		listMembers,
		removeMember,
		leaveGroup,
		regenerateInviteCode
	} from '../lib/groups.js';
	import { notificationStore } from '../stores/notificationStore.js';
	import { goto } from '$app/navigation';

	/** @type {{ user: import('firebase/auth').User | null }} */
	let { user } = $props();

	const group = $derived($groupStore);
	const isOwner = $derived(group.role === 'owner');

	let loading = $state(true);
	let groupDoc = $state(null);
	let members = $state([]);
	let busy = $state(false);

	const inviteCode = $derived(groupDoc?.inviteCode || '');
	// Shown in groups of four so it's easy to read out; Copy still copies it whole.
	const inviteCodeGroups = $derived(inviteCode.match(/.{1,4}/g)?.join(' ') ?? '');
	const inviteLink = $derived(
		inviteCode && typeof window !== 'undefined'
			? `${window.location.origin}/onboarding?code=${inviteCode}`
			: ''
	);

	async function load() {
		if (group.status !== 'ready' || !group.groupId) return;
		loading = true;
		try {
			groupDoc = await getGroup(group.groupId);
			members = await listMembers(group.groupId);
		} catch (error) {
			console.error('Failed to load group:', error);
		} finally {
			loading = false;
		}
	}

	onMount(load);

	// Reload if the active group changes (e.g. after join elsewhere).
	$effect(() => {
		if (group.status === 'ready') load();
	});

	async function copy(text, label) {
		try {
			await navigator.clipboard.writeText(text);
			notificationStore.showNotification(`${label} copied`, 'success');
		} catch {
			notificationStore.showNotification('Could not copy — copy it manually', 'warning');
		}
	}

	async function handleRegenerate() {
		if (!isOwner || busy) return;
		busy = true;
		try {
			const code = await regenerateInviteCode(user, group.groupId);
			groupDoc = { ...groupDoc, inviteCode: code };
			notificationStore.showNotification('New invite code generated', 'success');
		} catch (error) {
			console.error('Regenerate code failed:', error);
			notificationStore.showNotification('Could not regenerate the code', 'error');
		} finally {
			busy = false;
		}
	}

	async function handleRemove(uid) {
		if (!isOwner || busy) return;
		busy = true;
		try {
			const code = await removeMember(user, group.groupId, uid);
			groupDoc = { ...groupDoc, inviteCode: code };
			members = members.filter((m) => m.uid !== uid);
			notificationStore.showNotification('Member removed and invite code replaced', 'success');
		} catch (error) {
			console.error('Remove member failed:', error);
			notificationStore.showNotification('Could not remove the member', 'error');
		} finally {
			busy = false;
		}
	}

	async function handleLeave() {
		if (busy) return;
		busy = true;
		try {
			await leaveGroup(user, group.groupId);
			groupStore.clear();
			notificationStore.showNotification('You left the group', 'success');
			goto('/onboarding');
		} catch (error) {
			console.error('Leave group failed:', error);
			notificationStore.showNotification('Could not leave the group', 'error');
		} finally {
			busy = false;
		}
	}

	function memberInitials(member) {
		const source = member.displayName || member.email || '?';
		return source.slice(0, 2).toUpperCase();
	}
</script>

<section class="group-card" aria-label="Your group">
	<header class="card-header">
		<div>
			<h2 class="card-title">Your group</h2>
			<p class="card-subtitle">
				Everyone in this group shares the same inventory, ledger and analytics.
			</p>
		</div>
	</header>

	{#if loading}
		<div class="skeleton-rows">
			<div class="sk"></div>
			<div class="sk"></div>
		</div>
	{:else if groupDoc}
		<div class="group-head">
			<div class="group-name">{groupDoc.name}</div>
			<span class={['role-pill', { owner: isOwner }]}>{isOwner ? 'Owner' : 'Member'}</span>
		</div>

		<!-- The code on a dashed "ticket", with its two copy actions beside it. -->
		<div class="invite">
			<div class="ticket">
				<div class="ticket-code">
					<div class="section-label">Invite code</div>
					<code class="code">{inviteCodeGroups || '—'}</code>
				</div>
				<div class="ticket-actions">
					<button
						class="chip primary"
						onclick={() => copy(inviteCode, 'Code')}
						disabled={!inviteCode}
					>
						<svg
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							stroke-width="2"
							stroke-linecap="round"
							stroke-linejoin="round"
							aria-hidden="true"
						>
							<rect x="9" y="9" width="12" height="12" rx="2"></rect>
							<path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"></path>
						</svg>
						Copy code
					</button>
					<button
						class="chip paired"
						onclick={() => copy(inviteLink, 'Invite link')}
						disabled={!inviteLink}
					>
						<svg
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							stroke-width="2"
							stroke-linecap="round"
							stroke-linejoin="round"
							aria-hidden="true"
						>
							<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"></path>
							<path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"></path>
						</svg>
						Copy link
					</button>
				</div>
			</div>
			<div class="invite-foot">
				<p class="invite-hint">Anyone with the code can join your group.</p>
				{#if isOwner}
					<button class="chip subtle" onclick={handleRegenerate} disabled={busy}>New code</button>
				{/if}
			</div>
		</div>

		<div class="members">
			<div class="section-label">Members · {members.length}</div>
			<ul class="rows">
				{#each members as member (member.uid)}
					<li class="member">
						<span class="avatar">{memberInitials(member)}</span>
						<span class="member-id">
							<span class="member-name">{member.displayName || member.email}</span>
							<span class="member-role">{member.role}</span>
						</span>
						{#if isOwner && member.uid !== user?.uid}
							<button class="chip danger" onclick={() => handleRemove(member.uid)} disabled={busy}>
								Remove
							</button>
						{/if}
					</li>
				{/each}
			</ul>
		</div>

		{#if !isOwner}
			<div class="leave-row">
				<button class="chip danger" onclick={handleLeave} disabled={busy}>Leave group</button>
			</div>
		{/if}
	{:else}
		<p class="empty">Group details are unavailable right now.</p>
	{/if}
</section>

<style>
	/* Flat: it sits inside the Profile page's container, so no card of its own. */
	.group-card {
		min-width: 0;
	}

	.card-header {
		margin-bottom: 18px;
	}

	.card-title {
		margin: 0 0 2px;
		font-size: 16px;
		font-weight: 600;
		color: var(--text-color);
	}

	.card-subtitle {
		margin: 0;
		font-size: 13px;
		color: var(--calm-muted);
	}

	/* Section labels, sentence case like the rest of the calm pages. */
	.section-label {
		margin-bottom: 8px;
		font-size: 12.5px;
		font-weight: 500;
		color: var(--calm-muted);
	}

	/* Soft grey buttons; quiet (subtle) ones are text until hovered; danger ones
	   stay muted at rest and only turn red on hover, like Sign out. */
	.chip {
		display: inline-flex;
		flex-shrink: 0;
		align-items: center;
		justify-content: center;
		height: 34px;
		padding: 0 12px;
		border: none;
		border-radius: 8px;
		background: var(--calm-soft);
		color: var(--text-color);
		font: inherit;
		font-size: 13px;
		font-weight: 500;
		cursor: pointer;
		transition:
			background-color 0.15s ease-out,
			color 0.15s ease-out;
	}

	.chip:hover:not(:disabled) {
		background: color-mix(in srgb, var(--text-color) 6%, var(--calm-soft));
	}

	.chip.subtle,
	.chip.danger {
		background: transparent;
		color: var(--calm-muted);
	}

	.chip.subtle:hover:not(:disabled) {
		background: var(--calm-soft);
		color: var(--text-color);
	}

	.chip.danger:hover:not(:disabled) {
		background: color-mix(in srgb, var(--low-text) var(--tint-pct), var(--container-bg));
		color: var(--low-text);
	}

	.chip:focus {
		outline: none;
	}

	.chip:focus-visible {
		outline: 2px solid var(--add-item-color);
		outline-offset: 2px;
	}

	.chip:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}

	/* List rows separated by hairlines, like the table rows on Items. */
	.rows {
		list-style: none;
		margin: 0;
		padding: 0;
		border-top: 1px solid var(--calm-row-line);
	}

	.rows > li {
		display: flex;
		align-items: center;
		gap: 10px;
		min-height: 52px;
		padding: 8px 2px;
		border-bottom: 1px solid var(--calm-row-line);
	}

	.skeleton-rows {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.sk {
		height: 40px;
		border-radius: 9px;
		background: var(--calm-soft);
	}

	.empty {
		margin: 0;
		font-size: 13px;
		color: var(--calm-muted);
	}

	@media (pointer: coarse), (max-width: 48rem) {
		.chip {
			height: 44px;
		}
	}

	.group-head {
		display: flex;
		align-items: center;
		gap: 10px;
		margin-bottom: 20px;
	}

	.group-name {
		font-size: 15px;
		font-weight: 600;
		color: var(--text-color);
	}

	.role-pill {
		padding: 2px 8px;
		border-radius: 999px;
		background: var(--calm-soft);
		color: var(--calm-muted);
		font-size: 12px;
		font-weight: 500;
	}

	.role-pill.owner {
		background: color-mix(in srgb, var(--add-item-color) var(--tint-pct), var(--container-bg));
		color: color-mix(in srgb, var(--add-item-color) var(--shade-pct), var(--shade-base));
	}

	.invite {
		margin-bottom: 24px;
	}

	/* A dashed "ticket" on the soft tint: the code reads as the thing to share. */
	.ticket {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 12px 16px;
		padding: 14px 16px;
		border: 1.5px dashed var(--calm-border);
		border-radius: 12px;
		background: color-mix(in srgb, var(--calm-soft) 55%, var(--container-bg));
	}

	.ticket-code {
		min-width: 0;
	}

	.ticket-code .section-label {
		margin-bottom: 4px;
	}

	.code {
		display: block;
		color: var(--text-color);
		font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
		font-size: 20px;
		font-weight: 600;
		letter-spacing: 0.14em;
		overflow-wrap: anywhere;
	}

	.ticket-actions {
		display: flex;
		gap: 8px;
	}

	.chip svg {
		width: 15px;
		height: 15px;
	}

	.chip {
		gap: 6px;
	}

	/* Copy is the main action (accent tint with a matching ring); Link is outlined
	   to pair with it. */
	.chip.primary {
		background: color-mix(in srgb, var(--add-item-color) var(--tint-pct), var(--container-bg));
		box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--add-item-color) 35%, var(--container-bg));
		color: color-mix(in srgb, var(--add-item-color) var(--shade-pct), var(--shade-base));
	}

	.chip.primary:hover:not(:disabled) {
		background: color-mix(
			in srgb,
			var(--add-item-color) calc(var(--tint-pct) + 8%),
			var(--container-bg)
		);
	}

	.chip.paired {
		background: var(--container-bg);
		box-shadow: inset 0 0 0 1px var(--calm-border);
	}

	.chip.paired:hover:not(:disabled) {
		background: var(--calm-soft);
	}

	.invite-foot {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		margin-top: 6px;
	}

	.invite-hint {
		margin: 0;
		font-size: 12.5px;
		color: var(--calm-muted);
	}

	/* Grey initials, like the navbar's profile button. */
	.avatar {
		display: grid;
		flex-shrink: 0;
		place-items: center;
		width: 30px;
		height: 30px;
		border-radius: 50%;
		background: var(--calm-soft);
		color: var(--text-color);
		font-size: 11.5px;
		font-weight: 600;
	}

	.member-id {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-width: 0;
	}

	.member-name {
		overflow: hidden;
		font-size: 14px;
		font-weight: 500;
		color: var(--text-color);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.member-role {
		font-size: 12.5px;
		color: var(--calm-muted);
		text-transform: capitalize;
	}

	.leave-row {
		margin-top: 20px;
	}

	@media (max-width: 48rem) {
		.code {
			font-size: 18px;
		}

		.ticket-actions {
			flex: 1;
		}

		.ticket-actions .chip {
			flex: 1;
		}
	}
</style>
