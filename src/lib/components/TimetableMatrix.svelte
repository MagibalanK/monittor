<script lang="ts">
	import { onDestroy } from "svelte";
	import { fade, scale } from "svelte/transition";
	import { cubicOut } from "svelte/easing";
	import {
		CalendarPlus,
		Check,
		ChevronLeft,
		ChevronRight,
		MoreVertical,
		Plus,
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
	import { isDesktopHover } from "$lib/stores/inputMode";
	import { resolvedTheme } from "$lib/stores/preferences";
	import type {
		CalendarSlotItem,
		CourseDTO,
		SemesterDTO,
		SlotDisplayStatus,
		WeekColumnDTO,
	} from "$lib/types";
	import type { AttendanceStatus } from "$lib/utils/calculations";
	import { getThemedCourseColor } from "$lib/utils/constants";
	import {
		DAY_LABELS,
		formatDateDDMM,
		formatShortDate,
		formatWeekRange,
		getWeekDays,
	} from "$lib/utils/dates";
	import { modalExitTransition, modalSwipeClose } from "$lib/utils/modalSwipeClose";
	import {
		computeAnchoredPosition,
		dismissOnOutside,
		portal,
	} from "$lib/utils/portal";
	import { lockScroll } from "$lib/utils/scrollLock";
	import { createPopupClickGuard } from "./timetablePopupDismiss";
	import CourseIcon from "./CourseIcon.svelte";
	import DayActionMenu from "./DayActionMenu.svelte";
	import SlotActionMenu from "./SlotActionMenu.svelte";

	let {
		courses,
		activeSemester,
		weekMondayIso,
		todayIso,
		weekColumns,
		timetableSlots,
		dayNotesByDate = {},
		compact = true,
		onNavigateWeek,
		onMark,
		onUnmark,
		onReschedule,
		onAddComp,
		onDeleteComp,
		onSaveNote,
		onBulkMarkDay,
		onBulkUnmarkDay,
		onSaveDayNote,
		onUndoActivity,
		onSelectCourse,
	}: {
		courses: CourseDTO[];
		activeSemester: SemesterDTO | null;
		weekMondayIso: string;
		todayIso: string;
		weekColumns: WeekColumnDTO[];
		timetableSlots: Record<string, CalendarSlotItem[]>;
		dayNotesByDate?: Record<string, string>;
		compact?: boolean;
		onNavigateWeek: (offsetWeeks: number | "today") => void;
		onMark: (slot: CalendarSlotItem, status: AttendanceStatus) => void;
		onUnmark: (slot: CalendarSlotItem) => void;
		onReschedule: (slot: CalendarSlotItem, targetDate: string) => void;
		onAddComp: (payload: {
			courseId: string;
			specificDate: string;
			startTime?: string | null;
			endTime?: string | null;
		}) => void;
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
		onSelectCourse: (course: CourseDTO) => void;
	} = $props();

	let addCompMode = $state(false);
	let multiCellState = $state<{ key: string; anchorEl: HTMLElement } | null>(
		null,
	);
	let multiPopupPos = $state({ left: 12, top: 12, placedAbove: false });
	let multiCellWidth = $state(96);
	let multiLeftOffset = 0;
	let multiPopupEl = $state<HTMLDivElement | null>(null);
	const popupClickGuard = createPopupClickGuard();
	onDestroy(() => popupClickGuard.clear());
	let singleSlotPopup = $state<{
		key: string;
		slot: CalendarSlotItem;
		anchorEl: HTMLElement;
	} | null>(null);
	let dayPopup = $state<{ date: string; anchorEl: HTMLElement } | null>(null);
	let trackedTimetableIds = $state<string[]>([]);

	const activeTimetableIds = $derived(
		resolveActiveScopedUndoIds(
			trackedTimetableIds,
			$activityHistory.undoStack,
			activeSemester?.id ?? null,
		),
	);
	const canTimetableUndo = $derived(
		Boolean(onUndoActivity && activeTimetableIds.length > 0),
	);

	function recordTimetableAction(work: () => void) {
		trackedTimetableIds = recordScopedPush(trackedTimetableIds, work);
	}

	const trackedMark = (slot: CalendarSlotItem, status: AttendanceStatus) =>
		recordTimetableAction(() => onMark(slot, status));
	const trackedUnmark = (slot: CalendarSlotItem) =>
		recordTimetableAction(() => onUnmark(slot));
	const trackedReschedule = (slot: CalendarSlotItem, targetDate: string) =>
		recordTimetableAction(() => onReschedule(slot, targetDate));
	const trackedAddComp = (payload: Parameters<typeof onAddComp>[0]) =>
		recordTimetableAction(() => onAddComp(payload));
	const trackedDeleteComp = (scheduleId: string) =>
		recordTimetableAction(() => onDeleteComp(scheduleId));
	const trackedSaveNote = (slot: CalendarSlotItem, note: string) =>
		recordTimetableAction(() => onSaveNote(slot, note));
	const trackedBulkMarkDay = (
		date: string,
		slots: CalendarSlotItem[],
		status: AttendanceStatus,
	) => recordTimetableAction(() => onBulkMarkDay(date, slots, status));
	const trackedBulkUnmarkDay = (date: string, slots: CalendarSlotItem[]) =>
		recordTimetableAction(() => onBulkUnmarkDay(date, slots));
	const trackedSaveDayNote = (date: string, note: string) =>
		recordTimetableAction(() => onSaveDayNote(date, note));

	function handleNestedModalUndo(activityId: string): boolean | void {
		const res = onUndoActivity?.(activityId);
		if (res !== false) {
			trackedTimetableIds = trackedTimetableIds.filter(
				(id) => id !== activityId,
			);
		}
		return res;
	}

	function handleTimetableUndo() {
		singleSlotPopup = null;
		multiCellState = null;
		dayPopup = null;
		trackedTimetableIds = undoLatestScopedActivity(
			trackedTimetableIds,
			activeTimetableIds,
			onUndoActivity,
		);
	}

	function slotsForDate(date: string): CalendarSlotItem[] {
		return courses.flatMap(
			(course) => timetableSlots[`${course.id}:${date}`] ?? [],
		);
	}

	const activeSingleSlot = $derived.by(() => {
		if (!singleSlotPopup) return null;
		const target = singleSlotPopup.slot;
		const slots = timetableSlots[`${target.courseId}:${target.date}`] ?? [];
		return (
			slots.find(
				(s) =>
					s.scheduleId === target.scheduleId &&
					s.date === target.date,
			) ?? target
		);
	});

	let compTarget = $state<{ course: CourseDTO; date: string } | null>(null);
	let compStartTime = $state("");
	let compEndTime = $state("");

	const displayColumns = $derived.by((): WeekColumnDTO[] => {
		if (!addCompMode) return weekColumns;
		const existingByDate = new Map(weekColumns.map((c) => [c.date, c]));
		return getWeekDays(weekMondayIso).map(({ day, date }) => {
			const existing = existingByDate.get(date);
			if (existing) return existing;
			return {
				day,
				date,
				isWeekend: day === "SAT" || day === "SUN",
				isToday: date === todayIso,
				isOutsideSemester: activeSemester
					? date < activeSemester.startDate ||
						date > activeSemester.endDate
					: false,
			};
		});
	});

	const weekLabel = $derived(formatWeekRange(weekMondayIso));

	const multiCellSlots = $derived.by(() => {
		if (!multiCellState) return null;
		const slots = timetableSlots[multiCellState.key] ?? [];
		if (slots.length <= 1) return null;
		return slots;
	});

	// Auto-close multi-cell popup if deletions shrink it to <= 1 slot
	$effect(() => {
		if (multiCellState && !multiCellSlots) {
			multiCellState = null;
		}
	});

	function refreshMultiPos() {
		if (!multiCellState || !multiCellSlots) return;
		const cellRect = multiCellState.anchorEl.getBoundingClientRect();
		const cellW = Math.max(48, Math.round(cellRect.width));
		const estHeight = Math.min(320, multiCellSlots.length * 56 + 16);
		const nextPos = computeAnchoredPosition(
			multiCellState.anchorEl,
			cellW + 12,
			estHeight,
		);
		// Compute offset from the local nextPos before assigning state so the $effect never reads multiPopupPos after writing it.
		multiLeftOffset = nextPos.left - cellRect.left;
		multiCellWidth = cellW;
		multiPopupPos = nextPos;
	}

	function followMultiAnchor() {
		if (
			!multiCellState ||
			!multiCellSlots ||
			typeof window === "undefined"
		) {
			return;
		}
		const rect = multiCellState.anchorEl.getBoundingClientRect();
		const height =
			multiPopupEl?.offsetHeight ||
			Math.min(320, multiCellSlots.length * 56 + 16);
		multiPopupPos = {
			left: rect.left + multiLeftOffset,
			top: multiPopupPos.placedAbove
				? rect.top - 6 - height
				: rect.bottom + 6,
			placedAbove: multiPopupPos.placedAbove,
		};
	}

	$effect(() => {
		if (!multiCellState || !multiCellSlots) return;
		refreshMultiPos();
	});

	function blockColorClass(status: SlotDisplayStatus): string {
		switch (status) {
			case "ATTENDED":
				return "bg-present";
			case "ABSENT":
				return "bg-absent";
			case "OD":
				return "bg-od";
			case "CANCELLED":
				return "striped-cancelled";
			default:
				return "bg-surface-track";
		}
	}

	function cellSummary(course: CourseDTO, slots: CalendarSlotItem[]): string {
		const active = slots.filter((s) => s.status !== "CANCELLED");
		if (active.length === 0) return "Cancelled";
		const presentCount = active.filter(
			(s) =>
				s.status === "ATTENDED" ||
				(s.status === "OD" && course.odIsPresent),
		).length;
		return `${presentCount} / ${active.length}`;
	}

	function hasAnyOpenActionMenu(insideMultiChooser = false): boolean {
		if (singleSlotPopup || dayPopup) return true;
		if (!insideMultiChooser && multiCellState) return true;
		if (
			typeof document !== "undefined" &&
			document.querySelector("[data-slot-action-menu], [data-day-action-menu]")
		) {
			return true;
		}
		return false;
	}

	function handleCellPointerDown(insideMultiChooser = false) {
		popupClickGuard.onPointerDown(
			hasAnyOpenActionMenu(insideMultiChooser),
		);
	}

	function openCellInteraction(
		key: string,
		slots: CalendarSlotItem[],
		anchorEl: HTMLElement,
	) {
		if (popupClickGuard.consumeSuppressedClick()) return;
		dayPopup = null;
		if (slots.length === 1) {
			if (!key.startsWith("multi:")) {
				multiCellState = null;
			}
			singleSlotPopup =
				singleSlotPopup?.key === key
					? null
					: { key, slot: slots[0], anchorEl };
		} else if (slots.length > 1) {
			singleSlotPopup = null;
			multiCellState =
				multiCellState?.key === key ? null : { key, anchorEl };
		}
	}

	function openCompPrompt(course: CourseDTO, date: string) {
		compTarget = { course, date };
		compStartTime = "";
		compEndTime = "";
	}

	function submitComp(e: SubmitEvent) {
		e.preventDefault();
		if (!compTarget) return;
		if (compStartTime && compEndTime && compEndTime < compStartTime) return;
		const target = compTarget;
		const startTime = compStartTime || null;
		const endTime = compEndTime || null;
		compTarget = null;
		addCompMode = false;
		trackedAddComp({
			courseId: target.course.id,
			specificDate: target.date,
			startTime,
			endTime,
		});
	}
	function hasSlotNote(slot: CalendarSlotItem): boolean {
		return Boolean(slot.note && slot.note.trim().length > 0);
	}

	function statusIconColorClass(status: SlotDisplayStatus): string {
		switch (status) {
			case "ATTENDED":
				return "text-present-ink opacity-85";
			case "ABSENT":
				return "text-absent-ink opacity-85";
			case "OD":
				return "text-od-ink opacity-85";
			default:
				return "text-ink-muted opacity-75";
		}
	}
</script>

<svelte:window
	onresize={refreshMultiPos}
	onpointerup={() => popupClickGuard.onPointerEnd()}
	onpointercancel={() => popupClickGuard.onPointerEnd()}
	onkeydown={(e) => {
		popupClickGuard.onKeyDown(e.key);
		if (e.key === "Escape") {
			if (compTarget) compTarget = null;
			else if (singleSlotPopup) singleSlotPopup = null;
			else if (multiCellState) multiCellState = null;
			else if (dayPopup) dayPopup = null;
		}
	}}
/>

{#snippet slotStatusIcon(status: SlotDisplayStatus, isCompact: boolean)}
	{@const iconSize = isCompact ? "w-3.5 h-3.5" : "w-4 h-4"}
	{@const iconClass = `${iconSize} ${statusIconColorClass(status)} pointer-events-none`}
	{#if status === "ATTENDED"}
		<Check class={iconClass} strokeWidth={2.25} aria-hidden="true" />
	{:else if status === "ABSENT"}
		<X class={iconClass} strokeWidth={2.25} aria-hidden="true" />
	{:else if status === "OD"}
		<Sprout class={iconClass} strokeWidth={2.25} aria-hidden="true" />
	{:else if status === "NO_DATA"}
		<svg
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			stroke-width="2.25"
			stroke-linecap="round"
			stroke-linejoin="round"
			class={iconClass}
			aria-hidden="true"
		>
			<path d="M8.5 8.5a3.6 3.6 0 0 1 7 1.1c0 2.3-3.5 3.2-3.5 4.2" />
			<path d="M12 18.5h.01" />
		</svg>
	{/if}
{/snippet}

{#snippet noteIndicator(isCompact: boolean)}
	<span
		class="absolute {isCompact
			? 'top-0.5 left-1'
			: 'top-1 left-1.5'} pointer-events-none leading-none text-ink opacity-85"
		title="Has note"
		aria-hidden="true"
	>
		<StickyNote class={isCompact ? "w-2.5 h-2.5" : "w-3 h-3"} />
	</span>
{/snippet}

{#snippet cellHoverActions(
	targetSlot: CalendarSlotItem,
	targetKey: string,
	courseName: string,
	isCompact: boolean,
)}
	<!-- Non-touch hover 3-way split: P | A | Other -->
	<div
		class="absolute inset-0 grid grid-cols-3 opacity-0 group-hover:opacity-100 pointer-events-none group-hover:pointer-events-auto transition-opacity duration-150"
	>
		<button
			type="button"
			onpointerdown={() =>
				handleCellPointerDown(targetKey.startsWith("multi:"))}
			onclick={() => {
				if (popupClickGuard.consumeSuppressedClick()) return;
				trackedMark(targetSlot, "ATTENDED");
			}}
			class="flex items-center justify-center bg-present hover:bg-present-hover text-present-ink font-extrabold leading-none {isCompact
				? 'text-xs'
				: 'text-sm'} cursor-pointer"
			title="Mark Present"
			aria-label="Mark {courseName} Present"
		>
			P
		</button>
		<button
			type="button"
			onpointerdown={() =>
				handleCellPointerDown(targetKey.startsWith("multi:"))}
			onclick={() => {
				if (popupClickGuard.consumeSuppressedClick()) return;
				trackedMark(targetSlot, "ABSENT");
			}}
			class="flex items-center justify-center bg-absent hover:bg-absent-hover text-absent-ink border-x border-edge-soft font-extrabold leading-none {isCompact
				? 'text-xs'
				: 'text-sm'} cursor-pointer"
			title="Mark Absent"
			aria-label="Mark {courseName} Absent"
		>
			A
		</button>
		<button
			type="button"
			onpointerdown={() =>
				handleCellPointerDown(targetKey.startsWith("multi:"))}
			onclick={(e) => {
				const cellWrapper =
					(e.currentTarget as HTMLElement).parentElement
						?.parentElement ?? (e.currentTarget as HTMLElement);
				openCellInteraction(targetKey, [targetSlot], cellWrapper);
			}}
			class="flex items-center justify-center bg-surface-raised hover:bg-od-highlight text-ink cursor-pointer"
			title="Other options"
			aria-label="More options for {courseName}"
		>
			<MoreVertical class={isCompact ? "w-3.5 h-3.5" : "w-4 h-4"} />
		</button>
	</div>
{/snippet}

