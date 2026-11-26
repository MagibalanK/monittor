<script lang="ts">
	import { replaceState } from '$app/navigation';
	import { page } from '$app/stores';
	import { onMount, untrack } from 'svelte';
	import type { PageData } from './$types';
	import {
		addCompScheduleApi,
		createCourseApi,
		createSemesterApi,
		deleteAccountApi,
		deleteCompScheduleApi,
		deleteCourseApi,
		deleteSemesterApi,
		markAttendanceApi,
		rescheduleClassApi,
		undoTodayApi,
		unmarkAttendanceApi,
		updateCourseApi,
		updatePreferencesApi,
		updateSemesterApi
	} from '$lib/api/client';
	import { createClientActivitiesAdapter } from '$lib/activities/client';
	import AttendanceDonut from '$lib/components/AttendanceDonut.svelte';
	import CourseDetailModal from '$lib/components/CourseDetailModal.svelte';
	import CourseFormModal from '$lib/components/CourseFormModal.svelte';
	import PreferencesModal from '$lib/components/PreferencesModal.svelte';
	import SaveStatusPopup from '$lib/components/SaveStatusPopup.svelte';
	import SemesterModal from '$lib/components/SemesterModal.svelte';
	import TimetableMatrix from '$lib/components/TimetableMatrix.svelte';
	import TodayClasses from '$lib/components/TodayClasses.svelte';
	import TopHeader from '$lib/components/TopHeader.svelte';
	import UndoRedoBar from '$lib/components/UndoRedoBar.svelte';
	import { activityHistory, getLocalDayStartIso } from '$lib/stores/history';
	import { clientPreferences } from '$lib/preferences/client';
	import { userPreferences } from '$lib/stores/preferences';
	import { enqueueDbSave } from '$lib/stores/saveStatus';
	import type {
		AttendanceRecordDTO,
		CalendarSlotItem,
		CourseDTO,
		RawCourseDTO,
		ScheduleSlotDTO,
		SemesterDTO
	} from '$lib/types';
	import type { UndoableActivity } from '$lib/types/history';
	import type { AttendanceStatus, DayOfWeek } from '$lib/utils/calculations';
	import { computeDashboardView } from '$lib/utils/dashboardEngine';
	import { addDaysIso, getWeekStartMonday } from '$lib/utils/dates';

	let { data }: { data: PageData } = $props();

	const userId = untrack(() => data.user.id);
	const initialSemId = untrack(() => data.dashboard.activeSemesterId);
	const initialRawCourses = untrack(() => data.dashboard.rawCourses);
	const initialRecords = untrack(() => data.dashboard.records);

	// Instant local state initialized from SSR PageData; the client adapter owns the canonical copy.
	let semesters = $state<SemesterDTO[]>(untrack(() => data.dashboard.semesters));
	let activeSemesterId = $state<string | null>(initialSemId);
	let rawCourses = $state<RawCourseDTO[]>(initialRawCourses);
	let records = $state<AttendanceRecordDTO[]>(initialRecords);
	let weekAnchorIso = $state<string>(untrack(() => data.dashboard.weekMondayIso));
	const todayIso = $derived(data.dashboard.todayIso);

	let showPreferencesModal = $state(false);
	let showSemesterModal = $state(false);
	let semesterModalInitialCreate = $state(false);
	let showCourseFormModal = $state(false);
	let editingCourse = $state<CourseDTO | null>(null);
	let selectedDetailCourseId = $state<string | null>(null);
	let undoingToday = $state(false);

	const activities = createClientActivitiesAdapter({
		userId,
		initialState: {
			semesters: untrack(() => data.dashboard.semesters),
			activeSemesterId: initialSemId,
			courses: initialRawCourses,
			records: initialRecords
		},
		onCommit: (next) => {
			const semesterChanged = activeSemesterId !== next.activeSemesterId;
			if (semesterChanged) selectedDetailCourseId = null;
			semesters = next.semesters;
			activeSemesterId = next.activeSemesterId;
			rawCourses = next.courses;
			records = next.records;
			if (semesterChanged) void prepareSemesterData(next.activeSemesterId);
		}
	});

	onMount(() => activities.initSession());

	const activeSemester = $derived(semesters.find((s) => s.id === activeSemesterId) ?? null);

	// Recomputes entire dashboard view synchronously in 0ms whenever local state or preferences change
	const view = $derived(
		computeDashboardView({
			activeSemester,
			rawCourses,
			records,
			todayIso,
			weekAnchorIso,
			excludeWeekends: $userPreferences.excludeWeekends
		})
	);

	const selectedDetailCourse = $derived(
		selectedDetailCourseId
			? view.courses.find((c) => c.id === selectedDetailCourseId) ?? null
			: null
	);

	async function prepareSemesterData(semesterId: string | null) {
		if (!semesterId) {
			activities.commit({ ...activities.load(), courses: [], records: [] });
			return;
		}
		await activities.ensureSemesterVisible(semesterId);
	}

	function handleUndo() {
		if (undoingToday) return;
		activities.stepFromStack('undo');
	}

	function handleRedo() {
		if (undoingToday) return;
		activities.stepFromStack('redo');
	}

	function handleUndoToday() {
		if (undoingToday) return;
		undoingToday = true;
		const dayStartIso = getLocalDayStartIso();
		enqueueDbSave(async () => {
			try {
				const { activities: todaysActivities, activeSemesterId: resolvedActive } =
					await undoTodayApi(dayStartIso);
				await activities.undoToday(todaysActivities);
				await prepareSemesterData(resolvedActive);
			} finally {
				undoingToday = false;
			}
		});
	}

	function handleMark(slot: CalendarSlotItem, status: AttendanceStatus) {
		if (!activeSemesterId) return;
		const prev =
			records.find((r) => r.scheduleId === slot.scheduleId && r.date === slot.date) ?? null;
		const nextRecord: AttendanceRecordDTO = {
			courseId: slot.courseId,
			scheduleId: slot.scheduleId,
			date: slot.date,
			status,
			updatedAt: new Date().toISOString()
		};

		activities.applyForward(
			{
				id: crypto.randomUUID(),
				type: 'ATTENDANCE',
				semesterId: activeSemesterId,
				courseId: slot.courseId,
				scheduleId: slot.scheduleId,
				date: slot.date,
				before: prev,
				after: nextRecord
			},
			() =>
				markAttendanceApi({
					scheduleId: slot.scheduleId,
					date: slot.date,
					status
				})
		);
	}

	function handleUnmark(slot: CalendarSlotItem) {
		if (!activeSemesterId) return;
		const prev =
			records.find((r) => r.scheduleId === slot.scheduleId && r.date === slot.date) ?? null;
		if (!prev) return;

		activities.applyForward(
			{
				id: crypto.randomUUID(),
				type: 'ATTENDANCE',
				semesterId: activeSemesterId,
				courseId: slot.courseId,
				scheduleId: slot.scheduleId,
				date: slot.date,
				before: prev,
				after: null
			},
			() =>
				unmarkAttendanceApi({
					scheduleId: slot.scheduleId,
					date: slot.date
				})
		);
	}

	function handleReschedule(slot: CalendarSlotItem, targetDate: string) {
		if (!activeSemesterId) return;
		const compScheduleId = crypto.randomUUID();
		const prev =
			records.find((r) => r.scheduleId === slot.scheduleId && r.date === slot.date) ?? null;
		const cancelledAfter: AttendanceRecordDTO = {
			courseId: slot.courseId,
			scheduleId: slot.scheduleId,
			date: slot.date,
			status: 'CANCELLED',
			updatedAt: new Date().toISOString()
		};
		const compSchedule: ScheduleSlotDTO = {
			id: compScheduleId,
			courseId: slot.courseId,
			scheduleType: 'AD_HOC',
			day: null,
			specificDate: targetDate,
			startTime: slot.startTime,
			endTime: slot.endTime
		};

		activities.applyForward(
			{
				id: crypto.randomUUID(),
				type: 'RESCHEDULE',
				semesterId: activeSemesterId,
				cancelledBefore: prev,
				cancelledAfter,
				compSchedule
			},
			() =>
				rescheduleClassApi({
					compScheduleId,
					scheduleId: slot.scheduleId,
					sourceDate: slot.date,
					targetDate,
					startTime: slot.startTime,
					endTime: slot.endTime
				})
		);
	}

	function handleAddComp(payload: {
		courseId: string;
		specificDate: string;
		startTime?: string | null;
		endTime?: string | null;
	}) {
		if (!activeSemesterId) return;
		const scheduleId = crypto.randomUUID();
		const schedule: ScheduleSlotDTO = {
			id: scheduleId,
			courseId: payload.courseId,
			scheduleType: 'AD_HOC',
			day: null,
			specificDate: payload.specificDate,
			startTime: payload.startTime ?? null,
			endTime: payload.endTime ?? null
		};

		activities.applyForward(
			{
				id: crypto.randomUUID(),
				type: 'COMP_ADD',
				semesterId: activeSemesterId,
				schedule,
				records: []
			},
			() =>
				addCompScheduleApi({
					id: scheduleId,
					...payload
				})
		);
	}

	function handleDeleteComp(scheduleId: string) {
		if (!activeSemesterId) return;
		const foundSchedule =
			rawCourses.flatMap((c) => c.schedules).find((s) => s.id === scheduleId) ?? null;
		const droppedRecords = records.filter((r) => r.scheduleId === scheduleId);

		if (foundSchedule) {
			activities.applyForward(
				{
					id: crypto.randomUUID(),
					type: 'COMP_DELETE',
					semesterId: activeSemesterId,
					schedule: foundSchedule,
					records: droppedRecords
				},
				() => deleteCompScheduleApi(scheduleId)
			);
		} else {
			enqueueDbSave(() => deleteCompScheduleApi(scheduleId));
		}
	}

	function handleNavigateWeek(offsetWeeks: number | 'today') {
		const nextAnchor =
			offsetWeeks === 'today'
				? getWeekStartMonday(todayIso)
				: addDaysIso(view.weekMondayIso, offsetWeeks * 7);
		weekAnchorIso = nextAnchor;

		const nextUrl = new URL($page.url);
		if (offsetWeeks === 'today') {
			nextUrl.searchParams.delete('week');
		} else {
			nextUrl.searchParams.set('week', nextAnchor);
		}
		replaceState(nextUrl, {});
	}

	function handleSaveCourse(payload: {
		id?: string;
		name: string;
		color: string;
		iconSvg: string;
		threshold: number;
		odIsPresent: boolean;
		schedules: { id?: string; day: DayOfWeek; startTime?: string | null; endTime?: string | null }[];
	}) {
		if (payload.id && activeSemesterId) {
			const courseId = payload.id;
			const beforeCourse = rawCourses.find((c) => c.id === courseId) ?? null;
			const normalizedSchedules = payload.schedules.map((s) => ({
				id: s.id ?? crypto.randomUUID(),
				courseId,
				scheduleType: 'REPEATING' as const,
				day: s.day,
				specificDate: null,
				startTime: s.startTime ?? null,
				endTime: s.endTime ?? null
			}));

			const keptScheduleIds = new Set(normalizedSchedules.map((s) => s.id));
			const adHocSchedules =
				beforeCourse?.schedules.filter((s) => s.scheduleType === 'AD_HOC') ?? [];
			for (const s of adHocSchedules) keptScheduleIds.add(s.id);

			const afterCourse: RawCourseDTO = {
				id: courseId,
				semesterId: beforeCourse?.semesterId ?? activeSemesterId,
				name: payload.name,
				color: payload.color,
				iconSvg: payload.iconSvg,
				threshold: payload.threshold,
				odIsPresent: payload.odIsPresent,
				schedules: [...normalizedSchedules, ...adHocSchedules]
			};

			const droppedRecords = records.filter(
				(r) => r.courseId === courseId && !keptScheduleIds.has(r.scheduleId)
			);

			activities.applyForward(
				{
					id: crypto.randomUUID(),
					type: 'COURSE_UPDATE',
					semesterId: afterCourse.semesterId,
					beforeCourse,
					afterCourse,
					droppedRecords
				},
				() =>
					updateCourseApi(courseId, {
						name: payload.name,
						color: payload.color,
						iconSvg: payload.iconSvg,
						threshold: payload.threshold,
						odIsPresent: payload.odIsPresent,
						schedules: normalizedSchedules.map((s) => ({
							id: s.id,
							day: s.day!,
							startTime: s.startTime,
							endTime: s.endTime
						}))
					})
			);
		} else if (activeSemester) {
			const courseId = crypto.randomUUID();
			const normalizedSchedules = payload.schedules.map((s) => ({
				id: crypto.randomUUID(),
				courseId,
				scheduleType: 'REPEATING' as const,
				day: s.day,
				specificDate: null,
				startTime: s.startTime ?? null,
				endTime: s.endTime ?? null
			}));

			const afterCourse: RawCourseDTO = {
				id: courseId,
				semesterId: activeSemester.id,
				name: payload.name,
				color: payload.color,
				iconSvg: payload.iconSvg,
				threshold: payload.threshold,
				odIsPresent: payload.odIsPresent,
				schedules: normalizedSchedules
			};

			activities.applyForward(
				{
					id: crypto.randomUUID(),
					type: 'COURSE_CREATE',
					semesterId: activeSemester.id,
					beforeCourse: null,
					afterCourse,
					droppedRecords: []
				},
				() =>
					createCourseApi({
						id: courseId,
						semesterId: activeSemester.id,
						name: payload.name,
						color: payload.color,
						iconSvg: payload.iconSvg,
						threshold: payload.threshold,
						odIsPresent: payload.odIsPresent,
						schedules: normalizedSchedules.map((s) => ({
							id: s.id,
							day: s.day!,
							startTime: s.startTime,
							endTime: s.endTime
						}))
					})
			);
		}
	}

	function handleDeleteCourse(courseId: string) {
		if (!activeSemesterId) return;
		const beforeCourse = rawCourses.find((c) => c.id === courseId) ?? null;
		const droppedRecords = records.filter((r) => r.courseId === courseId);

		if (beforeCourse) {
			activities.applyForward(
				{
					id: crypto.randomUUID(),
					type: 'COURSE_DELETE',
					semesterId: beforeCourse.semesterId,
					beforeCourse,
					afterCourse: null,
					droppedRecords
				},
				() => deleteCourseApi(courseId)
			);
		} else {
			enqueueDbSave(() => deleteCourseApi(courseId));
		}
	}

	function handleCreateSemester(payload: { name: string; startDate: string; endDate: string }) {
		const prevActive = activeSemesterId;
		const id = crypto.randomUUID();
		const newSem: SemesterDTO = { id, ...payload };
		// The row does not exist yet: seed an empty cache entry and let the
		// Activity apply/commit activate it instead of fetching /api/dashboard.
		activities.seedSemester(id);

		activities.applyForward(
			{
				id: crypto.randomUUID(),
				type: 'SEMESTER_CREATE',
				beforeSemester: null,
				afterSemester: newSem,
				prevActiveSemesterId: prevActive,
				nextActiveSemesterId: id
			},
			() =>
				createSemesterApi({
					id,
					...payload,
					setActive: true
				})
		);
	}

	function handleUpdateSemester(
		id: string,
		payload: { name: string; startDate: string; endDate: string }
	) {
		const beforeSemester = semesters.find((s) => s.id === id) ?? null;
		const afterSemester: SemesterDTO = { id, ...payload };

		if (beforeSemester) {
			activities.applyForward(
				{
					id: crypto.randomUUID(),
					type: 'SEMESTER_UPDATE',
					beforeSemester,
					afterSemester,
					prevActiveSemesterId: activeSemesterId,
					nextActiveSemesterId: activeSemesterId
				},
				() => updateSemesterApi(id, payload)
			);
		} else {
			enqueueDbSave(() => updateSemesterApi(id, payload));
		}
	}

	async function handleActivateSemester(id: string) {
		if (id === activeSemesterId) return;
		const prevActive = activeSemesterId;
		const targetSem = semesters.find((s) => s.id === id) ?? null;
		await prepareSemesterData(id);

		activities.applyForward(
			{
				id: crypto.randomUUID(),
				type: 'SEMESTER_ACTIVATE',
				beforeSemester: targetSem,
				afterSemester: targetSem,
				prevActiveSemesterId: prevActive,
				nextActiveSemesterId: id
			},
			() => updateSemesterApi(id, { activate: true })
		);
	}

	async function handleDeleteSemester(id: string) {
		const beforeSemester = semesters.find((s) => s.id === id) ?? null;
		const prevActive = activeSemesterId;
		// No array-order fallback: the active id is provisional until the delete
		// response returns the server-resolved one, which is then recorded.
		const nextActive = activeSemesterId === id ? null : activeSemesterId;

		if (beforeSemester) {
			activities.applyForward(
				{
					id: crypto.randomUUID(),
					type: 'SEMESTER_DELETE',
					beforeSemester,
					afterSemester: null,
					prevActiveSemesterId: prevActive,
					nextActiveSemesterId: nextActive
				},
				() => deleteSemesterApi(id)
			);
		} else {
			enqueueDbSave(() => deleteSemesterApi(id));
		}
	}

	async function handleDeleteAccount(confirmation: string) {
		await deleteAccountApi(confirmation);
		activities.clearAllHistory();
		clientPreferences.reset();
		window.location.assign('/login');
	}
