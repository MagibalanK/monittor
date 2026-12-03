<script lang="ts">
	import {
		ArrowDownToLine,
		ArrowLeftRight,
		CalendarRange,
		Hand,
		HelpCircle,
		PlusCircle,
		Pointer,
	} from "lucide-svelte";
	import type { CalendarSlotItem, SemesterDTO } from "$lib/types";
	import type { AttendanceStatus } from "$lib/utils/calculations";
	import {
		observeGuideTarget,
		replayGestureGuide,
	} from "$lib/stores/gestureGuide";
	import { isDesktopHover, isTouchScreen } from "$lib/stores/inputMode";
	import {
		formatShortDate,
		getDayOfWeekFromIso,
		DAY_FULL_LABELS,
	} from "$lib/utils/dates";
	import SwipeActionCard from "./SwipeActionCard.svelte";

	let {
		todayIso,
		todayClasses,
		activeSemester,
		hasCourses,
		swipeEnabled = false,
		onMark,
		onUnmark,
		onReschedule,
		onDeleteComp,
		onSaveNote,
		onUndoActivity,
		onOpenCreateSemester,
		onOpenSemesters,
		onOpenCreateCourse,
		onImportCourses,
	}: {
		todayIso: string;
		todayClasses: CalendarSlotItem[];
		activeSemester: SemesterDTO | null;
		hasCourses: boolean;
		swipeEnabled?: boolean;
		onMark: (slot: CalendarSlotItem, status: AttendanceStatus) => void;
		onUnmark: (slot: CalendarSlotItem) => void;
		onReschedule: (slot: CalendarSlotItem, targetDate: string) => void;
		onDeleteComp: (scheduleId: string) => void;
		onSaveNote: (slot: CalendarSlotItem, note: string) => void;
		onUndoActivity?: (activityId: string) => boolean | void;
		onOpenCreateSemester: () => void;
		onOpenSemesters: () => void;
		onOpenCreateCourse: () => void;
		onImportCourses: () => void;
	} = $props();

	let sectionEl = $state<HTMLElement | null>(null);

	const todayDayName = $derived(
		DAY_FULL_LABELS[getDayOfWeekFromIso(todayIso)],
	);
	const todayFormatted = $derived(formatShortDate(todayIso));
	const isOutsideSemester = $derived(
		activeSemester
			? todayIso < activeSemester.startDate ||
					todayIso > activeSemester.endDate
			: false,
	);
</script>

<section bind:this={sectionEl} class="space-y-2.5">
	<div class="flex flex-wrap items-center justify-between gap-2 px-0.5">
		<div class="flex items-center gap-2.5">
			<div>
				<h2
					class="text-lg font-extrabold tracking-tight text-gray-900 leading-tight"
				>
					Today's Classes
				</h2>
				<p class="text-xs text-gray-600">
					{todayDayName}, {todayFormatted}
					{#if isOutsideSemester && activeSemester}
						<span class="ml-1.5 text-amber-700 font-semibold"
							>(Outside semester dates)</span
						>
					{/if}
				</p>
			</div>
		</div>

		{#if activeSemester || (swipeEnabled && todayClasses.length > 0 && !$isDesktopHover)}
			<div class="flex items-center gap-2 ml-auto shrink-0">
				{#if swipeEnabled && todayClasses.length > 0 && !$isDesktopHover}
					{#if $isTouchScreen}
						<button
							type="button"
							onclick={() => {
								const el =
									sectionEl?.querySelector<HTMLElement>(
										"[data-guide-today-first]",
									) ?? null;
								replayGestureGuide(
									"today",
									todayClasses[0],
									el,
								);
							}}
							class="inline-flex items-center justify-center p-1.5 text-gray-700 hover:text-gray-900 transition-colors"
							aria-label="View Today's Classes touch guide"
							title="Touch Gesture Guide"
						>
							<HelpCircle class="w-4 h-4" />
						</button>
					{:else}
						<div
							class="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white border border-gray-800 text-[11px] font-semibold text-gray-700"
						>
							<Hand class="w-3 h-3" />
							<span>Swipe • ↑ Present ↓ Absent •</span>
							<Pointer class="w-3 h-3" />
							<span> Tap for menu</span>
						</div>
					{/if}
				{/if}

				{#if activeSemester}
					<button
						type="button"
						onclick={onOpenSemesters}
						class="inline-flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-1.5 text-xs font-bold text-gray-700 hover:text-gray-900 max-w-32.5 sm:max-w-57.5"
						title="Manage Semesters"
					>
						<span class="truncate">
							{activeSemester.name}
						</span>
						<ArrowLeftRight class="w-3.5 h-3.5 shrink-0" />
					</button>
				{/if}
			</div>
		{/if}
	</div>

	{#if !activeSemester}
		<div
			class="paper-card p-5 flex flex-col sm:flex-row items-center justify-between gap-3"
		>
			<div class="text-center sm:text-left">
				<p class="text-sm font-bold text-gray-900">
					Welcome to Monittor!
				</p>
				<p class="text-xs text-gray-600 mt-0.5">
					Start by creating your first semester
				</p>
			</div>
			<button
				type="button"
				onclick={onOpenCreateSemester}
				class="paper-btn px-4 py-2 rounded-xl bg-[#86EFAC] text-xs font-extrabold text-gray-900 inline-flex items-center gap-1.5 shrink-0"
			>
				<PlusCircle class="w-4 h-4" /> Create Semester
			</button>
		</div>
	{:else if !hasCourses}
		<div
			class="paper-card p-5 flex flex-col sm:flex-row items-center justify-between gap-3"
		>
			<div>
				<p class="text-sm font-bold text-gray-900">
					No courses in {activeSemester.name} yet
				</p>
				<p class="text-xs text-gray-600 mt-0.5">
					Add courses one by one, or import them from your timetable
					photo.
				</p>
			</div>
			<div class="flex flex-wrap items-center gap-2 shrink-0">
				<button
					type="button"
					onclick={onImportCourses}
					class="paper-btn px-4 py-2 rounded-xl bg-[#93C5FD] text-xs font-extrabold text-gray-900 inline-flex items-center gap-1.5"
				>
					<ArrowDownToLine class="w-4 h-4" /> Import Courses (easier)
				</button>
				<button
					type="button"
					onclick={onOpenCreateCourse}
					class="paper-btn dark-neutral-btn px-4 py-2 rounded-xl bg-[#FDE047] text-xs font-extrabold text-gray-900 inline-flex items-center gap-1.5"
				>
					<PlusCircle class="w-4 h-4" /> Add Course Manually
				</button>
			</div>
		</div>
	{:else if todayClasses.length === 0}
		<p class="text-xs text-gray-600 px-0.5 py-1">
			No classes scheduled for today! Enjooy ^o^
		</p>
	{:else if todayClasses.length > 0}
		<div class="flex flex-wrap items-stretch gap-2">
			{#each todayClasses as slot, index (`${slot.scheduleId}:${slot.date}`)}
				<div
					data-guide-today-first={index === 0 ? "true" : undefined}
					use:observeGuideTarget={swipeEnabled && index === 0
						? { kind: "today", slot }
						: null}
					class="w-fit max-w-full"
				>
					<SwipeActionCard
						{slot}
						compact={true}
						{swipeEnabled}
						{onMark}
						{onUnmark}
						{onReschedule}
						{onDeleteComp}
						{onSaveNote}
						{onUndoActivity}
					/>
				</div>
			{/each}
		</div>
	{/if}
</section>
