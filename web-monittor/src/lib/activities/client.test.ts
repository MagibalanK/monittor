import { get } from 'svelte/store';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AttendanceRecordDTO, RawCourseDTO } from '$lib/types';
import type { UndoableActivity } from '$lib/types/history';
import { resetSaveError, saveStatus } from '$lib/stores/saveStatus';
import { createClientActivitiesAdapter, type ClientActivitiesOptions, type SemesterData } from './client';
import type { ActivitiesState } from './index';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const SEM_1 = '22222222-2222-4222-8222-222222222222';
const SEM_2 = '33333333-3333-4333-8333-333333333333';
const SEM_3 = '99999999-9999-4999-8999-999999999999';
const COURSE_1 = '44444444-4444-4444-8444-444444444444';
const COURSE_2 = '55555555-5555-4555-8555-555555555555';
const SCHED_1 = '66666666-6666-4666-8666-666666666666';
const DATE = '2026-11-26';

function course(id: string, semesterId: string): RawCourseDTO {
	return {
		id,
		semesterId,
		name: 'Mathematics',
		color: '#86EFAC',
		iconSvg: 'book-open',
		threshold: 75,
		odIsPresent: false,
		schedules: []
	};
}

function initialState(): ActivitiesState {
	return {
		semesters: [
			{ id: SEM_1, name: 'Autumn', startDate: '2026-08-01', endDate: '2026-12-31' },
			{ id: SEM_2, name: 'Spring', startDate: '2027-01-01', endDate: '2027-05-31' }
		],
		activeSemesterId: SEM_1,
		courses: [course(COURSE_1, SEM_1)],
		records: []
	};
}

function attendanceActivity(record: AttendanceRecordDTO | null): UndoableActivity {
	return {
		id: 'a0000000-0000-4000-8000-000000000001',
		type: 'ATTENDANCE',
		semesterId: SEM_1,
		courseId: COURSE_1,
		scheduleId: SCHED_1,
		date: DATE,
		before: null,
		after: record
	};
}

function rescheduleActivity(): UndoableActivity {
	return {
		id: 'a0000000-0000-4000-8000-000000000002',
		type: 'RESCHEDULE',
		semesterId: SEM_1,
		cancelledBefore: null,
		cancelledAfter: { ...appliedRecord, status: 'CANCELLED' },
		compSchedule: {
			id: '77777777-7777-4777-8777-777777777777',
			courseId: COURSE_1,
			scheduleType: 'AD_HOC',
			day: null,
			specificDate: DATE,
			startTime: '10:00',
			endTime: '11:00'
		}
	};
}

function collectingEnqueue() {
	const calls: { keys?: string | string[]; exclusive?: boolean }[] = [];
	const tasks: (() => Promise<unknown>)[] = [];
	const enqueueSave: ClientActivitiesOptions['enqueueSave'] = (task, keys, exclusive) => {
		calls.push({ keys, exclusive });
		tasks.push(task);
	};
	return { calls, tasks, enqueueSave };
}

const appliedRecord: AttendanceRecordDTO = {
	courseId: COURSE_1,
	scheduleId: SCHED_1,
	date: DATE,
	status: 'ATTENDED',
	updatedAt: '2026-11-26T09:00:00.000Z'
};

