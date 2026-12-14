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
		createAnchoredPopup,
		dismissOnOutside,
		portal,
	} from "$lib/utils/portal";
	import SlotOptionsModal from "./SlotOptionsModal.svelte";

	const MENU_WIDTH = 120;

	let {
		slot,
		anchorEl,
		ignoreOutsideEl = null,
		allowCancel = true,
		attendanceLocked = false,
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
		allowCancel?: boolean;
		attendanceLocked?: boolean;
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

	const hasUnmark = $derived(slot.status !== "NO_DATA" && !attendanceLocked);
	const hasNote = $derived(Boolean(slot.note && slot.note.trim().length > 0));

	function estimateHeight(): number {
		// Square Present/Absent row (44px) + Cancelled (~30px) + More (~30px) + optional Unmark + optional Note
		const rows = 2 + (hasUnmark ? 1 : 0);
		const noteHeight = hasNote ? 58 : 0;
		return 46 + rows * 34 + noteHeight;
	}

	let pos = $state({ left: 12, top: 12, placedAbove: false });
	const popup = untrack(() => {
		const controller = createAnchoredPopup(
			{
				anchorEl,
				popupWidth: MENU_WIDTH,
				height: estimateHeight(),
			},
			(next) => {
				pos = next;
			},
		);
		pos = controller.position;
		return controller;
	});

	function staggerOf(topDownIndex: number): number {
		return topDownIndex;
	}

	$effect(() => {
		const height = menuHeight > 0 ? menuHeight : estimateHeight();
		popup.setSpec({ anchorEl, popupWidth: MENU_WIDTH, height });
		void hasUnmark;
		void hasNote;
		void tick().then(() => {
			popup.refresh(true);
		});
	});

	function triggerMark(status: AttendanceStatus) {
		if (attendanceLocked) return;
		if (status === "CANCELLED" && !allowCancel) return;
		const targetSlot = slot;
		onClose();
		onMark(targetSlot, status);
	}

	function triggerUnmark() {
		if (attendanceLocked) return;
		const targetSlot = slot;
		onClose();
		onUnmark(targetSlot);
	}
</script>

<svelte:window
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
		{allowCancel}
		{attendanceLocked}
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
			onScroll: () => popup.follow(),
			onResize: () => popup.refresh(false),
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
				disabled={attendanceLocked}
				onclick={() => triggerMark("ATTENDED")}
				class="paper-btn pointer-events-auto w-11 h-11 flex items-center justify-center rounded-xl disabled:opacity-45 disabled:cursor-not-allowed {slot.status ===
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
				disabled={attendanceLocked}
				onclick={() => triggerMark("ABSENT")}
				class="paper-btn pointer-events-auto w-11 h-11 flex items-center justify-center rounded-xl disabled:opacity-45 disabled:cursor-not-allowed {slot.status ===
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
			disabled={!allowCancel || attendanceLocked}
			onclick={() => triggerMark("CANCELLED")}
			style="--stagger: {staggerOf(hasUnmark ? 2 : 1)};"
			class="{pos.placedAbove
				? 'menu-item-anim-up'
				: 'menu-item-anim-down'} paper-btn pointer-events-auto w-full flex items-center justify-start gap-2 px-3 py-1.5 rounded-xl disabled:opacity-45 disabled:cursor-not-allowed {slot.status ===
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