</script>

<TopHeader
	user={data.user}
	{activeSemester}
	canUndo={$activityHistory.undoStack.length > 0}
	canRedo={$activityHistory.redoStack.length > 0}
	{undoingToday}
	onUndo={handleUndo}
	onRedo={handleRedo}
	onUndoToday={handleUndoToday}
	onOpenPreferences={() => (showPreferencesModal = true)}
	onOpenSemesters={() => {
		semesterModalInitialCreate = false;
		showSemesterModal = true;
	}}
	onOpenNewCourse={() => {
		editingCourse = null;
		showCourseFormModal = true;
	}}
/>

<main class="w-full max-w-6xl mx-auto px-4 sm:px-6 py-4 space-y-5 pb-20">
	<TodayClasses
		{todayIso}
		todayClasses={view.todayClasses}
		{activeSemester}
		hasCourses={view.courses.length > 0}
		onMark={handleMark}
		onUnmark={handleUnmark}
		onReschedule={handleReschedule}
		onDeleteComp={handleDeleteComp}
		onOpenCreateSemester={() => {
			semesterModalInitialCreate = true;
			showSemesterModal = true;
		}}
		onOpenCreateCourse={() => {
			editingCourse = null;
			showCourseFormModal = true;
		}}
	/>

	<AttendanceDonut
		courses={view.courses}
		globalStats={view.globalStats}
		onSelectCourse={(course) => (selectedDetailCourseId = course.id)}
	/>

	<TimetableMatrix
		courses={view.courses}
		{activeSemester}
		weekMondayIso={view.weekMondayIso}
		{todayIso}
		weekColumns={view.weekColumns}
		timetableSlots={view.timetableSlots}
		compact={$userPreferences.compactMode}
		onNavigateWeek={handleNavigateWeek}
		onMark={handleMark}
		onUnmark={handleUnmark}
		onReschedule={handleReschedule}
		onAddComp={handleAddComp}
		onDeleteComp={handleDeleteComp}
		onAddCourse={() => {
			editingCourse = null;
			showCourseFormModal = true;
		}}
		onEditCourse={(course) => {
			editingCourse = course;
			showCourseFormModal = true;
		}}
	/>
