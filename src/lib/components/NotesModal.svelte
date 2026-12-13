<script lang="ts">
	import { untrack } from "svelte";
	import { cubicOut } from "svelte/easing";
	import { fade, scale } from "svelte/transition";
	import {
		CalendarDays,
		Pencil,
		Search,
		StickyNote,
		Trash2,
		X,
	} from "lucide-svelte";
	import {
		bulkMarkDayAttendanceApi,
		bulkUnmarkDayAttendanceApi,
		deleteClassNoteApi,
		deleteCompScheduleApi,
		deleteDayNoteApi,
		fetchSemesterDataApi,
		markAttendanceApi,
		rescheduleClassApi,
		saveClassNoteApi,
		saveDayNoteApi,
		unmarkAttendanceApi,
	} from "$lib/api/client";
	import {
		attendanceSaveKey,
		noteSaveKey,
		scheduleSaveKey,
	} from "$lib/activities/key";
	import { showActivityToast } from "$lib/stores/activityToast";
	import { resolvedTheme } from "$lib/stores/preferences";
	import { enqueueDbSave } from "$lib/stores/saveStatus";
	import type {
		AttendanceRecordDTO,
		CalendarSlotItem,
		ClassNoteDTO,
		DayNoteDTO,
		RawCourseDTO,
		ScheduleSlotDTO,
		SemesterDTO,
	} from "$lib/types";
	import type { AttendanceStatus } from "$lib/utils/calculations";
	import { getThemedCourseColor } from "$lib/utils/constants";
	import {
		DAY_FULL_LABELS,
		formatShortDate,
		formatTimeShort,
		getDayOfWeekFromIso,
	} from "$lib/utils/dates";
	import {
		buildAllNoteEntries,
		dayStatusBadge,
		filterNoteEntries,
		groupNotesByDate,
		slotStatusBadge,
		summarizeCoursesWithNotes,
		type ClassNoteEntry,
		type DayNoteEntry,
		type NoteListItem,
	} from "$lib/utils/notesView";
	import { modalExitTransition, modalSwipeClose } from "$lib/utils/modalSwipeClose";
	import { portal } from "$lib/utils/portal";
	import { lockScroll } from "$lib/utils/scrollLock";
	import CourseIcon from "./CourseIcon.svelte";
	import DayOptionsModal from "./DayOptionsModal.svelte";
	import SlotOptionsModal from "./SlotOptionsModal.svelte";

	interface SemesterSnapshot {
		rawCourses: RawCourseDTO[];
		records: AttendanceRecordDTO[];
		notes: ClassNoteDTO[];
		dayNotes: DayNoteDTO[];
	}

	let {
		semesters,
		activeSemesterId,
		rawCourses,
		records,
		notes,
		dayNotes,
		onClose,
		onMark,
		onUnmark,
		onReschedule,
		onDeleteComp,
		onSaveNote,
		onBulkMarkDay,
		onBulkUnmarkDay,
		onSaveDayNote,
		onUndoActivity,
		onInvalidateSemester,
	}: {
		semesters: SemesterDTO[];
		activeSemesterId: string | null;
		rawCourses: RawCourseDTO[];
		records: AttendanceRecordDTO[];
		notes: ClassNoteDTO[];
		dayNotes: DayNoteDTO[];
		onClose: () => void;
		onMark: (slot: CalendarSlotItem, status: AttendanceStatus) => void;
		onUnmark: (slot: CalendarSlotItem) => void;
		onReschedule: (slot: CalendarSlotItem, targetDate: string) => void;
		onDeleteComp: (scheduleId: string) => void;
		onSaveNote: (slot: CalendarSlotItem, note: string) => void;
		onBulkMarkDay: (
			date: string,
			slots: CalendarSlotItem[],
			status: AttendanceStatus,
		) => void;
		onBulkUnmarkDay: (date: string, slots: CalendarSlotItem[]) => void;
		onSaveDayNote: (date: string, note: string) => void;
		onUndoActivity?: (activityId: string) => boolean | void;
		onInvalidateSemester?: (semesterId: string) => void;
	} = $props();

	let manualSemesterId = $state<string | null>(
		untrack(() => activeSemesterId),
	);
	let otherSemesterCache = $state<Record<string, SemesterSnapshot>>({});
	let loadingSemesterId = $state<string | null>(null);
	let loadError = $state<string | null>(null);

	let searchQuery = $state("");
	let selectedFilter = $state("ALL");
	let activeModal = $state<
		{ kind: "class"; id: string } | { kind: "day"; date: string } | null
	>(null);
	let pendingDeleteKey = $state<string | null>(null);

	const isDark = $derived($resolvedTheme === "dark");
	const selectedSemesterId = $derived(
		manualSemesterId && semesters.some((s) => s.id === manualSemesterId)
			? manualSemesterId
			: activeSemesterId,
	);
	const selectedSemester = $derived(
		semesters.find((s) => s.id === selectedSemesterId) ?? null,
	);
	const isViewingActiveSemester = $derived(
		selectedSemesterId !== null && selectedSemesterId === activeSemesterId,
	);

	const viewSnapshot = $derived.by((): SemesterSnapshot => {
		if (isViewingActiveSemester) {
			return { rawCourses, records, notes, dayNotes };
		}
		if (selectedSemesterId && otherSemesterCache[selectedSemesterId]) {
			return otherSemesterCache[selectedSemesterId];
		}
		return { rawCourses: [], records: [], notes: [], dayNotes: [] };
	});

	const isLoadingSelected = $derived(
		!isViewingActiveSemester &&
			selectedSemesterId !== null &&
			loadingSemesterId === selectedSemesterId &&
			!otherSemesterCache[selectedSemesterId],
	);

	const allEntries = $derived(
		buildAllNoteEntries({
			semesterId: selectedSemesterId,
			rawCourses: viewSnapshot.rawCourses,
			records: viewSnapshot.records,
			notes: viewSnapshot.notes,
			dayNotes: viewSnapshot.dayNotes,
		}),
	);
	const allDayEntries = $derived(
		allEntries.filter((e): e is DayNoteEntry => e.kind === "day"),
	);
	const coursesWithNotes = $derived(
		summarizeCoursesWithNotes(allEntries, viewSnapshot.rawCourses),
	);
	const filterCategoryCount = $derived(
		(allDayEntries.length > 0 ? 1 : 0) + coursesWithNotes.length,
	);

	$effect(() => {
		if (selectedFilter === "ALL") return;
		if (selectedFilter === "DAY") {
			if (allDayEntries.length === 0) selectedFilter = "ALL";
			return;
		}
		if (!coursesWithNotes.some((c) => c.courseId === selectedFilter)) {
			selectedFilter = "ALL";
		}
	});

	const filteredEntries = $derived(
		filterNoteEntries(allEntries, {
			filter: selectedFilter,
			query: searchQuery,
		}),
	);
	const groupedDateEntries = $derived(groupNotesByDate(filteredEntries));

	const activeClassModalEntry = $derived.by(() => {
		const modal = activeModal;
		if (!modal || modal.kind !== "class") return null;
		return (
			allEntries.find(
				(e): e is ClassNoteEntry =>
					e.kind === "class" && e.id === modal.id,
			) ?? null
		);
	});
	const activeDayModalEntry = $derived.by(() => {
		const modal = activeModal;
		if (!modal || modal.kind !== "day") return null;
		return (
			allEntries.find(
				(e): e is DayNoteEntry =>
					e.kind === "day" && e.date === modal.date,
			) ?? null
		);
	});
	const pendingDeleteEntry = $derived(
		pendingDeleteKey
			? (allEntries.find((e) => e.id === pendingDeleteKey) ?? null)
			: null,
	);
	const hasChildModal = $derived(
		Boolean(
			activeClassModalEntry || activeDayModalEntry || pendingDeleteEntry,
		),
	);

	async function loadSemesterIntoModal(semesterId: string) {
		loadingSemesterId = semesterId;
		loadError = null;
		try {
			const fetched = await fetchSemesterDataApi(semesterId);
			otherSemesterCache = {
				...otherSemesterCache,
				[semesterId]: {
					rawCourses: fetched.rawCourses,
					records: fetched.records,
					notes: fetched.notes ?? [],
					dayNotes: fetched.dayNotes ?? [],
				},
			};
		} catch (err) {
			if (selectedSemesterId === semesterId) {
				loadError =
					err instanceof Error
						? err.message
						: "Failed to load semester notes.";
			}
		} finally {
			if (loadingSemesterId === semesterId) {
				loadingSemesterId = null;
			}
		}
	}

	function handleSemesterChange(e: Event) {
		const nextId = (e.currentTarget as HTMLSelectElement).value || null;
		if (!nextId || nextId === selectedSemesterId) return;

		searchQuery = "";
		selectedFilter = "ALL";
		activeModal = null;
		pendingDeleteKey = null;
		loadError = null;
		manualSemesterId = nextId;

		if (nextId !== activeSemesterId && !otherSemesterCache[nextId]) {
			void loadSemesterIntoModal(nextId);
		}
	}

	function updateInactiveSnapshot(
		semesterId: string,
		updater: (current: SemesterSnapshot) => SemesterSnapshot,
	) {
		const current = otherSemesterCache[semesterId];
		if (!current) return;
		otherSemesterCache = {
			...otherSemesterCache,
			[semesterId]: updater(current),
		};
		onInvalidateSemester?.(semesterId);
	}

	function handleSlotMark(slot: CalendarSlotItem, status: AttendanceStatus) {
		if (isViewingActiveSemester) {
			onMark(slot, status);
			return;
		}
		const semId = selectedSemesterId;
		if (!semId) return;
		const nowIso = new Date().toISOString();
		updateInactiveSnapshot(semId, (cur) => ({
			...cur,
			records: [
				...cur.records.filter(
					(r) =>
						!(
							r.scheduleId === slot.scheduleId &&
							r.date === slot.date
						),
				),
				{
					courseId: slot.courseId,
					scheduleId: slot.scheduleId,
					date: slot.date,
					status,
					updatedAt: nowIso,
				},
			],
		}));
		enqueueDbSave(
			() =>
				markAttendanceApi({
					scheduleId: slot.scheduleId,
					date: slot.date,
					status,
				}),
			attendanceSaveKey(slot.scheduleId, slot.date),
		);
	}

	function handleSlotUnmark(slot: CalendarSlotItem) {
		if (isViewingActiveSemester) {
			onUnmark(slot);
			return;
		}
		const semId = selectedSemesterId;
		if (!semId) return;
		updateInactiveSnapshot(semId, (cur) => ({
			...cur,
			records: cur.records.filter(
				(r) =>
					!(r.scheduleId === slot.scheduleId && r.date === slot.date),
			),
		}));
		enqueueDbSave(
			() =>
				unmarkAttendanceApi({
					scheduleId: slot.scheduleId,
					date: slot.date,
				}),
			attendanceSaveKey(slot.scheduleId, slot.date),
		);
	}

	function handleSlotReschedule(slot: CalendarSlotItem, targetDate: string) {
		if (isViewingActiveSemester) {
			onReschedule(slot, targetDate);
			return;
		}
		const semId = selectedSemesterId;
		if (!semId) return;
		const compScheduleId = crypto.randomUUID();
		const nowIso = new Date().toISOString();
		const compSchedule: ScheduleSlotDTO = {
			id: compScheduleId,
			courseId: slot.courseId,
			scheduleType: "AD_HOC",
			day: null,
			specificDate: targetDate,
			startTime: slot.startTime,
			endTime: slot.endTime,
		};
		updateInactiveSnapshot(semId, (cur) => ({
			...cur,
			rawCourses: cur.rawCourses.map((c) =>
				c.id === slot.courseId
					? { ...c, schedules: [...c.schedules, compSchedule] }
					: c,
			),
			records: [
				...cur.records.filter(
					(r) =>
						!(
							r.scheduleId === slot.scheduleId &&
							r.date === slot.date
						),
				),
				{
					courseId: slot.courseId,
					scheduleId: slot.scheduleId,
					date: slot.date,
					status: "CANCELLED",
					updatedAt: nowIso,
				},
			],
		}));
		enqueueDbSave(
			() =>
				rescheduleClassApi({
					compScheduleId,
					scheduleId: slot.scheduleId,
					sourceDate: slot.date,
					targetDate,
					startTime: slot.startTime,
					endTime: slot.endTime,
				}),
			[
				attendanceSaveKey(slot.scheduleId, slot.date),
				scheduleSaveKey(compScheduleId),
			],
		);
	}

	function handleSlotDeleteComp(scheduleId: string) {
		if (isViewingActiveSemester) {
			onDeleteComp(scheduleId);
			return;
		}
		const semId = selectedSemesterId;
		if (!semId) return;
		const snap = otherSemesterCache[semId];
		const droppedRecords =
			snap?.records.filter((r) => r.scheduleId === scheduleId) ?? [];
		const droppedNotes =
			snap?.notes.filter((n) => n.scheduleId === scheduleId) ?? [];
		updateInactiveSnapshot(semId, (cur) => ({
			...cur,
			rawCourses: cur.rawCourses.map((c) => ({
				...c,
				schedules: c.schedules.filter((s) => s.id !== scheduleId),
			})),
			records: cur.records.filter((r) => r.scheduleId !== scheduleId),
			notes: cur.notes.filter((n) => n.scheduleId !== scheduleId),
		}));
		enqueueDbSave(
			() => deleteCompScheduleApi(scheduleId),
			[
				scheduleSaveKey(scheduleId),
				...droppedRecords.map((r) =>
					attendanceSaveKey(r.scheduleId, r.date),
				),
				...droppedNotes.map((n) => noteSaveKey(n.scheduleId, n.date)),
			],
		);
	}

	function handleSlotSaveNote(slot: CalendarSlotItem, rawNote: string) {
		if (isViewingActiveSemester) {
			onSaveNote(slot, rawNote);
			return;
		}
		const semId = selectedSemesterId;
		if (!semId) return;
		const trimmed = rawNote.trim();
		const nowIso = new Date().toISOString();
		updateInactiveSnapshot(semId, (cur) => ({
			...cur,
			notes: [
				...cur.notes.filter(
					(n) =>
						!(
							n.scheduleId === slot.scheduleId &&
							n.date === slot.date
						),
				),
				...(trimmed
					? [
							{
								courseId: slot.courseId,
								scheduleId: slot.scheduleId,
								date: slot.date,
								note: trimmed,
								updatedAt: nowIso,
							},
						]
					: []),
			],
		}));
		enqueueDbSave(
			() =>
				trimmed
					? saveClassNoteApi({
							scheduleId: slot.scheduleId,
							date: slot.date,
							note: trimmed,
						})
					: deleteClassNoteApi({
							scheduleId: slot.scheduleId,
							date: slot.date,
						}),
			noteSaveKey(slot.scheduleId, slot.date),
		);
	}

	function handleDayBulkMark(
		date: string,
		slots: CalendarSlotItem[],
		status: AttendanceStatus,
	) {
		if (isViewingActiveSemester) {
			onBulkMarkDay(date, slots, status);
			return;
		}
		const semId = selectedSemesterId;
		if (!semId || slots.length === 0) return;
		const targets = slots.filter((s) => s.status !== status);
		if (targets.length === 0) return;
		const nowIso = new Date().toISOString();
		const targetIds = new Set(targets.map((s) => s.scheduleId));
		updateInactiveSnapshot(semId, (cur) => ({
			...cur,
			records: [
				...cur.records.filter(
					(r) => !(r.date === date && targetIds.has(r.scheduleId)),
				),
				...targets.map((s) => ({
					courseId: s.courseId,
					scheduleId: s.scheduleId,
					date,
					status,
					updatedAt: nowIso,
				})),
			],
		}));
		enqueueDbSave(
			() =>
				bulkMarkDayAttendanceApi({
					semesterId: semId,
					date,
					scheduleIds: targets.map((s) => s.scheduleId),
					status,
				}),
			targets.map((s) => attendanceSaveKey(s.scheduleId, date)),
		);
	}

	function handleDayBulkUnmark(date: string, slots: CalendarSlotItem[]) {
		if (isViewingActiveSemester) {
			onBulkUnmarkDay(date, slots);
			return;
		}
		const semId = selectedSemesterId;
		if (!semId || slots.length === 0) return;
		const targetIds = new Set(slots.map((s) => s.scheduleId));
		updateInactiveSnapshot(semId, (cur) => ({
			...cur,
			records: cur.records.filter(
				(r) => !(r.date === date && targetIds.has(r.scheduleId)),
			),
		}));
		enqueueDbSave(
			() =>
				bulkUnmarkDayAttendanceApi({
					semesterId: semId,
					date,
					scheduleIds: slots.map((s) => s.scheduleId),
				}),
			slots.map((s) => attendanceSaveKey(s.scheduleId, date)),
		);
	}

	function handleDaySaveNote(date: string, rawNote: string) {
		if (isViewingActiveSemester) {
			onSaveDayNote(date, rawNote);
			return;
		}
		const semId = selectedSemesterId;
		if (!semId) return;
		const trimmed = rawNote.trim();
		const nowIso = new Date().toISOString();
		updateInactiveSnapshot(semId, (cur) => ({
			...cur,
			dayNotes: [
				...cur.dayNotes.filter(
					(n) => !(n.semesterId === semId && n.date === date),
				),
				...(trimmed
					? [
							{
								semesterId: semId,
								date,
								note: trimmed,
								updatedAt: nowIso,
							},
						]
					: []),
			],
		}));
		enqueueDbSave(
			() =>
				trimmed
					? saveDayNoteApi({
							semesterId: semId,
							date,
							note: trimmed,
						})
					: deleteDayNoteApi({
							semesterId: semId,
							date,
						}),
			`day-note:${semId}:${date}`,
		);
	}

	function openModalForEntry(entry: NoteListItem) {
		pendingDeleteKey = null;
		activeModal =
			entry.kind === "day"
				? { kind: "day", date: entry.date }
				: { kind: "class", id: entry.id };
	}

	function confirmDeleteNote(entry: NoteListItem) {
		pendingDeleteKey = null;
		if (entry.kind === "day") {
			handleDaySaveNote(entry.date, "");
			showActivityToast("Day note deleted");
			return;
		}
		handleSlotSaveNote(entry.slot, "");
		showActivityToast("Note deleted");
	}

	function handleWindowKeydown(e: KeyboardEvent) {
		if (e.key !== "Escape") return;
		if (activeClassModalEntry || activeDayModalEntry) {
			return;
		}
		if (pendingDeleteEntry) {
			e.stopImmediatePropagation();
			pendingDeleteKey = null;
			return;
		}
		onClose();
	}
