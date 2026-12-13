<script lang="ts">
	import { tick, untrack } from "svelte";
	import {
		Ban,
		Check,
		Ellipsis,
		Eraser,
		StickyNote,
		X,
	} from "lucide-svelte";
	import type { CalendarSlotItem } from "$lib/types";
	import type { AttendanceStatus } from "$lib/utils/calculations";
	import {
		computeAnchoredPosition,
		dismissOnOutside,
		portal,
	} from "$lib/utils/portal";
	import SlotOptionsModal from "./SlotOptionsModal.svelte";

	const MENU_WIDTH = 120;

	let {
		slot,
		anchorEl,
		ignoreOutsideEl = null,
		onClose,
		onMark,
		onUnmark,
		onReschedule,
		onDeleteComp,
		onSaveNote,
		onUndoActivity,
	}: {
		slot: CalendarSlotItem;
		anchorEl: HTMLElement | null;
		ignoreOutsideEl?: HTMLElement | null;
		onClose: () => void;
		onMark: (slot: CalendarSlotItem, status: AttendanceStatus) => void;
		onUnmark: (slot: CalendarSlotItem) => void;
		onReschedule?: (slot: CalendarSlotItem, targetDate: string) => void;
		onDeleteComp?: (scheduleId: string) => void;
		onSaveNote?: (slot: CalendarSlotItem, note: string) => void;
		onUndoActivity?: (activityId: string) => boolean | void;
	} = $props();

	let moreModalOpen = $state(false);
	let menuHeight = $state(0);
	let menuContainerEl = $state<HTMLDivElement | null>(null);
	let leftOffset = 0;

	const hasUnmark = $derived(slot.status !== "NO_DATA");
	const hasNote = $derived(Boolean(slot.note && slot.note.trim().length > 0));

	function estimateHeight(): number {
		// Square Present/Absent row (44px) + Cancelled (~30px) + More (~30px) + optional Unmark + optional Note
		const rows = 2 + (hasUnmark ? 1 : 0);
		const noteHeight = hasNote ? 58 : 0;
		return 46 + rows * 34 + noteHeight;
	}

	function calcInitialPos() {
		const initial = computeAnchoredPosition(anchorEl, MENU_WIDTH, estimateHeight());
		if (anchorEl && typeof window !== "undefined") {
			leftOffset = initial.left - anchorEl.getBoundingClientRect().left;
		}
		return initial;
	}

	let pos = $state(untrack(() => calcInitialPos()));

	function refreshPosition(lockSide = true) {
		const effectiveHeight = menuHeight > 0 ? menuHeight : estimateHeight();
		const next = computeAnchoredPosition(anchorEl, MENU_WIDTH, effectiveHeight);
		if (!anchorEl || typeof window === "undefined") {
			pos = next;
			return;
		}
		const rect = anchorEl.getBoundingClientRect();
		leftOffset = next.left - rect.left;
		if (!lockSide) {
			pos = next;
			return;
		}
		const top = pos.placedAbove
			? Math.max(12, rect.top - 6 - effectiveHeight)
			: Math.min(
					rect.bottom + 6,
					Math.max(12, window.innerHeight - effectiveHeight - 12),
				);
		pos = { left: next.left, top, placedAbove: pos.placedAbove };
	}

	function followAnchor() {
		if (!anchorEl || typeof window === "undefined") return;
		const effectiveHeight = menuHeight > 0 ? menuHeight : estimateHeight();
		const rect = anchorEl.getBoundingClientRect();
		pos = {
			left: rect.left + leftOffset,
			top: pos.placedAbove
				? rect.top - 6 - effectiveHeight
				: rect.bottom + 6,
			placedAbove: pos.placedAbove,
		};
	}

	function staggerOf(topDownIndex: number): number {
		return topDownIndex;
	}

	$effect(() => {
		void anchorEl;
		void hasUnmark;
		void hasNote;
		void menuHeight;
		void tick().then(() => {
			refreshPosition(true);
		});
	});

	function triggerMark(status: AttendanceStatus) {
		const targetSlot = slot;
		onClose();
		onMark(targetSlot, status);
	}

	function triggerUnmark() {
		const targetSlot = slot;
		onClose();
		onUnmark(targetSlot);
	}
</script>

<svelte:window
	onresize={() => refreshPosition(false)}
	onkeydown={(e) => {
		if (!moreModalOpen && e.key === "Escape") {
			e.stopPropagation();
			e.stopImmediatePropagation();
			onClose();
		}
	}}
/>

