<script lang="ts">
	import { onMount, tick } from "svelte";
	import { fade, scale } from "svelte/transition";
	import { cubicOut } from "svelte/easing";
	import { History, Redo2, Undo2, X } from "lucide-svelte";
	import type { ActivitiesState } from "$lib/activities";
	import { buildHistoryTimeline } from "$lib/activities/timeline";
	import type { HistoryState } from "$lib/stores/history";
	import { portal } from "$lib/utils/portal";
	import { modalExitTransition, modalSwipeClose } from "$lib/utils/modalSwipeClose";
	import { lockScroll } from "$lib/utils/scrollLock";

	let {
		history,
		activitiesState,
		undoingToday = false,
		onUndo,
		onRedo,
		onJumpTo,
		onClose,
	}: {
		history: HistoryState;
		activitiesState: ActivitiesState;
		undoingToday?: boolean;
		onUndo: () => void;
		onRedo: () => void;
		onJumpTo: (targetIndex: number) => void;
		onClose: () => void;
	} = $props();

	const timeline = $derived(buildHistoryTimeline(history, activitiesState));
	let listEl = $state<HTMLDivElement | null>(null);

	onMount(async () => {
		await tick();
		if (listEl) {
			listEl.scrollTop = listEl.scrollHeight;
		}
	});
</script>

<svelte:window
	onkeydown={(e) => {
		if (e.key === "Escape") {
			e.stopPropagation();
			e.stopImmediatePropagation();
			onClose();
		}
	}}
/>

<div
	use:portal
	use:lockScroll
	data-undo-history-modal
	transition:fade={{ duration: 160 }}
	class="modal-backdrop fixed inset-0 z-[10005] bg-backdrop backdrop-blur-[1px] flex items-center justify-center overflow-hidden overscroll-contain"
	onclick={(e) => {
		if (e.target === e.currentTarget) onClose();
	}}
	role="presentation"
>
	<div
		use:modalSwipeClose={{ onClose }}
		in:scale={{
			start: 0.94,
			duration: 200,
			opacity: 0,
			easing: cubicOut,
		}}
		out:modalExitTransition
		class="modal-card paper-card w-full max-w-lg bg-surface-raised p-5 sm:p-6 space-y-4"
		role="dialog"
		aria-modal="true"
		aria-labelledby="undo-history-title"
	>
		<div
			data-modal-titlebar
			class="flex items-center justify-between gap-2 pb-3 border-b border-dashed border-edge-subtle"
		>
			<div class="flex items-center gap-2">
				<History class="w-4 h-4 text-ink-strong" />
				<h2
					id="undo-history-title"
					class="text-lg font-extrabold text-ink"
				>
					History
				</h2>
			</div>
			<button
				type="button"
				onclick={onClose}
				class="paper-btn p-1.5 rounded-xl bg-surface hover:bg-surface-subtle-hover"
				aria-label="Close History"
			>
				<X class="w-4 h-4" />
			</button>
		</div>

		{#if timeline.length === 0}
			<p class="text-[13px] text-ink-subtle text-center py-8">
				No undo or redo history yet in this session.
			</p>
		{:else}
			{#if history.undoStack.length === 0}
				<p class="text-[12.5px] font-bold text-ink-subtle px-0.5">
					At initial state — select an action below to redo
				</p>
			{/if}
			<div
				bind:this={listEl}
				class="space-y-1.5 max-h-72 overflow-y-auto pr-1"
			>
				{#each timeline as entry (entry.activity.id)}
					{@const isCurrent = entry.status === "current"}
					{@const isRedoable = entry.status === "redoable"}
					<div class="flex items-center gap-2">
						<button
							type="button"
							disabled={undoingToday || isCurrent}
							aria-current={isCurrent ? "step" : undefined}
							onclick={() => onJumpTo(entry.index)}
							class="flex-1 min-w-0 text-left px-3 py-2 rounded-xl border transition-colors disabled:cursor-default {isRedoable
								? 'bg-surface-muted hover:bg-surface-hover border-dashed border-edge-subtle text-ink-subtle'
								: 'bg-surface-muted enabled:hover:bg-surface-hover border-edge-subtle text-ink'}"
						>
							<span class="block text-[13px] font-bold leading-snug break-words {isRedoable ? 'opacity-55' : ''}">
								{entry.label}
							</span>
						</button>
						<span
							class="w-3 shrink-0 flex items-center justify-center text-ink-strong select-none"
							aria-hidden="true"
						>
							{#if isCurrent}
								<svg class="w-2.5 h-2.5 fill-current" viewBox="0 0 10 10">
									<polygon points="8,1.5 2,5 8,8.5" />
								</svg>
							{/if}
						</span>
					</div>
				{/each}
			</div>
		{/if}

		<div
			class="pt-2 border-t border-dashed border-edge-subtle flex items-center justify-between gap-2"
		>
			<div class="flex items-center gap-1.5">
				<button
					type="button"
					disabled={history.undoStack.length === 0 || undoingToday}
					onclick={onUndo}
					class="paper-btn px-2.5 py-1.5 rounded-xl bg-surface hover:bg-surface-subtle-hover text-[13px] font-bold text-ink-strong inline-flex items-center gap-1.5 disabled:opacity-35 disabled:cursor-not-allowed"
				>
					<Undo2 class="w-3.5 h-3.5" /> Undo
				</button>
				<button
					type="button"
					disabled={history.redoStack.length === 0 || undoingToday}
					onclick={onRedo}
					class="paper-btn px-2.5 py-1.5 rounded-xl bg-surface hover:bg-surface-subtle-hover text-[13px] font-bold text-ink-strong inline-flex items-center gap-1.5 disabled:opacity-35 disabled:cursor-not-allowed"
				>
					<Redo2 class="w-3.5 h-3.5" /> Redo
				</button>
			</div>
			<button
				type="button"
				onclick={onClose}
				class="paper-btn px-4 py-1.5 rounded-xl bg-surface hover:bg-surface-subtle-hover text-[13px] font-extrabold text-ink"
			>
				Done
			</button>
		</div>
	</div>
</div>