describe('client Activities adapter', () => {
	beforeEach(() => {
		resetSaveError();
	});

	it('translates load/commit, semester fetch and the undo/redo stack', async () => {
		const committed: ActivitiesState[] = [];
		const fetchSemesterData = vi.fn(async () => ({
			courses: [course(COURSE_1, SEM_2)],
			records: [appliedRecord]
		}));
		const adapter = createClientActivitiesAdapter({
			userId: USER_ID,
			initialState: initialState(),
			fetchSemesterData,
			onCommit: (next) => committed.push(next)
		});
		adapter.clearHistory();

		const next = { ...initialState(), records: [appliedRecord] };
		adapter.commit(next);
		expect(adapter.load()).toEqual(next);
		expect(committed.at(-1)).toEqual(next);

		await adapter.ensureSemesterVisible(SEM_2);
		expect(fetchSemesterData).toHaveBeenCalledWith(SEM_2);
		expect(adapter.load()).toEqual({
			...initialState(),
			activeSemesterId: SEM_2,
			courses: [course(COURSE_1, SEM_2)],
			records: [appliedRecord]
		});

		const activity = attendanceActivity(appliedRecord);
		adapter.remember(activity);
		const snapshot = adapter.history();
		expect(adapter.takeUndo()).toEqual(activity);
		adapter.restoreHistory(snapshot);
		expect(adapter.history()).toEqual(snapshot);
		expect(adapter.takeRedo()).toBeNull();
	});

	it('inverts a failed server step, restores the stack and reports it through saveStatus', async () => {
		const adapter = createClientActivitiesAdapter({
			userId: USER_ID,
			initialState: { ...initialState(), records: [appliedRecord] },
			applyStep: async () => {
				throw new Error('Neon timeout');
			}
		});
		adapter.clearHistory();
		adapter.remember(attendanceActivity(appliedRecord));
		const before = adapter.load();
		const historyBefore = adapter.history();

		adapter.stepFromStack('undo');
		expect(adapter.load().records).toEqual([]);

		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(adapter.load()).toEqual(before);
		expect(adapter.history()).toEqual(historyBefore);
		expect(get(saveStatus).status).toBe('error');
		expect(get(saveStatus).errorMessage).toBe('Neon timeout');
	});

	it('caches a Semester with zero Courses after its last Course is deleted', async () => {
		const fetchSemesterData = vi.fn(async (semesterId: string) => ({
			courses: semesterId === SEM_2 ? [course(COURSE_2, SEM_2)] : [],
			records: []
		}));
		const adapter = createClientActivitiesAdapter({
			userId: USER_ID,
			initialState: initialState(),
			fetchSemesterData
		});
		adapter.clearHistory();

		adapter.commit({ ...initialState(), courses: [], records: [] });
		await adapter.ensureSemesterVisible(SEM_2);
		await adapter.ensureSemesterVisible(SEM_1);

		expect(fetchSemesterData).toHaveBeenCalledTimes(1);
		expect(adapter.load().activeSemesterId).toBe(SEM_1);
		expect(adapter.load().courses).toEqual([]);
	});

	it('dedupes concurrent fetches for the same uncached Semester', async () => {
		let resolveFetch!: (data: SemesterData) => void;
		const fetchSemesterData = vi.fn(
			() => new Promise<SemesterData>((resolve) => (resolveFetch = resolve))
		);
		const adapter = createClientActivitiesAdapter({
			userId: USER_ID,
			initialState: initialState(),
			fetchSemesterData
		});
		adapter.clearHistory();

		const expected = { courses: [course(COURSE_2, SEM_2)], records: [] };
		const first = adapter.ensureSemesterVisible(SEM_2);
		const second = adapter.ensureSemesterVisible(SEM_2);
		expect(fetchSemesterData).toHaveBeenCalledTimes(1);
		resolveFetch(expected);
		await Promise.all([first, second]);

		expect(adapter.load()).toEqual({
			...initialState(),
			activeSemesterId: SEM_2,
			...expected
		});
	});

	it('joins an in-flight Semester fetch after switching away and back without refetching or caching empty data', async () => {
		let resolveFetch!: (data: SemesterData) => void;
		const fetchSemesterData = vi.fn(
			() => new Promise<SemesterData>((resolve) => (resolveFetch = resolve))
		);
		const adapter = createClientActivitiesAdapter({
			userId: USER_ID,
			initialState: { ...initialState(), activeSemesterId: SEM_2, courses: [], records: [] },
			fetchSemesterData
		});
		adapter.clearHistory();

		const expected = { courses: [course(COURSE_1, SEM_1)], records: [] };
		const fetchA = adapter.ensureSemesterVisible(SEM_1);
		await adapter.ensureSemesterVisible(SEM_2);
		const returnToA = adapter.ensureSemesterVisible(SEM_1);
		resolveFetch(expected);
		await Promise.all([fetchA, returnToA]);

		expect(fetchSemesterData).toHaveBeenCalledTimes(1);
		expect(adapter.load()).toEqual({ ...initialState(), activeSemesterId: SEM_1, ...expected });

		await adapter.ensureSemesterVisible(SEM_2);
		await adapter.ensureSemesterVisible(SEM_1);
		expect(fetchSemesterData).toHaveBeenCalledTimes(1);
		expect(adapter.load().courses).toEqual(expected.courses);
	});

	it('keeps a local Semester edit when switching away during its in-flight fetch', async () => {
		let resolveFetch!: (data: SemesterData) => void;
		const fetchSemesterData = vi.fn((): Promise<SemesterData> =>
			fetchSemesterData.mock.calls.length === 1
				? new Promise<SemesterData>((resolve) => (resolveFetch = resolve))
				: Promise.resolve({ courses: [], records: [] })
		);
		const adapter = createClientActivitiesAdapter({
			userId: USER_ID,
			initialState: { ...initialState(), activeSemesterId: SEM_2, courses: [], records: [] },
			fetchSemesterData
		});
		adapter.clearHistory();

		const pending = adapter.ensureSemesterVisible(SEM_1);
		adapter.commit({ ...adapter.load(), records: [appliedRecord] });
		await adapter.ensureSemesterVisible(SEM_2);
		resolveFetch({ courses: [course(COURSE_1, SEM_1)], records: [] });
		await pending;

		await adapter.ensureSemesterVisible(SEM_1);
		expect(fetchSemesterData).toHaveBeenCalledTimes(1);
		expect(adapter.load().activeSemesterId).toBe(SEM_1);
		expect(adapter.load().records).toEqual([appliedRecord]);

		await adapter.ensureSemesterVisible(SEM_2);
		await adapter.ensureSemesterVisible(SEM_1);
		expect(fetchSemesterData).toHaveBeenCalledTimes(1);
		expect(adapter.load().records).toEqual([appliedRecord]);
	});

	it('retries a Semester whose fetch failed instead of caching an empty snapshot', async () => {
		const expected = { courses: [course(COURSE_1, SEM_1)], records: [] };
		let attempt = 0;
		const fetchSemesterData = vi.fn((): Promise<SemesterData> =>
			++attempt === 1 ? Promise.reject(new Error('offline')) : Promise.resolve(expected)
		);
		const adapter = createClientActivitiesAdapter({
			userId: USER_ID,
			initialState: { ...initialState(), activeSemesterId: SEM_2, courses: [], records: [] },
			fetchSemesterData
		});
		adapter.clearHistory();

		await adapter.ensureSemesterVisible(SEM_1);
		await adapter.ensureSemesterVisible(SEM_2);
		await adapter.ensureSemesterVisible(SEM_1);

		expect(fetchSemesterData).toHaveBeenCalledTimes(2);
		expect(adapter.load().activeSemesterId).toBe(SEM_1);
		expect(adapter.load().courses).toEqual(expected.courses);
	});

	it('keeps a local Semester edit when its in-flight fetch fails', async () => {
		let rejectFetch!: (reason?: unknown) => void;
		let call = 0;
		const fetchSemesterData = vi.fn(
			(): Promise<SemesterData> =>
				++call === 1
					? new Promise<SemesterData>((_, reject) => (rejectFetch = reject))
					: Promise.resolve({ courses: [], records: [] })
		);
		const adapter = createClientActivitiesAdapter({
			userId: USER_ID,
			initialState: { ...initialState(), activeSemesterId: SEM_2, courses: [], records: [] },
			fetchSemesterData
		});
		adapter.clearHistory();

		adapter.seedSemester(SEM_2);
		const pending = adapter.ensureSemesterVisible(SEM_1);
		adapter.commit({ ...adapter.load(), records: [appliedRecord] });
		await adapter.ensureSemesterVisible(SEM_2);
		rejectFetch(new Error('offline'));
		await pending;

		await adapter.ensureSemesterVisible(SEM_1);
		expect(fetchSemesterData).toHaveBeenCalledTimes(1);
		expect(adapter.load().activeSemesterId).toBe(SEM_1);
		expect(adapter.load().records).toEqual([appliedRecord]);
	});

	it('ignores a late Semester fetch after a later optimistic apply', async () => {
		let resolveFetch!: (data: SemesterData) => void;
		const fetchSemesterData = vi.fn(
			() => new Promise<SemesterData>((resolve) => (resolveFetch = resolve))
		);
		const adapter = createClientActivitiesAdapter({
			userId: USER_ID,
			initialState: initialState(),
			fetchSemesterData
		});
		adapter.clearHistory();

		const pending = adapter.ensureSemesterVisible(SEM_2);
		adapter.commit({ ...adapter.load(), records: [appliedRecord] });
		resolveFetch({ courses: [course(COURSE_2, SEM_2)], records: [] });
		await pending;

		expect(adapter.load().records).toEqual([appliedRecord]);
		expect(adapter.load().courses).toEqual([]);
	});

	it('activates a new Semester from a seeded empty cache entry without fetching', async () => {
		const fetchSemesterData = vi.fn(async () => ({ courses: [], records: [] }));
		const adapterRef: { current: ReturnType<typeof createClientActivitiesAdapter> | null } = {
			current: null
		};
		const adapter = createClientActivitiesAdapter({
			userId: USER_ID,
			initialState: initialState(),
			fetchSemesterData,
			recordActivity: async () => ({ ok: true }),
			onCommit: (next) => {
				if (next.activeSemesterId && next.activeSemesterId !== initialState().activeSemesterId) {
					void adapterRef.current?.ensureSemesterVisible(next.activeSemesterId);
				}
			}
		});
		adapterRef.current = adapter;
		adapter.clearHistory();

		adapter.seedSemester(SEM_3);
		adapter.applyForward(
			{
				id: 'a0000000-0000-4000-8000-000000000012',
				type: 'SEMESTER_CREATE',
				beforeSemester: null,
				afterSemester: { id: SEM_3, name: 'New', startDate: '2027-01-01', endDate: '2027-05-31' },
				prevActiveSemesterId: SEM_1,
				nextActiveSemesterId: SEM_3
			},
			async () => ({ ok: true })
		);

		expect(fetchSemesterData).not.toHaveBeenCalled();
		expect(adapter.load().activeSemesterId).toBe(SEM_3);
		expect(adapter.load().courses).toEqual([]);
	});

	it('reconciles a Semester mutation response into state and the recorded Activity', async () => {
		const recorded: UndoableActivity[] = [];
		const adapter = createClientActivitiesAdapter({
			userId: USER_ID,
			initialState: initialState(),
			recordActivity: async (activity) => {
				recorded.push(activity);
				return { ok: true };
			}
		});
		adapter.clearHistory();
		const provisional: UndoableActivity = {
			id: 'a0000000-0000-4000-8000-000000000020',
			type: 'SEMESTER_DELETE',
			beforeSemester: { id: SEM_1, name: 'Autumn', startDate: '2026-08-01', endDate: '2026-12-31' },
			afterSemester: null,
			prevActiveSemesterId: SEM_1,
			nextActiveSemesterId: null
		};

		adapter.seedSemester(SEM_2);
		adapter.applyForward(provisional, async () => ({ ok: true, activeSemesterId: SEM_2 }));
		expect(adapter.load().activeSemesterId).toBeNull();
		await new Promise((resolve) => setTimeout(resolve, 20));

		expect(adapter.load().activeSemesterId).toBe(SEM_2);
		expect(recorded).toHaveLength(1);
		expect(recorded[0]).toMatchObject({
			type: 'SEMESTER_DELETE',
			prevActiveSemesterId: SEM_1,
			nextActiveSemesterId: SEM_2
		});
		expect(adapter.history().undoStack[0]).toMatchObject({
			id: provisional.id,
			nextActiveSemesterId: SEM_2
		});
	});

	it('does not let a superseded mutation response overwrite newer local state', async () => {
		let resolveDelete!: (response: { ok: boolean; activeSemesterId: string | null }) => void;
		const recorded: UndoableActivity[] = [];
		const adapter = createClientActivitiesAdapter({
			userId: USER_ID,
			initialState: initialState(),
			fetchSemesterData: async () => ({ courses: [], records: [] }),
			applyStep: async () => ({ ok: true }),
			recordActivity: async (activity) => {
				recorded.push(activity);
				return { ok: true };
			}
		});
		adapter.clearHistory();
		adapter.seedSemester(SEM_2);
		adapter.applyForward(
			{
				id: 'a0000000-0000-4000-8000-000000000021',
				type: 'SEMESTER_DELETE',
				beforeSemester: { id: SEM_1, name: 'Autumn', startDate: '2026-08-01', endDate: '2026-12-31' },
				afterSemester: null,
				prevActiveSemesterId: SEM_1,
				nextActiveSemesterId: null
			},
			() => new Promise((resolve) => (resolveDelete = resolve))
		);
		await new Promise((resolve) => setTimeout(resolve, 0));

		// The user undoes the delete before its response arrives; undo has no
		// reconciling response of its own.
		adapter.stepFromStack('undo');
		expect(adapter.load().activeSemesterId).toBe(SEM_1);

		resolveDelete({ ok: true, activeSemesterId: SEM_2 });
		await new Promise((resolve) => setTimeout(resolve, 20));

		expect(adapter.load().activeSemesterId).toBe(SEM_1);
		expect(recorded.find((entry) => entry.id.endsWith('21'))).toMatchObject({
			nextActiveSemesterId: SEM_2
		});
	});

	it('inverts a failed persist and removes only that Activity from history', async () => {
		const adapter = createClientActivitiesAdapter({
			userId: USER_ID,
			initialState: initialState(),
			recordActivity: async () => ({ ok: true })
		});
		adapter.clearHistory();
		const before = adapter.load();

		adapter.applyForward(attendanceActivity(appliedRecord), async () => {
			throw new Error('Insert failed');
		});
		await new Promise((resolve) => setTimeout(resolve, 20));

		expect(adapter.load()).toEqual(before);
		expect(adapter.history()).toEqual({ undoStack: [], redoStack: [] });
		expect(get(saveStatus).status).toBe('error');
		expect(get(saveStatus).errorMessage).toBe('Insert failed');
	});

	it('does not invert a committed state when only recording the Activity fails', async () => {
		const adapter = createClientActivitiesAdapter({
			userId: USER_ID,
			initialState: initialState(),
			recordActivity: async () => {
				throw new Error('History failed');
			}
		});
		adapter.clearHistory();
		const activity = attendanceActivity(appliedRecord);

		adapter.applyForward(activity, async () => ({ ok: true }));
		await new Promise((resolve) => setTimeout(resolve, 20));

		expect(adapter.load()).toEqual({ ...initialState(), records: [appliedRecord] });
		expect(adapter.history().undoStack.map((entry) => entry.id)).toEqual([activity.id]);
		expect(get(saveStatus).status).toBe('error');
		expect(get(saveStatus).errorMessage).toBe('History failed');
	});

	it('keeps a newer concurrent Activity when a forward save fails', async () => {
		const { calls, tasks, enqueueSave } = collectingEnqueue();
		const adapter = createClientActivitiesAdapter({
			userId: USER_ID,
			initialState: initialState(),
			enqueueSave,
			recordActivity: async () => ({ ok: true })
		});
		adapter.clearHistory();
		const failed = attendanceActivity(appliedRecord);
		const newer: UndoableActivity = { ...failed, id: 'a0000000-0000-4000-8000-000000000099' };

		adapter.applyForward(failed, async () => {
			throw new Error('Insert failed');
		});
		adapter.remember(newer);

		await expect(tasks[0]()).rejects.toThrow('Insert failed');

		expect(adapter.history().undoStack.map((entry) => entry.id)).toEqual([newer.id]);
		expect(adapter.history().redoStack).toEqual([]);
	});

	it('passes every resource key to the injected queue on a forward save', () => {
		const { calls, enqueueSave } = collectingEnqueue();
		const adapter = createClientActivitiesAdapter({
			userId: USER_ID,
			initialState: initialState(),
			enqueueSave,
			recordActivity: async () => ({ ok: true })
		});
		adapter.clearHistory();
		const activity = rescheduleActivity();

		adapter.applyForward(activity, async () => ({ ok: true }));

		expect(calls).toHaveLength(1);
		expect(calls[0].keys).toEqual([
			`attendance:${SCHED_1}:${DATE}`,
			'schedule:77777777-7777-4777-8777-777777777777'
		]);
		expect(calls[0].exclusive).toBeUndefined();
	});

	it('passes every resource key to the injected queue on an undo step', async () => {
		const { calls, enqueueSave } = collectingEnqueue();
		const adapter = createClientActivitiesAdapter({
			userId: USER_ID,
			initialState: { ...initialState(), records: [appliedRecord] },
			enqueueSave,
			applyStep: async () => ({ ok: true })
		});
		adapter.clearHistory();
		adapter.remember(rescheduleActivity());

		adapter.stepFromStack('undo');

		expect(calls).toHaveLength(1);
		expect(calls[0].keys).toEqual([
			`attendance:${SCHED_1}:${DATE}`,
			'schedule:77777777-7777-4777-8777-777777777777'
		]);
	});

	it('moves a failed undo Activity back without wiping a newer redo entry', async () => {
		const { tasks, enqueueSave } = collectingEnqueue();
		const adapter = createClientActivitiesAdapter({
			userId: USER_ID,
			initialState: initialState(),
			enqueueSave,
			applyStep: async () => {
				throw new Error('Neon timeout');
			}
		});
		adapter.clearHistory();
		const older: UndoableActivity = attendanceActivity(null);
		const newer: UndoableActivity = { ...older, id: 'a0000000-0000-4000-8000-000000000098' };
		adapter.remember(older);
		adapter.remember(newer);

		// Two undos in flight: the first fails while the second is still pending,
		// so the second Activity's redo entry must survive the first failure.
		adapter.stepFromStack('undo');
		adapter.stepFromStack('undo');
		expect(adapter.history()).toEqual({
			undoStack: [],
			redoStack: [newer, older]
		});

		await expect(tasks[0]()).rejects.toThrow('Neon timeout');

		expect(adapter.history()).toEqual({
			undoStack: [newer],
			redoStack: [older]
		});
	});

	it('skips the separate Activity POST when persist records it', async () => {
		const { tasks, enqueueSave } = collectingEnqueue();
		const recordActivity = vi.fn(async () => ({ ok: true }));
		const persist = vi.fn(async () => ({ courses: [] }));
		const adapter = createClientActivitiesAdapter({
			userId: USER_ID,
			initialState: initialState(),
			enqueueSave,
			recordActivity
		});
		adapter.clearHistory();
		const activity = attendanceActivity(appliedRecord);

		adapter.applyForward(activity, persist, { recordedByPersist: true });
		expect(adapter.load().records).toEqual([appliedRecord]);
		await tasks[0]();

		expect(persist).toHaveBeenCalledTimes(1);
		expect(recordActivity).not.toHaveBeenCalled();
		expect(adapter.history().undoStack.map((entry) => entry.id)).toEqual([activity.id]);
	});

	it('reverts a failed persist even when it owns the Activity log', async () => {
		const { tasks, enqueueSave } = collectingEnqueue();
		const recordActivity = vi.fn(async () => ({ ok: true }));
		const adapter = createClientActivitiesAdapter({
			userId: USER_ID,
			initialState: initialState(),
			enqueueSave,
			recordActivity
		});
		adapter.clearHistory();
		const before = adapter.load();

		adapter.applyForward(
			attendanceActivity(appliedRecord),
			async () => {
				throw new Error('Insert failed');
			},
			{ recordedByPersist: true }
		);
		await expect(tasks[0]()).rejects.toThrow('Insert failed');

		expect(adapter.load()).toEqual(before);
		expect(adapter.history()).toEqual({ undoStack: [], redoStack: [] });
		expect(recordActivity).not.toHaveBeenCalled();
	});

	it('moves a failed redo Activity back to its own stack', async () => {
		const { tasks, enqueueSave } = collectingEnqueue();
		const adapter = createClientActivitiesAdapter({
			userId: USER_ID,
			initialState: initialState(),
			enqueueSave,
			applyStep: async () => {
				throw new Error('Neon timeout');
			}
		});
		adapter.clearHistory();
		const activity = attendanceActivity(appliedRecord);
		adapter.remember(activity);
		adapter.takeUndo();

		adapter.stepFromStack('redo');
		expect(adapter.history()).toEqual({ undoStack: [activity], redoStack: [] });

		await expect(tasks[0]()).rejects.toThrow('Neon timeout');

		expect(adapter.history()).toEqual({ undoStack: [], redoStack: [activity] });
	});

	it('hydrates streamed dashboard state and seeds the active semester cache without fetching', async () => {
		const fetchSemesterData = vi.fn(async () => ({ courses: [], records: [] }));
		const adapter = createClientActivitiesAdapter({
			userId: USER_ID,
			initialState: { semesters: [], activeSemesterId: null, courses: [], records: [] },
			fetchSemesterData
		});
		const streamed = initialState();

		adapter.hydrate(streamed);
		await adapter.ensureSemesterVisible(SEM_1);

		expect(adapter.load()).toEqual(streamed);
		expect(fetchSemesterData).not.toHaveBeenCalled();
	});

	it('undoes a tip Activity onto redoStack and safely reverts non-conflicting non-tip Activities', async () => {
		const { tasks, enqueueSave } = collectingEnqueue();
		const applyStep = vi.fn(async () => ({ ok: true }));
		const adapter = createClientActivitiesAdapter({
			userId: USER_ID,
			initialState: initialState(),
			enqueueSave,
			applyStep
		});
		adapter.clearHistory();

		const tipOnly = attendanceActivity(appliedRecord);
		adapter.applyForward(tipOnly, async () => ({ ok: true }), { recordedByPersist: true });
		await tasks[0]();

		const undoneTip = adapter.undoActivity(tipOnly.id);
		expect(undoneTip?.id).toBe(tipOnly.id);
		expect(adapter.load().records).toEqual([]);
		expect(adapter.history()).toEqual({ undoStack: [], redoStack: [tipOnly] });
		await tasks[1]();
		expect(applyStep).toHaveBeenCalledWith(tipOnly, 'undo');

		// Re-apply an earlier timetable action followed by an unrelated non-overlapping action
		adapter.clearHistory();
		const earlier = attendanceActivity(appliedRecord);
		const unrelatedOther: UndoableActivity = {
			id: 'a0000000-0000-4000-8000-000000000099',
			type: 'ATTENDANCE',
			semesterId: SEM_1,
			courseId: COURSE_2,
			scheduleId: '77777777-7777-4777-8777-777777777777',
			date: '2026-11-27',
			before: null,
			after: {
				courseId: COURSE_2,
				scheduleId: '77777777-7777-4777-8777-777777777777',
				date: '2026-11-27',
				status: 'ABSENT',
				updatedAt: '2026-11-27T09:00:00.000Z'
			}
		};
		adapter.applyForward(earlier, async () => ({ ok: true }), { recordedByPersist: true });
		adapter.applyForward(unrelatedOther, async () => ({ ok: true }), {
			recordedByPersist: true
		});

		const undoneEarlier = adapter.undoActivity(earlier.id);
		expect(undoneEarlier?.id).toBe(earlier.id);
		expect(adapter.load().records).toEqual([unrelatedOther.after]);
		expect(adapter.history()).toEqual({ undoStack: [unrelatedOther], redoStack: [] });

		// Simulate server step failure on non-tip undo: restores Activity at original index 0
		applyStep.mockRejectedValueOnce(new Error('DB offline'));
		await expect(tasks[4]()).rejects.toThrow('DB offline');
		expect(adapter.load().records).toEqual([unrelatedOther.after, appliedRecord]);
		expect(adapter.history()).toEqual({ undoStack: [earlier, unrelatedOther], redoStack: [] });
	});

	it('refuses undoActivity when a later Activity touches the same resource', () => {
		const { enqueueSave } = collectingEnqueue();
		const adapter = createClientActivitiesAdapter({
			userId: USER_ID,
			initialState: initialState(),
			enqueueSave
		});
		adapter.clearHistory();

		const first = attendanceActivity(appliedRecord);
		const overwrite: UndoableActivity = {
			id: 'a0000000-0000-4000-8000-000000000088',
			type: 'ATTENDANCE',
			semesterId: SEM_1,
			courseId: COURSE_1,
			scheduleId: SCHED_1,
			date: DATE,
			before: appliedRecord,
			after: { ...appliedRecord, status: 'ABSENT' }
		};
		adapter.applyForward(first, async () => ({ ok: true }), { recordedByPersist: true });
		adapter.applyForward(overwrite, async () => ({ ok: true }), { recordedByPersist: true });

		expect(adapter.undoActivity(first.id)).toBeNull();
		expect(adapter.history().undoStack).toEqual([first, overwrite]);
	});

	it('invalidates cached data only for inactive Semesters so later switches refetch', async () => {
		const fetchSemesterData = vi.fn(async () => ({
			courses: [course(COURSE_2, SEM_2)],
			records: []
		}));
		const adapter = createClientActivitiesAdapter({
			userId: USER_ID,
			initialState: initialState(),
			fetchSemesterData
		});
		adapter.clearHistory();

		await adapter.ensureSemesterVisible(SEM_2);
		expect(fetchSemesterData).toHaveBeenCalledTimes(1);

		await adapter.ensureSemesterVisible(SEM_1);
		adapter.invalidateSemester(SEM_1); // active semester: no-op
		adapter.invalidateSemester(SEM_2); // inactive semester: dropped from cache

		await adapter.ensureSemesterVisible(SEM_2);
		expect(fetchSemesterData).toHaveBeenCalledTimes(2);
	});

	it('preserves shared-semester metadata patched during an in-flight fetch without caching empty data', async () => {
		let resolveFetch!: (data: SemesterData) => void;
		const fetchSemesterData = vi.fn(
			() => new Promise<SemesterData>((resolve) => (resolveFetch = resolve))
		);
		const onCommit = vi.fn();
		const adapter = createClientActivitiesAdapter({
			userId: USER_ID,
			initialState: initialState(),
			fetchSemesterData,
			onCommit
		});
		adapter.clearHistory();

		const pending = adapter.ensureSemesterVisible(SEM_2);
		const commitsAfterSwitch = onCommit.mock.calls.length;

		const patch = {
			isShared: true,
			isOwner: false,
			isAdmin: false,
			shareCode: 'ABC123',
			memberCount: 4
		};
		adapter.patchSemesterMeta(SEM_2, patch);
		expect(onCommit).toHaveBeenCalledTimes(commitsAfterSwitch + 1);

		// Identical metadata is a no-op.
		adapter.patchSemesterMeta(SEM_2, patch);
		expect(onCommit).toHaveBeenCalledTimes(commitsAfterSwitch + 1);

		resolveFetch({ courses: [course(COURSE_2, SEM_2)], records: [appliedRecord] });
		await pending;

		expect(adapter.load().activeSemesterId).toBe(SEM_2);
		expect(adapter.load().courses).toEqual([course(COURSE_2, SEM_2)]);
		expect(adapter.load().records).toEqual([appliedRecord]);
		expect(adapter.load().semesters.find((s) => s.id === SEM_2)).toMatchObject(patch);

		// Switching away and back reuses the cached fetched data without refetching.
		await adapter.ensureSemesterVisible(SEM_1);
		await adapter.ensureSemesterVisible(SEM_2);
		expect(fetchSemesterData).toHaveBeenCalledTimes(1);
		expect(adapter.load().courses).toEqual([course(COURSE_2, SEM_2)]);
		expect(adapter.load().records).toEqual([appliedRecord]);
		expect(adapter.load().semesters.find((s) => s.id === SEM_2)).toMatchObject(patch);
	});

	it('preserves location state patched during an in-flight fetch without caching empty data', async () => {
		let resolveFetch!: (data: SemesterData) => void;
		const fetchSemesterData = vi.fn(
			() => new Promise<SemesterData>((resolve) => (resolveFetch = resolve))
		);
		const adapter = createClientActivitiesAdapter({
			userId: USER_ID,
			initialState: initialState(),
			fetchSemesterData
		});
		adapter.clearHistory();

		const pending = adapter.ensureSemesterVisible(SEM_2);
		const zone = {
			id: '88888888-8888-4888-8888-888888888888',
			name: 'LHC',
			latitude: 10.76,
			longitude: 78.81,
			radiusMeters: 60,
			polygon: null,
			isPreset: false,
			presetKey: null,
			editable: true,
			deletable: true
		};
		const courseZoneMap = { [COURSE_2]: [zone.id] };

		adapter.patchLocations([zone], courseZoneMap);

		resolveFetch({ courses: [course(COURSE_2, SEM_2)], records: [appliedRecord] });
		await pending;

		expect(adapter.load().activeSemesterId).toBe(SEM_2);
		expect(adapter.load().courses).toEqual([course(COURSE_2, SEM_2)]);
		expect(adapter.load().records).toEqual([appliedRecord]);
		expect(adapter.load().locationZones).toEqual([zone]);
		expect(adapter.load().courseZoneMap).toEqual(courseZoneMap);

		// Switching away and back reuses the cached fetched data without refetching.
		await adapter.ensureSemesterVisible(SEM_1);
		await adapter.ensureSemesterVisible(SEM_2);
		expect(fetchSemesterData).toHaveBeenCalledTimes(1);
		expect(adapter.load().courses).toEqual([course(COURSE_2, SEM_2)]);
		expect(adapter.load().records).toEqual([appliedRecord]);
	});
});
