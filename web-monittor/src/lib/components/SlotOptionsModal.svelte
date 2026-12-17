<script lang="ts">
	import { untrack } from "svelte";
	import { cubicOut } from "svelte/easing";
	import { fade, scale } from "svelte/transition";
	import {
		Ban,
		CalendarArrowUp,
		Check,
		Eraser,
		Sprout,
		StickyNote,
		Trash2,
		Undo2,
		X,
	} from "lucide-svelte";
	import {
		recordScopedPush,
		resolveActiveScopedUndoIds,
		undoLatestScopedActivity,
	} from "$lib/activities/scopedUndo";
	import { activityHistory } from "$lib/stores/history";
	import { resolvedTheme } from "$lib/stores/preferences";
	import type { CalendarSlotItem } from "$lib/types";
	import type { AttendanceStatus } from "$lib/utils/calculations";
	import {
		getThemedCourseColor,
		MAX_CLASS_NOTE_LENGTH,
	} from "$lib/utils/constants";
	import {
		DAY_FULL_LABELS,
		formatShortDate,
		formatTimeShort,
		getDayOfWeekFromIso,
		isValidIsoDate,
	} from "$lib/utils/dates";
	import { slotStatusBadge } from "$lib/utils/notesView";
	import { modalExitTransition, modalSwipeClose } from "$lib/utils/modalSwipeClose";
	import { portal } from "$lib/utils/portal";
	import { lockScroll } from "$lib/utils/scrollLock";
	import CourseIcon from "./CourseIcon.svelte";
	import DateInput from "./DateInput.svelte";

	let {
		slot,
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

	let noteDraft = $state(untrack(() => slot.note ?? ""));
	let noteInputEl = $state<HTMLTextAreaElement | null>(null);
	let rescheduleOpen = $state(false);
	let rescheduleDate = $state(untrack(() => slot.date));
	let trackedUndoIds = $state<string[]>([]);

	const activeUndoIds = $derived(
		resolveActiveScopedUndoIds(trackedUndoIds, $activityHistory.undoStack),
	);
	const canLocalUndo = $derived(
		Boolean(onUndoActivity && activeUndoIds.length > 0),
	);

	const savedNote = $derived((slot.note ?? "").trim());
	const trimmedNote = $derived(noteDraft.trim());
	const isNoteDirty = $derived(trimmedNote !== savedNote);
	const isNoteTooLong = $derived(trimmedNote.length > MAX_CLASS_NOTE_LENGTH);
	const hasUnmark = $derived(slot.status !== "NO_DATA" && !attendanceLocked);
	const hasReschedule = $derived(
		Boolean(onReschedule && slot.scheduleType === "REPEATING"),
	);
	const hasDeleteComp = $derived(
		Boolean(onDeleteComp && slot.scheduleType === "AD_HOC"),
	);
	const formattedDate = $derived(
		`${DAY_FULL_LABELS[getDayOfWeekFromIso(slot.date)]}, ${formatShortDate(slot.date)}`,
	);

	const badge = $derived(slotStatusBadge(slot.status));

	function triggerMark(status: AttendanceStatus) {
		if (attendanceLocked || slot.status === status) return;
		if (status === "CANCELLED" && !allowCancel) return;
		trackedUndoIds = recordScopedPush(trackedUndoIds, () =>
			onMark(slot, status),
		);
	}

	function triggerUnmark() {
		if (attendanceLocked) return;
		trackedUndoIds = recordScopedPush(trackedUndoIds, () => onUnmark(slot));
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
		const targetSlot = slot;
		const nextNote = trimmedNote;
		const shouldSaveNote = Boolean(onSaveNote && isNoteDirty);
		if (shouldSaveNote && isNoteTooLong) return;
		onClose();
		if (shouldSaveNote && onSaveNote) {
			onSaveNote(targetSlot, nextNote);
		}
	}

	function submitReschedule(e: SubmitEvent) {
		e.preventDefault();
		if (
			!onReschedule ||
			!isValidIsoDate(rescheduleDate) ||
			rescheduleDate === slot.date
		) {
			return;
		}
		const nextTargetDate = rescheduleDate;
		rescheduleOpen = false;
		trackedUndoIds = recordScopedPush(trackedUndoIds, () =>
			onReschedule(slot, nextTargetDate),
		);
	}

	function triggerDeleteComp() {
		if (!onDeleteComp) return;
		const scheduleId = slot.scheduleId;
		onClose();
		onDeleteComp(scheduleId);
	}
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
	data-slot-options-modal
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
		aria-labelledby="slot-options-title"
	>
		<!-- Header -->
		<div data-modal-titlebar class="flex items-start justify-between gap-3 pb-3">
			<div class="flex items-start gap-2.5 min-w-0">
				<span
					class="w-8 h-8 rounded-xl border-[1.5px] border-edge flex items-center justify-center shrink-0 mt-0.5"
					style="background-color: {getThemedCourseColor(
						slot.courseColor,
						$resolvedTheme === 'dark',
					)};"
				>
					<CourseIcon
						name={slot.courseIcon}
						class="w-4 h-4 text-ink"
					/>
				</span>
				<div class="min-w-0">
					<div class="flex flex-wrap items-center gap-1.5">
						<h3
							id="slot-options-title"
							class="text-sm font-extrabold text-ink truncate"
						>
							{slot.courseName}
						</h3>
						<span
							class="px-2 py-0.5 rounded-full border border-edge text-[11.5px] font-extrabold leading-none {badge.classes}"
						>
							{badge.label}
						</span>
					</div>
					<p class="text-[12.5px] font-medium text-ink-muted mt-0.5">
						{formattedDate}
						{#if slot.startTime}
							<span class="font-mono-num">
								· {formatTimeShort(slot.startTime)}
							</span>
						{/if}
						{#if slot.scheduleType === "AD_HOC"}
							<span class="font-bold"> · (comp)</span>
						{/if}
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
					aria-label="Close class options"
				>
					<X class="w-4 h-4" />
				</button>
			</div>
		</div>

		<!-- Attendance & Schedule Options -->
		<div class="space-y-2">
			<div class="grid grid-cols-2 gap-2">
				<button
					type="button"
					disabled={attendanceLocked}
					onclick={() => triggerMark("ATTENDED")}
					class="paper-btn flex items-center justify-center gap-2 px-3 py-2 rounded-xl disabled:opacity-45 disabled:cursor-not-allowed {slot.status ===
					'ATTENDED'
						? 'bg-present hover:bg-present-hover text-present-ink'
						: 'bg-surface hover:bg-surface-subtle-hover text-ink'} text-[13px] font-extrabold"
				>
					<Check class="w-4 h-4 shrink-0" strokeWidth={2.5} />
					<span>Present</span>
				</button>

				<button
					type="button"
					disabled={attendanceLocked}
					onclick={() => triggerMark("ABSENT")}
					class="paper-btn flex items-center justify-center gap-2 px-3 py-2 rounded-xl disabled:opacity-45 disabled:cursor-not-allowed {slot.status ===
					'ABSENT'
						? 'bg-absent hover:bg-absent-hover text-absent-ink'
						: 'bg-surface hover:bg-surface-subtle-hover text-ink'} text-[13px] font-extrabold"
				>
					<X class="w-4 h-4 shrink-0" strokeWidth={2.5} />
					<span>Absent</span>
				</button>

				<button
					type="button"
					disabled={attendanceLocked}
					onclick={() => triggerMark("OD")}
					class="paper-btn flex items-center justify-center gap-2 px-3 py-2 rounded-xl disabled:opacity-45 disabled:cursor-not-allowed {slot.status ===
					'OD'
						? 'bg-od hover:bg-od-hover text-od-ink'
						: 'bg-surface hover:bg-surface-subtle-hover text-ink'} text-[13px] font-extrabold"
				>
					<Sprout class="w-4 h-4 shrink-0" />
					<span>OD</span>
				</button>

				<button
					type="button"
					disabled={!allowCancel || attendanceLocked}
					onclick={() => triggerMark("CANCELLED")}
					class="paper-btn flex items-center justify-center gap-2 px-3 py-2 rounded-xl disabled:opacity-45 disabled:cursor-not-allowed {slot.status ===
					'CANCELLED'
						? 'striped-cancelled text-ink'
						: 'bg-surface hover:bg-surface-subtle-hover text-ink'} text-[13px] font-extrabold"
				>
					<Ban class="w-4 h-4 shrink-0" />
					<span>Cancelled</span>
				</button>
			</div>

			{#if hasUnmark || hasReschedule || hasDeleteComp}
				<div class="flex flex-wrap gap-2 pt-0.5">
					{#if hasUnmark}
						<button
							type="button"
							onclick={triggerUnmark}
							class="paper-btn flex-1 min-w-30 flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-surface hover:bg-surface-subtle-hover text-[13px] font-extrabold text-ink"
						>
							<Eraser class="w-3.5 h-3.5 shrink-0" />
							<span>Unmark</span>
						</button>
					{/if}

					{#if hasReschedule}
						<button
							type="button"
							onclick={() => {
								rescheduleOpen = !rescheduleOpen;
								rescheduleDate = slot.date;
							}}
							class="paper-btn flex-1 min-w-30 flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-surface hover:bg-surface-subtle-hover text-[13px] font-extrabold text-ink"
						>
							<CalendarArrowUp class="w-3.5 h-3.5 shrink-0" />
							<span>Reschedule</span>
						</button>
					{/if}

					{#if hasDeleteComp}
						<button
							type="button"
							onclick={triggerDeleteComp}
							class="paper-btn flex-1 min-w-30 flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-absent hover:bg-absent-hover text-[13px] font-extrabold text-absent-ink"
						>
							<Trash2 class="w-3.5 h-3.5 shrink-0" />
							<span>Delete Comp</span>
						</button>
					{/if}
				</div>
			{/if}

			{#if hasReschedule && rescheduleOpen}
				<form
					onsubmit={submitReschedule}
					class="paper-card-sm p-3 bg-surface space-y-2"
				>
					<label
						for="slot-reschedule-date"
						class="block text-xs font-bold text-ink-secondary"
					>
						Move this class to another date
					</label>
					<div class="flex flex-col min-[380px]:flex-row items-stretch min-[380px]:items-center gap-2">
						<div class="flex-1 min-w-0">
							<DateInput
								id="slot-reschedule-date"
								bind:value={rescheduleDate}
								min="1970-01-01"
								max="2100-12-31"
								required
								inputClass="px-2.5 py-1.5 text-[13px] rounded-xl border border-edge bg-surface text-ink"
							/>
						</div>
						<button
							type="submit"
							disabled={!isValidIsoDate(rescheduleDate) ||
								rescheduleDate === slot.date}
							class="paper-btn px-3 py-1.5 rounded-xl bg-surface hover:bg-surface-subtle-hover text-[13px] font-extrabold text-ink disabled:opacity-40 shrink-0"
						>
							Cancel &amp; Move
						</button>
					</div>
				</form>
			{/if}
		</div>

		<!-- Class Notes & Done -->
		{#if onSaveNote}
			<form onsubmit={handleDone} class="pt-3 space-y-2">
				<div class="flex items-center justify-between gap-2">
					<label
						for="class-note-input"
						class="inline-flex items-center gap-1.5 text-[11.5px] font-extrabold uppercase tracking-wider text-ink-muted"
					>
						<StickyNote class="w-3.5 h-3.5 text-ink-secondary" />
						<span>Note</span>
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
					id="class-note-input"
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
					placeholder="A quick note, or some tea ☕"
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
		{:else}
			<div
				class="pt-3 border-t border-dashed border-edge-subtle flex justify-end"
			>
				<button
					type="button"
					onclick={() => handleDone()}
					class="paper-btn px-4 py-1.5 rounded-xl bg-surface hover:bg-surface-subtle-hover text-[13px] font-extrabold text-ink"
				>
					Done
				</button>
			</div>
		{/if}
	</div>
</div>