{#if moreModalOpen}
	<SlotOptionsModal
		{slot}
		{onClose}
		{onMark}
		{onUnmark}
		{onReschedule}
		{onDeleteComp}
		{onSaveNote}
		{onUndoActivity}
	/>
{:else}
	<div
		bind:this={menuContainerEl}
		bind:offsetHeight={menuHeight}
		use:portal
		use:dismissOnOutside={{
			enabled: !moreModalOpen,
			shouldDismiss: (target) =>
				!(
					ignoreOutsideEl &&
					target instanceof Node &&
					ignoreOutsideEl.contains(target)
				),
			onDismiss: onClose,
			onScroll: followAnchor,
		}}
		data-slot-action-menu
		class="fixed z-[9999] w-32 flex {pos.placedAbove
			? 'flex-col-reverse'
			: 'flex-col'} items-stretch gap-1.5 pointer-events-none"
		style="left: {pos.left}px; top: {pos.top}px;"
		role="dialog"
		aria-label="Attendance actions for {slot.courseName}"
	>
		<div
			style="--stagger: {staggerOf(0)};"
			class="{pos.placedAbove
				? 'menu-item-anim-up'
				: 'menu-item-anim-down'} flex items-center justify-center gap-2.5 w-full"
		>
			<button
				type="button"
				onclick={() => triggerMark("ATTENDED")}
				class="paper-btn pointer-events-auto w-11 h-11 flex items-center justify-center rounded-xl {slot.status ===
				'ATTENDED'
					? 'pill-shadow-pressed bg-present hover:bg-present-hover text-present-ink'
					: 'pill-shadow bg-surface hover:bg-surface-subtle-hover text-ink'}"
				title="Present"
				aria-label="Mark {slot.courseName} Present"
				aria-pressed={slot.status === "ATTENDED"}
			>
				<Check class="w-4 h-4" strokeWidth={2.5} aria-hidden="true" />
			</button>

			<button
				type="button"
				onclick={() => triggerMark("ABSENT")}
				class="paper-btn pointer-events-auto w-11 h-11 flex items-center justify-center rounded-xl {slot.status ===
				'ABSENT'
					? 'pill-shadow-pressed bg-absent hover:bg-absent-hover text-absent-ink'
					: 'pill-shadow bg-surface hover:bg-surface-subtle-hover text-ink'}"
				title="Absent"
				aria-label="Mark {slot.courseName} Absent"
				aria-pressed={slot.status === "ABSENT"}
			>
				<X class="w-4 h-4" strokeWidth={2.5} aria-hidden="true" />
			</button>
		</div>

		{#if hasUnmark}
			<button
				type="button"
				onclick={triggerUnmark}
				style="--stagger: {staggerOf(1)};"
				class="{pos.placedAbove
					? 'menu-item-anim-up'
					: 'menu-item-anim-down'} paper-btn pill-shadow pointer-events-auto w-full flex items-center justify-start gap-2 px-3 py-1.5 rounded-xl bg-surface hover:bg-surface-subtle-hover text-[13px] font-extrabold text-ink"
			>
				<Eraser class="w-3.5 h-3.5 shrink-0" />
				<span>Unmark</span>
			</button>
		{/if}

		<button
			type="button"
			onclick={() => triggerMark("CANCELLED")}
			style="--stagger: {staggerOf(hasUnmark ? 2 : 1)};"
			class="{pos.placedAbove
				? 'menu-item-anim-up'
				: 'menu-item-anim-down'} paper-btn pointer-events-auto w-full flex items-center justify-start gap-2 px-3 py-1.5 rounded-xl {slot.status ===
			'CANCELLED'
				? 'pill-shadow-pressed striped-cancelled text-ink'
				: 'pill-shadow bg-surface hover:bg-surface-subtle-hover text-ink'} text-[13px] font-extrabold"
			aria-pressed={slot.status === "CANCELLED"}
		>
			<Ban class="w-3.5 h-3.5 shrink-0" />
			<span>Cancelled</span>
		</button>

		<button
			type="button"
			onclick={() => (moreModalOpen = true)}
			style="--stagger: {staggerOf(hasUnmark ? 3 : 2)};"
			class="{pos.placedAbove
				? 'menu-item-anim-up'
				: 'menu-item-anim-down'} paper-btn pill-shadow pointer-events-auto w-full flex items-center justify-start gap-2 px-3 py-1.5 rounded-xl bg-surface hover:bg-surface-subtle-hover text-[13px] font-extrabold text-ink"
		>
			<Ellipsis class="w-3.5 h-3.5 shrink-0" />
			<span>More</span>
		</button>

		{#if hasNote}
			<button
				type="button"
				onclick={() => (moreModalOpen = true)}
				style="--stagger: {staggerOf(hasUnmark ? 4 : 3)};"
				class="{pos.placedAbove
					? 'menu-item-anim-up'
					: 'menu-item-anim-down'} paper-btn pill-shadow pointer-events-auto w-full text-left px-2.5 py-2 rounded-xl bg-od-subtle hover:bg-od-highlight text-ink space-y-0.5 cursor-pointer"
				title="View or edit note"
			>
				<div
					class="flex items-center gap-1 text-[11px] font-extrabold uppercase tracking-wider text-ink-secondary"
				>
					<StickyNote class="w-3 h-3 shrink-0" />
					<span>Note</span>
				</div>
				<p
					class="text-[12.5px] leading-snug font-medium text-ink-strong whitespace-pre-wrap break-words max-h-24 overflow-y-auto"
				>
					{slot.note}
				</p>
			</button>
		{/if}
	</div>
{/if}
