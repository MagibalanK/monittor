import type {
	AttendanceRecordDTO,
	RawCourseDTO,
	SemesterDTO,
	SharedCancellationDTO
} from '$lib/types';
import type { UndoableActivity } from '$lib/types/history';
import type { AttendanceStatus } from '$lib/utils/calculations';
import { canEditCourseShared, isSharedCancellationLocked } from '$lib/utils/sharedSemester';

export interface ActionSink {
	applyForward(
		activity: UndoableActivity,
		persist: () => Promise<unknown>,
		options?: { recordedByPersist?: boolean }
	): void;
	/** Defaults to true for active-Semester undo history; false omits activity logging on inactive edits. */
	readonly includeActivity?: boolean;
}

export interface ResolvedSlotCancellation {
	course: RawCourseDTO | { id: string };
	isSharedSem: boolean;
	canEditShared: boolean;
	isLocked: boolean;
	prevPersonal: AttendanceRecordDTO | null;
	prevShared: SharedCancellationDTO | null;
}

/** Single home for shared-cancellation permission and lookup resolution across slot/day actions. */
export function resolveSlotCancellation(params: {
	semester: SemesterDTO | null;
	rawCourses: readonly RawCourseDTO[];
	records: readonly AttendanceRecordDTO[];
	sharedCancellations: readonly SharedCancellationDTO[];
	courseId: string;
	scheduleId: string;
	date: string;
}): ResolvedSlotCancellation {
	const {
		semester,
		rawCourses,
		records,
		sharedCancellations,
		courseId,
		scheduleId,
		date
	} = params;
	const course = rawCourses.find((c) => c.id === courseId) ?? { id: courseId };
	const isSharedSem = Boolean(semester?.isShared);
	const canEditShared = canEditCourseShared(semester, course);
	const isLocked = isSharedCancellationLocked({
		semester,
		course,
		scheduleId,
		date,
		sharedCancellations
	});
	const prevPersonal =
		records.find((r) => r.scheduleId === scheduleId && r.date === date) ?? null;
	const prevShared =
		sharedCancellations.find((sc) => sc.scheduleId === scheduleId && sc.date === date) ?? null;

	return { course, isSharedSem, canEditShared, isLocked, prevPersonal, prevShared };
}

export type PlannedSlotMark =
	| {
			kind: 'shared_cancel';
			before: AttendanceRecordDTO | null;
			after: null;
			sharedBefore: SharedCancellationDTO | null;
			sharedAfter: SharedCancellationDTO;
	  }
	| {
			kind: 'personal_mark';
			before: AttendanceRecordDTO | null;
			after: AttendanceRecordDTO;
			sharedBefore: SharedCancellationDTO | null;
			sharedAfter: null | undefined;
	  };

/** Canonical shared-cancellation & permission transition planner for single-slot and bulk marks. */
export function planSlotMarkTransition(
	resolved: ResolvedSlotCancellation,
	input: {
		courseId: string;
		scheduleId: string;
		date: string;
		status: AttendanceStatus;
		nowIso: string;
	}
): PlannedSlotMark | null {
	if (resolved.isSharedSem && input.status === 'CANCELLED') {
		if (!resolved.canEditShared) return null;
		if (resolved.prevShared && !resolved.prevPersonal) return null;
		return {
			kind: 'shared_cancel',
			before: resolved.prevPersonal,
			after: null,
			sharedBefore: resolved.prevShared,
			sharedAfter: {
				courseId: input.courseId,
				scheduleId: input.scheduleId,
				date: input.date,
				updatedAt: input.nowIso
			}
		};
	}

	if (resolved.isLocked) return null;

	const prevShared = resolved.isSharedSem && resolved.canEditShared ? resolved.prevShared : null;
	return {
		kind: 'personal_mark',
		before: resolved.prevPersonal,
		after: {
			courseId: input.courseId,
			scheduleId: input.scheduleId,
			date: input.date,
			status: input.status,
			updatedAt: input.nowIso
		},
		sharedBefore: prevShared,
		sharedAfter: prevShared ? null : undefined
	};
}

export interface PlannedSlotUnmark {
	before: AttendanceRecordDTO | null;
	sharedBefore: SharedCancellationDTO | null;
	shouldUncancelShared: boolean;
}

/** Canonical shared-cancellation & override transition planner for unmarking a slot. */
export function planSlotUnmarkTransition(
	resolved: ResolvedSlotCancellation,
	options: { allowSharedOnly?: boolean } = {}
): PlannedSlotUnmark | null {
	const allowSharedOnly = options.allowSharedOnly !== false;
	if (!resolved.isSharedSem) {
		if (!resolved.prevPersonal) return null;
		return {
			before: resolved.prevPersonal,
			sharedBefore: null,
			shouldUncancelShared: false
		};
	}

	if (resolved.isLocked) return null;

	if (resolved.prevPersonal && !resolved.prevPersonal.clearedOverride) {
		const shouldUncancelShared = Boolean(
			allowSharedOnly && resolved.prevShared && resolved.canEditShared
		);
		return {
			before: resolved.prevPersonal,
			sharedBefore: shouldUncancelShared ? resolved.prevShared : null,
			shouldUncancelShared
		};
	}

	if (!allowSharedOnly || !resolved.prevShared || !resolved.canEditShared) return null;
	return {
		before: resolved.prevPersonal,
		sharedBefore: resolved.prevShared,
		shouldUncancelShared: true
	};
}
