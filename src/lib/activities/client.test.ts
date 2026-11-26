import { get } from 'svelte/store';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AttendanceRecordDTO, RawCourseDTO } from '$lib/types';
import type { UndoableActivity } from '$lib/types/history';
import { resetSaveError, saveStatus } from '$lib/stores/saveStatus';
import { createClientActivitiesAdapter, type SemesterData } from './client';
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

	it.each([
		['persist', { persistError: new Error('Insert failed'), recordError: null }],
		['recordActivity', { persistError: null, recordError: new Error('History failed') }]
	])(
		'inverts a failed forward apply and restores the stack when %s fails',
		async (_step, { persistError, recordError }) => {
			const adapter = createClientActivitiesAdapter({
				userId: USER_ID,
				initialState: initialState(),
				recordActivity: recordError ? async () => { throw recordError; } : async () => ({ ok: true })
			});
			adapter.clearHistory();
			const before = adapter.load();

			adapter.applyForward(attendanceActivity(appliedRecord), async () => {
				if (persistError) throw persistError;
				return { ok: true };
			});
			await new Promise((resolve) => setTimeout(resolve, 20));

			expect(adapter.load()).toEqual(before);
			expect(adapter.history()).toEqual({ undoStack: [], redoStack: [] });
			expect(get(saveStatus).status).toBe('error');
			expect(get(saveStatus).errorMessage).toBe(
				(persistError ?? recordError)?.message
			);
		}
	);
});
