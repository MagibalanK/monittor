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
	ClassNoteDTO,
	DayNoteDTO,
	RawCourseDTO,
	SemesterDTO,
	SharedCancellationDTO
} from '$lib/types';
import type { ActivityDirection, UndoableActivity } from '$lib/types/history';
import {
	activityReadKeys,
	activitySaveKeys,
	canRedoActivityInStack,
	canUndoActivityInStack
} from './key';
import {
	Activities,
	copyCourseZoneMap,
	copyLocationZone,
	type ActivitiesState
} from './index';

export interface SemesterData {
	courses: RawCourseDTO[];
	records: AttendanceRecordDTO[];
	sharedCancellations?: SharedCancellationDTO[];
	notes?: ClassNoteDTO[];
	dayNotes?: DayNoteDTO[];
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
	/** Updates Semester metadata without invalidating an in-flight fetch or caching placeholder data. */
	patchSemesterMeta(semesterId: string, patch: Partial<SemesterDTO>): void;
	ensureSemesterVisible(semesterId: string): Promise<void>;
	/** Seeds an empty cache entry for a Semester that has just been created. */
	seedSemester(semesterId: string): void;
	/** Drops cached data for an inactive Semester so the next visit refetches it. */
	invalidateSemester(semesterId: string): void;
	applyForward(
		activity: UndoableActivity,
		persist: () => Promise<unknown>,
		options?: { recordedByPersist?: boolean }
	): void;
	stepFromStack(direction: ActivityDirection): void;
	undoActivity(id: string): UndoableActivity | null;
	redoActivity(id: string): UndoableActivity | null;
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

function copyNotes(notes: ClassNoteDTO[]): ClassNoteDTO[] {
	return notes.map((n) => ({ ...n }));
}

function copyDayNotes(dayNotes: DayNoteDTO[]): DayNoteDTO[] {
	return dayNotes.map((n) => ({ ...n }));
}

function copySharedCancellations(items: SharedCancellationDTO[]): SharedCancellationDTO[] {
	return items.map((s) => ({ ...s }));
}

function copyState(state: ActivitiesState): ActivitiesState {
	return {
		semesters: state.semesters.map((s) => ({ ...s })),
		activeSemesterId: state.activeSemesterId,
		courses: copyCourses(state.courses),
		records: copyRecords(state.records),
		...(state.sharedCancellations !== undefined
			? { sharedCancellations: copySharedCancellations(state.sharedCancellations) }
			: {}),
		...(state.notes !== undefined ? { notes: copyNotes(state.notes) } : {}),
		...(state.dayNotes !== undefined ? { dayNotes: copyDayNotes(state.dayNotes) } : {}),
		...(state.locationZones !== undefined
			? { locationZones: state.locationZones.map(copyLocationZone) }
			: {}),
		...(state.courseZoneMap !== undefined
			? { courseZoneMap: copyCourseZoneMap(state.courseZoneMap) }
			: {})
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
		const { rawCourses, records, sharedCancellations, notes, dayNotes } =
			await fetchSemesterDataApi(semesterId);
		return {
			courses: rawCourses,
			records,
			sharedCancellations: sharedCancellations ?? [],
			notes: notes ?? [],
			dayNotes: dayNotes ?? []
		};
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
		records: AttendanceRecordDTO[],
		notes?: ClassNoteDTO[],
		dayNotes?: DayNoteDTO[],
		sharedCancellations?: SharedCancellationDTO[]
	) {
		if (!semesterId) return;
		cache.set(semesterId, {
			courses: copyCourses(courses),
			records: copyRecords(records),
			...(sharedCancellations !== undefined
				? { sharedCancellations: copySharedCancellations(sharedCancellations) }
				: {}),
			...(notes !== undefined ? { notes: copyNotes(notes) } : {}),
			...(dayNotes !== undefined ? { dayNotes: copyDayNotes(dayNotes) } : {})
		});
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
		cacheSemester(
			semesterId,
			state.courses,
			state.records,
			state.notes,
			state.dayNotes,
			state.sharedCancellations
		);
	}

	cacheSemester(
		initialState.activeSemesterId,
		initialState.courses,
		initialState.records,
		initialState.notes,
		initialState.dayNotes,
		initialState.sharedCancellations
	);

	function applyState(nextState: ActivitiesState, options: { cache?: boolean } = {}) {
		state = copyState(nextState);
		if (options.cache !== false) {
			cacheSemester(
				state.activeSemesterId,
				state.courses,
				state.records,
				state.notes,
				state.dayNotes,
				state.sharedCancellations
			);
		}
		onCommit?.(copyState(state));
	}

	function buildSwitchState(
		baseState: ActivitiesState,
		semesterId: string | null,
		cached: SemesterData | undefined
	): ActivitiesState {
		return {
			...baseState,
			activeSemesterId: semesterId,
			courses: cached ? copyCourses(cached.courses) : [],
			records: cached ? copyRecords(cached.records) : [],
			...(cached?.sharedCancellations !== undefined
				? { sharedCancellations: copySharedCancellations(cached.sharedCancellations) }
				: baseState.sharedCancellations !== undefined
					? { sharedCancellations: [] }
					: {}),
			...(cached?.notes !== undefined
				? { notes: copyNotes(cached.notes) }
				: baseState.notes !== undefined
					? { notes: [] }
					: {}),
			...(cached?.dayNotes !== undefined
				? { dayNotes: copyDayNotes(cached.dayNotes) }
				: baseState.dayNotes !== undefined
					? { dayNotes: [] }
					: {})
		};
	}

	function commit(nextState: ActivitiesState) {
		const previousSemesterId = state.activeSemesterId;
		const semesterChanged = previousSemesterId !== nextState.activeSemesterId;
		generation++;
		let resolved = nextState;
		if (semesterChanged) {
			cacheSwitchAway(previousSemesterId);
			const cached = nextState.activeSemesterId ? cache.get(nextState.activeSemesterId) : undefined;
			resolved = buildSwitchState(nextState, nextState.activeSemesterId, cached);
		}
		applyState(resolved, { cache: !semesterChanged });
	}

	function patchSemesterMeta(semesterId: string, patch: Partial<SemesterDTO>) {
		const entries = Object.entries(patch) as [keyof SemesterDTO, SemesterDTO[keyof SemesterDTO]][];
		let changed = false;
		const nextSemesters = state.semesters.map((s) => {
			if (s.id !== semesterId) return s;
			if (!entries.some(([key, value]) => s[key] !== value)) return s;
			changed = true;
			return { ...s, ...patch };
		});
		if (!changed) return;
		// Sharing metadata arrives independently of semester data fetches, so keep
		// `generation` and the semester cache untouched while a fetch may be in flight.
		applyState({ ...state, semesters: nextSemesters }, { cache: false });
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
				applyState(buildSwitchState(state, semesterId, cache.get(semesterId)), { cache: false });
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
			applyState(buildSwitchState(state, semesterId, cached), { cache: false });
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
					cacheSemester(
						semesterId,
						fetched.courses,
						fetched.records,
						fetched.notes,
						fetched.dayNotes,
						fetched.sharedCancellations
					);
				}
				if (generation === startedAtGeneration && state.activeSemesterId === semesterId) {
					generation++;
					applyState(
						{
							...state,
							courses: fetched.courses,
							records: fetched.records,
							...(fetched.sharedCancellations !== undefined
								? { sharedCancellations: fetched.sharedCancellations }
								: {}),
							...(fetched.notes !== undefined ? { notes: fetched.notes } : {}),
							...(fetched.dayNotes !== undefined ? { dayNotes: fetched.dayNotes } : {})
						},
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
		cacheSemester(
			semesterId,
			[],
			[],
			state.notes !== undefined ? [] : undefined,
			state.dayNotes !== undefined ? [] : undefined,
			state.sharedCancellations !== undefined ? [] : undefined
		);
	}

	function invalidateSemester(semesterId: string) {
		if (state.activeSemesterId === semesterId) return;
		cache.delete(semesterId);
		failedFetches.delete(semesterId);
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
				restoreSteppedActivity(activity.id, direction, sourceIndex, activity);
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
		patchSemesterMeta,
		ensureSemesterVisible,
		seedSemester,
		invalidateSemester,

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

		undoActivity(id) {
			const { undoStack } = history();
			const idx = undoStack.findIndex((entry) => entry.id === id);
			if (idx === -1 || !canUndoActivityInStack(id, undoStack)) return null;
			const target = undoStack[idx];

			if (idx === undoStack.length - 1) {
				const popped = takeUndo();
				if (!popped) return null;
				applyStepWithRevert(popped, 'undo', idx);
				return popped;
			}

			removeRememberedActivity(target.id);
			applyStepWithRevert(target, 'undo', idx);
			return target;
		},

		redoActivity(id) {
			const { redoStack } = history();
			const idx = redoStack.findIndex((entry) => entry.id === id);
			if (idx === -1 || !canRedoActivityInStack(id, redoStack)) return null;
			const target = redoStack[idx];

			if (idx === redoStack.length - 1) {
				const popped = takeRedo();
				if (!popped) return null;
				applyStepWithRevert(popped, 'redo', idx);
				return popped;
			}

			removeRememberedActivity(target.id);
			applyStepWithRevert(target, 'redo', idx);
			return target;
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
