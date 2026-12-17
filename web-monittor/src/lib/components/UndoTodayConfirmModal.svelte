<script lang="ts">
	import { cubicOut } from "svelte/easing";
	import { fade, scale } from "svelte/transition";
	import { X } from "lucide-svelte";
	import { portal } from "$lib/utils/portal";
	import { modalExitTransition, modalSwipeClose } from "$lib/utils/modalSwipeClose";
	import { lockScroll } from "$lib/utils/scrollLock";

	let {
		undoingToday = false,
		onConfirm,
		onClose,
	}: {
		undoingToday?: boolean;
		onConfirm: () => void;
		onClose: () => void;
	} = $props();
</script>

<svelte:window
	onkeydown={(e) => {
		if (e.key === "Escape") onClose();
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
		use:modalSwipeClose={{ onClose }}
		in:scale={{
			start: 0.94,
			duration: 200,
			opacity: 0,
			easing: cubicOut,
		}}
		out:modalExitTransition
		class="modal-card paper-card w-full max-w-sm bg-surface-raised p-5 space-y-4"
		role="dialog"
		aria-modal="true"
		tabindex="-1"
		aria-labelledby="undo-today-title"
	>
		<div
			data-modal-titlebar
			class="flex items-start justify-between gap-3"
		>
			<div class="flex items-start gap-3">
				<div>
					<h3
						id="undo-today-title"
						class="text-base font-extrabold text-ink leading-tight"
					>
						Undo all of today's changes?
					</h3>
					<p class="text-[13px] text-ink-muted mt-1.5 leading-relaxed">
						This will revert every change made since 12:00 AM today
						and clear your undo/redo history. <strong
							>This cannot be undone.</strong
						>
					</p>
				</div>
			</div>
			<button
				type="button"
				onclick={onClose}
				class="p-1 rounded-lg text-ink-subtle hover:text-ink-hover hover:bg-surface-subtle-hover shrink-0"
				aria-label="Close warning dialog"
			>
				<X class="w-4 h-4" />
			</button>
		</div>

		<div class="flex items-center justify-end gap-2 pt-1">
			<button
				type="button"
				onclick={onClose}
				class="paper-btn px-3.5 py-2 rounded-xl bg-surface hover:bg-surface-muted-hover text-[13px] font-bold text-ink-strong"
			>
				Cancel
			</button>
			<button
				type="button"
				disabled={undoingToday}
				onclick={() => {
					onClose();
					onConfirm();
				}}
				class="paper-btn px-4 py-2 rounded-xl bg-absent hover:bg-absent-hover text-[13px] font-extrabold text-absent-ink disabled:opacity-50"
			>
				Yes, Undo Today
			</button>
		</div>
	</div>
</div>
