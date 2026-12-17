<script lang="ts">
	import { onDestroy, untrack } from "svelte";
	import { fade, scale } from "svelte/transition";
	import { cubicOut } from "svelte/easing";
	import {
		Check,
		ChevronLeft,
		ChevronRight,
		Eye,
		EyeOff,
		History,
		MoreVertical,
		Plus,
		Sprout,
		StickyNote,
		TreePalm,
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
		RawCourseDTO,
		SemesterDTO,
		SharedCancellationDTO,
		SlotDisplayStatus,
		WeekColumnDTO,
	} from "$lib/types";
	import {
		canEditCourseShared,
		canManageAnyCourseShared,
		isSharedCancellationLocked,
	} from "$lib/utils/sharedSemester";
	import type { AttendanceStatus } from "$lib/utils/calculations";
	import { getThemedCourseColor } from "$lib/utils/constants";
	import {
		DAY_LABELS,
		formatShortDate,
		formatWeekRange,
		getWeekStartMonday,
	} from "$lib/utils/dates";
	import { modalExitTransition, modalSwipeClose } from "$lib/utils/modalSwipeClose";
	import {
		createAnchoredPopup,
		dismissOnOutside,
		portal,
	} from "$lib/utils/portal";
	import { lockScroll } from "$lib/utils/scrollLock";
	import {
		createPopupClickGuard,
		hasOpenTimetablePopup,
		isReclickingOpenCompCell,
		shouldSuppressPopupClickOnPointerDown,
		type TimetablePopupKeys,
	} from "./timetablePopupDismiss";
	import { animateWeekSlideIn, timetableSwipe } from "./timetableSwipe";
	import CourseIcon from "./CourseIcon.svelte";
	import DayActionMenu from "./DayActionMenu.svelte";
	import SlotActionMenu from "./SlotActionMenu.svelte";

	let {
		courses,
		activeSemester,
		sharedCancellations = [],
		weekMondayIso,
		todayIso,
		weekColumns,
		timetableSlots,
		dayNotesByDate = {},
		compact = true,
		showDateSelector = false,
		cutoffDate = null,
		showWeekendsToggle = false,
		showWeekends = false,
		onToggleWeekends,
		onToggleDateSelector,
		onSelectCutoffDate,
		onOpenAddHolidays,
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
		sharedCancellations?: SharedCancellationDTO[];
		weekMondayIso: string;
		todayIso: string;
		weekColumns: WeekColumnDTO[];
		timetableSlots: Record<string, CalendarSlotItem[]>;
		dayNotesByDate?: Record<string, string>;
		compact?: boolean;
		showDateSelector?: boolean;
		cutoffDate?: string | null;
		showWeekendsToggle?: boolean;
		showWeekends?: boolean;
		onToggleWeekends?: () => void;
		onToggleDateSelector?: () => void;
		onSelectCutoffDate?: (date: string | null) => void;
		onOpenAddHolidays?: () => void;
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

	let kebabMenuOpen = $state(false);
	let kebabMenuContainerEl = $state<HTMLDivElement | null>(null);
	let multiCellState = $state<{ key: string; anchorEl: HTMLElement } | null>(
		null,
	);
	let multiPopupPos = $state({ left: 12, top: 12, placedAbove: false });
	let multiCellWidth = $state(96);
	const multiPopup = createAnchoredPopup(
		{ anchorEl: null, popupWidth: 108, height: 128 },
		(next) => {
			multiPopupPos = next;
		},
	);
	let multiPopupEl = $state<HTMLDivElement | null>(null);
	const popupClickGuard = createPopupClickGuard();
	let gridScrollEl = $state<HTMLDivElement | null>(null);
	let innerCellsEl = $state<HTMLDivElement | null>(null);
	let lastAnimatedWeek = untrack(() => weekMondayIso);
	let lastAnimatedSemester = untrack(() => activeSemester?.id ?? null);
	let cancelSlideIn: (() => void) | null = null;
	let swipeSourceDir: -1 | 1 | null = null;
	let suppressClickUntil = 0;

	function markSwipeClickSuppressed() {
		suppressClickUntil = performance.now() + 350;
	}

	function shouldSuppressSwipeClick(): boolean {
		return performance.now() < suppressClickUntil;
	}

	function clearSlideIn() {
		cancelSlideIn?.();
		cancelSlideIn = null;
	}

	onDestroy(() => {
		popupClickGuard.clear();
		clearSlideIn();
	});

	$effect(() => {
		const nextWeek = weekMondayIso;
		const nextSemId = activeSemester?.id ?? null;
		if (nextSemId !== lastAnimatedSemester) {
			lastAnimatedSemester = nextSemId;
			lastAnimatedWeek = nextWeek;
			swipeSourceDir = null;
			clearSlideIn();
			return;
		}
		if (nextWeek !== lastAnimatedWeek) {
			const dir: -1 | 1 =
				swipeSourceDir ?? (nextWeek > lastAnimatedWeek ? 1 : -1);
			const dist = swipeSourceDir !== null ? 68 : 44;
			swipeSourceDir = null;
			lastAnimatedWeek = nextWeek;
			clearSlideIn();
			cancelSlideIn = animateWeekSlideIn(innerCellsEl, dir, dist);
		}
	});
	let singleSlotPopup = $state<{
		key: string;
		slot: CalendarSlotItem;
		anchorEl: HTMLElement;
	} | null>(null);
	let emptyCellPopup = $state<{
		key: string;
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
		emptyCellPopup = null;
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

	const singleSlotMenuState = $derived.by(() => {
		if (!singleSlotPopup) return null;
		const target = singleSlotPopup.slot;
		const slots = timetableSlots[`${target.courseId}:${target.date}`] ?? [];
		const slot =
			slots.find(
				(s) =>
					s.scheduleId === target.scheduleId &&
					s.date === target.date,
			) ?? target;
		const course = courses.find((c) => c.id === slot.courseId);
		return {
			popup: singleSlotPopup,
			slot,
			allowEdit: canEditCourseForGrid(course),
			locked: isSlotAttendanceLocked(slot),
		};
	});

	let compTarget = $state<{ course: CourseDTO; date: string } | null>(null);
	let compStartTime = $state("");
	let compEndTime = $state("");

	const weekLabel = $derived(formatWeekRange(weekMondayIso));
	const isCurrentWeek = $derived(
		weekMondayIso === getWeekStartMonday(todayIso),
	);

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

	function syncMultiPopupSpec() {
		if (!multiCellState || !multiCellSlots) return;
		const cellRect = multiCellState.anchorEl.getBoundingClientRect();
		const cellW = Math.max(48, Math.round(cellRect.width));
		const height =
			multiPopupEl?.offsetHeight ||
			Math.min(320, multiCellSlots.length * 56 + 16);
		multiCellWidth = cellW;
		multiPopup.setSpec({
			anchorEl: multiCellState.anchorEl,
			popupWidth: cellW + 12,
			height,
		});
	}

	$effect(() => {
		if (!multiCellState || !multiCellSlots) return;
		syncMultiPopupSpec();
		multiPopup.refresh(false);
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

	function hasOpenDomActionMenu(): boolean {
		return (
			typeof document !== "undefined" &&
			Boolean(
				document.querySelector(
					"[data-slot-action-menu], [data-day-action-menu]",
				),
			)
		);
	}

	function getReactivePopupKeys() {
		return {
			singleSlotKey: singleSlotPopup?.key ?? null,
			emptyCellKey: emptyCellPopup?.key ?? null,
			multiCellKey: multiCellState?.key ?? null,
			dayDate: dayPopup?.date ?? null,
		};
	}

	function getPopupKeys(): TimetablePopupKeys {
		return {
			...getReactivePopupKeys(),
			hasDomActionMenu: hasOpenDomActionMenu(),
		};
	}

	const timetableSwipeEnabled = $derived(
		!compTarget &&
			!kebabMenuOpen &&
			!hasOpenTimetablePopup(getReactivePopupKeys()),
	);

	function handleCellPointerDown(
		insideMultiChooser = false,
		targetCellKey: string | null = null,
	) {
		popupClickGuard.onPointerDown(
			shouldSuppressPopupClickOnPointerDown({
				insideMultiChooser,
				targetCellKey,
				popups: getPopupKeys(),
			}),
		);
	}

	function openCellInteraction(
		key: string,
		slots: CalendarSlotItem[],
		anchorEl: HTMLElement,
	) {
		if (shouldSuppressSwipeClick()) return;
		if (popupClickGuard.consumeSuppressedClick()) return;
		dayPopup = null;
		emptyCellPopup = null;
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

	function openEmptyCellInteraction(key: string, anchorEl: HTMLElement) {
		if (!activeSemester || shouldSuppressSwipeClick()) return;
		if (popupClickGuard.consumeSuppressedClick()) return;
		dayPopup = null;
		singleSlotPopup = null;
		multiCellState = null;
		emptyCellPopup = { key, anchorEl };
	}

	function canEditCourseForGrid(
		course: Pick<RawCourseDTO, "id" | "canEditShared"> | undefined,
	): boolean {
		return (
			!activeSemester?.isShared ||
			canEditCourseShared(activeSemester, course)
		);
	}

	function isSlotAttendanceLocked(slot: CalendarSlotItem): boolean {
		const course = courses.find((c) => c.id === slot.courseId);
		return isSharedCancellationLocked({
			semester: activeSemester,
			course,
			scheduleId: slot.scheduleId,
			date: slot.date,
			sharedCancellations,
		});
	}

	function handleReclickOrOpenCell(
		cellKey: string,
		course: CourseDTO,
		date: string,
		slots: CalendarSlotItem[],
		anchorEl: HTMLElement,
	) {
		if (shouldSuppressSwipeClick()) return;
		if (popupClickGuard.consumeSuppressedClick()) return;
		if (
			isReclickingOpenCompCell(cellKey, {
				singleSlotKey: singleSlotPopup?.key ?? null,
				emptyCellKey: emptyCellPopup?.key ?? null,
				multiCellKey: multiCellState?.key ?? null,
			})
		) {
			singleSlotPopup = null;
			emptyCellPopup = null;
			multiCellState = null;
			dayPopup = null;
			if (canEditCourseForGrid(course)) {
				openCompPrompt(course, date);
			}
			return;
		}
		if (slots.length === 0) {
			if (!canEditCourseForGrid(course)) return;
			openEmptyCellInteraction(cellKey, anchorEl);
			return;
		}
		openCellInteraction(cellKey, slots, anchorEl);
	}

	function openCompPrompt(course: CourseDTO, date: string) {
		if (shouldSuppressSwipeClick()) return;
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

	function handleToggleCutoff(date: string) {
		if (shouldSuppressSwipeClick()) return;
		singleSlotPopup = null;
		emptyCellPopup = null;
		multiCellState = null;
		dayPopup = null;
		onSelectCutoffDate?.(cutoffDate === date ? null : date);
	}

	function compactCellFrameClass(options: {
		isHeader?: boolean;
		isCourseCol?: boolean;
		colIdx?: number;
		isLastRow?: boolean;
	}): string {
		const {
			isHeader = false,
			isCourseCol = false,
			colIdx = -1,
			isLastRow = false,
		} = options;
		const isLastCol = !isCourseCol && colIdx === weekColumns.length - 1;
		const topBorder = isHeader ? "border-t-[1.5px] border-t-edge" : "";
		const leftBorder = isCourseCol ? "border-l-[1.5px] border-l-edge" : "";
		const rightBorder = isLastCol
			? "border-r-[1.5px] border-r-edge"
			: "border-r border-r-surface-divider";
		const bottomBorder = isLastRow
			? "border-b-[1.5px] border-b-edge"
			: "border-b border-b-surface-divider";
		const corners = [
			isHeader && isCourseCol ? "rounded-tl-2xl" : "",
			isHeader && isLastCol ? "rounded-tr-2xl" : "",
			isLastRow && isCourseCol ? "rounded-bl-2xl" : "",
			isLastRow && isLastCol ? "rounded-br-2xl" : "",
		]
			.filter(Boolean)
			.join(" ");
		return `${topBorder} ${leftBorder} ${rightBorder} ${bottomBorder} ${corners}`.trim();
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
	function compPromptColorClass(slots: CalendarSlotItem[]): string {
		if (slots.length !== 1) return "text-ink";
		switch (slots[0].status) {
			case "ATTENDED":
				return "text-present-ink";
			case "ABSENT":
				return "text-absent-ink";
			case "OD":
				return "text-od-ink";
			default:
				return "text-ink";
		}
	}
</script>

<svelte:window
	onpointerdown={(e) => {
		if (
			emptyCellPopup &&
			!(e.target instanceof Node && emptyCellPopup.anchorEl.contains(e.target))
		) {
			emptyCellPopup = null;
		}
	}}
	onpointerup={() => popupClickGuard.onPointerEnd()}
	onpointercancel={() => popupClickGuard.onPointerEnd()}
	onkeydown={(e) => {
		popupClickGuard.onKeyDown(e.key);
		if (e.key === "Escape") {
			if (compTarget) compTarget = null;
			else if (kebabMenuOpen) kebabMenuOpen = false;
			else if (singleSlotPopup) singleSlotPopup = null;
			else if (emptyCellPopup) emptyCellPopup = null;
			else if (multiCellState) multiCellState = null;
			else if (dayPopup) dayPopup = null;
		}
	}}
/>

{#snippet cellCompPrompt(isCompact: boolean, colorClass: string)}
	<span
		class="inline-flex items-center justify-center gap-0.5 font-extrabold tracking-tight leading-none whitespace-nowrap pointer-events-none {isCompact
			? 'text-[11px]'
			: 'text-xs'} {colorClass}"
	>
		<Plus
			class="{isCompact ? 'w-2.5 h-2.5' : 'w-3 h-3'} shrink-0"
			strokeWidth={2.75}
			aria-hidden="true"
		/>
		<span>comp</span>
	</span>
{/snippet}

{#snippet slotStatusIcon(status: SlotDisplayStatus, isCompact: boolean)}
	{@const iconSize = isCompact ? "w-4 h-4" : "w-[18px] h-[18px]"}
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
	{@const isLocked = isSlotAttendanceLocked(targetSlot)}
	<!-- Non-touch hover 3-way split: P | A | Other -->
	<div
		class="absolute inset-0 grid grid-cols-3 opacity-0 group-hover:opacity-100 pointer-events-none group-hover:pointer-events-auto transition-opacity duration-150"
	>
		<button
			type="button"
			disabled={isLocked}
			onpointerdown={() =>
				handleCellPointerDown(targetKey.startsWith("multi:"))}
			onclick={() => {
				if (isLocked || popupClickGuard.consumeSuppressedClick()) return;
				trackedMark(targetSlot, "ATTENDED");
			}}
			class="flex items-center justify-center bg-present hover:bg-present-hover text-present-ink font-extrabold leading-none {isCompact
				? 'text-sm'
				: 'text-base'} cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
			title="Mark Present"
			aria-label="Mark {courseName} Present"
		>
			P
		</button>
		<button
			type="button"
			disabled={isLocked}
			onpointerdown={() =>
				handleCellPointerDown(targetKey.startsWith("multi:"))}
			onclick={() => {
				if (isLocked || popupClickGuard.consumeSuppressedClick()) return;
				trackedMark(targetSlot, "ABSENT");
			}}
			class="flex items-center justify-center bg-absent hover:bg-absent-hover text-absent-ink border-x border-edge-soft font-extrabold leading-none {isCompact
				? 'text-sm'
				: 'text-base'} cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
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
	<div class="space-y-2 px-0.5">
		<div class="flex items-baseline justify-between gap-2">
			<h2
				class="text-lg font-extrabold tracking-tight text-ink leading-tight shrink-0"
			>
				Time Table
			</h2>
			<p class="text-[13px] text-ink-muted font-mono-num text-right whitespace-nowrap shrink-0">
				{weekLabel}
			</p>
		</div>

		<div class="flex flex-wrap items-stretch justify-between gap-2">
			{#if courses.length > 0 && showWeekendsToggle}
				<button
					type="button"
					aria-pressed={showWeekends}
					onclick={() => {
						singleSlotPopup = null;
						emptyCellPopup = null;
						multiCellState = null;
						dayPopup = null;
						onToggleWeekends?.();
					}}
					class="paper-btn shrink-0 whitespace-nowrap px-2.5 py-1.5 rounded-xl text-[12.5px] font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer {showWeekends
						? 'bg-od-soft text-ink dark-neutral-active'
						: 'bg-surface hover:bg-surface-subtle-hover text-ink-secondary'}"
					title={showWeekends
						? "Hide weekends in timetable"
						: "Show weekends in timetable"}
					aria-label={showWeekends
						? "Hide weekends in timetable"
						: "Show weekends in timetable"}
				>
					{#if showWeekends}
						<Eye class="w-3.5 h-3.5 shrink-0" />
					{:else}
						<EyeOff class="w-3.5 h-3.5 shrink-0" />
					{/if}
					<span>Weekends</span>
				</button>
			{/if}

			<div class="flex items-stretch gap-2 ml-auto">
				{#if canTimetableUndo}
					<button
						type="button"
						onclick={handleTimetableUndo}
						class="paper-btn px-2 py-1.5 rounded-xl bg-surface hover:bg-surface-muted-hover inline-flex items-center justify-center text-ink"
						title="Undo"
						aria-label="Undo last timetable action"
					>
						<Undo2 class="w-4 h-4" />
					</button>
				{/if}

				<div
					class="inline-flex items-center rounded-xl border-[1.5px] border-edge bg-surface text-ink overflow-hidden"
				>
					<button
						type="button"
						onclick={() => onNavigateWeek(-1)}
						class="h-full px-2.5 py-1.5 hover:bg-surface-muted-hover border-r border-edge inline-flex items-center justify-center"
						aria-label="Previous week"
					>
						<ChevronLeft class="w-4 h-4" />
					</button>
					<button
						type="button"
						disabled={isCurrentWeek}
						onclick={() => onNavigateWeek("today")}
						class="h-full px-2.5 min-[450px]:px-3 py-1.5 text-[13px] font-extrabold border-r border-edge inline-flex items-center justify-center transition-colors {isCurrentWeek
							? 'text-ink-faint cursor-default'
							: 'hover:bg-surface-muted-hover cursor-pointer'}"
						aria-label="This Week"
						title={isCurrentWeek ? "Current week" : "This Week"}
					>
						<span
							class="min-[450px]:hidden w-3 h-3 rounded-full border-[1.75px] border-current"
						></span>
						<span class="hidden min-[450px]:inline">This Week</span>
					</button>
					<button
						type="button"
						onclick={() => onNavigateWeek(1)}
						class="h-full px-2.5 py-1.5 hover:bg-surface-muted-hover inline-flex items-center justify-center"
						aria-label="Next week"
					>
						<ChevronRight class="w-4 h-4" />
					</button>
				</div>

				{#if courses.length > 0 && (onToggleDateSelector || onOpenAddHolidays)}
					<div
						bind:this={kebabMenuContainerEl}
						class="relative inline-flex items-stretch"
					>
						<button
							type="button"
							onclick={() => (kebabMenuOpen = !kebabMenuOpen)}
							class="paper-btn px-2 py-1.5 rounded-xl bg-surface hover:bg-surface-muted-hover inline-flex items-center justify-center text-ink"
							title="Timetable options"
							aria-label="Timetable options"
							aria-expanded={kebabMenuOpen}
						>
							<MoreVertical class="w-4 h-4" />
						</button>

						{#if kebabMenuOpen}
							<div
								use:dismissOnOutside={{
									allowInside: () => kebabMenuContainerEl,
									onDismiss: () => (kebabMenuOpen = false),
								}}
								transition:scale={{
									start: 0.94,
									duration: 150,
									opacity: 0,
									easing: cubicOut,
								}}
								class="paper-card-sm origin-top-right absolute right-0 top-full mt-2 bg-surface-raised p-1.5 whitespace-nowrap z-50 min-w-48 flex flex-col gap-1"
								role="menu"
							>
								{#if onToggleDateSelector}
									<button
										type="button"
										role="menuitemcheckbox"
										aria-checked={showDateSelector}
										onclick={() => {
											kebabMenuOpen = false;
											onToggleDateSelector?.();
										}}
										class="w-full px-3 py-1.5 rounded-lg text-[13px] font-extrabold text-ink-strong hover:bg-surface-subtle-hover flex items-center justify-between gap-3 transition-colors text-left"
									>
										<span class="inline-flex items-center gap-2">
											<History class="w-3.5 h-3.5 shrink-0" />
											<span>Simulate past date</span>
										</span>
										<span
											class="w-4 h-4 rounded-md border border-edge flex items-center justify-center shrink-0 {showDateSelector
												? 'bg-surface text-ink'
												: 'bg-surface-muted'}"
											aria-hidden="true"
										>
											{#if showDateSelector}
												<Check class="w-3 h-3" strokeWidth={2.5} />
											{/if}
										</span>
									</button>
								{/if}
								{#if onOpenAddHolidays && (!activeSemester?.isShared || canManageAnyCourseShared(activeSemester, courses))}
									<button
										type="button"
										role="menuitem"
										disabled={!activeSemester}
										onclick={() => {
											kebabMenuOpen = false;
											onOpenAddHolidays?.();
										}}
										class="w-full px-3 py-1.5 rounded-lg text-[13px] font-extrabold text-ink-strong hover:bg-surface-subtle-hover flex items-center gap-2 transition-colors text-left disabled:opacity-45 disabled:cursor-not-allowed"
									>
										<TreePalm class="w-3.5 h-3.5 shrink-0" />
										<span>Add holidays</span>
									</button>
								{/if}
							</div>
						{/if}
					</div>
				{/if}
			</div>
		</div>
	</div>

	<div class={courses.length > 0 ? "space-y-2.5" : "paper-card p-4 sm:p-6"}>
		{#if courses.length === 0}
			<div
				class="rounded-xl border border-dashed border-edge-subtle bg-surface-muted p-8 text-center"
			>
				<p class="text-[13.5px] font-bold text-ink-muted">
					Your weekly timetable will appear here once you add courses
				</p>
			</div>
		{:else}
{#snippet dayHeaderButton(
	col: WeekColumnDTO,
	hasDayNote: boolean,
	isDayHighlighted: boolean,
	isAfterCutoff: boolean,
)}
	<button
		type="button"
		disabled={!activeSemester}
		onpointerdown={() => handleCellPointerDown(false)}
		onclick={(e) => {
			if (!activeSemester || shouldSuppressSwipeClick()) return;
			if (popupClickGuard.consumeSuppressedClick()) return;
			singleSlotPopup = null;
			emptyCellPopup = null;
			multiCellState = null;
			dayPopup =
				dayPopup?.date === col.date
					? null
					: {
							date: col.date,
							anchorEl: e.currentTarget,
						};
		}}
		title={!activeSemester
			? undefined
			: `Day options for ${formatShortDate(col.date)}`}
		aria-label="Day options for {DAY_LABELS[col.day]}, {formatShortDate(col.date)}"
		aria-expanded={isDayHighlighted}
		class="relative w-full h-full flex items-center justify-center transition-opacity duration-150 {compact
			? 'px-0.5 py-1.5 rounded-none leading-tight'
			: `px-2 py-2 rounded-xl border-[1.5px] border-edge ${isDayHighlighted ? 'ring-2 ring-ink-ring ring-offset-1 ring-offset-surface-raised z-10' : ''}`} text-center {col.isToday
			? 'bg-info-highlight'
			: col.isWeekend
				? 'bg-od-soft dark-neutral-weekend'
				: 'bg-surface-warm'} {activeSemester
			? 'cursor-pointer hover:brightness-95'
			: ''} {isAfterCutoff ? 'opacity-40' : ''}"
	>
		{#if hasDayNote}
			<span
				class="absolute {compact
					? 'top-0.5 left-0.5'
					: 'top-1 left-1.5'} pointer-events-none leading-none text-ink-secondary"
				title="Has day note"
				aria-hidden="true"
			>
				<StickyNote class={compact ? "w-2.5 h-2.5" : "w-3 h-3"} />
			</span>
		{/if}
		<p
			class="{compact
				? 'text-[11.5px]'
				: 'text-[13px]'} font-extrabold text-ink"
		>
			{DAY_LABELS[col.day]}
		</p>
	</button>
{/snippet}

			<div
				bind:this={gridScrollEl}
				class="overflow-x-auto {compact ? '' : 'pb-1'}"
			>
				<div
					class={compact
						? "grid gap-0 min-w-full w-max"
						: "grid gap-1.5 w-max"}
					style={compact
						? `grid-template-columns: max-content repeat(${weekColumns.length}, minmax(54px, 1fr));`
						: `min-width: max(100%, 640px); grid-template-columns: max-content repeat(${weekColumns.length}, minmax(92px, 1fr));`}
				>
					{#if showDateSelector}
						<!-- Date cutoff radio row sitting above the table headers -->
						<div aria-hidden="true"></div>
						<div
							class="contents"
							role="radiogroup"
							aria-label="Simulate attendance data until date"
						>
							{#each weekColumns as col (col.date)}
								{@const isCutoffSelected = cutoffDate === col.date}
								<div
									class="flex items-center justify-center {compact
										? 'pb-1.5'
										: 'pb-0.5'}"
								>
									<button
										type="button"
										role="radio"
										aria-checked={isCutoffSelected}
										onclick={() => handleToggleCutoff(col.date)}
										title={isCutoffSelected
											? `Showing data until ${formatShortDate(col.date)} — click to clear`
											: `Show data until ${formatShortDate(col.date)}`}
										aria-label={isCutoffSelected
											? `Clear ${formatShortDate(col.date)} cutoff date`
											: `Show data until ${DAY_LABELS[col.day]}, ${formatShortDate(col.date)}`}
										class="group/radio w-7 h-6 flex items-center justify-center rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-ink-ring cursor-pointer"
									>
										<span
											class="w-4 h-4 rounded-full border-[1.5px] flex items-center justify-center transition-colors {isCutoffSelected
												? 'border-edge bg-surface'
												: 'border-edge-button bg-surface opacity-75 group-hover/radio:opacity-100 group-hover/radio:bg-surface-muted-hover'}"
										>
											{#if isCutoffSelected}
												<span
													class="w-2 h-2 rounded-full bg-ink"
												></span>
											{/if}
										</span>
									</button>
								</div>
							{/each}
						</div>
					{/if}

					<div
						class={compact
							? `${compactCellFrameClass({ isHeader: true, isCourseCol: true })} overflow-hidden px-2 py-1.5 bg-surface-warm text-[11px] font-extrabold uppercase tracking-wider text-ink-secondary flex items-center whitespace-nowrap`
							: "px-3 py-2 rounded-xl bg-surface-warm border-[1.5px] border-edge text-xs font-extrabold uppercase tracking-wider text-ink-secondary flex items-center whitespace-nowrap"}
					>
						Course
					</div>

					{#each weekColumns as col, colIdx (col.date)}
						{@const hasDayNote = Boolean(
							dayNotesByDate[col.date]?.trim(),
						)}
						{@const isDayHighlighted = dayPopup?.date === col.date}
						{@const isAfterCutoff = Boolean(
							cutoffDate && col.date > cutoffDate,
						)}
						{#if compact}
							<div
								class="{compactCellFrameClass({
									isHeader: true,
									colIdx,
								})} bg-surface-card overflow-hidden flex {isDayHighlighted
									? 'ring-2 ring-ink-ring ring-offset-1 ring-offset-surface-raised z-10'
									: ''}"
							>
								{@render dayHeaderButton(
									col,
									hasDayNote,
									isDayHighlighted,
									isAfterCutoff,
								)}
							</div>
						{:else}
							{@render dayHeaderButton(
								col,
								hasDayNote,
								isDayHighlighted,
								isAfterCutoff,
							)}
						{/if}
					{/each}

					<!-- Stationary left Course column -->
					<div
						class="flex flex-col {compact ? '' : 'gap-1.5'}"
						style="grid-column: 1;"
					>
						{#each courses as course, courseIdx (course.id)}
							{@const isLastRow = courseIdx === courses.length - 1}
							{#if compact}
								<button
									type="button"
									onclick={() => {
										if (shouldSuppressSwipeClick()) return;
										onSelectCourse(course);
									}}
									class="{compactCellFrameClass({
										isCourseCol: true,
										isLastRow,
									})} h-9.5 overflow-hidden bg-surface hover:bg-surface-muted-hover text-left flex flex-col justify-center px-2 py-1.5 cursor-pointer transition-colors"
									title="View {course.name} details"
									aria-label="View {course.name} details"
								>
									<p
										class="text-[12.5px] leading-tight font-extrabold text-ink whitespace-nowrap"
									>
										{course.name}
									</p>
								</button>
							{:else}
								<button
									type="button"
									onclick={() => {
										if (shouldSuppressSwipeClick()) return;
										onSelectCourse(course);
									}}
									class="w-full h-14.5 rounded-xl border-[1.5px] border-edge bg-surface hover:bg-surface-muted-hover flex items-center gap-2 px-3 py-2.5 text-left transition-colors cursor-pointer"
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
										class="flex-1 text-[13.5px] font-extrabold text-ink whitespace-nowrap"
									>
										{course.name}
									</p>
								</button>
							{/if}
						{/each}
					</div>

					<!-- Swipable inner cells area (excludes row Course headers and column day headers) -->
					<div
						data-no-tab-swipe
						use:timetableSwipe={{
							enabled: timetableSwipeEnabled,
							canStart: () => !hasOpenDomActionMenu(),
							scrollEl: () => gridScrollEl,
							slideEl: () => innerCellsEl,
							onDragStart: clearSlideIn,
							onSuppressClick: markSwipeClickSuppressed,
							onSwipeCommit: () => {
								singleSlotPopup = null;
								emptyCellPopup = null;
								multiCellState = null;
								dayPopup = null;
								kebabMenuOpen = false;
							},
							onNavigateWeek: (dir) => {
								swipeSourceDir = dir;
								onNavigateWeek(dir);
							},
						}}
						class="relative overflow-hidden {compact
							? 'rounded-br-2xl bg-surface-card'
							: 'p-1 -m-1'}"
						style="grid-column: 2 / -1;"
					>
						{#if compact}
							<div
								class="pointer-events-none absolute inset-0 border-r-[1.5px] border-r-edge border-b-[1.5px] border-b-edge rounded-br-2xl z-20"
								aria-hidden="true"
							></div>
						{/if}

						<div
							bind:this={innerCellsEl}
							class="grid {compact ? 'gap-0' : 'gap-1.5'}"
							style="grid-template-columns: repeat({weekColumns.length}, minmax(0, 1fr));"
						>
							{#each courses as course, courseIdx (course.id)}
								{@const isLastRow = courseIdx === courses.length - 1}
								{#each weekColumns as col, colIdx (`${course.id}:${col.date}`)}
									{@const cellKey = `${course.id}:${col.date}`}
									{@const slots = timetableSlots[cellKey] ?? []}
									{@const hasAdHoc = slots.some(
										(s) => s.scheduleType === "AD_HOC",
									)}
									{@const hasNote = slots.some((s) => hasSlotNote(s))}
									{@const isCellEditable = canEditCourseForGrid(course)}
									{@const isCellHighlighted =
										singleSlotPopup?.key === cellKey ||
										emptyCellPopup?.key === cellKey ||
										multiCellState?.key === cellKey}
									{@const isCellCompReady =
										isCellHighlighted && isCellEditable}
									{@const isAfterCutoff = Boolean(
										cutoffDate && col.date > cutoffDate,
									)}
									<div
										class="{compact
											? `${colIdx < weekColumns.length - 1 ? 'border-r border-r-surface-divider' : ''} ${!isLastRow ? 'border-b border-b-surface-divider' : ''} relative bg-surface-card h-9.5 overflow-hidden flex flex-col transition-opacity duration-150`
											: `relative rounded-xl border-[1.5px] ${slots.length > 0 ? 'border-edge bg-surface' : 'border-dashed border-edge-subtle bg-surface-muted'} h-14.5 overflow-hidden flex flex-col transition-opacity duration-150 ${isAfterCutoff ? 'opacity-40' : ''}`} {isCellHighlighted
											? 'ring-2 ring-ink-ring ring-offset-1 ring-offset-surface-raised z-10'
											: ''}"
									>
								<div
									class="flex-1 w-full h-full flex flex-col {compact
										? `${slots.length > 0 ? 'bg-surface' : 'bg-surface-empty'} transition-opacity duration-150 ${isAfterCutoff ? 'opacity-40' : ''}`
										: ''}"
								>
								{#if slots.length === 0}
									<button
										type="button"
										disabled={!activeSemester || !isCellEditable}
										onpointerdown={() =>
											handleCellPointerDown(false, cellKey)}
										onclick={(e) =>
											handleReclickOrOpenCell(
												cellKey,
												course,
												col.date,
												slots,
												e.currentTarget,
											)}
										class="flex-1 w-full h-full flex items-center justify-center text-xs text-ink-faint focus:outline-none {activeSemester && isCellEditable
											? 'cursor-pointer hover:bg-surface-muted-hover transition-colors'
											: ''}"
										title={activeSemester && isCellEditable
											? isCellCompReady
												? `Add compensation class for ${course.name} on ${formatShortDate(col.date)}`
												: `Select ${course.name} on ${formatShortDate(col.date)}`
											: undefined}
										aria-label={isCellCompReady
											? `Add compensation class for ${course.name} on ${formatShortDate(col.date)}`
											: isCellEditable
												? `Select ${course.name} on ${formatShortDate(col.date)}`
												: `No class for ${course.name} on ${formatShortDate(col.date)}`}
									>
										{#if isCellCompReady}
											{@render cellCompPrompt(
												compact,
												"text-ink",
											)}
										{:else}
											—
										{/if}
									</button>
								{:else if $isDesktopHover && slots.length === 1}
									<div
										class="relative flex-1 w-full h-full flex flex-col group"
										aria-label={isCellCompReady
											? `Add compensation class for ${course.name} on ${formatShortDate(col.date)}`
											: `${course.name} on ${formatShortDate(col.date)}: ${cellSummary(course, slots)}`}
									>
										<div
											class="flex-1 w-full h-full flex"
										>
											<div
												class="flex-1 flex items-center justify-center {blockColorClass(
													slots[0].status,
												)} transition-colors"
											>
												{#if isCellCompReady}
													{@render cellCompPrompt(
														compact,
														compPromptColorClass(slots),
													)}
												{:else}
													{@render slotStatusIcon(
														slots[0].status,
														compact,
													)}
												{/if}
											</div>
										</div>

										{#if hasNote && !isCellCompReady}
											{@render noteIndicator(compact)}
										{/if}

										{#if hasAdHoc && !isCellCompReady}
											<span
												class="absolute {compact
													? 'top-0.5 right-1 text-[9.5px]'
													: 'top-1 right-1.5 text-[10.5px]'} font-extrabold uppercase tracking-wide {statusIconColorClass(
													slots[slots.length - 1].status,
												)} pointer-events-none leading-none"
												title="Includes compensation class"
											>
												comp
											</span>
										{/if}

										{#if isCellHighlighted}
											<button
												type="button"
												onpointerdown={() =>
													handleCellPointerDown(
														false,
														cellKey,
													)}
												onclick={(e) =>
													handleReclickOrOpenCell(
														cellKey,
														course,
														col.date,
														slots,
														e.currentTarget,
													)}
												class="absolute inset-0 cursor-pointer focus:outline-none"
												title={isCellCompReady
													? `Add compensation class for ${course.name} on ${formatShortDate(col.date)}`
													: `Close options for ${course.name} on ${formatShortDate(col.date)}`}
												aria-label={isCellCompReady
													? `Add compensation class for ${course.name} on ${formatShortDate(col.date)}`
													: `Close options for ${course.name} on ${formatShortDate(col.date)}`}
											></button>
										{:else}
											{@render cellHoverActions(
												slots[0],
												cellKey,
												course.name,
												compact,
											)}
										{/if}
									</div>
								{:else}
									<button
										type="button"
										onpointerdown={() =>
											handleCellPointerDown(false, cellKey)}
										onclick={(e) => {
											if (slots.length > 0) {
												handleReclickOrOpenCell(
													cellKey,
													course,
													col.date,
													slots,
													e.currentTarget,
												);
											}
										}}
										class="relative flex-1 w-full h-full flex flex-col cursor-pointer focus:outline-none overflow-hidden group"
										aria-label={isCellCompReady
											? `Add compensation class for ${course.name} on ${formatShortDate(col.date)}`
											: `${course.name} on ${formatShortDate(col.date)}: ${cellSummary(course, slots)}`}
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
														{#if isCellCompReady}
															{@render cellCompPrompt(
																compact,
																compPromptColorClass(
																	slots,
																),
															)}
														{:else}
															{@render slotStatusIcon(
																s.status,
																compact,
															)}
														{/if}
													{/if}
												</div>
											{/each}
										</div>

										{#if slots.length > 1}
											<div
												class="absolute inset-0 flex items-center justify-center pointer-events-none"
											>
												{#if isCellCompReady}
													{@render cellCompPrompt(
														compact,
														compPromptColorClass(
															slots,
														),
													)}
												{:else}
													<span
														class="{compact
															? 'text-xs'
															: 'text-[13.5px]'} font-mono-num font-extrabold text-ink"
													>
														{cellSummary(course, slots)}
													</span>
												{/if}
											</div>
										{/if}

										{#if hasNote && !isCellCompReady}
											{@render noteIndicator(compact)}
										{/if}

										{#if hasAdHoc && !isCellCompReady}
											<span
												class="absolute {compact
													? 'top-0.5 right-1 text-[9.5px]'
													: 'top-1 right-1.5 text-[10.5px]'} font-extrabold uppercase tracking-wide {statusIconColorClass(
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
							</div>
								{/each}
							{/each}
						</div>
					</div>
				</div>
			</div>

			<div
				class="flex flex-wrap items-center gap-3 text-[12.5px] text-ink-muted pt-1"
			>
				<span class="inline-flex items-center gap-1.5">
					<span
						class="w-3.5 h-3.5 rounded bg-present border border-edge"
					></span> Attended
				</span>
				<span class="inline-flex items-center gap-1.5">
					<span
						class="w-3.5 h-3.5 rounded bg-absent border border-edge"
					></span> Absent
				</span>
				<span class="inline-flex items-center gap-1.5">
					<span
						class="w-3.5 h-3.5 rounded bg-od border border-edge"
					></span> OD
				</span>
				<span class="inline-flex items-center gap-1.5">
					<span
						class="w-3.5 h-3.5 rounded bg-surface-track border border-edge"
					></span> No Data
				</span>
				<span class="inline-flex items-center gap-1.5">
					<span
						class="w-3.5 h-3.5 rounded striped-cancelled border border-edge"
					></span> Cancelled
				</span>
			</div>
		{/if}
	</div>
</section>

<!-- Single-session cell: opens attendance options popup directly -->
{#each singleSlotMenuState ? [singleSlotMenuState] : [] as menu (menu.popup.key)}
	<SlotActionMenu
		slot={menu.slot}
		allowCancel={menu.allowEdit}
		attendanceLocked={menu.locked}
		anchorEl={menu.popup.anchorEl}
		ignoreOutsideEl={menu.popup.key.startsWith("multi:")
			? (multiCellState?.anchorEl ?? null)
			: menu.popup.anchorEl}
		onClose={() => (singleSlotPopup = null)}
		onMark={trackedMark}
		onUnmark={trackedUnmark}
		onReschedule={menu.allowEdit ? trackedReschedule : undefined}
		onDeleteComp={menu.allowEdit ? trackedDeleteComp : undefined}
		onSaveNote={trackedSaveNote}
		onUndoActivity={handleNestedModalUndo}
	/>
{/each}

<!-- Weekday column header: opens bulk attendance & day note popup -->
{#if dayPopup}
	{@const daySlotsList = slotsForDate(dayPopup.date)}
	{@const allowCancelDay =
		!activeSemester?.isShared ||
		daySlotsList.some((s) =>
			canEditCourseForGrid(courses.find((c) => c.id === s.courseId)),
		)}
	<DayActionMenu
		date={dayPopup.date}
		slots={daySlotsList}
		dayNote={dayNotesByDate[dayPopup.date] ?? null}
		allowCancel={allowCancelDay}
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
				) &&
				!(
					multiCellState?.anchorEl &&
					target instanceof Node &&
					multiCellState.anchorEl.contains(target)
				),
			onDismiss: () => (multiCellState = null),
			onScroll: () => {
				syncMultiPopupSpec();
				multiPopup.follow();
			},
			onResize: () => {
				syncMultiPopupSpec();
				multiPopup.refresh(false);
			},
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
									class="absolute top-1 right-1.5 text-[10.5px] font-extrabold uppercase tracking-wide {statusIconColorClass(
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
									class="absolute top-1 right-1.5 text-[10.5px] font-extrabold uppercase tracking-wide {statusIconColorClass(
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
					<p class="text-[13px] text-ink-muted font-mono-num">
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
						class="block text-xs font-bold text-ink-secondary mb-1"
					>
						Start Time (Optional)
					</label>
					<input
						id="comp-start"
						type="time"
						bind:value={compStartTime}
						class="w-full px-2.5 py-1.5 rounded-xl border-[1.5px] border-edge bg-surface text-[13px] font-mono-num"
					/>
				</div>
				<div>
					<label
						for="comp-end"
						class="block text-xs font-bold text-ink-secondary mb-1"
					>
						End Time (Optional)
					</label>
					<input
						id="comp-end"
						type="time"
						bind:value={compEndTime}
						class="w-full px-2.5 py-1.5 rounded-xl border-[1.5px] border-edge bg-surface text-[13px] font-mono-num"
					/>
				</div>
			</div>

			<div class="flex justify-end gap-2 pt-1">
				<button
					type="button"
					onclick={() => (compTarget = null)}
					class="paper-btn px-3.5 py-2 rounded-xl bg-surface text-[13px] font-bold"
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
					class="paper-btn px-4 py-2 rounded-xl bg-present text-[13px] font-extrabold text-ink disabled:opacity-40"
				>
					Add Comp Class
				</button>
			</div>
		</form>
	</div>
{/if}