</main>

<!-- Floating Bottom-Center Undo / Redo Pill -->
<UndoRedoBar
	canUndo={$activityHistory.undoStack.length > 0}
	canRedo={$activityHistory.redoStack.length > 0}
	{undoingToday}
	onUndo={handleUndo}
	onRedo={handleRedo}
	onUndoToday={handleUndoToday}
/>

<!-- Always-visible bottom-right DB Sync Status Popup -->
<SaveStatusPopup />

{#if selectedDetailCourse}
	<CourseDetailModal
		course={selectedDetailCourse}
		excludeWeekends={$userPreferences.excludeWeekends}
		onClose={() => (selectedDetailCourseId = null)}
		onEditCourse={(course) => {
			editingCourse = course;
			showCourseFormModal = true;
		}}
	/>
{/if}

{#if showCourseFormModal}
	<CourseFormModal
		course={editingCourse}
		defaultThreshold={$userPreferences.defaultThreshold}
		defaultOdIsPresent={$userPreferences.defaultOdIsPresent}
		onClose={() => {
			showCourseFormModal = false;
			editingCourse = null;
		}}
		onSave={handleSaveCourse}
		onDelete={handleDeleteCourse}
	/>
{/if}

{#if showPreferencesModal}
	<PreferencesModal
		onClose={() => (showPreferencesModal = false)}
		onPersist={(patch) => {
			clientPreferences.update(patch, () => updatePreferencesApi(patch));
		}}
		onDeleteAccount={handleDeleteAccount}
	/>
{/if}

{#if showSemesterModal}
	<SemesterModal
		{semesters}
		{activeSemester}
		initialShowCreate={semesterModalInitialCreate}
		onClose={() => {
			showSemesterModal = false;
			semesterModalInitialCreate = false;
		}}
		onCreate={handleCreateSemester}
		onUpdate={handleUpdateSemester}
		onActivate={handleActivateSemester}
		onDelete={handleDeleteSemester}
	/>
{/if}
