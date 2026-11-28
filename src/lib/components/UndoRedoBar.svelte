<script lang="ts">
	import {
		ChevronRight,
		ChevronUp,
		History,
		MoreVertical,
		Redo2,
		Undo2,
		X,
	} from "lucide-svelte";
	import { fade, scale } from "svelte/transition";
	import { cubicOut } from "svelte/easing";
	import { portal } from "$lib/utils/portal";

	let {
		canUndo,
		canRedo,
		undoingToday = false,
		inline = false,
		onUndo,
		onRedo,
		onUndoToday,
		onOpenHistory,
	}: {
		canUndo: boolean;
		canRedo: boolean;
		undoingToday?: boolean;
		inline?: boolean;
		onUndo: () => void;
		onRedo: () => void;
		onUndoToday: () => void;
		onOpenHistory?: () => void;
	} = $props();

	let expanded = $state(true);
	let menuOpen = $state(false);
	let confirmTodayOpen = $state(false);
	let containerEl = $state<HTMLDivElement | null>(null);

	const hasHistory = $derived(canUndo || canRedo);

	$effect(() => {
		if (!hasHistory) {
			menuOpen = false;
			expanded = true;
		}
	});

	function handleWindowClick(e: MouseEvent) {
		if (!containerEl) return;
		if (!containerEl.contains(e.target as Node)) {
			menuOpen = false;
			if (!inline) {
				expanded = false;
			}
		}
	}
	const menuItemClass =
		"w-full px-3 py-1.5 rounded-lg text-xs font-extrabold text-gray-800 hover:bg-gray-100 flex items-center gap-2 transition-colors text-left disabled:opacity-50";
</script>

<svelte:window
	onclick={handleWindowClick}
	onkeydown={(e) => {
		if (e.key === "Escape") {
			if (confirmTodayOpen) {
				confirmTodayOpen = false;
				return;
			}
			if (menuOpen) {
				menuOpen = false;
				return;
			}
			if (!inline && expanded) {
				expanded = false;
				return;
			}
		}
		if (inline) return;
		const target = e.target as HTMLElement | null;
		const inInput =
			target &&
			(target.tagName === "INPUT" ||
				target.tagName === "TEXTAREA" ||
				target.tagName === "SELECT" ||
				target.isContentEditable);
		if (inInput) return;

		if ((e.metaKey || e.ctrlKey) && !e.altKey) {
			if (e.key.toLowerCase() === "z" && !e.shiftKey) {
				if (canUndo && !undoingToday) {
					e.preventDefault();
					onUndo();
				}
			} else if (
				(e.key.toLowerCase() === "z" && e.shiftKey) ||
				(e.key.toLowerCase() === "y" && !e.shiftKey)
			) {
				if (canRedo && !undoingToday) {
					e.preventDefault();
					onRedo();
				}
			}
		}
	}}
/>

