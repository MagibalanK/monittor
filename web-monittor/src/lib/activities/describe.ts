import type { UndoableActivity } from '$lib/types/history';
import { formatShortDate, isValidIsoDate } from '$lib/utils/dates';
import type { ActivitiesState } from './index';

function named(value: string | null | undefined): string | null {
	return value?.trim() ? value : null;
}

function courseName(id: string | null | undefined, state: ActivitiesState): string | null {
	return named(state.courses.find((c) => c.id === id)?.name);
}

function semesterName(id: string | null | undefined, state: ActivitiesState): string | null {
	return named(state.semesters.find((s) => s.id === id)?.name);
}

function shortDate(isoDate: string | null | undefined): string | null {
	return isoDate && isValidIsoDate(isoDate) ? formatShortDate(isoDate) : null;
}

function bulkStatusLabel(status: string | undefined): string {
	switch (status) {
		case 'ATTENDED':
			return 'present';
		case 'ABSENT':
			return 'absent';
		case 'OD':
			return 'OD';
		case 'CANCELLED':
			return 'cancelled';
		default:
			return 'updated';
	}
}

function join(...parts: (string | null)[]): string {
	return parts.filter((part): part is string => Boolean(part)).join(' ');
}

function entity(entityName: 'course' | 'semester', name: string | null, verb: string): string {
	return name ? `${entityName} '${name}' ${verb}` : `${entityName} ${verb}`;
}

/**
 * Short human-readable noun phrase naming the subject of an Activity, for use
 * in Undo/Redo confirmations. Names on the Activity payload win over names in
 * the current state, which is only a fallback for id-only payloads.
 */
export function describeActivity(activity: UndoableActivity, state: ActivitiesState): string {
	switch (activity.type) {
		case 'ATTENDANCE': {
			const course = courseName(activity.courseId, state);
			const date = shortDate(activity.date);
			return join(
				`attendance ${activity.after ? 'marked' : 'removed'}`,
				course ? `for ${course}` : null,
				date ? `on ${date}` : null
			);
		}
		case 'DAY_BULK_ATTENDANCE': {
			const date = shortDate(activity.date);
			const changes = activity.changes;
			if (changes.length > 0 && changes.every((entry) => entry.after === null)) {
				return join('all classes unmarked', date ? `on ${date}` : null);
			}
			const firstStatus = changes[0]?.after?.status;
			if (
				firstStatus &&
				changes.every((entry) => entry.after?.status === firstStatus)
			) {
				return join(
					`all classes marked ${bulkStatusLabel(firstStatus)}`,
					date ? `on ${date}` : null
				);
			}
			return join(
				`attendance updated (${changes.length} ${changes.length === 1 ? 'class' : 'classes'})`,
				date ? `on ${date}` : null
			);
		}
		case 'HOLIDAYS': {
			const start = shortDate(activity.startDate);
			const end = shortDate(activity.endDate);
			if (start && end) {
				if (activity.startDate === activity.endDate) {
					return `holiday added on ${start}`;
				}
				return `holidays added (${start} to ${end})`;
			}
			return 'holidays added';
		}
		case 'CLASS_NOTE': {
			const course = courseName(activity.courseId, state);
			const date = shortDate(activity.date);
			const verb = !activity.after ? 'removed' : activity.before ? 'updated' : 'added';
			return join(
				`note ${verb}`,
				course ? `for ${course}` : null,
				date ? `on ${date}` : null
			);
		}
		case 'DAY_NOTE': {
			const date = shortDate(activity.date);
			const verb = !activity.after ? 'removed' : activity.before ? 'updated' : 'added';
			return join(`day note ${verb}`, date ? `on ${date}` : null);
		}
		case 'RESCHEDULE': {
			const course = courseName(activity.compSchedule.courseId, state);
			return join('class rescheduled', course ? `for ${course}` : null);
		}
		case 'COMP_ADD':
		case 'COMP_DELETE': {
			const course = courseName(activity.schedule.courseId, state);
			return join(
				activity.type === 'COMP_ADD' ? 'compensation class added' : 'compensation class removed',
				course ? `for ${course}` : null
			);
		}
		case 'COURSE_CREATE':
		case 'COURSE_UPDATE':
		case 'COURSE_DELETE': {
			const name =
				named(activity.afterCourse?.name) ??
				named(activity.beforeCourse?.name) ??
				courseName(activity.afterCourse?.id ?? activity.beforeCourse?.id, state);
			const verb =
				activity.type === 'COURSE_CREATE'
					? 'created'
					: activity.type === 'COURSE_DELETE'
						? 'deleted'
						: 'updated';
			return entity('course', name, verb);
		}
		case 'COURSES_IMPORT': {
			const count = activity.courses.length;
			return `${count} ${count === 1 ? 'course' : 'courses'} imported`;
		}
		case 'SEMESTER_CREATE':
		case 'SEMESTER_UPDATE':
		case 'SEMESTER_ACTIVATE':
		case 'SEMESTER_DELETE': {
			const name =
				named(activity.afterSemester?.name) ??
				named(activity.beforeSemester?.name) ??
				semesterName(
					activity.afterSemester?.id ??
						activity.beforeSemester?.id ??
						activity.nextActiveSemesterId ??
						activity.prevActiveSemesterId,
					state
				);
			const verb =
				activity.type === 'SEMESTER_CREATE'
					? 'created'
					: activity.type === 'SEMESTER_UPDATE'
						? 'updated'
						: activity.type === 'SEMESTER_ACTIVATE'
							? 'activated'
							: 'deleted';
			return entity('semester', name, verb);
		}
		case 'LOCATION_ZONE_CREATE':
		case 'LOCATION_ZONE_UPDATE':
		case 'LOCATION_ZONE_DELETE': {
			const name = named(activity.afterZone?.name) ?? named(activity.beforeZone?.name);
			const verb =
				activity.type === 'LOCATION_ZONE_CREATE'
					? 'added'
					: activity.type === 'LOCATION_ZONE_DELETE'
						? 'deleted'
						: 'updated';
			return name ? `location '${name}' ${verb}` : `location ${verb}`;
		}
		case 'COURSE_LOCATION_ZONES_UPDATE': {
			const course = named(activity.courseName) ?? courseName(activity.courseId, state);
			const added = activity.addedZoneNames ?? [];
			const removed = activity.removedZoneNames ?? [];
			if (added.length === 1 && removed.length === 0) {
				return join(`location '${added[0]}' added`, course ? `for ${course}` : null);
			}
			if (removed.length === 1 && added.length === 0) {
				return join(`location '${removed[0]}' removed`, course ? `for ${course}` : null);
			}
			return join('locations updated', course ? `for ${course}` : null);
		}
		default:
			return 'change';
	}
}
