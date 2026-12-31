<script lang="ts">
	import { cubicOut } from "svelte/easing";
	import { fade, scale } from "svelte/transition";
	import { X } from "lucide-svelte";
	import type { SemesterMemberDTO } from "$lib/types";
	import { portal } from "$lib/utils/portal";
	import { lockScroll } from "$lib/utils/scrollLock";

	let {
		members,
		memberCount,
		loading = false,
		error = null,
		onClose,
	}: {
		members: readonly SemesterMemberDTO[];
		memberCount: number;
		loading?: boolean;
		error?: string | null;
		onClose: () => void;
	} = $props();
</script>

<svelte:window
	onkeydown={(e) => {
		if (e.key === "Escape") {
			e.stopImmediatePropagation();
			onClose();
		}
	}}
/>

<div
	use:portal
	use:lockScroll
	transition:fade={{ duration: 160 }}
	class="modal-backdrop fixed inset-0 z-[10005] bg-backdrop backdrop-blur-[1px] flex items-center justify-center overflow-hidden overscroll-contain"
	onclick={(e) => {
		if (e.target === e.currentTarget) onClose();
	}}
	role="presentation"
>
	<div
		transition:scale={{
			start: 0.94,
			duration: 200,
			opacity: 0,
			easing: cubicOut,
		}}
		class="modal-card paper-card w-full max-w-sm bg-surface-raised p-5 gap-3 overflow-hidden"
		role="dialog"
		aria-modal="true"
		tabindex="-1"
		aria-labelledby="semester-members-title"
	>
		<div
			data-modal-titlebar
			class="shrink-0 flex items-center justify-between gap-2 pb-2.5 border-b border-dashed border-edge-subtle"
		>
			<div class="flex items-center gap-2 min-w-0">
				<h3
					id="semester-members-title"
					class="text-lg font-semibold text-ink truncate"
				>
					Members
				</h3>
				<span
					class="text-[11px] font-extrabold font-mono-num px-2 py-0.5 rounded-full bg-surface-muted text-ink-muted border border-edge-subtle shrink-0"
				>
					{memberCount}
				</span>
			</div>
			<button
				type="button"
				onclick={onClose}
				class="paper-btn p-1.5 rounded-xl bg-surface hover:bg-surface-subtle-hover shrink-0"
				aria-label="Close Members"
			>
				<X class="w-4 h-4" />
			</button>
		</div>

		<div class="flex-1 min-h-0 max-h-[55vh] overflow-y-auto pr-1 space-y-1.5">
			{#if loading && members.length === 0}
				<p class="text-[13px] text-ink-subtle text-center py-4">
					Loading...
				</p>
			{:else if error && members.length === 0}
				<p class="text-[13px] font-bold text-absent-text text-center py-4">
					{error}
				</p>
			{:else if members.length === 0}
				<p class="text-[13px] text-ink-subtle text-center py-4">
					No members
				</p>
			{:else}
				{#each members as member (member.userId)}
					<div
						class="p-2.5 rounded-xl bg-surface-muted/70 flex items-center justify-between gap-2"
					>
						<div class="min-w-0">
							<p class="text-[12.5px] font-bold text-ink truncate">
								{member.name || member.email}
							</p>
							{#if member.name}
								<p class="text-[11.5px] text-ink-muted truncate">
									{member.email}
								</p>
							{/if}
						</div>
						{#if member.role === "OWNER" || member.role === "ADMIN"}
							<span
								class="text-[11px] font-extrabold px-2 py-0.5 rounded-full bg-surface text-ink border border-edge shrink-0"
							>
								Admin
							</span>
						{/if}
					</div>
				{/each}
			{/if}
		</div>
	</div>
</div>
