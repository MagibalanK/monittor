import { enqueueDbSave } from '$lib/stores/saveStatus';
import type {
	AttendanceRecordDTO,
	ClassNoteDTO,
	DayNoteDTO,
	RawCourseDTO,
	SemesterDTO,
	SharedCancellationDTO
} from '$lib/types';
import type { UndoableActivity } from '$lib/types/history';
import { canEditCourseShared, isSharedCancellationLocked } from '$lib/utils/sharedSemester';
import { Activities, type ActivitiesState } from './index';
import { activityReadKeys, activitySaveKeys } from './key';

export interface ActionSink {
	applyForward(
		activity: UndoableActivity,
		persist: () => Promise<unknown>,
		options?: { recordedByPersist?: boolean }
	): void;
	/** Defaults to true for active-Semester undo history; false omits activity logging on inactive edits. */
	readonly includeActivity?: boolean;
}

export interface SnapshotData {
	rawCourses: RawCourseDTO[];
	records: AttendanceRecordDTO[];
	sharedCancellations?: SharedCancellationDTO[];
	notes: ClassNoteDTO[];
	dayNotes: DayNoteDTO[];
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

const SNAPSHOT_LOCAL_USER_ID = '00000000-0000-4000-8000-000000000001';

/**
 * Adapts an inactive Semester snapshot cache to the same `ActionSink` interface as
 * `ClientActivitiesAdapter`, so inactive edits run the exact same slot/day planning,
 * shared-cancellation guards, and canonical `Activities.apply` state transitions.
 */
export function createSnapshotActionSink(options: {
	getSemesterId: () => string | null;
	getSemester: () => SemesterDTO | null;
	getSnapshot: (semesterId: string) => SnapshotData | undefined;
	onUpdateSnapshot: (semesterId: string, next: SnapshotData) => void;
	userId?: string;
	enqueueSave?: (
		task: () => Promise<unknown>,
		keys?: string | string[],
		exclusive?: boolean,
		readKeys?: string | string[]
	) => void;
}): ActionSink {
	const enqueue = options.enqueueSave ?? enqueueDbSave;
	const userId = options.userId ?? SNAPSHOT_LOCAL_USER_ID;

	return {
		includeActivity: false,
		applyForward(activity, persist) {
			const semId = options.getSemesterId();
			if (!semId) return;
			const current = options.getSnapshot(semId);
			if (!current) return;
			const semester = options.getSemester();
			const baseState: ActivitiesState = {
				semesters: semester ? [semester] : [],
				activeSemesterId: semId,
				courses: current.rawCourses,
				records: current.records,
				sharedCancellations: current.sharedCancellations ?? [],
				notes: current.notes,
				dayNotes: current.dayNotes
			};
			const nextState = Activities.apply(baseState, activity, 'redo', userId);
			options.onUpdateSnapshot(semId, {
				rawCourses: nextState.courses,
				records: nextState.records,
				sharedCancellations: nextState.sharedCancellations ?? [],
				notes: nextState.notes ?? [],
				dayNotes: nextState.dayNotes ?? []
			});
			enqueue(persist, activitySaveKeys(activity), false, activityReadKeys(activity));
		}
	};
}
