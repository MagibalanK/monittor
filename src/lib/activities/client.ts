import { get } from 'svelte/store';
import {
	applyHistoryStepApi,
	fetchSemesterDataApi,
	recordActivityApi,
	type SemesterMutationResponse
} from '$lib/api/client';
import {
	activityHistory,
	clearAllHistoryStorage,
	clearSessionHistory,
	getLocalDayStartIso,
	initHistorySession,
	popRedo,
	popUndo,
	pushActivity,
	removeRememberedActivity,
	replaceRememberedActivity,
	restoreHistoryState,
	restoreSteppedActivity,
	type HistoryState
} from '$lib/stores/history';
import { enqueueDbSave } from '$lib/stores/saveStatus';
import type {
	AttendanceRecordDTO,
	RawCourseDTO
} from '$lib/types';
import type { ActivityDirection, UndoableActivity } from '$lib/types/history';
import { activityReadKeys, activitySaveKeys } from './key';
import { Activities, type ActivitiesState } from './index';

export interface SemesterData {
	courses: RawCourseDTO[];
	records: AttendanceRecordDTO[];
}

export interface ClientActivitiesOptions {
	userId: string;
	initialState: ActivitiesState;
	onCommit?: (state: ActivitiesState) => void;
	fetchSemesterData?: (semesterId: string) => Promise<SemesterData>;
	applyStep?: (activity: UndoableActivity, direction: ActivityDirection) => Promise<unknown>;
	recordActivity?: (activity: UndoableActivity, dayStartIso: string) => Promise<unknown>;
	enqueueSave?: (
		task: () => Promise<unknown>,
		keys?: string | string[],
		exclusive?: boolean,
		readKeys?: string | string[]
	) => void;
}

export interface ClientActivitiesAdapter {
	load(): ActivitiesState;
	hydrate(nextState: ActivitiesState): void;
	commit(nextState: ActivitiesState): void;
	ensureSemesterVisible(semesterId: string): Promise<void>;
	/** Seeds an empty cache entry for a Semester that has just been created. */
	seedSemester(semesterId: string): void;
	applyForward(
		activity: UndoableActivity,
		persist: () => Promise<unknown>,
		options?: { recordedByPersist?: boolean }
	): void;
	stepFromStack(direction: ActivityDirection): void;
	undoToday(activities: UndoableActivity[]): Promise<void>;
	remember(activity: UndoableActivity): void;
	takeUndo(): UndoableActivity | null;
	takeRedo(): UndoableActivity | null;
	history(): HistoryState;
	restoreHistory(snapshot: HistoryState): void;
	clearHistory(): void;
	clearAllHistory(): void;
	initSession(): void;
}

function copyCourses(courses: RawCourseDTO[]): RawCourseDTO[] {
	return courses.map((c) => ({ ...c, schedules: c.schedules.map((s) => ({ ...s })) }));
}

function copyRecords(records: AttendanceRecordDTO[]): AttendanceRecordDTO[] {
	return records.map((r) => ({ ...r }));
}

function copyState(state: ActivitiesState): ActivitiesState {
	return {
		semesters: state.semesters.map((s) => ({ ...s })),
		activeSemesterId: state.activeSemesterId,
		courses: copyCourses(state.courses),
		records: copyRecords(state.records)
	};
}

/**
 * A Semester mutation response carries the server-resolved active id. Only
 * Semester Activities record prev/next ids, so other responses leave them alone.
 */
export function reconcileActivityWithResponse(
	activity: UndoableActivity,
	result: unknown
): { activity: UndoableActivity; activeSemesterId: string | null } | null {
	if (!result || typeof result !== 'object' || !('activeSemesterId' in result)) return null;
	const { activeSemesterId } = result as SemesterMutationResponse;
	if (activeSemesterId !== null && typeof activeSemesterId !== 'string') return null;
	if (!('prevActiveSemesterId' in activity)) return null;
	return {
		activity: { ...activity, nextActiveSemesterId: activeSemesterId },
		activeSemesterId
	};
}

