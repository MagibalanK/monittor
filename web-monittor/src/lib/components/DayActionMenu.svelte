<script lang="ts">
	import { Ban, Check, Ellipsis, StickyNote, X } from "lucide-svelte";
	import type { CalendarSlotItem } from "$lib/types";
	import type { AttendanceStatus } from "$lib/utils/calculations";
	import {
		DAY_FULL_LABELS,
		formatShortDate,
		getDayOfWeekFromIso,
	} from "$lib/utils/dates";
	import AnchoredActionMenu from "./AnchoredActionMenu.svelte";
	import DayOptionsModal from "./DayOptionsModal.svelte";

	const MENU_WIDTH = 144;

	let {
		date,
		slots,
		dayNote,
		anchorEl,
		allowCancel = true,
		onClose,
		onBulkMark,
		onBulkUnmark,
		onSaveNote,
	}: {
		date: string;
		slots: CalendarSlotItem[];
		dayNote: string | null;
		anchorEl: HTMLElement | null;
		allowCancel?: boolean;
		onClose: () => void;
		onBulkMark: (
			date: string,
			slots: CalendarSlotItem[],
			status: AttendanceStatus,
		) => void;
		onBulkUnmark: (date: string, slots: CalendarSlotItem[]) => void;
		onSaveNote: (date: string, note: string) => void;
	} = $props();

	let moreModalOpen = $state(false);

	const hasSlots = $derived(slots.length > 0);
	const hasDayNote = $derived(
		Boolean(dayNote && dayNote.trim().length > 0),
	);
	const dayLabel = $derived(DAY_FULL_LABELS[getDayOfWeekFromIso(date)]);

	function isAllStatus(status: AttendanceStatus): boolean {
		return hasSlots && slots.every((s) => s.status === status);
	}

	const estimatedHeight = $derived(146 + (hasDayNote ? 58 : 0));

	function staggerOf(topDownIndex: number): number {
		return topDownIndex;
	}

	function triggerBulkMark(status: AttendanceStatus) {
		if (!hasSlots) return;
		if (status === "CANCELLED" && !allowCancel) return;
		const targetDate = date;
		const targetSlots = slots;
		onClose();
		onBulkMark(targetDate, targetSlots, status);
	}
</script>

{#if moreModalOpen}
	<DayOptionsModal
		{date}
		{slots}
		{dayNote}
		{allowCancel}
		{onClose}
		{onBulkMark}
		{onBulkUnmark}
		{onSaveNote}
	/>
{:else}
	<AnchoredActionMenu
		{anchorEl}
		menuWidth={MENU_WIDTH}
		{estimatedHeight}
		widthClass="w-40"
		ariaLabel="Bulk attendance actions for {dayLabel}, {formatShortDate(date)}"
		dataDayMenu={true}
		enabled={!moreModalOpen}
		refreshKey={hasDayNote}
		{onClose}
	>
		{#snippet children({ placedAbove })}
			<button
				type="button"
				disabled={!hasSlots}
				onclick={() => triggerBulkMark("ATTENDED")}
				style="--stagger: {staggerOf(0)};"
				class="{placedAbove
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
				class="{placedAbove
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
				disabled={!hasSlots || !allowCancel}
				onclick={() => triggerBulkMark("CANCELLED")}
				style="--stagger: {staggerOf(2)};"
				class="{placedAbove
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
				class="{placedAbove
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
					class="{placedAbove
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
		{/snippet}
	</AnchoredActionMenu>
{/if}
