import type { UndoableActivity } from '$lib/types/history';

/** All Semester Activities can write the single users.active_semester_id row. */
export const ACTIVE_SEMESTER_SAVE_KEY = 'semester:active';

export function attendanceSaveKey(scheduleId: string, date: string): string {
	return `attendance:${scheduleId}:${date}`;
}

export function scheduleSaveKey(scheduleId: string): string {
	return `schedule:${scheduleId}`;
}

export function courseSaveKey(courseId: string): string {
	return `course:${courseId}`;
}

export function semesterSaveKey(semesterId: string): string {
	return `semester:${semesterId}`;
}

export function semesterSaveKeys(semesterId: string): string[] {
	return [semesterSaveKey(semesterId), ACTIVE_SEMESTER_SAVE_KEY];
}

/**
 * Every resource an Activity writes, so writes to the same resource stay in
 * order while writes to different resources can run in parallel. This depends
 * only on the Activity's payload, never on its direction: an undo or redo of
 * the same Activity therefore requests the same keys and cannot overtake the
 * original save.
 */
export function activitySaveKeys(activity: UndoableActivity): string[] {
	let keys: string[];

	switch (activity.type) {
		case 'ATTENDANCE':
			keys = [attendanceSaveKey(activity.scheduleId, activity.date)];
			break;
		case 'RESCHEDULE':
			// The cancelled Attendance row is written in both directions, and the
			// compensatory Schedule is written alongside it.
			keys = [
				attendanceSaveKey(activity.cancelledAfter.scheduleId, activity.cancelledAfter.date),
				scheduleSaveKey(activity.compSchedule.id)
			];
			break;
		case 'COMP_ADD':
		case 'COMP_DELETE':
			keys = [
				scheduleSaveKey(activity.schedule.id),
				...activity.records.map((entry) => attendanceSaveKey(entry.scheduleId, entry.date))
			];
			break;
		case 'COURSE_CREATE':
		case 'COURSE_UPDATE':
		case 'COURSE_DELETE': {
			const courses = [activity.beforeCourse, activity.afterCourse].filter(
				(course): course is NonNullable<typeof course> => course !== null
			);
			keys = [
				courseSaveKey(activity.afterCourse?.id ?? activity.beforeCourse?.id ?? activity.id),
				...courses.flatMap((course) =>
					course.schedules.map((slot) => scheduleSaveKey(slot.id))
				),
				...activity.droppedRecords.map((entry) =>
					attendanceSaveKey(entry.scheduleId, entry.date)
				)
			];
			break;
		}
		case 'COURSES_IMPORT':
			keys = [
				`import:${activity.id}`,
				...activity.courses.flatMap((course) => [
					courseSaveKey(course.id),
					...course.schedules.map((slot) => scheduleSaveKey(slot.id))
				])
			];
			break;
		case 'SEMESTER_CREATE':
		case 'SEMESTER_UPDATE':
		case 'SEMESTER_ACTIVATE':
		case 'SEMESTER_DELETE':
			keys = semesterSaveKeys(
				activity.afterSemester?.id ?? activity.beforeSemester?.id ?? activity.id
			);
			break;
	}

	return [...new Set(keys)];
}

/**
 * Parent resources an Activity requires to exist without exclusively modifying
 * them. Two saves sharing a read key still run in parallel, while any create or
 * delete writing that parent key serialises cleanly around child saves.
 */
export function activityReadKeys(activity: UndoableActivity): string[] {
	let keys: string[];

	switch (activity.type) {
		case 'ATTENDANCE':
			keys = [
				semesterSaveKey(activity.semesterId),
				courseSaveKey(activity.courseId),
				scheduleSaveKey(activity.scheduleId)
			];
			break;
		case 'RESCHEDULE':
			keys = [
				semesterSaveKey(activity.semesterId),
				courseSaveKey(activity.cancelledAfter.courseId),
				courseSaveKey(activity.compSchedule.courseId),
				scheduleSaveKey(activity.cancelledAfter.scheduleId)
			];
			break;
		case 'COMP_ADD':
		case 'COMP_DELETE':
			keys = [semesterSaveKey(activity.semesterId), courseSaveKey(activity.schedule.courseId)];
			break;
		case 'COURSE_CREATE':
		case 'COURSE_UPDATE':
		case 'COURSE_DELETE':
		case 'COURSES_IMPORT':
			keys = [semesterSaveKey(activity.semesterId)];
			break;
		case 'SEMESTER_CREATE':
		case 'SEMESTER_UPDATE':
		case 'SEMESTER_ACTIVATE':
		case 'SEMESTER_DELETE':
			keys = [];
			break;
	}

	return [...new Set(keys)];
}