{#snippet optionsMenu(positionClass: string)}
	<div
		transition:scale={{
			start: 0.94,
			duration: 150,
			opacity: 0,
			easing: cubicOut,
		}}
		class="paper-card-sm absolute {positionClass} left-1/2 -translate-x-1/2 bg-[#FFFDF8] p-1.5 whitespace-nowrap z-50 min-w-44 flex flex-col gap-1"
		role="menu"
	>
		{#if onOpenHistory}
			<button
				type="button"
				onclick={() => {
					menuOpen = false;
					onOpenHistory();
				}}
				class={menuItemClass}
				role="menuitem"
			>
				<History class="w-3.5 h-3.5 shrink-0" />
				<span>History</span>
				<ChevronRight
					class="w-3.5 h-3.5 shrink-0 text-gray-500 ml-auto"
				/>
			</button>
		{/if}
		<button
			type="button"
			disabled={undoingToday}
			onclick={() => {
				menuOpen = false;
				confirmTodayOpen = true;
			}}
			class="paper-btn w-full px-3 py-1.5 rounded-lg bg-white hover:bg-gray-100 text-xs font-extrabold text-gray-900 flex items-center justify-center gap-1.5 disabled:opacity-50"
			role="menuitem"
		>
			<span>Undo today's changes</span>
		</button>
	</div>
{/snippet}

{#if hasHistory}
	{#if inline}
	<div bind:this={containerEl} class="relative inline-flex items-center">
		{#if menuOpen}
			{@render optionsMenu("top-full mt-2")}
		{/if}

		<div
			class="paper-card bg-[#FFFDF8] px-1 py-0.5 flex items-center gap-0.5"
		>
			<button
				type="button"
				disabled={!canUndo || undoingToday}
				onclick={onUndo}
				class="p-1.5 rounded-xl text-gray-800 hover:bg-[#FAF6EE] disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
				title="Undo"
				aria-label="Undo"
			>
				<Undo2 class="w-4 h-4" />
			</button>

			<button
				type="button"
				onclick={() => (menuOpen = !menuOpen)}
				class="px-1 py-1.5 rounded-xl text-gray-700 hover:bg-[#FAF6EE] transition-colors"
				title="More undo options"
				aria-label="More undo options"
				aria-expanded={menuOpen}
			>
				<MoreVertical class="w-4 h-4" />
			</button>

			<button
				type="button"
				disabled={!canRedo || undoingToday}
				onclick={onRedo}
				class="p-1.5 rounded-xl text-gray-800 hover:bg-[#FAF6EE] disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
				title="Redo"
				aria-label="Redo"
			>
				<Redo2 class="w-4 h-4" />
			</button>
		</div>
	</div>
{:else}
	<div
		bind:this={containerEl}
		class="fixed bottom-0 left-1/2 -translate-x-1/2 z-[55] flex flex-col items-center transition-transform duration-200 ease-out min-[720px]:hidden"
		style="transform: translateY({expanded
			? 'calc(-12px - env(safe-area-inset-bottom, 0px))'
			: 'calc(100% - 24px - env(safe-area-inset-bottom, 0px))'});"
	>
		{#if expanded && menuOpen}
			{@render optionsMenu("bottom-full mb-2")}
		{/if}

		<!-- Peeking toggle arrow tab -->
		<button
			type="button"
			onclick={() => {
				if (expanded) menuOpen = false;
				expanded = !expanded;
			}}
			class="h-6 px-4 rounded-t-xl border-[1.5px] border-b-0 border-gray-800 bg-[#FFFDF8] hover:bg-[#FAF6EE] flex items-center justify-center text-gray-700 transition-colors"
			title={expanded ? "Hide history bar" : "Show undo / redo"}
			aria-label={expanded ? "Hide history bar" : "Show undo / redo"}
			aria-expanded={expanded}
		>
			<ChevronUp
				class="w-3.5 h-3.5 transition-transform duration-200 {expanded
					? 'rotate-180'
					: ''}"
			/>
		</button>

		<div
			class="paper-card bg-[#FFFDF8] px-1.5 py-1 flex items-center gap-0.5 transition-opacity duration-200 {expanded
				? 'opacity-100'
				: 'opacity-0 pointer-events-none'}"
		>
			<button
				type="button"
				disabled={!canUndo || undoingToday}
				onclick={onUndo}
				class="p-2 rounded-xl text-gray-800 hover:bg-[#FAF6EE] disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
				title="Undo"
				aria-label="Undo"
			>
				<Undo2 class="w-4 h-4" />
			</button>

			<button
				type="button"
				onclick={() => (menuOpen = !menuOpen)}
				class="px-1.5 py-2 rounded-xl text-gray-700 hover:bg-[#FAF6EE] transition-colors"
				title="More undo options"
				aria-label="More undo options"
				aria-expanded={menuOpen}
			>
				<MoreVertical class="w-4 h-4" />
			</button>

			<button
				type="button"
				disabled={!canRedo || undoingToday}
				onclick={onRedo}
				class="p-2 rounded-xl text-gray-800 hover:bg-[#FAF6EE] disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
				title="Redo"
				aria-label="Redo"
			>
				<Redo2 class="w-4 h-4" />
			</button>
		</div>
	</div>
	{/if}
{/if}

{#if confirmTodayOpen}
	<div
		use:portal
		transition:fade={{ duration: 160 }}
		class="fixed inset-0 z-[10000] bg-gray-900/45 backdrop-blur-[1px] flex items-center justify-center p-4"
		onclick={(e) => {
			if (e.target === e.currentTarget) confirmTodayOpen = false;
		}}
		onkeydown={(e) => {
			if (e.key === "Escape") confirmTodayOpen = false;
		}}
		role="dialog"
		aria-modal="true"
		tabindex="-1"
		aria-labelledby="undo-today-title"
	>
		<div
			transition:scale={{
				start: 0.94,
				duration: 200,
				opacity: 0,
				easing: cubicOut,
			}}
			class="paper-card w-full max-w-sm bg-[#FFFDF8] p-5 space-y-4"
		>
			<div class="flex items-start justify-between gap-3">
				<div class="flex items-start gap-3">
					<div>
						<h3
							id="undo-today-title"
							class="text-base font-extrabold text-gray-900 leading-tight"
						>
							Undo all of today's changes?
						</h3>
						<p class="text-xs text-gray-600 mt-1.5 leading-relaxed">
							This will revert every change made since 12:00 AM
							today and clear your undo/redo history. <strong
								>This cannot be undone.</strong
							>
						</p>
					</div>
				</div>
				<button
					type="button"
					onclick={() => (confirmTodayOpen = false)}
					class="p-1 rounded-lg text-gray-500 hover:text-gray-900 hover:bg-gray-100 shrink-0"
					aria-label="Close warning dialog"
				>
					<X class="w-4 h-4" />
				</button>
			</div>

			<div class="flex items-center justify-end gap-2 pt-1">
				<button
					type="button"
					onclick={() => (confirmTodayOpen = false)}
					class="paper-btn px-3.5 py-2 rounded-xl bg-white hover:bg-[#FAF6EE] text-xs font-bold text-gray-800"
				>
					Cancel
				</button>
				<button
					type="button"
					onclick={() => {
						confirmTodayOpen = false;
						onUndoToday();
					}}
					class="paper-btn px-4 py-2 rounded-xl bg-[#FDA4AF] hover:bg-[#fb7185] text-xs font-extrabold text-rose-950"
				>
					Yes, Undo Today
				</button>
			</div>
		</div>
	</div>
{/if}