<section class="space-y-2.5">
	<div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-0.5">
		<div class="flex items-center gap-2.5">
			<div>
				<h2
					class="text-lg font-extrabold tracking-tight text-ink leading-tight"
				>
					Time Table
				</h2>
				<p class="text-xs text-ink-muted font-mono-num">{weekLabel}</p>
			</div>
		</div>

		<div
			class="{activeSemester && courses.length > 0
				? 'w-full min-[500px]:w-auto justify-between min-[500px]:justify-end'
				: 'ml-auto'} flex flex-wrap items-center gap-2"
		>
			{#if activeSemester && courses.length > 0}
				<button
					type="button"
					onclick={() => {
						addCompMode = !addCompMode;
						multiCellState = null;
						singleSlotPopup = null;
						dayPopup = null;
					}}
					class="paper-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-extrabold {addCompMode
						? 'dark-neutral-active'
						: 'bg-surface hover:bg-od-subtle-hover text-ink'}"
				>
					<CalendarPlus class="w-3.5 h-3.5" />
					{addCompMode ? "Done" : "Add Comp"}
				</button>
			{/if}

			<div class="flex items-center gap-2">
				{#if canTimetableUndo}
					<button
						type="button"
						onclick={handleTimetableUndo}
						class="paper-btn p-1.5 rounded-xl bg-surface hover:bg-surface-muted-hover inline-flex items-center justify-center text-ink"
						title="Undo"
						aria-label="Undo last timetable action"
					>
						<Undo2 class="w-4 h-4" />
					</button>
				{/if}

				<div
					class="inline-flex items-center rounded-xl border-[1.5px] border-edge bg-surface overflow-hidden"
				>
					<button
						type="button"
						onclick={() => onNavigateWeek(-1)}
						class="px-2.5 py-1.5 hover:bg-surface-muted-hover border-r border-edge"
						aria-label="Previous week"
					>
						<ChevronLeft class="w-4 h-4" />
					</button>
					<button
						type="button"
						onclick={() => onNavigateWeek("today")}
						class="px-2.5 min-[450px]:px-3 py-1.5 text-xs font-extrabold hover:bg-surface-muted-hover border-r border-edge inline-flex items-center justify-center"
						aria-label="This Week"
						title="This Week"
					>
						<span
							class="min-[450px]:hidden w-3 h-3 rounded-full border-[1.75px] border-edge"
						></span>
						<span class="hidden min-[450px]:inline">This Week</span>
					</button>
					<button
						type="button"
						onclick={() => onNavigateWeek(1)}
						class="px-2.5 py-1.5 hover:bg-surface-muted-hover"
						aria-label="Next week"
					>
						<ChevronRight class="w-4 h-4" />
					</button>
				</div>
			</div>
		</div>
	</div>

	<div class={courses.length > 0 ? "space-y-2.5" : "paper-card p-4 sm:p-6"}>
		{#if courses.length === 0}
			<div
				class="rounded-xl border border-dashed border-edge-subtle bg-surface-muted p-8 text-center"
			>
				<p class="text-xs font-bold text-ink-muted">
					Your weekly timetable will appear here once you add courses
				</p>
			</div>
		{:else}
			<div class="overflow-x-auto {compact ? '' : 'pb-1'}">
				<div
					class={compact
						? "grid gap-[1px] bg-surface-divider min-w-full w-max rounded-2xl border-[1.5px] border-edge overflow-hidden"
						: "grid gap-1.5 w-max"}
					style={compact
						? `grid-template-columns: max-content repeat(${displayColumns.length}, minmax(54px, 1fr));`
						: `min-width: max(100%, 640px); grid-template-columns: max-content repeat(${displayColumns.length}, minmax(92px, 1fr));`}
				>
					<div
						class={compact
							? "px-2 py-1.5 rounded-none bg-surface-warm text-[10px] font-extrabold uppercase tracking-wider text-ink-secondary flex items-center whitespace-nowrap"
							: "px-3 py-2 rounded-xl bg-surface-warm border-[1.5px] border-edge text-[11px] font-extrabold uppercase tracking-wider text-ink-secondary flex items-center whitespace-nowrap"}
					>
						Course
					</div>

					{#each displayColumns as col (col.date)}
						{@const hasDayNote = Boolean(
							dayNotesByDate[col.date]?.trim(),
						)}
						{@const isDayHighlighted = dayPopup?.date === col.date}
						<button
							type="button"
							disabled={addCompMode || !activeSemester}
							onpointerdown={() => handleCellPointerDown(false)}
							onclick={(e) => {
								if (addCompMode || !activeSemester) return;
								if (popupClickGuard.consumeSuppressedClick()) return;
								singleSlotPopup = null;
								multiCellState = null;
								dayPopup =
									dayPopup?.date === col.date
										? null
										: {
												date: col.date,
												anchorEl: e.currentTarget,
											};
							}}
							title={addCompMode || !activeSemester
								? undefined
								: `Day options for ${formatShortDate(col.date)}`}
							aria-label="Day options for {DAY_LABELS[col.day]}, {formatShortDate(col.date)}"
							aria-expanded={isDayHighlighted}
							class="relative {compact
								? 'px-0.5 py-1.5 rounded-none leading-tight'
								: 'px-2 py-2 rounded-xl border-[1.5px] border-edge'} text-center transition {col.isToday
								? 'bg-info-highlight'
								: col.isWeekend
									? 'bg-od-soft dark-neutral-weekend'
									: 'bg-surface-warm'} {!addCompMode &&
							activeSemester
								? 'cursor-pointer hover:brightness-95'
								: ''} {isDayHighlighted
								? 'ring-2 ring-ink-ring ring-offset-1 ring-offset-surface-raised z-10'
								: ''}"
						>
							{#if hasDayNote}
								<span
									class="absolute {compact
										? 'top-0.5 left-0.5'
										: 'top-1 left-1.5'} pointer-events-none leading-none text-ink-secondary"
									title="Has day note"
									aria-hidden="true"
								>
									<StickyNote
										class={compact
											? "w-2.5 h-2.5"
											: "w-3 h-3"}
									/>
								</span>
							{/if}
							<p
								class="{compact
									? 'text-[10px]'
									: 'text-xs'} font-extrabold text-ink"
							>
								{DAY_LABELS[col.day]}
							</p>
							<p
								class="{compact
									? 'text-[9px]'
									: 'text-[10px]'} font-mono-num text-ink-muted whitespace-nowrap"
							>
								{formatDateDDMM(col.date)}
							</p>
						</button>
					{/each}

					{#each courses as course (course.id)}
						{#if compact}
							<button
								type="button"
								onclick={() => onSelectCourse(course)}
								class="rounded-none bg-surface hover:bg-surface-muted-hover text-left flex flex-col justify-center px-2 py-1.5 cursor-pointer transition-colors"
								title="View {course.name} details"
								aria-label="View {course.name} details"
							>
								<p
									class="text-[11px] leading-tight font-extrabold text-ink whitespace-nowrap"
								>
									{course.name}
								</p>
							</button>
						{:else}
							<button
								type="button"
								onclick={() => onSelectCourse(course)}
								class="w-full rounded-xl border-[1.5px] border-edge bg-surface hover:bg-surface-muted-hover flex items-center gap-2 px-3 py-2.5 text-left transition-colors cursor-pointer"
								title="View {course.name} details"
								aria-label="View {course.name} details"
							>
								<span
									class="w-6 h-6 rounded-lg border border-edge flex items-center justify-center shrink-0"
									style="background-color: {getThemedCourseColor(
										course.color,
										$resolvedTheme === 'dark',
									)};"
								>
									<CourseIcon
										name={course.iconSvg}
										class="w-3.5 h-3.5 text-ink"
									/>
								</span>
								<p
									class="flex-1 text-xs font-extrabold text-ink whitespace-nowrap"
								>
									{course.name}
								</p>
							</button>
						{/if}

						{#each displayColumns as col (`${course.id}:${col.date}`)}
							{@const cellKey = `${course.id}:${col.date}`}
							{@const slots = timetableSlots[cellKey] ?? []}
							{@const hasAdHoc = slots.some(
								(s) => s.scheduleType === "AD_HOC",
							)}
							{@const hasNote = slots.some((s) => hasSlotNote(s))}
							{@const isCellHighlighted =
								singleSlotPopup?.key === cellKey ||
								multiCellState?.key === cellKey}
							<div
								class="{compact
									? `relative rounded-none ${slots.length > 0 ? "bg-surface" : "bg-surface-empty"} min-h-9.5 overflow-hidden flex flex-col`
									: `relative rounded-xl border-[1.5px] ${slots.length > 0 ? "border-edge bg-surface" : "border-dashed border-edge-subtle bg-surface-muted"} min-h-14.5 overflow-hidden flex flex-col`} {isCellHighlighted
									? 'ring-2 ring-ink-ring ring-offset-1 ring-offset-surface-raised z-10'
									: ''}"
							>
								{#if addCompMode}
									<button
										type="button"
										onclick={() =>
											openCompPrompt(course, col.date)}
										class="w-full h-full flex-1 flex flex-col items-center justify-center gap-0.5 bg-od-subtle hover:bg-od-highlight transition-colors p-0.5 cursor-pointer"
										title="Add compensation class for {course.name} on {formatShortDate(
											col.date,
										)}"
									>
										<span
											class="{compact
												? 'w-5 h-5 rounded-none'
												: 'w-6 h-6 rounded-full'} bg-surface border-[1.5px] border-edge flex items-center justify-center"
										>
											<Plus
												class="{compact
													? 'w-3 h-3'
													: 'w-3.5 h-3.5'} text-ink"
											/>
										</span>
										{#if slots.length > 0 && !compact}
											<span
												class="text-[9px] font-mono-num font-bold text-ink-secondary"
											>
												{slots.length} slot{slots.length >
												1
													? "s"
													: ""}
											</span>
										{/if}
									</button>
								{:else if slots.length === 0}
									<div
										class="flex-1 flex items-center justify-center text-[10px] text-ink-faint"
									>
										—
									</div>
								{:else if $isDesktopHover && slots.length === 1}
									<div
										class="relative flex-1 w-full h-full flex flex-col group"
										aria-label="{course.name} on {formatShortDate(
											col.date,
										)}: {cellSummary(course, slots)}"
									>
										<div
											class="flex-1 w-full h-full flex"
										>
											<div
												class="flex-1 flex items-center justify-center {blockColorClass(
													slots[0].status,
												)} transition-colors"
											>
												{@render slotStatusIcon(
													slots[0].status,
													compact,
												)}
											</div>
										</div>

										{#if hasNote}
											{@render noteIndicator(compact)}
										{/if}

										{#if hasAdHoc}
											<span
												class="absolute {compact
													? 'top-0.5 right-1 text-[8px]'
													: 'top-1 right-1.5 text-[9px]'} font-extrabold uppercase tracking-wide {statusIconColorClass(
													slots[slots.length - 1].status,
												)} pointer-events-none leading-none"
												title="Includes compensation class"
											>
												comp
											</span>
										{/if}

										{@render cellHoverActions(
											slots[0],
											cellKey,
											course.name,
											compact,
										)}
									</div>
								{:else}
									<button
										type="button"
										onpointerdown={() =>
											handleCellPointerDown(false)}
										onclick={(e) => {
											if (slots.length > 0) {
												openCellInteraction(
													cellKey,
													slots,
													e.currentTarget,
												);
											}
										}}
										class="relative flex-1 w-full h-full flex flex-col cursor-pointer focus:outline-none overflow-hidden group"
										aria-label="{course.name} on {formatShortDate(
											col.date,
										)}: {cellSummary(course, slots)}"
									>
										<div
											class="flex-1 w-full h-full flex"
										>
											{#each slots as s, slotIdx (`${s.scheduleId}:${s.date}`)}
												<div
													class="flex-1 flex items-center justify-center bg-clip-padding {slotIdx >
													0
														? 'border-l border-edge-split'
														: ''} {blockColorClass(
														s.status,
													)} transition-colors"
												>
													{#if slots.length === 1}
														{@render slotStatusIcon(
															s.status,
															compact,
														)}
													{/if}
												</div>
											{/each}
										</div>

										{#if slots.length > 1}
											<div
												class="absolute inset-0 flex items-center justify-center pointer-events-none"
											>
												<span
													class="{compact
														? 'text-[10px]'
														: 'text-xs'} font-mono-num font-extrabold text-ink"
												>
													{cellSummary(course, slots)}
												</span>
											</div>
										{/if}

										{#if hasNote}
											{@render noteIndicator(compact)}
										{/if}

										{#if hasAdHoc}
											<span
												class="absolute {compact
													? 'top-0.5 right-1 text-[8px]'
													: 'top-1 right-1.5 text-[9px]'} font-extrabold uppercase tracking-wide {statusIconColorClass(
													slots[slots.length - 1].status,
												)} pointer-events-none leading-none"
												title="Includes compensation class"
											>
												comp
											</span>
										{/if}
									</button>
								{/if}
							</div>
						{/each}
					{/each}
				</div>
			</div>

			<div
				class="flex flex-wrap items-center gap-3 text-[11px] text-ink-muted pt-1"
			>
				<span class="inline-flex items-center gap-1.5">
					<span
						class="w-3 h-3 rounded bg-present border border-edge"
					></span> Attended
				</span>
				<span class="inline-flex items-center gap-1.5">
					<span
						class="w-3 h-3 rounded bg-absent border border-edge"
					></span> Absent
				</span>
				<span class="inline-flex items-center gap-1.5">
					<span
						class="w-3 h-3 rounded bg-od border border-edge"
					></span> OD
				</span>
				<span class="inline-flex items-center gap-1.5">
					<span
						class="w-3 h-3 rounded bg-surface-track border border-edge"
					></span> No Data
				</span>
				<span class="inline-flex items-center gap-1.5">
					<span
						class="w-3 h-3 rounded striped-cancelled border border-edge"
					></span> Cancelled
				</span>
			</div>
		{/if}
	</div>
</section>

<!-- Single-session cell: opens attendance options popup directly -->
{#if singleSlotPopup && activeSingleSlot}
	<SlotActionMenu
		slot={activeSingleSlot}
		anchorEl={singleSlotPopup.anchorEl}
		onClose={() => (singleSlotPopup = null)}
		onMark={trackedMark}
		onUnmark={trackedUnmark}
		onReschedule={trackedReschedule}
		onDeleteComp={trackedDeleteComp}
		onSaveNote={trackedSaveNote}
		onUndoActivity={handleNestedModalUndo}
	/>
{/if}

<!-- Weekday column header: opens bulk attendance & day note popup -->
{#if dayPopup}
	<DayActionMenu
		date={dayPopup.date}
		slots={slotsForDate(dayPopup.date)}
		dayNote={dayNotesByDate[dayPopup.date] ?? null}
		anchorEl={dayPopup.anchorEl}
		onClose={() => (dayPopup = null)}
		onBulkMark={trackedBulkMarkDay}
		onBulkUnmark={trackedBulkUnmarkDay}
		onSaveNote={trackedSaveDayNote}
		onUndoActivity={handleNestedModalUndo}
	/>
{/if}

<!-- Multi-cell (>1 class on same course/day): in-place mini modal with ONLY containing class buttons -->
{#if multiCellSlots}
	<div
		bind:this={multiPopupEl}
		use:portal
		use:dismissOnOutside={{
			shouldDismiss: (target) =>
				!document.querySelector("[data-slot-options-modal]") &&
				!(
					target instanceof Element &&
					target.closest("[data-slot-action-menu]")
				),
			onDismiss: () => (multiCellState = null),
			onScroll: followMultiAnchor,
		}}
		class="paper-card fixed z-9980 p-1.5 bg-surface-raised space-y-1.5 max-h-[60vh] overflow-y-auto"
		style="left: {multiPopupPos.left}px; top: {multiPopupPos.top}px; width: {multiCellWidth +
			12}px;"
		onclick={(e) => e.stopPropagation()}
		onkeydown={(e) => {
			popupClickGuard.onKeyDown(e.key);
			if (e.key === "Escape") multiCellState = null;
		}}
		onpointerup={(e) => {
			e.stopPropagation();
			popupClickGuard.onPointerEnd();
		}}
		onpointercancel={(e) => {
			e.stopPropagation();
			popupClickGuard.onPointerEnd();
		}}
		role="dialog"
		aria-label="Select class slot"
		tabindex="-1"
	>
			{#each multiCellSlots as slot (`${slot.scheduleId}:${slot.date}`)}
				{@const mKey = `multi:${slot.scheduleId}:${slot.date}`}
				<div
					class="relative h-12 rounded-xl border-[1.5px] border-edge overflow-hidden flex flex-col {singleSlotPopup?.key ===
					mKey
						? 'ring-2 ring-ink-ring ring-offset-1 ring-offset-surface-raised'
						: ''}"
				>
					{#if $isDesktopHover}
						<div
							class="relative flex-1 w-full h-full flex flex-col group"
							aria-label={slot.courseName}
						>
							<div
								class="flex-1 flex items-center justify-center {blockColorClass(
									slot.status,
								)} transition-colors"
							>
								{@render slotStatusIcon(slot.status, false)}
							</div>

							{#if hasSlotNote(slot)}
								{@render noteIndicator(false)}
							{/if}

							{#if slot.scheduleType === "AD_HOC"}
								<span
									class="absolute top-1 right-1.5 text-[9px] font-extrabold uppercase tracking-wide {statusIconColorClass(
										slot.status,
									)} pointer-events-none leading-none"
								>
									comp
								</span>
							{/if}

							{@render cellHoverActions(
								slot,
								mKey,
								slot.courseName,
								false,
							)}
						</div>
					{:else}
						<button
							type="button"
							onpointerdown={() => handleCellPointerDown(true)}
							onclick={(e) => {
								e.stopPropagation();
								openCellInteraction(
									mKey,
									[slot],
									e.currentTarget,
								);
							}}
							class="relative flex-1 w-full h-full flex flex-col cursor-pointer focus:outline-none"
							aria-label={slot.courseName}
						>
							<div
								class="flex-1 w-full flex items-center justify-center {blockColorClass(
									slot.status,
								)} transition-colors"
							>
								{@render slotStatusIcon(slot.status, false)}
							</div>

							{#if hasSlotNote(slot)}
								{@render noteIndicator(false)}
							{/if}

							{#if slot.scheduleType === "AD_HOC"}
								<span
									class="absolute top-1 right-1.5 text-[9px] font-extrabold uppercase tracking-wide {statusIconColorClass(
										slot.status,
									)} pointer-events-none leading-none"
								>
									comp
								</span>
							{/if}
						</button>
					{/if}
				</div>
			{/each}
	</div>
{/if}

{#if compTarget}
	<div
		use:portal
		use:lockScroll
		transition:fade={{ duration: 160 }}
		class="fixed inset-0 z-[10000] bg-backdrop backdrop-blur-[1px] flex items-center justify-center p-4 overflow-y-auto overscroll-contain"
		onclick={(e) => {
			if (e.target === e.currentTarget) compTarget = null;
		}}
		onkeydown={(e) => {
			if (e.key === "Escape") compTarget = null;
		}}
		role="dialog"
		aria-modal="true"
		tabindex="-1"
	>
		<form
			onsubmit={submitComp}
			use:modalSwipeClose={{ onClose: () => (compTarget = null) }}
			in:scale={{
				start: 0.94,
				duration: 200,
				opacity: 0,
				easing: cubicOut,
			}}
			out:modalExitTransition
			class="paper-card w-full max-w-sm p-5 space-y-4 bg-surface-raised"
		>
			<div data-modal-titlebar class="flex items-start justify-between gap-2">
				<div>
					<h3 class="text-base font-extrabold text-ink mt-1.5">
						{compTarget.course.name}
					</h3>
					<p class="text-xs text-ink-muted font-mono-num">
						Date: {formatShortDate(compTarget.date)}
					</p>
				</div>
				<button
					type="button"
					onclick={() => (compTarget = null)}
					class="p-1 rounded-lg hover:bg-surface-subtle-hover"
					aria-label="Cancel add comp"
				>
					<X class="w-4 h-4" />
				</button>
			</div>

			<div class="grid grid-cols-2 gap-3">
				<div>
					<label
						for="comp-start"
						class="block text-[11px] font-bold text-ink-secondary mb-1"
					>
						Start Time (Optional)
					</label>
					<input
						id="comp-start"
						type="time"
						bind:value={compStartTime}
						class="w-full px-2.5 py-1.5 rounded-xl border-[1.5px] border-edge bg-surface text-xs font-mono-num"
					/>
				</div>
				<div>
					<label
						for="comp-end"
						class="block text-[11px] font-bold text-ink-secondary mb-1"
					>
						End Time (Optional)
					</label>
					<input
						id="comp-end"
						type="time"
						bind:value={compEndTime}
						class="w-full px-2.5 py-1.5 rounded-xl border-[1.5px] border-edge bg-surface text-xs font-mono-num"
					/>
				</div>
			</div>

			<div class="flex justify-end gap-2 pt-1">
				<button
					type="button"
					onclick={() => (compTarget = null)}
					class="paper-btn px-3.5 py-2 rounded-xl bg-surface text-xs font-bold"
				>
					Cancel
				</button>
				<button
					type="submit"
					disabled={Boolean(
						compStartTime &&
							compEndTime &&
							compEndTime < compStartTime,
					)}
					class="paper-btn px-4 py-2 rounded-xl bg-present text-xs font-extrabold text-ink disabled:opacity-40"
				>
					Add Comp Class
				</button>
			</div>
		</form>
	</div>
{/if}
