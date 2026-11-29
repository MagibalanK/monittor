<script lang="ts">
	import {
		ChevronRight,
		History,
		MoreVertical,
		Redo2,
		Undo2,
	} from "lucide-svelte";
	import { scale } from "svelte/transition";
	import { cubicOut } from "svelte/easing";

	let {
		canUndo,
		canRedo,
		undoingToday = false,
		onUndo,
		onRedo,
		onUndoToday,
		onOpenHistory,
	}: {
		canUndo: boolean;
		canRedo: boolean;
		undoingToday?: boolean;
		onUndo: () => void;
		onRedo: () => void;
		onUndoToday: () => void;
		onOpenHistory?: () => void;
	} = $props();

	let menuOpen = $state(false);
	let containerEl = $state<HTMLDivElement | null>(null);

	function handleWindowClick(e: MouseEvent) {
		if (!containerEl) return;
		if (!containerEl.contains(e.target as Node)) {
			menuOpen = false;
		}
	}

	const menuItemClass =
		"w-full px-3 py-1.5 rounded-lg text-xs font-extrabold text-gray-800 hover:bg-gray-100 flex items-center gap-2 transition-colors text-left disabled:opacity-50";
</script>

<svelte:window
	onclick={handleWindowClick}
	onkeydown={(e) => {
		if (e.key === "Escape" && menuOpen) {
			menuOpen = false;
			return;
		}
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

<div bind:this={containerEl} class="relative inline-flex items-center">
	{#if menuOpen}
		<div
			transition:scale={{
				start: 0.94,
				duration: 150,
				opacity: 0,
				easing: cubicOut,
			}}
			class="paper-card-sm absolute top-full mt-2 right-0 sm:right-auto sm:left-1/2 sm:-translate-x-1/2 bg-[#FFFDF8] p-1.5 whitespace-nowrap z-50 min-w-44 flex flex-col gap-1"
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
					onUndoToday();
				}}
				class="paper-btn w-full px-3 py-1.5 rounded-lg bg-white hover:bg-gray-100 text-xs font-extrabold text-gray-900 flex items-center justify-center gap-1.5 disabled:opacity-50"
				role="menuitem"
			>
				<span>Undo today's changes</span>
			</button>
		</div>
	{/if}

	<div class="paper-card bg-[#FFFDF8] px-1 py-0.5 flex items-center gap-0.5">
		<button
			type="button"
			disabled={!canUndo || undoingToday}
			onclick={onUndo}
			class="p-1.5 rounded-xl text-gray-800 enabled:hover:bg-[#FAF6EE] disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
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
			class="p-1.5 rounded-xl text-gray-800 enabled:hover:bg-[#FAF6EE] disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
			title="Redo"
			aria-label="Redo"
		>
			<Redo2 class="w-4 h-4" />
		</button>
	</div>
</div>
