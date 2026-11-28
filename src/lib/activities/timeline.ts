import type { HistoryState } from '$lib/stores/history';
import type { RawCourseDTO, SemesterDTO } from '$lib/types';
import type { ActivityDirection, UndoableActivity } from '$lib/types/history';
import { describeActivity } from './describe';
import type { ActivitiesState } from './index';

export type HistoryEntryStatus = 'applied' | 'current' | 'redoable';

export interface HistoryTimelineEntry {
	index: number;
	activity: UndoableActivity;
	label: string;
	status: HistoryEntryStatus;
}

function capitalize(value: string): string {
	return value ? value[0].toUpperCase() + value.slice(1) : value;
}

export function enrichStateFromHistory(
	state: ActivitiesState,
	entries: UndoableActivity[]
): ActivitiesState {
	const knownCourses = new Map<string, RawCourseDTO>(state.courses.map((c) => [c.id, c]));
	const knownSemesters = new Map<string, SemesterDTO>(state.semesters.map((s) => [s.id, s]));

	for (const entry of entries) {
		if (
			entry.type === 'COURSE_CREATE' ||
			entry.type === 'COURSE_UPDATE' ||
			entry.type === 'COURSE_DELETE'
		) {
			for (const candidate of [entry.afterCourse, entry.beforeCourse]) {
				if (candidate && !knownCourses.has(candidate.id)) {
					knownCourses.set(candidate.id, candidate);
				}
			}
		} else if (entry.type === 'COURSES_IMPORT') {
			for (const candidate of entry.courses) {
				if (!knownCourses.has(candidate.id)) {
					knownCourses.set(candidate.id, candidate);
				}
			}
		} else if (
			entry.type === 'SEMESTER_CREATE' ||
			entry.type === 'SEMESTER_UPDATE' ||
			entry.type === 'SEMESTER_ACTIVATE' ||
			entry.type === 'SEMESTER_DELETE'
		) {
			for (const candidate of [entry.afterSemester, entry.beforeSemester]) {
				if (candidate && !knownSemesters.has(candidate.id)) {
					knownSemesters.set(candidate.id, candidate);
				}
			}
		}
	}

	return {
		...state,
		courses: [...knownCourses.values()],
		semesters: [...knownSemesters.values()]
	};
}

/**
 * Orders undo/redo history chronologically from oldest (index 0) at the top
 * to latest at the bottom. Actions in `redoStack` were undone from the tip, so
 * reversing `redoStack` places the next redoable step directly after current state.
 */
export function buildHistoryTimeline(
	history: HistoryState,
	state: ActivitiesState
): HistoryTimelineEntry[] {
	const redoChronological = [...history.redoStack].reverse();
	const combined = [...history.undoStack, ...redoChronological];
	if (combined.length === 0) return [];

	const enriched = enrichStateFromHistory(state, combined);
	const currentIndex = history.undoStack.length - 1;

	return combined.map((activity, index) => {
		const status: HistoryEntryStatus =
			index > currentIndex
				? 'redoable'
				: index === currentIndex
					? 'current'
					: 'applied';
		return {
			index,
			activity,
			label: capitalize(describeActivity(activity, enriched)),
			status
		};
	});
}

/**
 * Computes how many undo or redo steps move current state (`undoCount - 1`) to `targetIndex`.
 */
export function getJumpSteps(
	undoCount: number,
	targetIndex: number
): { direction: ActivityDirection; count: number } | null {
	if (targetIndex < 0) return null;
	const currentIndex = undoCount - 1;
	if (targetIndex === currentIndex) return null;
	if (targetIndex < currentIndex) {
		return { direction: 'undo', count: currentIndex - targetIndex };
	}
	return { direction: 'redo', count: targetIndex - currentIndex };
}
