<script lang="ts">
	import { tick, untrack } from "svelte";
	import { Ban, Check, Ellipsis, StickyNote, X } from "lucide-svelte";
	import type { CalendarSlotItem } from "$lib/types";
	import type { AttendanceStatus } from "$lib/utils/calculations";
	import {
		DAY_FULL_LABELS,
		formatShortDate,
		getDayOfWeekFromIso,
	} from "$lib/utils/dates";
	import {
		computeAnchoredPosition,
		dismissOnOutside,
		portal,
	} from "$lib/utils/portal";
	import DayOptionsModal from "./DayOptionsModal.svelte";

	const MENU_WIDTH = 144;

	let {
		date,
		slots,
		dayNote,
		anchorEl,
		onClose,
		onBulkMark,
		onBulkUnmark,
		onSaveNote,
		onUndoActivity,
	}: {
		date: string;
		slots: CalendarSlotItem[];
		dayNote: string | null;
		anchorEl: HTMLElement | null;
		onClose: () => void;
		onBulkMark: (
			date: string,
			slots: CalendarSlotItem[],
			status: AttendanceStatus,
		) => void;
		onBulkUnmark: (date: string, slots: CalendarSlotItem[]) => void;
		onSaveNote: (date: string, note: string) => void;
		onUndoActivity?: (activityId: string) => boolean | void;
	} = $props();

	let moreModalOpen = $state(false);
	let menuHeight = $state(0);
	let menuContainerEl = $state<HTMLDivElement | null>(null);
	let leftOffset = 0;

	const hasSlots = $derived(slots.length > 0);
	const hasDayNote = $derived(
		Boolean(dayNote && dayNote.trim().length > 0),
	);
	const dayLabel = $derived(DAY_FULL_LABELS[getDayOfWeekFromIso(date)]);

	function isAllStatus(status: AttendanceStatus): boolean {
		return hasSlots && slots.every((s) => s.status === status);
	}

	function estimateHeight(): number {
		const noteHeight = hasDayNote ? 58 : 0;
		return 146 + noteHeight;
	}

	function calcInitialPos() {
		const initial = computeAnchoredPosition(
			anchorEl,
			MENU_WIDTH,
			estimateHeight(),
		);
		if (anchorEl && typeof window !== "undefined") {
			leftOffset = initial.left - anchorEl.getBoundingClientRect().left;
		}
		return initial;
	}

	let pos = $state(untrack(() => calcInitialPos()));

	function refreshPosition(lockSide = true) {
		const effectiveHeight = menuHeight > 0 ? menuHeight : estimateHeight();
		const next = computeAnchoredPosition(
			anchorEl,
			MENU_WIDTH,
			effectiveHeight,
		);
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
		void hasDayNote;
		void menuHeight;
		void tick().then(() => {
			refreshPosition(true);
		});
	});

	function triggerBulkMark(status: AttendanceStatus) {
		if (!hasSlots) return;
		const targetDate = date;
		const targetSlots = slots;
		onClose();
		onBulkMark(targetDate, targetSlots, status);
	}
</script>

<svelte:window
	onresize={() => refreshPosition(false)}
	onkeydown={(e) => {
		if (e.key === "Escape" && !moreModalOpen) {
			onClose();
		}
	}}
/>

