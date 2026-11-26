<script lang="ts">
	import { fade, scale } from "svelte/transition";
	import { cubicOut } from "svelte/easing";
	import {
		CalendarPlus,
		Check,
		FileJson,
		ChevronLeft,
		ChevronRight,
		HelpCircle,
		MoreHorizontal,
		Plus,
		Sparkles,
		TableProperties,
		X,
	} from "lucide-svelte";
	import {
		observeGuideTarget,
		replayGestureGuide,
	} from "$lib/stores/gestureGuide";
	import { isDesktopHover, isTouchScreen } from "$lib/stores/inputMode";
	import { themeMode } from "$lib/stores/preferences";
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
		formatShortDate,
		formatWeekRange,
		getWeekDays,
	} from "$lib/utils/dates";
	import { computeAnchoredPosition, portal } from "$lib/utils/portal";
	import CourseIcon from "./CourseIcon.svelte";
	import SlotActionMenu from "./SlotActionMenu.svelte";
	import SwipeActionCard from "./SwipeActionCard.svelte";

	let {
		courses,
		activeSemester,
		weekMondayIso,
		todayIso,
		weekColumns,
		timetableSlots,
		compact = true,
		onNavigateWeek,
		onMark,
		onUnmark,
		onReschedule,
		onAddComp,
		onDeleteComp,
		onAddCourse,
		onImportCourses,
		onSelectCourse,
	}: {
		courses: CourseDTO[];
		activeSemester: SemesterDTO | null;
		weekMondayIso: string;
		todayIso: string;
		weekColumns: WeekColumnDTO[];
		timetableSlots: Record<string, CalendarSlotItem[]>;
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
		onAddCourse: () => void;
		onImportCourses: () => void;
		onSelectCourse: (course: CourseDTO) => void;
	} = $props();

	let sectionEl = $state<HTMLElement | null>(null);
	let addCompMode = $state(false);
	let multiCellState = $state<{ key: string; anchorEl: HTMLElement } | null>(
		null,
	);
	let multiPopupPos = $state({ left: 12, top: 12 });
	let multiCellWidth = $state(96);
	let multiArmed = $state(false);
	let singleSlotPopup = $state<{
		slot: CalendarSlotItem;
		anchorEl: HTMLElement;
	} | null>(null);

	$effect(() => {
		if (!multiCellState) {
			multiArmed = false;
			return;
		}
		multiArmed = false;
		const timer = setTimeout(() => {
			multiArmed = true;
		}, 80);
		return () => clearTimeout(timer);
	});

	let compTarget = $state<{ course: CourseDTO; date: string } | null>(null);
	let compStartTime = $state("");
	let compEndTime = $state("");

	let swipeCellKey = $state<string | null>(null);
	let swipeStartX = 0;
	let swipeStartY = 0;
	let swipeDidDrag = false;
	let swipeDy = $state(0);
	let swipeSnappingBack = $state(false);
	let swipeSnapTargetZero = $state(false);
	let swipeSnapDir = $state<"up" | "down" | null>(null);
	let swipeSnapTimer: ReturnType<typeof setTimeout> | null = null;
	let swipeIntent = $state<"ATTENDED" | "ABSENT" | null>(null);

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

	const firstGuideCell = $derived.by(() => {
		if (addCompMode) return null;
		let multiFallback: {
			key: string;
			slot: CalendarSlotItem;
			isMultiCell: boolean;
		} | null = null;
		for (const course of courses) {
			for (const col of displayColumns) {
				const cellKey = `${course.id}:${col.date}`;
				const slots = timetableSlots[cellKey] ?? [];
				if (slots.length === 1) {
					return { key: cellKey, slot: slots[0], isMultiCell: false };
				}
				if (!multiFallback && slots.length > 1) {
					multiFallback = {
						key: cellKey,
						slot: slots[0],
						isMultiCell: true,
					};
				}
			}
		}
		return multiFallback;
	});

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
		multiCellWidth = cellW;
		const estHeight = Math.min(320, multiCellSlots.length * 56 + 16);
		multiPopupPos = computeAnchoredPosition(
			multiCellState.anchorEl,
			cellW + 12,
			estHeight,
		);
	}

	$effect(() => {
		if (!multiCellState || !multiCellSlots) return;
		refreshMultiPos();
	});

	function blockColorClass(status: SlotDisplayStatus): string {
		switch (status) {
			case "ATTENDED":
				return "bg-[#86EFAC]";
			case "ABSENT":
				return "bg-[#FDA4AF]";
			case "OD":
				return "bg-[#FDE047]";
			case "CANCELLED":
				return "striped-cancelled";
			default:
				return "bg-gray-200";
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

	function openCellInteraction(
		key: string,
		slots: CalendarSlotItem[],
		anchorEl: HTMLElement,
	) {
		if (slots.length === 1) {
			if (!key.startsWith("multi:")) {
				multiCellState = null;
			}
			singleSlotPopup = { slot: slots[0], anchorEl };
		} else if (slots.length > 1) {
			singleSlotPopup = null;
			multiCellState =
				multiCellState?.key === key ? null : { key, anchorEl };
		}
	}

	function triggerSwipeSnapBack() {
		if (Math.abs(swipeDy) <= 6) {
			swipeCellKey = null;
			swipeDy = 0;
			swipeSnappingBack = false;
			swipeSnapTargetZero = false;
			swipeSnapDir = null;
			swipeIntent = null;
			return;
		}
		if (swipeSnapTimer) clearTimeout(swipeSnapTimer);
		swipeSnapDir = swipeDy < 0 ? "up" : "down";
		swipeSnappingBack = true;
		swipeSnapTargetZero = false;
		swipeIntent = null;
		requestAnimationFrame(() => {
			if (swipeSnappingBack) {
				swipeSnapTargetZero = true;
			}
		});
		swipeSnapTimer = setTimeout(() => {
			swipeCellKey = null;
			swipeDy = 0;
			swipeSnappingBack = false;
			swipeSnapTargetZero = false;
			swipeSnapDir = null;
			swipeSnapTimer = null;
		}, 200);
	}

	function handleCellPointerDown(
		e: PointerEvent,
		key: string,
		slots: CalendarSlotItem[],
	) {
		if (addCompMode) return;
		if ($isDesktopHover || e.pointerType !== "touch") return;
		if (slots.length !== 1) return;
		if (swipeSnapTimer) {
			clearTimeout(swipeSnapTimer);
			swipeSnapTimer = null;
		}
		swipeCellKey = key;
		swipeStartX = e.clientX;
		swipeStartY = e.clientY;
		swipeDidDrag = false;
		swipeDy = 0;
		swipeSnappingBack = false;
		swipeSnapTargetZero = false;
		swipeSnapDir = null;
		swipeIntent = null;
	}

	function handleCellPointerMove(e: PointerEvent, key: string) {
		if (swipeCellKey !== key) return;
		const dx = e.clientX - swipeStartX;
		const dy = e.clientY - swipeStartY;
		if (!swipeDidDrag && Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy)) {
			swipeCellKey = null;
			swipeDy = 0;
			swipeIntent = null;
			return;
		}
		if (Math.abs(dy) > 6) {
			swipeDy = Math.max(-44, Math.min(44, dy));
		}
		if (Math.abs(dy) > 12) {
			swipeDidDrag = true;
			if (dy <= -28) swipeIntent = "ATTENDED";
			else if (dy >= 28) swipeIntent = "ABSENT";
			else swipeIntent = null;
		}
	}

	function handleCellPointerUp(
		e: PointerEvent,
		key: string,
		slots: CalendarSlotItem[],
	) {
		if (addCompMode) return;
		const activeIntent = swipeCellKey === key ? swipeIntent : null;
		const dragged = swipeCellKey === key && swipeDidDrag;

		if (activeIntent && slots.length === 1) {
			swipeCellKey = null;
			swipeDy = 0;
			swipeSnappingBack = false;
			swipeSnapDir = null;
			swipeIntent = null;
			onMark(slots[0], activeIntent);
			return;
		}
		if (swipeCellKey === key) {
			triggerSwipeSnapBack();
		}
		if (!dragged && slots.length > 0) {
			openCellInteraction(key, slots, e.currentTarget as HTMLElement);
		}
	}

	function handleCellPointerCancel() {
		triggerSwipeSnapBack();
	}

	function openCompPrompt(course: CourseDTO, date: string) {
		compTarget = { course, date };
		compStartTime = "";
		compEndTime = "";
	}

	function submitComp(e: SubmitEvent) {
		e.preventDefault();
		if (!compTarget) return;
		const target = compTarget;
		const startTime = compStartTime || null;
		const endTime = compEndTime || null;
		compTarget = null;
		addCompMode = false;
		onAddComp({
			courseId: target.course.id,
			specificDate: target.date,
			startTime,
			endTime,
		});
	}
</script>

<svelte:window
	onresize={refreshMultiPos}
	onkeydown={(e) => {
		if (e.key === "Escape") {
			if (compTarget) compTarget = null;
			else if (multiCellState) multiCellState = null;
		}
	}}
/>

<section bind:this={sectionEl} class="space-y-2.5">
	<div class="flex flex-wrap items-center justify-between gap-3 px-0.5">
		<div class="flex items-center gap-2.5">
			<div>
				<h2
					class="text-lg font-extrabold tracking-tight text-gray-900 leading-tight"
				>
					Time Table!
				</h2>
				<p class="text-xs text-gray-600 font-mono-num">{weekLabel}</p>
			</div>
		</div>

		<div class="flex flex-wrap items-center gap-2">
			<div
				class="inline-flex items-center rounded-xl border-[1.5px] border-gray-800 bg-white overflow-hidden"
			>
				<button
					type="button"
					onclick={() => onNavigateWeek(-1)}
					class="px-2.5 py-1.5 hover:bg-[#FAF6EE] border-r border-gray-800"
					aria-label="Previous week"
				>
					<ChevronLeft class="w-4 h-4" />
				</button>
				<button
					type="button"
					onclick={() => onNavigateWeek("today")}
					class="px-2.5 min-[450px]:px-3 py-1.5 text-xs font-extrabold hover:bg-[#FAF6EE] border-r border-gray-800 inline-flex items-center justify-center"
					aria-label="This Week"
					title="This Week"
				>
					<span
						class="min-[450px]:hidden w-3 h-3 rounded-full border-[1.75px] border-gray-800"
					></span>
					<span class="hidden min-[450px]:inline">This Week</span>
				</button>
				<button
					type="button"
					onclick={() => onNavigateWeek(1)}
					class="px-2.5 py-1.5 hover:bg-[#FAF6EE]"
					aria-label="Next week"
				>
					<ChevronRight class="w-4 h-4" />
				</button>
			</div>

			{#if activeSemester}
				{#if courses.length > 0}
					<button
						type="button"
						onclick={() => {
							addCompMode = !addCompMode;
							multiCellState = null;
							singleSlotPopup = null;
						}}
						class="paper-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-extrabold {addCompMode
							? 'bg-[#FDE047] text-gray-900'
							: 'bg-white hover:bg-[#FEFCE8] text-gray-900'}"
					>
						<CalendarPlus class="w-3.5 h-3.5" />
						{addCompMode ? "Done" : "Add Comp"}
					</button>
				{/if}
				<button
					type="button"
					onclick={onAddCourse}
					class="paper-btn inline-flex items-center gap-1.5 px-2 min-[400px]:px-3 py-1.5 rounded-xl bg-[#86EFAC] hover:bg-[#4ade80] text-xs font-extrabold text-gray-900"
					aria-label="Add Course"
					title="Add Course"
				>
					<Plus class="w-3.5 h-3.5" />
					<span class="hidden min-[400px]:inline">Add Course</span>
				</button>
				{#if $isTouchScreen && firstGuideCell}
					<button
						type="button"
						onclick={() => {
							const el =
								sectionEl?.querySelector<HTMLElement>(
									"[data-guide-timetable-cell]",
								) ?? null;
							replayGestureGuide(
								"timetable",
								firstGuideCell.slot,
								el,
								firstGuideCell.isMultiCell,
							);
						}}
						class="paper-btn inline-flex items-center justify-center p-1.5 rounded-xl bg-white hover:bg-[#FAF6EE] text-gray-700"
						aria-label="View timetable cell touch guide"
						title="Touch Gesture Guide"
					>
						<HelpCircle class="w-4 h-4" />
					</button>
				{/if}
			{/if}
		</div>
	</div>

	<div class={courses.length > 0 ? "space-y-2.5" : "paper-card p-4 sm:p-6"}>
		{#if courses.length === 0}
			<div
				class="rounded-xl border border-dashed border-gray-300 bg-[#FAF6EE] p-8 text-center"
			>
				<p class="text-xs font-bold text-gray-600">
					Your weekly timetable will appear here once you add courses
				</p>
				<button
					type="button"
					onclick={onImportCourses}
					class="paper-btn mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#93C5FD] text-xs font-extrabold text-gray-900"
				>
					<FileJson class="w-3.5 h-3.5" /> Import courses from a timetable photo
				</button>
			</div>
		{:else}
			<div class="overflow-x-auto {compact ? '' : 'pb-1'}">
				<div
					class={compact
						? "grid gap-[1px] bg-gray-800 w-full rounded-2xl border-[1.5px] border-gray-800 overflow-hidden"
						: "grid gap-1.5 min-w-[640px]"}
					style={compact
						? `grid-template-columns: fit-content(112px) repeat(${displayColumns.length}, minmax(36px, 1fr));`
						: `grid-template-columns: max-content repeat(${displayColumns.length}, minmax(84px, 1fr));`}
				>
					<div
						class={compact
							? "min-w-0 max-w-[112px] px-1.5 py-1.5 rounded-none bg-[#F3EDE0] text-[10px] font-extrabold uppercase tracking-wider text-gray-700 flex items-center"
							: "max-w-[190px] px-3 py-2 rounded-xl bg-[#F3EDE0] border-[1.5px] border-gray-800 text-[11px] font-extrabold uppercase tracking-wider text-gray-700 flex items-center"}
					>
						Course
					</div>

					{#each displayColumns as col (col.date)}
						<div
							class="{compact
								? 'px-0.5 py-1.5 rounded-none leading-tight'
								: 'px-2 py-2 rounded-xl border-[1.5px] border-gray-800'} text-center {col.isToday
								? 'bg-[#DBEAFE]'
								: col.isWeekend
									? 'bg-[#FEF3C7]'
									: 'bg-[#F3EDE0]'}"
						>
							<p
								class="{compact
									? 'text-[10px]'
									: 'text-xs'} font-extrabold text-gray-900"
							>
								{DAY_LABELS[col.day]}
							</p>
							<p
								class="{compact
									? 'text-[9px]'
									: 'text-[10px]'} font-mono-num text-gray-600"
							>
								{formatShortDate(col.date)}
							</p>
						</div>
					{/each}

					{#each courses as course (course.id)}
						{#if compact}
							<button
								type="button"
								onclick={() => onSelectCourse(course)}
								class="min-w-0 max-w-[112px] overflow-hidden rounded-none bg-white hover:bg-[#FAF6EE] text-left flex flex-col justify-center px-2 py-1.5 cursor-pointer transition-colors"
								title="View {course.name} details"
								aria-label="View {course.name} details"
							>
								<p
									class="text-[11px] leading-tight font-extrabold text-gray-900 truncate w-full"
								>
									{course.name}
								</p>
								<p
									class="text-[9px] leading-tight font-mono-num text-gray-500"
								>
									{course.stats.percentage.toFixed(0)}%
								</p>
							</button>
						{:else}
							<button
								type="button"
								onclick={() => onSelectCourse(course)}
								class="w-full max-w-[190px] overflow-hidden rounded-xl border-[1.5px] border-gray-800 bg-white hover:bg-[#FAF6EE] flex items-center gap-2 px-3 py-2.5 text-left transition-colors cursor-pointer"
								title="View {course.name} details"
								aria-label="View {course.name} details"
							>
								<span
									class="w-6 h-6 rounded-lg border border-gray-800 flex items-center justify-center shrink-0"
									style="background-color: {getThemedCourseColor(course.color, $themeMode === 'dark')};"
								>
									<CourseIcon
										name={course.iconSvg}
										class="w-3.5 h-3.5 text-gray-900"
									/>
								</span>
								<div class="min-w-0 flex-1">
									<p
										class="text-xs font-extrabold text-gray-900 truncate"
									>
										{course.name}
									</p>
									<p
										class="text-[10px] font-mono-num text-gray-500"
									>
										{course.stats.percentage.toFixed(0)}%
									</p>
								</div>
							</button>
						{/if}

						{#each displayColumns as col (`${course.id}:${col.date}`)}
							{@const cellKey = `${course.id}:${col.date}`}
							{@const slots = timetableSlots[cellKey] ?? []}
							{@const hasAdHoc = slots.some(
								(s) => s.scheduleType === "AD_HOC",
							)}
							<div
								data-guide-timetable-cell={firstGuideCell?.key ===
								cellKey
									? "true"
									: undefined}
								use:observeGuideTarget={firstGuideCell?.key ===
									cellKey && slots.length > 0
									? {
											kind: "timetable",
											slot: firstGuideCell.slot,
											isMultiCell:
												firstGuideCell.isMultiCell,
										}
									: null}
								class={compact
									? `relative rounded-none ${slots.length > 0 ? "bg-white" : "bg-[#FAF8F5]"} min-h-[38px] overflow-hidden flex flex-col`
									: `relative rounded-xl border-[1.5px] ${slots.length > 0 ? "border-gray-800 bg-white" : "border-dashed border-gray-300 bg-[#FAF6EE]/60"} min-h-[58px] overflow-hidden flex flex-col`}
							>
								{#if addCompMode}
									<button
										type="button"
										onclick={() =>
											openCompPrompt(course, col.date)}
										class="w-full h-full flex-1 flex flex-col items-center justify-center gap-0.5 bg-[#FEFCE8]/90 hover:bg-[#FEF08A] transition-colors p-0.5 cursor-pointer"
										title="Add compensation class for {course.name} on {formatShortDate(
											col.date,
										)}"
									>
										<span
											class="{compact
												? 'w-5 h-5 rounded-none'
												: 'w-6 h-6 rounded-full'} bg-white border-[1.5px] border-gray-800 flex items-center justify-center"
										>
											<Plus
												class="{compact
													? 'w-3 h-3'
													: 'w-3.5 h-3.5'} text-gray-900"
											/>
										</span>
										{#if slots.length > 0 && !compact}
											<span
												class="text-[9px] font-mono-num font-bold text-gray-700"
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
										class="flex-1 flex items-center justify-center text-[10px] text-gray-400"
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
											class="flex-1 w-full h-full flex gap-[1px] bg-gray-800/20"
										>
											<div
												class="flex-1 {blockColorClass(
													slots[0].status,
												)} transition-colors"
											></div>
										</div>

										{#if hasAdHoc}
											<span
												class="absolute {compact
													? 'top-0.5 right-1 text-[8px]'
													: 'top-1 right-1.5 text-[9px]'} font-extrabold uppercase tracking-wide text-gray-800/80 pointer-events-none leading-none"
												title="Includes compensation class"
											>
												comp
											</span>
										{/if}

										<!-- Non-touch hover 3-way split: Present | Absent | Other -->
										<div
											class="absolute inset-0 grid grid-cols-3 opacity-0 group-hover:opacity-100 pointer-events-none group-hover:pointer-events-auto transition-opacity duration-150"
										>
											<button
												type="button"
												onclick={() =>
													onMark(
														slots[0],
														"ATTENDED",
													)}
												class="flex items-center justify-center bg-[#86EFAC]/95 hover:bg-[#4ade80] text-emerald-950 cursor-pointer"
												title="Mark Present"
												aria-label="Mark {course.name} Present"
											>
												<Check
													class={compact
														? "w-3 h-3"
														: "w-3.5 h-3.5"}
												/>
											</button>
											<button
												type="button"
												onclick={() =>
													onMark(slots[0], "ABSENT")}
												class="flex items-center justify-center bg-[#FDA4AF]/95 hover:bg-[#fb7185] text-rose-950 border-x border-gray-800/40 cursor-pointer"
												title="Mark Absent"
												aria-label="Mark {course.name} Absent"
											>
												<X
													class={compact
														? "w-3 h-3"
														: "w-3.5 h-3.5"}
												/>
											</button>
											<button
												type="button"
												onclick={(e) => {
													const cellWrapper =
														(
															e.currentTarget as HTMLElement
														).parentElement
															?.parentElement ??
														(e.currentTarget as HTMLElement);
													openCellInteraction(
														cellKey,
														slots,
														cellWrapper,
													);
												}}
												class="flex items-center justify-center bg-[#FFFDF8]/95 hover:bg-[#FEF08A] text-gray-900 cursor-pointer"
												title="Other options"
												aria-label="More options for {course.name}"
											>
												<MoreHorizontal
													class={compact
														? "w-3 h-3"
														: "w-3.5 h-3.5"}
												/>
											</button>
										</div>
									</div>
								{:else}
									<button
										type="button"
										onpointerdown={(e) =>
											handleCellPointerDown(
												e,
												cellKey,
												slots,
											)}
										onpointermove={(e) =>
											handleCellPointerMove(e, cellKey)}
										onpointerup={(e) =>
											handleCellPointerUp(
												e,
												cellKey,
												slots,
											)}
										onpointercancel={handleCellPointerCancel}
										onkeydown={(e) => {
											if (
												e.key === "Enter" ||
												e.key === " "
											) {
												e.preventDefault();
												openCellInteraction(
													cellKey,
													slots,
													e.currentTarget,
												);
											}
										}}
										style="touch-action: pan-x;"
										class="relative flex-1 w-full h-full flex flex-col cursor-pointer focus:outline-none overflow-hidden group"
										aria-label="{course.name} on {formatShortDate(
											col.date,
										)}: {cellSummary(course, slots)}"
									>
										<div
											class="flex-1 w-full h-full flex gap-[1px] bg-gray-800/20"
										>
											{#each slots as s (`${s.scheduleId}:${s.date}`)}
												<div
													class="flex-1 {blockColorClass(
														s.status,
													)} transition-colors"
												></div>
											{/each}
										</div>

										{#if slots.length > 1}
											<div
												class="absolute inset-0 flex items-center justify-center pointer-events-none"
											>
												<span
													class="{compact
														? 'text-[10px]'
														: 'text-xs'} font-mono-num font-extrabold text-gray-900"
												>
													{cellSummary(course, slots)}
												</span>
											</div>
										{/if}

										{#if hasAdHoc}
											<span
												class="absolute {compact
													? 'top-0.5 right-1 text-[8px]'
													: 'top-1 right-1.5 text-[9px]'} font-extrabold uppercase tracking-wide text-gray-800/80 pointer-events-none leading-none"
												title="Includes compensation class"
											>
												comp
											</span>
										{/if}

										{#if swipeCellKey === cellKey && (Math.abs(swipeDy) > 6 || swipeSnappingBack)}
											{@const swipeProgress =
												swipeSnapTargetZero
													? 0
													: Math.min(
															1,
															Math.abs(swipeDy) /
																28,
														)}
											{@const isUp = swipeSnappingBack
												? swipeSnapDir === "up"
												: swipeDy < 0}
											<div
												class="absolute inset-0 flex items-center justify-center text-[10px] font-extrabold pointer-events-none {isUp
													? 'bg-[#86EFAC]/95 text-emerald-950'
													: 'bg-[#FDA4AF]/95 text-rose-950'}"
												style="transform: translateY({isUp
													? (1 - swipeProgress) * 100
													: -(1 - swipeProgress) *
														100}%); opacity: {swipeSnapTargetZero
													? 0
													: 0.35 +
														swipeProgress *
															0.65}; transition: {swipeSnappingBack
													? 'transform 180ms ease-out, opacity 180ms ease-out'
													: 'none'};"
											>
												{#if swipeIntent}
													{isUp
														? "↑ Present"
														: "↓ Absent"}
												{/if}
											</div>
										{/if}
									</button>
								{/if}
							</div>
						{/each}
					{/each}
				</div>
			</div>

			<div
				class="flex flex-wrap items-center gap-3 text-[11px] text-gray-600 pt-1"
			>
				<span class="inline-flex items-center gap-1.5">
					<span
						class="w-3 h-3 rounded bg-[#86EFAC] border border-gray-800"
					></span> Attended
				</span>
				<span class="inline-flex items-center gap-1.5">
					<span
						class="w-3 h-3 rounded bg-[#FDA4AF] border border-gray-800"
					></span> Absent
				</span>
				<span class="inline-flex items-center gap-1.5">
					<span
						class="w-3 h-3 rounded bg-[#FDE047] border border-gray-800"
					></span> OD
				</span>
				<span class="inline-flex items-center gap-1.5">
					<span
						class="w-3 h-3 rounded bg-gray-200 border border-gray-800"
					></span> No Data
				</span>
				<span class="inline-flex items-center gap-1.5">
					<span
						class="w-3 h-3 rounded striped-cancelled border border-gray-800"
					></span> Cancelled
				</span>
			</div>
		{/if}
	</div>
</section>

<!-- Single-session cell: opens attendance options popup directly -->
{#if singleSlotPopup}
	<SlotActionMenu
		slot={singleSlotPopup.slot}
		anchorEl={singleSlotPopup.anchorEl}
		onClose={() => (singleSlotPopup = null)}
		{onMark}
		{onUnmark}
		{onReschedule}
		{onDeleteComp}
	/>
{/if}

<!-- Multi-cell (>1 class on same course/day): in-place mini modal with ONLY containing class buttons -->
{#if multiCellSlots}
	<div
		use:portal
		class="fixed inset-0 z-[9975] {multiArmed
			? 'pointer-events-auto'
			: 'pointer-events-none'}"
		role="presentation"
	>
		<button
			type="button"
			onclick={() => (multiCellState = null)}
			class="fixed inset-0 w-full h-full bg-transparent cursor-default"
			aria-label="Dismiss multi-class selector"
		></button>

		<div
			class="paper-card fixed z-[9980] p-1.5 bg-[#FFFDF8] space-y-1.5 max-h-[60vh] overflow-y-auto"
			style="left: {multiPopupPos.left}px; top: {multiPopupPos.top}px; width: {multiCellWidth +
				12}px;"
			onclick={(e) => e.stopPropagation()}
			onpointerup={(e) => e.stopPropagation()}
			role="dialog"
			aria-modal="true"
		>
			{#each multiCellSlots as slot (`${slot.scheduleId}:${slot.date}`)}
				{@const mKey = `multi:${slot.scheduleId}:${slot.date}`}
				<div
					class="relative h-12 rounded-xl border-[1.5px] border-gray-800 overflow-hidden flex flex-col"
				>
					{#if $isDesktopHover}
						<div
							class="relative flex-1 w-full h-full flex flex-col group"
							aria-label={slot.courseName}
						>
							<div
								class="flex-1 {blockColorClass(
									slot.status,
								)} transition-colors"
							></div>

							{#if slot.scheduleType === "AD_HOC"}
								<span
									class="absolute top-1 right-1.5 text-[9px] font-extrabold uppercase tracking-wide text-gray-800/80 pointer-events-none leading-none"
								>
									comp
								</span>
							{/if}

							<div
								class="absolute inset-0 grid grid-cols-3 opacity-0 group-hover:opacity-100 pointer-events-none group-hover:pointer-events-auto transition-opacity duration-150"
							>
								<button
									type="button"
									onclick={() => onMark(slot, "ATTENDED")}
									class="flex items-center justify-center bg-[#86EFAC]/95 hover:bg-[#4ade80] text-emerald-950 cursor-pointer"
									title="Mark Present"
									aria-label="Mark Present"
								>
									<Check class="w-3.5 h-3.5" />
								</button>
								<button
									type="button"
									onclick={() => onMark(slot, "ABSENT")}
									class="flex items-center justify-center bg-[#FDA4AF]/95 hover:bg-[#fb7185] text-rose-950 border-x border-gray-800/40 cursor-pointer"
									title="Mark Absent"
									aria-label="Mark Absent"
								>
									<X class="w-3.5 h-3.5" />
								</button>
								<button
									type="button"
									onclick={(e) => {
										const cellWrapper =
											(e.currentTarget as HTMLElement)
												.parentElement?.parentElement ??
											(e.currentTarget as HTMLElement);
										singleSlotPopup = {
											slot,
											anchorEl: cellWrapper,
										};
									}}
									class="flex items-center justify-center bg-[#FFFDF8]/95 hover:bg-[#FEF08A] text-gray-900 cursor-pointer"
									title="Other options"
									aria-label="More options"
								>
									<MoreHorizontal class="w-3.5 h-3.5" />
								</button>
							</div>
						</div>
					{:else}
						<button
							type="button"
							onpointerdown={(e) => {
								e.stopPropagation();
								handleCellPointerDown(e, mKey, [slot]);
							}}
							onpointermove={(e) =>
								handleCellPointerMove(e, mKey)}
							onpointerup={(e) => {
								e.preventDefault();
								e.stopPropagation();
								handleCellPointerUp(e, mKey, [slot]);
							}}
							onpointercancel={handleCellPointerCancel}
							onclick={(e) => e.stopPropagation()}
							style="touch-action: pan-x;"
							class="relative flex-1 w-full h-full flex flex-col cursor-pointer focus:outline-none"
							aria-label={slot.courseName}
						>
							<div
								class="flex-1 w-full {blockColorClass(
									slot.status,
								)} transition-colors"
							></div>

							{#if slot.scheduleType === "AD_HOC"}
								<span
									class="absolute top-1 right-1.5 text-[9px] font-extrabold uppercase tracking-wide text-gray-800/80 pointer-events-none leading-none"
								>
									comp
								</span>
							{/if}

							{#if swipeCellKey === mKey && (Math.abs(swipeDy) > 6 || swipeSnappingBack)}
								{@const swipeProgress = swipeSnapTargetZero
									? 0
									: Math.min(1, Math.abs(swipeDy) / 28)}
								{@const isUp = swipeSnappingBack
									? swipeSnapDir === "up"
									: swipeDy < 0}
								<div
									class="absolute inset-0 flex items-center justify-center text-[10px] font-extrabold pointer-events-none {isUp
										? 'bg-[#86EFAC]/95 text-emerald-950'
										: 'bg-[#FDA4AF]/95 text-rose-950'}"
									style="transform: translateY({isUp
										? (1 - swipeProgress) * 100
										: -(1 - swipeProgress) *
											100}%); opacity: {swipeSnapTargetZero
										? 0
										: 0.35 +
											swipeProgress *
												0.65}; transition: {swipeSnappingBack
										? 'transform 180ms ease-out, opacity 180ms ease-out'
										: 'none'};"
								>
									{#if swipeIntent}
										{isUp ? "↑ Present" : "↓ Absent"}
									{/if}
								</div>
							{/if}
						</button>
					{/if}
				</div>
			{/each}
		</div>
	</div>
{/if}

{#if compTarget}
	<div
		transition:fade={{ duration: 160 }}
		class="fixed inset-0 z-50 bg-gray-900/40 backdrop-blur-[1px] flex items-center justify-center p-4"
		onclick={(e) => {
			if (e.target === e.currentTarget) compTarget = null;
		}}
		role="dialog"
		aria-modal="true"
	>
		<form
			onsubmit={submitComp}
			transition:scale={{
				start: 0.94,
				duration: 200,
				opacity: 0,
				easing: cubicOut,
			}}
			class="paper-card w-full max-w-sm p-5 space-y-4 bg-[#FFFDF8]"
		>
			<div class="flex items-start justify-between gap-2">
				<div>
					<span
						class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#FDE047] border border-gray-800 text-[10px] font-extrabold uppercase"
					>
						<Sparkles class="w-3 h-3" /> Ad-Hoc Comp Class
					</span>
					<h3 class="text-base font-extrabold text-gray-900 mt-1.5">
						{compTarget.course.name}
					</h3>
					<p class="text-xs text-gray-600 font-mono-num">
						Date: {formatShortDate(compTarget.date)} ({compTarget.date})
					</p>
				</div>
				<button
					type="button"
					onclick={() => (compTarget = null)}
					class="p-1 rounded-lg hover:bg-gray-100"
					aria-label="Cancel add comp"
				>
					<X class="w-4 h-4" />
				</button>
			</div>

			<div class="grid grid-cols-2 gap-3">
				<div>
					<label
						for="comp-start"
						class="block text-[11px] font-bold text-gray-700 mb-1"
					>
						Start Time (Optional)
					</label>
					<input
						id="comp-start"
						type="time"
						bind:value={compStartTime}
						class="w-full px-2.5 py-1.5 rounded-xl border-[1.5px] border-gray-800 bg-white text-xs font-mono-num"
					/>
				</div>
				<div>
					<label
						for="comp-end"
						class="block text-[11px] font-bold text-gray-700 mb-1"
					>
						End Time (Optional)
					</label>
					<input
						id="comp-end"
						type="time"
						bind:value={compEndTime}
						class="w-full px-2.5 py-1.5 rounded-xl border-[1.5px] border-gray-800 bg-white text-xs font-mono-num"
					/>
				</div>
			</div>

			<div class="flex justify-end gap-2 pt-1">
				<button
					type="button"
					onclick={() => (compTarget = null)}
					class="paper-btn px-3.5 py-2 rounded-xl bg-white text-xs font-bold"
				>
					Cancel
				</button>
				<button
					type="submit"
					class="paper-btn px-4 py-2 rounded-xl bg-[#86EFAC] text-xs font-extrabold text-gray-900"
				>
					Add Comp Class
				</button>
			</div>
		</form>
	</div>
{/if}