export function createClientActivitiesAdapter({
	userId,
	initialState,
	onCommit,
	fetchSemesterData = async (semesterId) => {
		const { rawCourses, records } = await fetchSemesterDataApi(semesterId);
		return { courses: rawCourses, records };
	},
	applyStep = applyHistoryStepApi,
	recordActivity = recordActivityApi,
	enqueueSave = enqueueDbSave
}: ClientActivitiesOptions): ClientActivitiesAdapter {
	let state = copyState(initialState);
	const cache = new Map<string, SemesterData>();
	const inFlightFetches = new Map<string, Promise<void>>();
	const failedFetches = new Set<string>();
	let generation = 0;

	function cacheSemester(
		semesterId: string | null | undefined,
		courses: RawCourseDTO[],
		records: AttendanceRecordDTO[]
	) {
		if (!semesterId) return;
		cache.set(semesterId, { courses: copyCourses(courses), records: copyRecords(records) });
	}

	function cacheSwitchAway(semesterId: string | null | undefined) {
		if (!semesterId) return;
		if (inFlightFetches.has(semesterId)) {
			// The current state may still be empty because the fetch has not landed,
			// so never create an empty snapshot here. Keep any existing entry: it can
			// hold a local edit made after the fetch started, and the pending fetch
			// caches its real data unless a later local apply supersedes it.
			return;
		}
		if (failedFetches.has(semesterId)) {
			// The last fetch failed. Do not pin an empty snapshot; the next visit retries.
			cache.delete(semesterId);
			return;
		}
		cacheSemester(semesterId, state.courses, state.records);
	}

	cacheSemester(initialState.activeSemesterId, initialState.courses, initialState.records);

	function applyState(nextState: ActivitiesState, options: { cache?: boolean } = {}) {
		state = copyState(nextState);
		if (options.cache !== false) {
			cacheSemester(state.activeSemesterId, state.courses, state.records);
		}
		onCommit?.(copyState(state));
	}

	function commit(nextState: ActivitiesState) {
		const previousSemesterId = state.activeSemesterId;
		const semesterChanged = previousSemesterId !== nextState.activeSemesterId;
		generation++;
		let resolved = nextState;
		if (semesterChanged) {
			cacheSwitchAway(previousSemesterId);
			const cached = nextState.activeSemesterId ? cache.get(nextState.activeSemesterId) : undefined;
			resolved = {
				...nextState,
				courses: cached ? copyCourses(cached.courses) : [],
				records: cached ? copyRecords(cached.records) : []
			};
		}
		applyState(resolved, { cache: !semesterChanged });
	}

	function load() {
		return copyState(state);
	}

	function remember(activity: UndoableActivity) {
		pushActivity(activity);
	}

	function takeUndo() {
		return popUndo();
	}

	function takeRedo() {
		return popRedo();
	}

	function history(): HistoryState {
		const current = get(activityHistory);
		return { undoStack: [...current.undoStack], redoStack: [...current.redoStack] };
	}

	function restoreHistory(snapshot: HistoryState) {
		restoreHistoryState({ undoStack: [...snapshot.undoStack], redoStack: [...snapshot.redoStack] });
	}

	function ensureSemesterVisible(semesterId: string): Promise<void> {
		const pending = inFlightFetches.get(semesterId);
		if (pending) {
			// Switching back to a Semester whose fetch is still in flight must
			// activate it and join that fetch, not consume a stale cache entry.
			if (state.activeSemesterId !== semesterId) {
				cacheSwitchAway(state.activeSemesterId);
				const pendingCached = cache.get(semesterId);
				applyState(
					{
						...state,
						activeSemesterId: semesterId,
						courses: pendingCached ? copyCourses(pendingCached.courses) : [],
						records: pendingCached ? copyRecords(pendingCached.records) : []
					},
					{ cache: false }
				);
			}
			return pending;
		}

		if (failedFetches.has(semesterId)) cache.delete(semesterId);
		const cached = cache.get(semesterId);
		let done!: () => void;
		const request = new Promise<void>((resolve) => {
			done = resolve;
		});
		// Registered before the state switch so a re-entrant prepare from onCommit
		// joins this fetch instead of starting a second identical one.
		inFlightFetches.set(semesterId, request);
		failedFetches.delete(semesterId);

		if (state.activeSemesterId !== semesterId) {
			cacheSwitchAway(state.activeSemesterId);
			applyState(
				{
					...state,
					activeSemesterId: semesterId,
					courses: cached ? copyCourses(cached.courses) : [],
					records: cached ? copyRecords(cached.records) : []
				},
				{ cache: false }
			);
		}

		const startedAtGeneration = generation;
		if (cached) {
			inFlightFetches.delete(semesterId);
			done();
			return request;
		}

		void (async () => {
			try {
				const fetched = await fetchSemesterData(semesterId);
				// A later local apply wins: a stale fetch never overwrites it, and
				// its data must not be cached over the newer local state either.
				if (generation === startedAtGeneration) {
					// Cache the real data even when the user switched away while
					// the fetch was pending, so returning does not refetch.
					cacheSemester(semesterId, fetched.courses, fetched.records);
				}
				if (generation === startedAtGeneration && state.activeSemesterId === semesterId) {
					generation++;
					applyState(
						{ ...state, courses: fetched.courses, records: fetched.records },
						{ cache: false }
					);
				}
			} catch {
				// A later local apply superseded this fetch: its cached edit is
				// authoritative, so do not mark the Semester as failed.
				if (generation === startedAtGeneration) failedFetches.add(semesterId);
			} finally {
				inFlightFetches.delete(semesterId);
				done();
			}
		})();
		return request;
	}

	function seedSemester(semesterId: string) {
		cacheSemester(semesterId, [], []);
	}

	function applyStepWithRevert(
		activity: UndoableActivity,
		direction: ActivityDirection,
		sourceIndex: number
	) {
		commit(Activities.apply(load(), activity, direction, userId));
		enqueueSave(async () => {
			try {
				await applyStep(activity, direction);
			} catch (error) {
				const inverse = direction === 'undo' ? 'redo' : 'undo';
				commit(Activities.apply(load(), activity, inverse, userId));
				restoreSteppedActivity(activity.id, direction, sourceIndex);
				throw error;
			}
		}, activitySaveKeys(activity), undefined, activityReadKeys(activity));
	}

	return {
		load,
		hydrate(nextState) {
			generation++;
			cache.clear();
			inFlightFetches.clear();
			failedFetches.clear();
			applyState(nextState);
		},
		commit,
		ensureSemesterVisible,
		seedSemester,

		applyForward(activity, persist, options = {}) {
			commit(Activities.apply(load(), activity, 'redo', userId));
			remember(activity);
			const dayStartIso = getLocalDayStartIso();
			enqueueSave(async () => {
				let recorded = activity;
				let persisted = false;
				try {
					const result = await persist();
					persisted = true;
					const reconciled = reconcileActivityWithResponse(activity, result);
					if (reconciled) {
						recorded = reconciled.activity;
						replaceRememberedActivity(recorded);
						// A response that arrives after the Activity was undone or
						// superseded must not overwrite the newer local state.
						const stillCurrent = history().undoStack.at(-1)?.id === activity.id;
						if (
							stillCurrent &&
							load().activeSemesterId !== reconciled.activeSemesterId
						) {
							commit({ ...load(), activeSemesterId: reconciled.activeSemesterId });
						}
					}
					// Forward writes carry the Activity in the persist request, which
					// records it atomically. The fallback remains for callers whose
					// persist does not fold the log into its own transaction.
					if (!options.recordedByPersist) {
						await recordActivity(recorded, dayStartIso);
					}
				} catch (error) {
					if (!persisted) {
						// Only invert when the DB write did not commit. If it did,
						// undo would make local state disagree with the database.
						commit(Activities.apply(load(), recorded, 'undo', userId));
						removeRememberedActivity(recorded.id);
					}
					throw error;
				}
			}, activitySaveKeys(activity), undefined, activityReadKeys(activity));
		},

		stepFromStack(direction) {
			const sourceStack = direction === 'undo' ? history().undoStack : history().redoStack;
			const sourceIndex = sourceStack.length - 1;
			const activity = direction === 'undo' ? takeUndo() : takeRedo();
			if (!activity) return;
			applyStepWithRevert(activity, direction, sourceIndex);
		},

		async undoToday(activities) {
			for (const activity of activities) {
				if ('semesterId' in activity && activity.semesterId) {
					await ensureSemesterVisible(activity.semesterId);
				}
				commit(Activities.apply(load(), activity, 'undo', userId));
			}
			clearSessionHistory();
		},

		remember,
		takeUndo,
		takeRedo,
		history,
		restoreHistory,

		clearHistory() {
			clearSessionHistory();
		},

		clearAllHistory() {
			clearAllHistoryStorage();
		},

		initSession() {
			initHistorySession(userId);
		}
	};
}