{#if moreModalOpen}
	<DayOptionsModal
		{date}
		{slots}
		{dayNote}
		{onClose}
		{onBulkMark}
		{onBulkUnmark}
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
			onDismiss: onClose,
			onScroll: followAnchor,
		}}
		data-day-action-menu
		class="fixed z-[9999] w-40 flex {pos.placedAbove
			? 'flex-col-reverse'
			: 'flex-col'} items-stretch gap-1.5 pointer-events-none"
		style="left: {pos.left}px; top: {pos.top}px;"
		role="dialog"
		aria-label="Bulk attendance actions for {dayLabel}, {formatShortDate(date)}"
	>
		<button
			type="button"
			disabled={!hasSlots}
			onclick={() => triggerBulkMark("ATTENDED")}
			style="--stagger: {staggerOf(0)};"
			class="{pos.placedAbove
				? 'menu-item-anim-up'
				: 'menu-item-anim-down'} paper-btn pointer-events-auto w-full flex items-center justify-start gap-2 px-3 py-1.5 rounded-xl whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed {isAllStatus(
				'ATTENDED',
			)
				? 'pill-shadow-pressed bg-present hover:bg-present-hover text-present-ink'
				: 'pill-shadow bg-surface hover:bg-surface-subtle-hover text-ink'} text-[13px] font-extrabold"
			aria-pressed={isAllStatus("ATTENDED")}
		>
			<Check class="w-3.5 h-3.5 shrink-0" strokeWidth={2.5} />
			<span>All Present</span>
		</button>

		<button
			type="button"
			disabled={!hasSlots}
			onclick={() => triggerBulkMark("ABSENT")}
			style="--stagger: {staggerOf(1)};"
			class="{pos.placedAbove
				? 'menu-item-anim-up'
				: 'menu-item-anim-down'} paper-btn pointer-events-auto w-full flex items-center justify-start gap-2 px-3 py-1.5 rounded-xl whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed {isAllStatus(
				'ABSENT',
			)
				? 'pill-shadow-pressed bg-absent hover:bg-absent-hover text-absent-ink'
				: 'pill-shadow bg-surface hover:bg-surface-subtle-hover text-ink'} text-[13px] font-extrabold"
			aria-pressed={isAllStatus("ABSENT")}
		>
			<X class="w-3.5 h-3.5 shrink-0" strokeWidth={2.5} />
			<span>All Absent</span>
		</button>

		<button
			type="button"
			disabled={!hasSlots}
			onclick={() => triggerBulkMark("CANCELLED")}
			style="--stagger: {staggerOf(2)};"
			class="{pos.placedAbove
				? 'menu-item-anim-up'
				: 'menu-item-anim-down'} paper-btn pointer-events-auto w-full flex items-center justify-start gap-2 px-3 py-1.5 rounded-xl whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed {isAllStatus(
				'CANCELLED',
			)
				? 'pill-shadow-pressed striped-cancelled text-ink'
				: 'pill-shadow bg-surface hover:bg-surface-subtle-hover text-ink'} text-[13px] font-extrabold"
			aria-pressed={isAllStatus("CANCELLED")}
		>
			<Ban class="w-3.5 h-3.5 shrink-0" />
			<span>All Cancelled</span>
		</button>

		<button
			type="button"
			onclick={() => (moreModalOpen = true)}
			style="--stagger: {staggerOf(3)};"
			class="{pos.placedAbove
				? 'menu-item-anim-up'
				: 'menu-item-anim-down'} paper-btn pill-shadow pointer-events-auto w-full flex items-center justify-start gap-2 px-3 py-1.5 rounded-xl bg-surface hover:bg-surface-subtle-hover text-[13px] font-extrabold text-ink"
		>
			<Ellipsis class="w-3.5 h-3.5 shrink-0" />
			<span>More</span>
		</button>

		{#if hasDayNote}
			<button
				type="button"
				onclick={() => (moreModalOpen = true)}
				style="--stagger: {staggerOf(4)};"
				class="{pos.placedAbove
					? 'menu-item-anim-up'
					: 'menu-item-anim-down'} paper-btn pill-shadow pointer-events-auto w-full text-left px-2.5 py-2 rounded-xl bg-od-subtle hover:bg-od-highlight text-ink space-y-0.5 cursor-pointer"
				title="View or edit day note"
			>
				<div
					class="flex items-center gap-1 text-[11px] font-extrabold uppercase tracking-wider text-ink-secondary"
				>
					<StickyNote class="w-3 h-3 shrink-0" />
					<span>Day Note</span>
				</div>
				<p
					class="text-[12.5px] leading-snug font-medium text-ink-strong whitespace-pre-wrap break-words max-h-24 overflow-y-auto"
				>
					{dayNote}
				</p>
			</button>
		{/if}
	</div>
{/if}