</script>

<svelte:window onkeydown={handleWindowKeydown} />

<div
	use:lockScroll
	transition:fade={{ duration: 160 }}
	class="fixed inset-0 z-50 bg-backdrop backdrop-blur-[1px] flex items-center justify-center max-[419px]:p-0 p-4 overscroll-contain"
	onclick={(e) => {
		if (e.target === e.currentTarget && !hasChildModal) onClose();
	}}
	role="presentation"
>
	<div
		use:modalSwipeClose={{ onClose, enabled: !hasChildModal }}
		in:scale={{
			start: 0.94,
			duration: 200,
			opacity: 0,
			easing: cubicOut,
		}}
		out:modalExitTransition
		class="notes-modal-card paper-card w-full max-w-2xl max-h-[calc(100dvh-2rem)] flex flex-col bg-surface-raised p-4 sm:p-6 overflow-hidden"
		role="dialog"
		aria-modal="true"
		tabindex="-1"
		aria-labelledby="notes-modal-title"
	>
		<!-- Header -->
		<div
			data-modal-titlebar
			class="shrink-0 flex items-center justify-between gap-3 pb-3 border-b border-dashed border-edge-subtle"
		>
			<div class="min-w-0">
				<h2
					id="notes-modal-title"
					class="text-lg font-extrabold text-ink leading-tight truncate"
				>
					Notes
				</h2>
				<p class="text-xs text-ink-muted truncate">
					{selectedSemester?.name ?? "No active semester"}
				</p>
			</div>

			<div class="flex items-center gap-2 shrink-0">
				{#if semesters.length > 1}
					<select
						value={selectedSemesterId ?? ""}
						onchange={handleSemesterChange}
						aria-label="Filter by semester"
						class="px-2.5 py-1.5 rounded-xl border-[1.5px] border-edge bg-surface text-[13px] font-bold text-ink max-w-36 sm:max-w-44"
					>
						{#each semesters as sem (sem.id)}
							<option value={sem.id}>{sem.name}</option>
						{/each}
					</select>
				{/if}

				<button
					type="button"
					onclick={onClose}
					class="paper-btn p-1.5 rounded-xl bg-surface hover:bg-surface-subtle-hover shrink-0"
					aria-label="Close notes"
				>
					<X class="w-4 h-4" />
				</button>
			</div>
		</div>

		{#if !isLoadingSelected && !loadError && allEntries.length > 0}
			<!-- Search & Horizontal Scrollable Filter Pills -->
			<div class="shrink-0 pt-3 pb-2 space-y-2.5">
				<div class="relative">
					<Search
						class="w-3.5 h-3.5 text-ink-subtle absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
					/>
					<input
						type="text"
						bind:value={searchQuery}
						placeholder="Search notes, courses, or dates..."
						aria-label="Search notes"
						class="w-full pl-8 pr-8 py-2 rounded-xl border-[1.5px] border-edge bg-surface text-[13px] text-ink focus:outline-none focus:ring-2 focus:ring-edge"
					/>
					{#if searchQuery.length > 0}
						<button
							type="button"
							onclick={() => (searchQuery = "")}
							class="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 rounded text-ink-subtle hover:text-ink-hover cursor-pointer"
							aria-label="Clear search"
						>
							<X class="w-3.5 h-3.5" />
						</button>
					{/if}
				</div>

				{#if filterCategoryCount > 1}
					<div
						class="flex flex-nowrap items-center gap-1.5 overflow-x-auto overflow-y-hidden py-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
					>
						<button
							type="button"
							onclick={() => (selectedFilter = "ALL")}
							class="paper-btn shrink-0 whitespace-nowrap px-2.5 py-1 rounded-xl text-[12.5px] font-extrabold transition-colors cursor-pointer {selectedFilter ===
							'ALL'
								? 'bg-od text-ink dark-neutral-active'
								: 'bg-surface hover:bg-surface-subtle-hover text-ink-secondary'}"
						>
							All <span
								class="font-mono-num text-[11.5px] opacity-75"
							>
								({allEntries.length})
							</span>
						</button>

						{#if allDayEntries.length > 0}
							{@const daySelected = selectedFilter === "DAY"}
							<button
								type="button"
								onclick={() =>
									(selectedFilter = daySelected
										? "ALL"
										: "DAY")}
								class="paper-btn shrink-0 whitespace-nowrap px-2.5 py-1 rounded-xl text-[12.5px] font-extrabold inline-flex items-center gap-1.5 transition-colors cursor-pointer {daySelected
									? 'bg-od-soft text-ink dark-neutral-active'
									: 'bg-surface hover:bg-surface-subtle-hover text-ink-strong'}"
							>
								<span
									class="w-3.5 h-3.5 rounded border border-edge bg-surface-warm flex items-center justify-center shrink-0"
								>
									<CalendarDays
										class="w-2.5 h-2.5 text-ink"
									/>
								</span>
								<span>Day Notes</span>
								<span
									class="font-mono-num text-[11.5px] opacity-75"
								>
									({allDayEntries.length})
								</span>
							</button>
						{/if}

						{#each coursesWithNotes as course (course.courseId)}
							{@const selected =
								selectedFilter === course.courseId}
							{@const chipColor = getThemedCourseColor(
								course.courseColor,
								isDark,
							)}
							<button
								type="button"
								onclick={() =>
									(selectedFilter = selected
										? "ALL"
										: course.courseId)}
								class="paper-btn shrink-0 whitespace-nowrap px-2.5 py-1 rounded-xl text-[12.5px] font-extrabold inline-flex items-center gap-1.5 transition-colors cursor-pointer {selected
									? 'text-ink'
									: 'bg-surface hover:bg-surface-subtle-hover text-ink-strong'}"
								style={selected
									? `background-color: ${chipColor};`
									: undefined}
							>
								<span
									class="w-3.5 h-3.5 rounded border border-edge flex items-center justify-center shrink-0"
									style="background-color: {chipColor};"
								>
									<CourseIcon
										name={course.courseIcon}
										class="w-2.5 h-2.5 text-ink"
									/>
								</span>
								<span class="truncate max-w-40">
									{course.courseName}
								</span>
								<span
									class="font-mono-num text-[11.5px] opacity-75"
								>
									({course.count})
								</span>
							</button>
						{/each}
					</div>
				{/if}
			</div>
		{/if}

		<!-- Scrollable Body -->
		<div
			class="flex-1 min-h-0 overflow-y-auto overscroll-contain pt-2 pb-1 px-0.5"
		>
			{#if isLoadingSelected}
				<div class="py-12 text-center">
					<p class="text-[13px] font-bold text-ink-subtle">
						Loading notes...
					</p>
				</div>
			{:else if loadError}
				<div class="py-10 text-center space-y-2.5">
					<p class="text-[13px] font-extrabold text-absent-text">
						{loadError}
					</p>
					{#if selectedSemesterId}
						<button
							type="button"
							onclick={() =>
								loadSemesterIntoModal(selectedSemesterId)}
							class="paper-btn px-3 py-1.5 rounded-xl bg-surface hover:bg-surface-subtle-hover text-[13px] font-extrabold text-ink cursor-pointer"
						>
							Retry
						</button>
					{/if}
				</div>
			{:else if allEntries.length === 0}
				<div class="py-8 sm:py-10 text-center space-y-3">
					<div
						class="w-12 h-12 mx-auto rounded-2xl border-[1.5px] border-edge flex items-center justify-center"
					>
						<StickyNote class="w-6 h-6 text-ink-secondary" />
					</div>
					<div class="space-y-1 max-w-sm mx-auto">
						<h3 class="text-sm font-extrabold text-ink">
							No notes in {selectedSemester?.name ??
								"this semester"} yet
						</h3>
						<p class="text-[13px] text-ink-muted leading-relaxed">
							Open any class or tap a day header in the Time
							Table, tap
							<span class="font-bold text-ink-strong">More</span>,
							and save a note — it will show up here.
						</p>
					</div>
				</div>
			{:else if filteredEntries.length === 0}
				<div class="py-10 text-center space-y-2.5">
					<p class="text-[13px] font-extrabold text-ink-strong">
						No notes match your filter
					</p>
					<button
						type="button"
						onclick={() => {
							searchQuery = "";
							selectedFilter = "ALL";
						}}
						class="paper-btn px-3 py-1.5 rounded-xl bg-surface hover:bg-surface-subtle-hover text-[13px] font-extrabold text-ink cursor-pointer"
					>
						Reset filters
					</button>
				</div>
			{:else}
				<div class="space-y-5">
					{#each groupedDateEntries as group (group.date)}
						{@const dayOfWeek = getDayOfWeekFromIso(group.date)}
						{@const shortDate = formatShortDate(group.date)}
						<section class="space-y-2">
							<div class="flex items-center gap-2.5 px-0.5">
								<h3
									class="text-[13px] font-extrabold text-ink-muted font-mono-num shrink-0"
								>
									{shortDate}, {DAY_FULL_LABELS[dayOfWeek]}
								</h3>
								<div
									class="flex-1 border-t border-dashed border-edge-subtle"
									aria-hidden="true"
								></div>
							</div>

							<div class="space-y-2.5">
								{#each group.entries as entry (entry.id)}
									{@render noteCard(entry)}
								{/each}
							</div>
						</section>
					{/each}
				</div>
			{/if}
		</div>
	</div>
</div>

{#snippet noteCard(entry: NoteListItem)}
	{@const shortDate = formatShortDate(entry.date)}
	{@const editAriaLabel =
		entry.kind === "day"
			? `Edit day note for ${shortDate}`
			: `Edit note for ${entry.slot.courseName} on ${shortDate}`}
	{@const deleteAriaLabel =
		entry.kind === "day"
			? `Delete day note for ${shortDate}`
			: `Delete note for ${entry.slot.courseName} on ${shortDate}`}
	<article class="paper-card-sm bg-surface-raised p-3.5 sm:p-4 space-y-2.5">
		<div class="flex items-start justify-between gap-2">
			{#if entry.kind === "day"}
				{@const badge = dayStatusBadge(entry.slots)}
				<div class="flex items-center gap-2.5 min-w-0 flex-1">
					<span
						class="w-7 h-7 rounded-lg border border-edge bg-surface-warm flex items-center justify-center shrink-0"
					>
						<CalendarDays class="w-3.5 h-3.5 text-ink" />
					</span>

					<div class="min-w-0">
						<div class="flex flex-wrap items-center gap-1.5">
							<h4
								class="text-[13.5px] font-extrabold text-ink truncate"
							>
								Day Note
							</h4>
							<span
								class="px-2 py-0.5 rounded-full border border-edge text-[11.5px] font-extrabold leading-none {badge.classes}"
							>
								{badge.label}
							</span>
						</div>
						{#if entry.slots.length > 0}
							<p
								class="text-[12.5px] font-medium text-ink-muted mt-0.5 font-mono-num"
							>
								{entry.slots.length}
								{entry.slots.length === 1 ? "class" : "classes"}
							</p>
						{/if}
					</div>
				</div>
			{:else}
				{@const slot = entry.slot}
				{@const badge = slotStatusBadge(slot.status)}
				{@const courseColor = getThemedCourseColor(
					slot.courseColor,
					isDark,
				)}
				<div class="flex items-center gap-2.5 min-w-0 flex-1">
					<span
						class="w-7 h-7 rounded-lg border border-edge flex items-center justify-center shrink-0"
						style="background-color: {courseColor};"
					>
						<CourseIcon
							name={slot.courseIcon}
							class="w-3.5 h-3.5 text-ink"
						/>
					</span>

					<div class="min-w-0">
						<div class="flex flex-wrap items-center gap-1.5">
							<h4
								class="text-[13.5px] font-extrabold text-ink truncate"
							>
								{slot.courseName}
							</h4>
							<span
								class="px-2 py-0.5 rounded-full border border-edge text-[11.5px] font-extrabold leading-none {badge.classes}"
							>
								{badge.label}
							</span>
							{#if slot.scheduleType === "AD_HOC"}
								<span
									class="text-[11.5px] font-bold text-ink-muted"
								>
									(comp)
								</span>
							{/if}
						</div>
						{#if slot.startTime}
							<p
								class="text-[12.5px] font-medium text-ink-muted mt-0.5 font-mono-num"
							>
								{formatTimeShort(slot.startTime)}
							</p>
						{/if}
					</div>
				</div>
			{/if}

			<div class="flex items-center gap-0.5 shrink-0 -mt-1 -mr-1">
				<button
					type="button"
					onclick={() => openModalForEntry(entry)}
					class="p-1.5 rounded-lg text-ink-muted hover:text-ink-hover hover:bg-surface-subtle-hover transition-colors cursor-pointer"
					title={entry.kind === "day"
						? "Edit day note or attendance"
						: "Edit note or attendance"}
					aria-label={editAriaLabel}
				>
					<Pencil class="w-3.5 h-3.5" />
				</button>

				<button
					type="button"
					onclick={() => {
						activeModal = null;
						pendingDeleteKey = entry.id;
					}}
					class="notes-delete-btn p-1.5 rounded-lg transition-colors cursor-pointer"
					title="Delete note"
					aria-label={deleteAriaLabel}
				>
					<Trash2 class="w-3.5 h-3.5" />
				</button>
			</div>
		</div>

		<div
			class="w-full text-left rounded-xl border border-edge-soft bg-od-subtle px-3 py-2.5"
		>
			<p
				class="text-[13px] leading-relaxed font-medium text-ink whitespace-pre-wrap break-words"
			>
				{entry.note}
			</p>
		</div>
	</article>
{/snippet}

{#if activeClassModalEntry}
	<SlotOptionsModal
		slot={activeClassModalEntry.slot}
		onClose={() => (activeModal = null)}
		onMark={handleSlotMark}
		onUnmark={handleSlotUnmark}
		onReschedule={handleSlotReschedule}
		onDeleteComp={handleSlotDeleteComp}
		onUndoActivity={isViewingActiveSemester ? onUndoActivity : undefined}
		onSaveNote={(slot, nextNote) => {
			const trimmed = nextNote.trim();
			handleSlotSaveNote(slot, nextNote);
			if (!trimmed) {
				showActivityToast("Note deleted");
			}
		}}
	/>
{:else if activeDayModalEntry}
	<DayOptionsModal
		date={activeDayModalEntry.date}
		slots={activeDayModalEntry.slots}
		dayNote={activeDayModalEntry.note}
		onClose={() => (activeModal = null)}
		onBulkMark={handleDayBulkMark}
		onBulkUnmark={handleDayBulkUnmark}
		onUndoActivity={isViewingActiveSemester ? onUndoActivity : undefined}
		onSaveNote={(date, nextNote) => {
			const trimmed = nextNote.trim();
			handleDaySaveNote(date, nextNote);
			if (!trimmed) {
				showActivityToast("Day note deleted");
			}
		}}
	/>
{/if}

{#if pendingDeleteEntry}
	{@const deleteDate = formatShortDate(pendingDeleteEntry.date)}
	<div
		use:portal
		use:lockScroll
		transition:fade={{ duration: 160 }}
		class="fixed inset-0 z-[10000] bg-backdrop backdrop-blur-[1px] flex items-center justify-center p-4 overflow-y-auto overscroll-contain"
		onclick={(e) => {
			if (e.target === e.currentTarget) pendingDeleteKey = null;
		}}
		role="presentation"
	>
		<div
			transition:scale={{
				start: 0.94,
				duration: 200,
				opacity: 0,
				easing: cubicOut,
			}}
			class="paper-card w-full max-w-sm bg-surface-raised p-5 space-y-4"
			role="dialog"
			aria-modal="true"
			tabindex="-1"
			aria-labelledby="delete-note-title"
		>
			<div class="flex items-start justify-between gap-3">
				<div class="min-w-0">
					<h3
						id="delete-note-title"
						class="text-base font-extrabold text-ink leading-tight"
					>
						{pendingDeleteEntry.kind === "day"
							? "Delete day note?"
							: "Delete note?"}
					</h3>
					<p class="text-[13px] text-ink-muted mt-1.5 leading-relaxed">
						{#if pendingDeleteEntry.kind === "day"}
							Remove the day note for
							<span class="font-bold text-ink-strong font-mono-num">
								{deleteDate}
							</span>?
						{:else}
							Remove the note for
							<span class="font-bold text-ink-strong">
								{pendingDeleteEntry.slot.courseName}
							</span>
							on
							<span class="font-bold text-ink-strong font-mono-num">
								{deleteDate}
							</span>?
						{/if}
					</p>
				</div>
				<button
					type="button"
					onclick={() => (pendingDeleteKey = null)}
					class="p-1 rounded-lg text-ink-subtle hover:text-ink-hover hover:bg-surface-subtle-hover shrink-0"
					aria-label="Close delete confirmation"
				>
					<X class="w-4 h-4" />
				</button>
			</div>

			<div class="flex items-center justify-end gap-2 pt-1">
				<button
					type="button"
					onclick={() => (pendingDeleteKey = null)}
					class="paper-btn px-3.5 py-2 rounded-xl bg-surface hover:bg-surface-muted-hover text-[13px] font-bold text-ink-strong"
				>
					Cancel
				</button>
				<button
					type="button"
					onclick={() => confirmDeleteNote(pendingDeleteEntry)}
					class="paper-btn px-4 py-2 rounded-xl bg-absent hover:bg-absent-hover text-[13px] font-extrabold text-absent-ink"
				>
					Delete
				</button>
			</div>
		</div>
	</div>
{/if}

<style>
	@media (max-width: 419px) {
		.notes-modal-card {
			max-width: 100%;
			height: 100vh;
			height: 100dvh;
			max-height: 100vh;
			max-height: 100dvh;
			border-radius: 0;
			border-width: 0;
		}
	}
</style>
