import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { UndoableActivity } from '$lib/types/history';
import { createClientActivitiesAdapter } from '$lib/activities/client';
import { activityReadKeys, attendanceSaveKey, courseSaveKey, scheduleSaveKey, semesterSaveKey } from '$lib/activities/key';
import { enqueueDbSave, resetSaveError, saveStatus } from './saveStatus';
import { get } from 'svelte/store';

function deferred() {
	let resolve!: () => void;
	const promise = new Promise<void>((res) => {
		resolve = res;
	});
	return { promise, resolve };
}

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

const USER_ID = '11111111-1111-4111-8111-111111111111';
const SEM_1 = '22222222-2222-4222-8222-222222222222';
const COURSE_1 = '44444444-4444-4444-8444-444444444444';
const SCHED_1 = '66666666-6666-4666-8666-666666666666';
const SCHED_2 = '77777777-7777-4777-8777-777777777777';

describe('saveStatus read/write parent-child locking', () => {
	beforeEach(() => {
		resetSaveError();
	});

	it('runs concurrent child saves sharing parent read keys in parallel', async () => {
		const a = deferred();
		const b = deferred();
		const started: string[] = [];

		enqueueDbSave(
			async () => {
				started.push('att1');
				await a.promise;
			},
			attendanceSaveKey(SCHED_1, '2026-11-26'),
			false,
			[semesterSaveKey(SEM_1), courseSaveKey(COURSE_1), scheduleSaveKey(SCHED_1)]
		);

		enqueueDbSave(
			async () => {
				started.push('att2');
				await b.promise;
			},
			attendanceSaveKey(SCHED_1, '2026-11-27'),
			false,
			[semesterSaveKey(SEM_1), courseSaveKey(COURSE_1), scheduleSaveKey(SCHED_1)]
		);

		expect(started).toEqual(['att1', 'att2']);
		a.resolve();
		b.resolve();
		await flush();
		expect(get(saveStatus)).toEqual({ status: 'saved', pendingCount: 0, errorMessage: null });
	});

	it('serialises parent create -> child mark and child mark -> parent delete -> child mark in FIFO order without starving unrelated saves', async () => {
		const createGate = deferred();
		const mark1Gate = deferred();
		const deleteGate = deferred();
		const events: string[] = [];

		// 1. Parent create holds write on course & schedule
		enqueueDbSave(
			async () => {
				events.push('start:create');
				await createGate.promise;
				events.push('end:create');
			},
			[courseSaveKey(COURSE_1), scheduleSaveKey(SCHED_1)],
			false,
			[semesterSaveKey(SEM_1)]
		);

		// 2. Child mark needs read on course & schedule -> waits for create
		enqueueDbSave(
			async () => {
				events.push('start:mark1');
				await mark1Gate.promise;
				events.push('end:mark1');
			},
			attendanceSaveKey(SCHED_1, '2026-11-26'),
			false,
			[semesterSaveKey(SEM_1), courseSaveKey(COURSE_1), scheduleSaveKey(SCHED_1)]
		);

		// 3. Parent delete needs write on course & schedule -> waits behind mark1
		enqueueDbSave(
			async () => {
				events.push('start:delete');
				await deleteGate.promise;
				events.push('end:delete');
			},
			[courseSaveKey(COURSE_1), scheduleSaveKey(SCHED_1)],
			false,
			[semesterSaveKey(SEM_1)]
		);

		// 4. Child mark queued after delete -> waits behind delete
		enqueueDbSave(
			async () => {
				events.push('run:mark2');
			},
			attendanceSaveKey(SCHED_1, '2026-11-27'),
			false,
			[semesterSaveKey(SEM_1), courseSaveKey(COURSE_1), scheduleSaveKey(SCHED_1)]
		);

		// 5. Unrelated course save -> runs immediately without waiting for create/delete
		enqueueDbSave(
			async () => {
				events.push('run:unrelated');
			},
			attendanceSaveKey(SCHED_2, '2026-11-26'),
			false,
			[semesterSaveKey(SEM_1), courseSaveKey('55555555-5555-4555-8555-555555555555'), scheduleSaveKey(SCHED_2)]
		);

		expect(events).toEqual(['start:create', 'run:unrelated']);

		createGate.resolve();
		await flush();
		expect(events).toEqual(['start:create', 'run:unrelated', 'end:create', 'start:mark1']);

		mark1Gate.resolve();
		await flush();
		expect(events).toEqual([
			'start:create',
			'run:unrelated',
			'end:create',
			'start:mark1',
			'end:mark1',
			'start:delete'
		]);

		deleteGate.resolve();
		await flush();
		expect(events).toEqual([
			'start:create',
			'run:unrelated',
			'end:create',
			'start:mark1',
			'end:mark1',
			'start:delete',
			'end:delete',
			'run:mark2'
		]);
		expect(get(saveStatus).pendingCount).toBe(0);
	});
});

