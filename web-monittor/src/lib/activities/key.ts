import { isPresetZoneId } from '$lib/locationPresets';
import type { UndoableActivity } from '$lib/types/history';

/** All Semester Activities can write the single users.active_semester_id row. */
export const ACTIVE_SEMESTER_SAVE_KEY = 'semester:active';

export function attendanceSaveKey(scheduleId: string, date: string): string {
	return `attendance:${scheduleId}:${date}`;
}

export function noteSaveKey(scheduleId: string, date: string): string {
	return `note:${scheduleId}:${date}`;
}

export function dayNoteSaveKey(semesterId: string, date: string): string {
	return `day-note:${semesterId}:${date}`;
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

export function locationZoneSaveKey(zoneId: string): string {
	return `location-zone:${zoneId}`;
}

export function courseLocationSaveKey(courseId: string): string {
	return `course-location:${courseId}`;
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
		case 'DAY_BULK_ATTENDANCE':
		case 'HOLIDAYS':
			keys = activity.changes.map((entry) => attendanceSaveKey(entry.scheduleId, entry.date));
			break;
		case 'CLASS_NOTE':
			keys = [noteSaveKey(activity.scheduleId, activity.date)];
			break;
		case 'DAY_NOTE':
			keys = [dayNoteSaveKey(activity.semesterId, activity.date)];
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
				...activity.records.map((entry) => attendanceSaveKey(entry.scheduleId, entry.date)),
				...(activity.notes ?? []).map((entry) => noteSaveKey(entry.scheduleId, entry.date))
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
				),
				...(activity.droppedNotes ?? []).map((entry) =>
					noteSaveKey(entry.scheduleId, entry.date)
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
		case 'LOCATION_ZONE_CREATE':
		case 'LOCATION_ZONE_UPDATE':
		case 'LOCATION_ZONE_DELETE': {
			const zoneId = activity.afterZone?.id ?? activity.beforeZone?.id ?? activity.id;
			keys = [
				locationZoneSaveKey(zoneId),
				...(activity.droppedCourseIds ?? []).map((courseId) => courseLocationSaveKey(courseId))
			];
			break;
		}
		case 'COURSE_LOCATION_ZONES_UPDATE':
			keys = [courseLocationSaveKey(activity.courseId)];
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
		case 'CLASS_NOTE':
			keys = [
				semesterSaveKey(activity.semesterId),
				courseSaveKey(activity.courseId),
				scheduleSaveKey(activity.scheduleId)
			];
			break;
		case 'DAY_BULK_ATTENDANCE':
		case 'HOLIDAYS':
			keys = [
				semesterSaveKey(activity.semesterId),
				...activity.changes.flatMap((entry) => [
					courseSaveKey(entry.courseId),
					scheduleSaveKey(entry.scheduleId)
				])
			];
			break;
		case 'DAY_NOTE':
			keys = [semesterSaveKey(activity.semesterId)];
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
		case 'LOCATION_ZONE_CREATE':
		case 'LOCATION_ZONE_UPDATE':
			keys = [];
			break;
		case 'LOCATION_ZONE_DELETE':
			keys = (activity.droppedCourseIds ?? []).map((courseId) => courseSaveKey(courseId));
			break;
		case 'COURSE_LOCATION_ZONES_UPDATE': {
			const customZoneIds = [
				...new Set([...activity.beforeZoneIds, ...activity.afterZoneIds])
			].filter((id) => !isPresetZoneId(id));
			keys = [
				semesterSaveKey(activity.semesterId),
				courseSaveKey(activity.courseId),
				...customZoneIds.map((id) => locationZoneSaveKey(id))
			];
			break;
		}
	}

	return [...new Set(keys)];
}

/**
 * Reports whether `later` touches or invalidates any resource written or required by `earlier`,
 * preventing an out-of-order local undo from clobbering newer edits or resurrecting deleted rows.
 */
export function activitiesConflict(earlier: UndoableActivity, later: UndoableActivity): boolean {
	const earlierWrites = new Set(activitySaveKeys(earlier));
	const earlierTouched = new Set([...earlierWrites, ...activityReadKeys(earlier)]);
	if (activitySaveKeys(later).some((key) => earlierTouched.has(key))) return true;
	return activityReadKeys(later).some((key) => earlierWrites.has(key));
}

export function canUndoActivityInStack(
	activityId: string,
	undoStack: readonly UndoableActivity[]
): boolean {
	const idx = undoStack.findIndex((entry) => entry.id === activityId);
	if (idx === -1) return false;
	const target = undoStack[idx];
	for (let i = idx + 1; i < undoStack.length; i++) {
		if (activitiesConflict(target, undoStack[i])) return false;
	}
	return true;
}

export function canRedoActivityInStack(
	activityId: string,
	redoStack: readonly UndoableActivity[]
): boolean {
	const idx = redoStack.findIndex((entry) => entry.id === activityId);
	if (idx === -1) return false;
	const target = redoStack[idx];
	for (let i = idx + 1; i < redoStack.length; i++) {
		if (activitiesConflict(target, redoStack[i])) return false;
	}
	return true;
}
