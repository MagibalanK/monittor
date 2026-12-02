import type {
	AttendanceRecordDTO,
	ClassNoteDTO,
	DayNoteDTO,
	RawCourseDTO,
	ScheduleSlotDTO,
	SemesterDTO
} from '$lib/types';
import type { ActivityDirection, UndoableActivity } from '$lib/types/history';

/**
 * The normalized state an Activity is applied to. It holds only live rows;
 * removal from a collection means a soft-deletion at the persistence seam.
 */
export interface ActivitiesState {
	semesters: SemesterDTO[];
	activeSemesterId: string | null;
	courses: RawCourseDTO[];
	records: AttendanceRecordDTO[];
	notes?: ClassNoteDTO[];
	dayNotes?: DayNoteDTO[];
}

export interface Activities {
	apply(
		state: ActivitiesState,
		activity: UndoableActivity,
		direction: ActivityDirection,
		userId: string
	): ActivitiesState;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function assertId(value: unknown, label: string): asserts value is string {
	if (typeof value !== 'string' || !UUID.test(value)) {
		throw new Error(`Invalid ${label}: ${String(value)}`);
	}
}

function assertActivity(activity: UndoableActivity): void {
	assertId(activity.id, 'Activity id');
	if ('semesterId' in activity) assertId(activity.semesterId, 'semesterId');
	if ('prevActiveSemesterId' in activity) {
		if (activity.prevActiveSemesterId !== null) {
			assertId(activity.prevActiveSemesterId, 'prevActiveSemesterId');
		}
		if (activity.nextActiveSemesterId !== null) {
			assertId(activity.nextActiveSemesterId, 'nextActiveSemesterId');
		}
	}
}

interface DatedScheduleEntry {
	courseId: string;
	scheduleId: string;
	date: string;
}

function replaceDatedEntry<T extends { scheduleId: string; date: string }>(
	entries: T[],
	scheduleId: string,
	date: string,
	target: T | null
): T[] {
	return [
		...entries.filter((r) => !(r.scheduleId === scheduleId && r.date === date)),
		...(target ? [target] : [])
	];
}

function replaceDayNote(
	entries: DayNoteDTO[],
	semesterId: string,
	date: string,
	target: DayNoteDTO | null
): DayNoteDTO[] {
	return [
		...entries.filter((n) => !(n.semesterId === semesterId && n.date === date)),
		...(target ? [target] : [])
	];
}

function assertSchedule(slot: ScheduleSlotDTO): void {
	assertId(slot.id, 'schedule id');
	assertId(slot.courseId, 'schedule courseId');
}

function assertDatedEntry(entry: DatedScheduleEntry, label: string): void {
	assertId(entry.scheduleId, `${label} scheduleId`);
	assertId(entry.courseId, `${label} courseId`);
}

function putSchedule(courses: RawCourseDTO[], slot: ScheduleSlotDTO): RawCourseDTO[] {
	assertSchedule(slot);
	return courses.map((c) =>
		c.id === slot.courseId
			? {
					...c,
					schedules: [...c.schedules.filter((s) => s.id !== slot.id), slot]
				}
			: c
	);
}

function dropSchedule(courses: RawCourseDTO[], scheduleId: string): RawCourseDTO[] {
	assertId(scheduleId, 'scheduleId');
	return courses.map((c) => ({
		...c,
		schedules: c.schedules.filter((s) => s.id !== scheduleId)
	}));
}

function restoreDatedEntries<T extends { scheduleId: string; date: string }>(
	entries: T[],
	restored: T[]
): T[] {
	return restored.reduce(
		(current, entry) => replaceDatedEntry(current, entry.scheduleId, entry.date, entry),
		entries
	);
}

function assertCourse(course: RawCourseDTO): void {
	assertId(course.id, 'course id');
	assertId(course.semesterId, 'course semesterId');
	for (const slot of course.schedules) assertSchedule(slot);
}

function putCourse(courses: RawCourseDTO[], target: RawCourseDTO): RawCourseDTO[] {
	assertCourse(target);
	return [...courses.filter((c) => c.id !== target.id), target];
}

function assertSemester(entry: SemesterDTO): void {
	assertId(entry.id, 'semester id');
}

function putSemester(semesters: SemesterDTO[], target: SemesterDTO): SemesterDTO[] {
	assertSemester(target);
	return [target, ...semesters.filter((s) => s.id !== target.id)];
}

export const Activities: Activities = {
	apply(state, activity, direction, userId) {
		assertId(userId, 'userId');
		if (direction !== 'undo' && direction !== 'redo') {
			throw new Error(`Invalid Activity direction: ${String(direction)}`);
		}
		assertActivity(activity);
		const isUndo = direction === 'undo';

		switch (activity.type) {
			case 'ATTENDANCE': {
				assertId(activity.courseId, 'courseId');
				assertId(activity.scheduleId, 'scheduleId');
				if (activity.before) assertDatedEntry(activity.before, 'record');
				if (activity.after) assertDatedEntry(activity.after, 'record');
				return {
					...state,
					records: replaceDatedEntry(
						state.records,
						activity.scheduleId,
						activity.date,
						isUndo ? activity.before : activity.after
					)
				};
			}
			case 'DAY_BULK_ATTENDANCE': {
				let records = state.records;
				for (const change of activity.changes) {
					assertId(change.courseId, 'courseId');
					assertId(change.scheduleId, 'scheduleId');
					if (change.before) assertDatedEntry(change.before, 'record');
					if (change.after) assertDatedEntry(change.after, 'record');
					records = replaceDatedEntry(
						records,
						change.scheduleId,
						change.date,
						isUndo ? change.before : change.after
					);
				}
				return {
					...state,
					records
				};
			}
			case 'CLASS_NOTE': {
				assertId(activity.courseId, 'courseId');
				assertId(activity.scheduleId, 'scheduleId');
				if (activity.before) assertDatedEntry(activity.before, 'note');
				if (activity.after) assertDatedEntry(activity.after, 'note');
				return {
					...state,
					notes: replaceDatedEntry(
						state.notes ?? [],
						activity.scheduleId,
						activity.date,
						isUndo ? activity.before : activity.after
					)
				};
			}
			case 'DAY_NOTE': {
				if (activity.before) assertId(activity.before.semesterId, 'dayNote semesterId');
				if (activity.after) assertId(activity.after.semesterId, 'dayNote semesterId');
				return {
					...state,
					dayNotes: replaceDayNote(
						state.dayNotes ?? [],
						activity.semesterId,
						activity.date,
						isUndo ? activity.before : activity.after
					)
				};
			}
			case 'RESCHEDULE': {
				assertSchedule(activity.compSchedule);
				const cancelled = isUndo ? activity.cancelledBefore : activity.cancelledAfter;
				if (cancelled) assertDatedEntry(cancelled, 'record');
				assertId(activity.cancelledAfter.scheduleId, 'cancelledAfter scheduleId');
				const records = replaceDatedEntry(
					state.records,
					activity.cancelledAfter.scheduleId,
					activity.cancelledAfter.date,
					cancelled
				);
				return {
					...state,
					records,
					courses: isUndo
						? dropSchedule(state.courses, activity.compSchedule.id)
						: putSchedule(state.courses, activity.compSchedule)
				};
			}
			case 'COMP_ADD':
			case 'COMP_DELETE': {
				assertSchedule(activity.schedule);
				const shouldExist = activity.type === 'COMP_ADD' ? !isUndo : isUndo;
				for (const entry of activity.records) assertDatedEntry(entry, 'record');
				for (const entry of activity.notes ?? []) assertDatedEntry(entry, 'note');
				const hasNotes = state.notes !== undefined || (activity.notes?.length ?? 0) > 0;
				return {
					...state,
					courses: shouldExist
						? putSchedule(state.courses, activity.schedule)
						: dropSchedule(state.courses, activity.schedule.id),
					records: activity.records.reduce(
						(current, entry) =>
							replaceDatedEntry(
								current,
								entry.scheduleId,
								entry.date,
								shouldExist ? entry : null
							),
						state.records
					),
					...(hasNotes
						? {
								notes: (activity.notes ?? []).reduce(
									(current, entry) =>
										replaceDatedEntry(
											current,
											entry.scheduleId,
											entry.date,
											shouldExist ? entry : null
										),
									state.notes ?? []
								)
							}
						: {})
				};
			}
			case 'COURSE_CREATE':
			case 'COURSE_UPDATE':
			case 'COURSE_DELETE': {
				const fromCourse = isUndo ? activity.afterCourse : activity.beforeCourse;
				const toCourse = isUndo ? activity.beforeCourse : activity.afterCourse;
				if (fromCourse) assertCourse(fromCourse);
				if (toCourse) assertCourse(toCourse);
				for (const entry of activity.droppedRecords) assertDatedEntry(entry, 'record');
				for (const entry of activity.droppedNotes ?? []) assertDatedEntry(entry, 'note');
				const droppedNotes = activity.droppedNotes ?? [];
				const hasNotes = state.notes !== undefined || droppedNotes.length > 0;

				if (!fromCourse && toCourse) {
					return {
						...state,
						courses: putCourse(state.courses, toCourse),
						records: restoreDatedEntries(state.records, activity.droppedRecords),
						...(hasNotes
							? { notes: restoreDatedEntries(state.notes ?? [], droppedNotes) }
							: {})
					};
				}
				if (fromCourse && !toCourse) {
					return {
						...state,
						courses: state.courses.filter((c) => c.id !== fromCourse.id),
						records: state.records.filter((r) => r.courseId !== fromCourse.id),
						...(hasNotes
							? {
									notes: (state.notes ?? []).filter(
										(n) => n.courseId !== fromCourse.id
									)
								}
							: {})
					};
				}
				if (fromCourse && toCourse) {
					return {
						...state,
						courses: putCourse(state.courses, toCourse),
						records: activity.droppedRecords.reduce(
							(current, entry) =>
								replaceDatedEntry(
									current,
									entry.scheduleId,
									entry.date,
									isUndo ? entry : null
								),
							state.records
						),
						...(hasNotes
							? {
									notes: droppedNotes.reduce(
										(current, entry) =>
											replaceDatedEntry(
												current,
												entry.scheduleId,
												entry.date,
												isUndo ? entry : null
											),
										state.notes ?? []
									)
								}
							: {})
					};
				}
				return state;
			}
			case 'COURSES_IMPORT': {
				for (const course of activity.courses) assertCourse(course);
				if (isUndo) {
					const importedIds = new Set(activity.courses.map((course) => course.id));
					return {
						...state,
						courses: state.courses.filter((course) => !importedIds.has(course.id)),
						records: state.records.filter((record) => !importedIds.has(record.courseId)),
						...(state.notes !== undefined
							? {
									notes: state.notes.filter(
										(note) => !importedIds.has(note.courseId)
									)
								}
							: {})
					};
				}
				let courses = state.courses;
				for (const course of activity.courses) courses = putCourse(courses, course);
				return { ...state, courses };
			}
			case 'SEMESTER_CREATE':
			case 'SEMESTER_UPDATE':
			case 'SEMESTER_ACTIVATE':
			case 'SEMESTER_DELETE': {
				const targetSemester = isUndo ? activity.beforeSemester : activity.afterSemester;
				const previousSemester = isUndo ? activity.afterSemester : activity.beforeSemester;
				const targetActive = isUndo
					? activity.prevActiveSemesterId
					: activity.nextActiveSemesterId;

				if (targetSemester) assertSemester(targetSemester);
				if (previousSemester) assertSemester(previousSemester);

				let semesters = state.semesters;
				if (!previousSemester && targetSemester) {
					semesters = putSemester(semesters, targetSemester);
				} else if (previousSemester && !targetSemester) {
					semesters = semesters.filter((s) => s.id !== previousSemester.id);
				} else if (previousSemester && targetSemester) {
					semesters = semesters.map((s) =>
						s.id === targetSemester.id ? targetSemester : s
					);
				}

				return {
					...state,
					semesters,
					activeSemesterId: targetActive ?? null
				};
			}
			default:
				throw new Error(`Unknown Activity type: ${String((activity as { type: unknown }).type)}`);
		}
	}
};
