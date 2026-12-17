<script lang="ts">
	import { untrack } from "svelte";
	import { cubicOut } from "svelte/easing";
	import { fade, scale } from "svelte/transition";
	import {
		Ban,
		CalendarDays,
		Check,
		Eraser,
		Sprout,
		StickyNote,
		Undo2,
		X,
	} from "lucide-svelte";
	import {
		recordScopedPush,
		resolveActiveScopedUndoIds,
		undoLatestScopedActivity,
	} from "$lib/activities/scopedUndo";
	import { activityHistory } from "$lib/stores/history";
	import type { CalendarSlotItem } from "$lib/types";
	import type { AttendanceStatus } from "$lib/utils/calculations";
	import { MAX_CLASS_NOTE_LENGTH } from "$lib/utils/constants";
	import {
		DAY_FULL_LABELS,
		formatShortDate,
		getDayOfWeekFromIso,
	} from "$lib/utils/dates";
	import { modalExitTransition, modalSwipeClose } from "$lib/utils/modalSwipeClose";
	import { portal } from "$lib/utils/portal";
	import { lockScroll } from "$lib/utils/scrollLock";

	let {
		date,
		slots,
		dayNote,
		allowCancel = true,
		onClose,
		onBulkMark,
		onBulkUnmark,
		onSaveNote,
		onUndoActivity,
	}: {
		date: string;
		slots: CalendarSlotItem[];
		dayNote: string | null;
		allowCancel?: boolean;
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

	let noteDraft = $state(untrack(() => dayNote ?? ""));
	let noteInputEl = $state<HTMLTextAreaElement | null>(null);
	let trackedUndoIds = $state<string[]>([]);

	const activeUndoIds = $derived(
		resolveActiveScopedUndoIds(trackedUndoIds, $activityHistory.undoStack),
	);
	const canLocalUndo = $derived(
		Boolean(onUndoActivity && activeUndoIds.length > 0),
	);

	const savedNote = $derived((dayNote ?? "").trim());
	const trimmedNote = $derived(noteDraft.trim());
	const isNoteDirty = $derived(trimmedNote !== savedNote);
	const isNoteTooLong = $derived(trimmedNote.length > MAX_CLASS_NOTE_LENGTH);
	const hasSlots = $derived(slots.length > 0);
	const hasAnyMarked = $derived(slots.some((s) => s.status !== "NO_DATA"));
	const markedCount = $derived(
		slots.filter((s) => s.status !== "NO_DATA").length,
	);
	const dayLabel = $derived(DAY_FULL_LABELS[getDayOfWeekFromIso(date)]);
	const formattedDate = $derived(formatShortDate(date));

	function isAllStatus(status: AttendanceStatus): boolean {
		return hasSlots && slots.every((s) => s.status === status);
	}

	const statusSummary = $derived.by(() => {
		if (!hasSlots) return "No classes";
		if (isAllStatus("ATTENDED")) return "All Present";
		if (isAllStatus("ABSENT")) return "All Absent";
		if (isAllStatus("OD")) return "All OD";
		if (isAllStatus("CANCELLED")) return "All Cancelled";
		return `${markedCount}/${slots.length} marked`;
	});

	const statusSummaryClass = $derived.by(() => {
		if (isAllStatus("ATTENDED")) return "bg-present-soft text-present-ink";
		if (isAllStatus("ABSENT")) return "bg-absent-soft text-absent-ink";
		if (isAllStatus("OD")) return "bg-od-soft text-od-ink";
		if (isAllStatus("CANCELLED")) return "bg-surface-track text-ink-strong";
		return "bg-surface-subtle-hover text-ink-secondary";
	});

	function triggerBulkMark(status: AttendanceStatus) {
		if (!hasSlots || isAllStatus(status)) return;
		if (status === "CANCELLED" && !allowCancel) return;
		trackedUndoIds = recordScopedPush(trackedUndoIds, () =>
			onBulkMark(date, slots, status),
		);
	}

	function triggerBulkUnmark() {
		if (!hasAnyMarked) return;
		trackedUndoIds = recordScopedPush(trackedUndoIds, () =>
			onBulkUnmark(date, slots),
		);
	}

	function handleLocalUndo() {
		trackedUndoIds = undoLatestScopedActivity(
			trackedUndoIds,
			activeUndoIds,
			onUndoActivity,
		);
	}

	function handleDone(e?: SubmitEvent) {
		e?.preventDefault();
		const targetDate = date;
		const nextNote = trimmedNote;
		const shouldSaveNote = isNoteDirty;
		if (shouldSaveNote && isNoteTooLong) return;
		onClose();
		if (shouldSaveNote) {
			onSaveNote(targetDate, nextNote);
		}
	}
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
	data-day-options-modal
	transition:fade={{ duration: 150 }}
	class="modal-backdrop fixed inset-0 z-[10000] bg-backdrop backdrop-blur-[1px] flex items-center justify-center overflow-hidden overscroll-contain"
	onclick={(e) => {
		if (e.target === e.currentTarget) onClose();
	}}
	role="presentation"
>
	<div
		use:modalSwipeClose={{ onClose }}
		in:scale={{
			start: 0.94,
			duration: 180,
			opacity: 0,
			easing: cubicOut,
		}}
		out:modalExitTransition={{ duration: 180 }}
		class="modal-card paper-card w-full max-w-sm bg-surface-raised p-5 space-y-4"
		role="dialog"
		aria-modal="true"
		tabindex="-1"
		aria-labelledby="day-options-title"
	>
		<!-- Header -->
		<div data-modal-titlebar class="flex items-start justify-between gap-3 pb-3">
			<div class="flex items-start gap-2.5 min-w-0">
				<span
					class="w-8 h-8 rounded-xl border-[1.5px] border-edge bg-surface-warm flex items-center justify-center shrink-0 mt-0.5"
				>
					<CalendarDays
						class="w-4 h-4 text-ink"
						aria-hidden="true"
					/>
				</span>
				<div class="min-w-0">
					<div class="flex items-center gap-2 flex-wrap">
						<h3
							id="day-options-title"
							class="text-base font-extrabold text-ink leading-tight"
						>
							{dayLabel}
						</h3>
						<span
							class="text-[11.5px] font-bold px-2 py-0.5 rounded-full border border-edge whitespace-nowrap {statusSummaryClass}"
						>
							{statusSummary}
						</span>
					</div>
					<p class="text-[13px] font-medium text-ink-muted mt-1">
						{formattedDate} • {slots.length}
						{slots.length === 1 ? "class" : "classes"}
					</p>
				</div>
			</div>

			<div class="flex items-center gap-1.5 shrink-0">
				{#if canLocalUndo}
					<button
						type="button"
						onclick={handleLocalUndo}
						class="paper-btn p-1.5 rounded-xl bg-surface hover:bg-surface-subtle-hover"
						title="Undo"
						aria-label="Undo last change"
					>
						<Undo2 class="w-4 h-4" />
					</button>
				{/if}
				<button
					type="button"
					onclick={onClose}
					class="paper-btn p-1.5 rounded-xl bg-surface hover:bg-surface-subtle-hover"
					aria-label="Close day options"
				>
					<X class="w-4 h-4" />
				</button>
			</div>
		</div>

		<!-- Bulk Day Attendance Options -->
		<div class="space-y-2">
			<div class="grid grid-cols-2 gap-2">
				<button
					type="button"
					disabled={!hasSlots}
					onclick={() => triggerBulkMark("ATTENDED")}
					aria-pressed={isAllStatus("ATTENDED")}
					class="paper-btn flex items-center justify-center gap-2 px-3 py-2 rounded-xl disabled:opacity-45 disabled:cursor-not-allowed {isAllStatus(
						'ATTENDED',
					)
						? 'bg-present hover:bg-present-hover text-present-ink'
						: 'bg-surface hover:bg-surface-subtle-hover text-ink'} text-[13px] font-extrabold"
				>
					<Check class="w-4 h-4 shrink-0" strokeWidth={2.5} />
					<span>All Present</span>
				</button>

				<button
					type="button"
					disabled={!hasSlots}
					onclick={() => triggerBulkMark("ABSENT")}
					aria-pressed={isAllStatus("ABSENT")}
					class="paper-btn flex items-center justify-center gap-2 px-3 py-2 rounded-xl disabled:opacity-45 disabled:cursor-not-allowed {isAllStatus(
						'ABSENT',
					)
						? 'bg-absent hover:bg-absent-hover text-absent-ink'
						: 'bg-surface hover:bg-surface-subtle-hover text-ink'} text-[13px] font-extrabold"
				>
					<X class="w-4 h-4 shrink-0" strokeWidth={2.5} />
					<span>All Absent</span>
				</button>

				<button
					type="button"
					disabled={!hasSlots}
					onclick={() => triggerBulkMark("OD")}
					aria-pressed={isAllStatus("OD")}
					class="paper-btn flex items-center justify-center gap-2 px-3 py-2 rounded-xl disabled:opacity-45 disabled:cursor-not-allowed {isAllStatus(
						'OD',
					)
						? 'bg-od hover:bg-od-hover text-od-ink'
						: 'bg-surface hover:bg-surface-subtle-hover text-ink'} text-[13px] font-extrabold"
				>
					<Sprout class="w-4 h-4 shrink-0" />
					<span>All OD</span>
				</button>

				<button
					type="button"
					disabled={!hasSlots || !allowCancel}
					onclick={() => triggerBulkMark("CANCELLED")}
					aria-pressed={isAllStatus("CANCELLED")}
					class="paper-btn flex items-center justify-center gap-2 px-3 py-2 rounded-xl disabled:opacity-45 disabled:cursor-not-allowed {isAllStatus(
						'CANCELLED',
					)
						? 'striped-cancelled text-ink'
						: 'bg-surface hover:bg-surface-subtle-hover text-ink'} text-[13px] font-extrabold"
				>
					<Ban class="w-4 h-4 shrink-0" />
					<span>All Cancelled</span>
				</button>
			</div>

			{#if hasAnyMarked}
				<div class="flex flex-wrap gap-2 pt-0.5">
					<button
						type="button"
						onclick={triggerBulkUnmark}
						class="paper-btn flex-1 min-w-30 flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-surface hover:bg-surface-subtle-hover text-[13px] font-extrabold text-ink"
					>
						<Eraser class="w-3.5 h-3.5 shrink-0" />
						<span>Unmark All</span>
					</button>
				</div>
			{/if}
		</div>

		<!-- Day Note & Done -->
		<form onsubmit={handleDone} class="pt-3 space-y-2">
			<div class="flex items-center justify-between gap-2">
				<label
					for="day-note-input"
					class="inline-flex items-center gap-1.5 text-[11.5px] font-extrabold uppercase tracking-wider text-ink-muted"
				>
					<StickyNote class="w-3.5 h-3.5 text-ink-secondary" />
					<span>Day Note</span>
				</label>
				{#if noteDraft.length > 0}
					<button
						type="button"
						onclick={() => {
							noteDraft = "";
							noteInputEl?.focus();
						}}
						class="text-xs font-bold text-ink-subtle hover:text-ink-hover cursor-pointer"
					>
						Clear text
					</button>
				{/if}
			</div>

			<textarea
				id="day-note-input"
				bind:this={noteInputEl}
				bind:value={noteDraft}
				rows={3}
				maxlength={MAX_CLASS_NOTE_LENGTH}
				onkeydown={(e) => {
					if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
						e.preventDefault();
						handleDone();
					}
				}}
				placeholder="Note for this whole day (event, holiday, exam prep...)"
				class="w-full px-3 py-2 rounded-xl border-[1.5px] border-edge bg-surface text-[13px] text-ink leading-relaxed focus:outline-none focus:ring-2 focus:ring-edge resize-y min-h-[72px] max-h-40"
			></textarea>

			<div class="flex items-center justify-between gap-2">
				<span
					class="text-[11.5px] font-mono-num {isNoteTooLong
						? 'text-absent-text font-bold'
						: 'text-ink-subtle'}"
				>
					{trimmedNote.length}/{MAX_CLASS_NOTE_LENGTH}
					{#if isNoteDirty && isNoteTooLong}
						<span class="font-sans ml-1">· Too long</span>
					{/if}
				</span>
				<button
					type="submit"
					disabled={isNoteDirty && isNoteTooLong}
					class="paper-btn px-4 py-1.5 rounded-xl bg-surface hover:bg-surface-subtle-hover text-[13px] font-extrabold text-ink disabled:opacity-40 disabled:cursor-not-allowed"
				>
					Done
				</button>
			</div>
		</form>
	</div>
</div>