describe('activityReadKeys and client adapter integration', () => {
	it('returns deduplicated parent read keys for child activities and [] for semester activities', () => {
		const att: UndoableActivity = {
			id: 'a0000000-0000-4000-8000-000000000001',
			type: 'ATTENDANCE',
			semesterId: SEM_1,
			courseId: COURSE_1,
			scheduleId: SCHED_1,
			date: '2026-11-26',
			before: null,
			after: null
		};
		expect(activityReadKeys(att)).toEqual([
			semesterSaveKey(SEM_1),
			courseSaveKey(COURSE_1),
			scheduleSaveKey(SCHED_1)
		]);

		const courseCreate: UndoableActivity = {
			id: 'a0000000-0000-4000-8000-000000000002',
			type: 'COURSE_CREATE',
			semesterId: SEM_1,
			beforeCourse: null,
			afterCourse: {
				id: COURSE_1,
				semesterId: SEM_1,
				name: 'Math',
				color: '#86EFAC',
				iconSvg: 'book-open',
				threshold: 75,
				odIsPresent: false,
				schedules: []
			},
			droppedRecords: []
		};
		expect(activityReadKeys(courseCreate)).toEqual([semesterSaveKey(SEM_1)]);

		const compAdd: UndoableActivity = {
			id: 'a0000000-0000-4000-8000-000000000003',
			type: 'COMP_ADD',
			semesterId: SEM_1,
			schedule: {
				id: SCHED_2,
				courseId: COURSE_1,
				scheduleType: 'AD_HOC',
				day: null,
				specificDate: '2026-11-26',
				startTime: '10:00',
				endTime: '11:00'
			},
			records: []
		};
		expect(activityReadKeys(compAdd)).toEqual([semesterSaveKey(SEM_1), courseSaveKey(COURSE_1)]);

		const semActivate: UndoableActivity = {
			id: 'a0000000-0000-4000-8000-000000000004',
			type: 'SEMESTER_ACTIVATE',
			beforeSemester: { id: SEM_1, name: 'Fall', startDate: '2026-08-01', endDate: '2026-12-31' },
			afterSemester: { id: SEM_1, name: 'Fall', startDate: '2026-08-01', endDate: '2026-12-31' },
			prevActiveSemesterId: SEM_1,
			nextActiveSemesterId: SEM_1
		};
		expect(activityReadKeys(semActivate)).toEqual([]);
	});

	it('passes activityReadKeys alongside activitySaveKeys from client adapter', () => {
		const enqueueSave = vi.fn();
		const adapter = createClientActivitiesAdapter({
			userId: USER_ID,
			initialState: {
				semesters: [{ id: SEM_1, name: 'Fall', startDate: '2026-08-01', endDate: '2026-12-31' }],
				activeSemesterId: SEM_1,
				courses: [],
				records: []
			},
			enqueueSave
		});

		const courseCreate: UndoableActivity = {
			id: 'a0000000-0000-4000-8000-000000000005',
			type: 'COURSE_CREATE',
			semesterId: SEM_1,
			beforeCourse: null,
			afterCourse: {
				id: COURSE_1,
				semesterId: SEM_1,
				name: 'Math',
				color: '#86EFAC',
				iconSvg: 'book-open',
				threshold: 75,
				odIsPresent: false,
				schedules: [
					{
						id: SCHED_1,
						courseId: COURSE_1,
						scheduleType: 'REPEATING',
						day: 'MON',
						specificDate: null,
						startTime: '09:00',
						endTime: '10:00'
					}
				]
			},
			droppedRecords: []
		};

		adapter.applyForward(courseCreate, async () => ({ ok: true }), { recordedByPersist: true });
		expect(enqueueSave).toHaveBeenCalledTimes(1);
		const [, writeKeys, exclusive, readKeys] = enqueueSave.mock.calls[0];
		expect(writeKeys).toEqual([courseSaveKey(COURSE_1), scheduleSaveKey(SCHED_1)]);
		expect(exclusive).toBeUndefined();
		expect(readKeys).toEqual([semesterSaveKey(SEM_1)]);
	});
});
