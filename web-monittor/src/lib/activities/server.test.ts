import { sql } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { describe, expect, it, vi } from 'vitest';
import {
	attendanceRecords,
	classSchedules,
	courses,
	semesters,
	users
} from '$lib/server/db/schema';
import type { AttendanceRecordDTO, RawCourseDTO } from '$lib/types';
import type { UndoableActivity } from '$lib/types/history';
import { AttendanceWrites } from '$lib/server/writes/attendance';
import { ScheduleWrites } from '$lib/server/writes/schedule';
import { Activities } from './index';
import type { ActivitiesState } from './index';
import { createServerActivitiesAdapter, type ActivitiesPlan } from './server';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const SEM_1 = '22222222-2222-4222-8222-222222222222';
const SEM_2 = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const SEM_3 = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const STALE_SEM = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const COURSE_1 = '44444444-4444-4444-8444-444444444444';
const SCHED_1 = '66666666-6666-4666-8666-666666666666';
const SCHED_2 = '77777777-7777-4777-8777-777777777777';
const SCHED_3 = '88888888-8888-4888-8888-888888888888';
const COURSE_2 = '55555555-5555-4555-8555-555555555555';
const SCHED_4 = '99999999-9999-4999-8999-999999999999';
const FOREIGN_COURSE = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const FOREIGN_SCHED = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const FOREIGN_SEM = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const DATE = '2026-11-26';
const DATE_2 = '2026-11-27';
const DATE_3 = '2026-11-28';

function record(scheduleId: string, date: string): AttendanceRecordDTO {
	return {
		courseId: COURSE_1,
		scheduleId,
		date,
		status: 'ATTENDED',
		updatedAt: '2026-11-26T09:00:00.000Z'
	};
}

function schedule(id: string): { id: string; courseId: string; scheduleType: 'AD_HOC' | 'REPEATING'; day: 'MON' | null; specificDate: string | null; startTime: string | null; endTime: string | null } {
	return {
		id,
		courseId: COURSE_1,
		scheduleType: id === SCHED_3 ? 'AD_HOC' : 'REPEATING',
		day: id === SCHED_3 ? null : 'MON',
		specificDate: id === SCHED_3 ? DATE : null,
		startTime: '09:00',
		endTime: '10:00'
	};
}

function baseline(): ActivitiesState {
	const course: RawCourseDTO = {
		id: COURSE_1,
		semesterId: SEM_1,
		name: 'Mathematics',
		color: '#86EFAC',
		iconSvg: 'book-open',
		threshold: 75,
		odIsPresent: false,
		schedules: [schedule(SCHED_1), schedule(SCHED_2), schedule(SCHED_3)]
	};
	return {
		semesters: [{ id: SEM_1, name: 'Autumn', startDate: '2026-08-01', endDate: '2026-12-31' }],
		activeSemesterId: SEM_1,
		courses: [course],
		records: [record(SCHED_3, DATE), record(SCHED_3, DATE_2)]
	};
}

describe('server Activities adapter', () => {
	it('translates a canonical state into a user-scoped persistence plan', async () => {
		const before = baseline();
		const activity: UndoableActivity = {
			id: 'a0000000-0000-4000-8000-000000000004',
			type: 'COMP_DELETE',
			semesterId: SEM_1,
			schedule: schedule(SCHED_3),
			records: [record(SCHED_3, DATE)]
		};
		const next = Activities.apply(before, activity, 'redo', USER_ID);
		const written: { value: { userId: string; plan: ActivitiesPlan } | null } = { value: null };

		const adapter = createServerActivitiesAdapter({
			userId: USER_ID,
			read: async () => before,
			write: async (userId, plan) => {
				written.value = { userId, plan };
			}
		});

		expect(await adapter.load()).toEqual(before);
		await adapter.commit(next);

		expect(written.value).not.toBeNull();
		const { userId, plan } = written.value!;
		expect(userId).toBe(USER_ID);
		expect(plan.schedules.softDeletes).toEqual([SCHED_3]);
		expect(plan.records.softDeletes).toEqual([{ scheduleId: SCHED_3, date: DATE }]);
		expect(plan.records.upserts).toEqual([]);
		expect(plan.activeSemesterId).toBeUndefined();
	});

	it('loads the resolved active Semester without persisting on read', async () => {
		const executor = fakeExecutor({
			users: [{ id: USER_ID, activeSemesterId: STALE_SEM }],
			semesters: [
				{
					id: SEM_1,
					name: 'Autumn',
					startDate: '2026-01-01',
					endDate: '2026-12-31',
					createdAt: new Date('2026-01-01')
				},
				{
					id: SEM_2,
					name: 'Spring',
					startDate: '2026-08-01',
					endDate: '2026-12-31',
					createdAt: new Date('2026-02-01')
				},
				{
					id: SEM_3,
					name: 'Later',
					startDate: '2026-08-01',
					endDate: '2026-12-31',
					createdAt: new Date('2026-03-01')
				}
			]
		});
		const adapter = createServerActivitiesAdapter({
			userId: USER_ID,
			executor: executor as unknown as Parameters<typeof createServerActivitiesAdapter>[0]['executor']
		});

		const state = await adapter.load();

		expect(state.activeSemesterId).toBe(SEM_3);
		expect(executor.updates).toHaveLength(0);
	});
});

interface CapturedInsert {
	table: string;
	values: Record<string, unknown>;
	conflict?: { where?: unknown };
}

interface CapturedUpdate {
	table: string;
	values: Record<string, unknown>;
	where?: unknown;
}

/**
 * A stand-in for the database boundary: it returns configured existing rows for
 * ownership pre-checks and records every insert/update (including conflict clauses).
 */
function fakeExecutor(existingRows: Record<string, Record<string, unknown>[]>) {
	const inserts: CapturedInsert[] = [];
	const updates: CapturedUpdate[] = [];
	const tableOf = (table: unknown): string =>
		table === semesters
			? 'semesters'
			: table === courses
				? 'courses'
				: table === classSchedules
					? 'classSchedules'
					: table === attendanceRecords
						? 'attendanceRecords'
						: table === users
							? 'users'
							: 'other';

	const executor = {
		inserts,
		updates,
		select() {
			let current = 'other';
			const builder: any = {
				from(table: unknown) {
					current = tableOf(table);
					return builder;
				},
				innerJoin() {
					return builder;
				},
				where() {
					return builder;
				},
				orderBy() {
					return builder;
				},
				limit() {
					return builder;
				},
				then(resolve: (rows: unknown[]) => unknown, reject: (error: unknown) => unknown) {
					return Promise.resolve(existingRows[current] ?? []).then(resolve, reject);
				}
			};
			return builder;
		},
		insert(table: unknown) {
			const entry: CapturedInsert = { table: tableOf(table), values: {} };
			let conflict: { where?: unknown } | undefined;
			const builder: any = {
				values(values: Record<string, unknown>) {
					entry.values = values;
					return builder;
				},
				onConflictDoUpdate(config: { where?: unknown }) {
					conflict = config;
					entry.conflict = config;
					return builder;
				},
				then(resolve: (value: unknown) => unknown, reject: (error: unknown) => unknown) {
					return Promise.resolve(conflict).then(resolve, reject);
				}
			};
			inserts.push(entry);
			return builder;
		},
		update(table: unknown) {
			const entry: CapturedUpdate = { table: tableOf(table), values: {} };
			const builder: any = {
				set(values: Record<string, unknown>) {
					entry.values = values;
					return builder;
				},
				where(condition: unknown) {
					entry.where = condition;
					return builder;
				},
				then(resolve: (value: unknown) => unknown, reject: (error: unknown) => unknown) {
					return Promise.resolve(entry).then(resolve, reject);
				}
			};
			updates.push(entry);
			return builder;
		}
	};
	return executor;
}

type FakeExecutor = ReturnType<typeof fakeExecutor>;

function adapterWith(executor: FakeExecutor, before: ActivitiesState) {
	return createServerActivitiesAdapter({
		userId: USER_ID,
		executor: executor as unknown as Parameters<typeof createServerActivitiesAdapter>[0]['executor'],
		read: async () => before
	});
}

function conflictParams(entry: CapturedInsert): unknown[] {
	if (!entry.conflict?.where) return [];
	return new PgDialect().sqlToQuery(sql`${entry.conflict.where}`).params;
}

describe('server Activities adapter — delegation to write modules', () => {
	it('persists a plan through the Attendance and Schedule modules', async () => {
		const before = baseline();
		const activity: UndoableActivity = {
			id: 'a0000000-0000-4000-8000-000000000004',
			type: 'COMP_DELETE',
			semesterId: SEM_1,
			schedule: schedule(SCHED_3),
			records: [record(SCHED_3, DATE)]
		};
		const next = Activities.apply(before, activity, 'redo', USER_ID);
		const executor = fakeExecutor({});
		const attendanceSoftDelete = vi.spyOn(AttendanceWrites, 'softDelete');
		const scheduleSoftDelete = vi.spyOn(ScheduleWrites, 'softDelete');

		try {
			await adapterWith(executor, before).commit(next);
			expect(scheduleSoftDelete).toHaveBeenCalled();
			expect(attendanceSoftDelete).toHaveBeenCalled();
		} finally {
			vi.restoreAllMocks();
		}
	});
});

describe('server Activities adapter — user-scoped writes', () => {
	it('rejects a Course placed in a Semester that belongs to another user', async () => {
		const before = baseline();
		const foreignSemester = {
			id: FOREIGN_SEM,
			name: 'Someone else',
			startDate: '2026-08-01',
			endDate: '2026-12-31'
		};
		const next: ActivitiesState = {
			...before,
			semesters: [...before.semesters, foreignSemester],
			courses: [...before.courses, { ...before.courses[0], id: COURSE_2, semesterId: FOREIGN_SEM }]
		};
		const executor = fakeExecutor({ semesters: [{ id: FOREIGN_SEM }] });

		await expect(adapterWith(executor, before).commit(next)).rejects.toThrow(/foreign Semester/);
		expect(executor.inserts).toHaveLength(0);
		expect(executor.updates).toHaveLength(0);
	});

	it('rejects a Course id that belongs to another user before writing anything', async () => {
		const before = baseline();
		const foreign: RawCourseDTO = {
			...before.courses[0],
			id: FOREIGN_COURSE,
			name: 'Overwritten by another user'
		};
		const executor = fakeExecutor({ courses: [{ id: FOREIGN_COURSE }] });

		await expect(
			adapterWith(executor, before).commit({ ...before, courses: [...before.courses, foreign] })
		).rejects.toThrow(/foreign Course/);
		expect(executor.inserts).toHaveLength(0);
		expect(executor.updates).toHaveLength(0);
	});

	it('rejects a Schedule id that belongs to another user before writing anything', async () => {
		const before = baseline();
		const foreign = { ...schedule(SCHED_4), id: FOREIGN_SCHED };
		const next: ActivitiesState = {
			...before,
			courses: [{ ...before.courses[0], schedules: [...before.courses[0].schedules, foreign] }]
		};
		const executor = fakeExecutor({ classSchedules: [{ id: FOREIGN_SCHED }] });

		await expect(adapterWith(executor, before).commit(next)).rejects.toThrow(/foreign Schedule/);
		expect(executor.inserts).toHaveLength(0);
		expect(executor.updates).toHaveLength(0);
	});

	it('rejects an Attendance target that belongs to another user before writing anything', async () => {
		const before = baseline();
		const next: ActivitiesState = {
			...before,
			records: [...before.records, record(SCHED_1, DATE_3)]
		};
		const executor = fakeExecutor({
			attendanceRecords: [{ scheduleId: SCHED_1, date: DATE_3 }]
		});

		await expect(adapterWith(executor, before).commit(next)).rejects.toThrow(/foreign Attendance/);
		expect(executor.inserts).toHaveLength(0);
		expect(executor.updates).toHaveLength(0);
	});

	it('limits conflict updates for Courses, Schedules and Attendance to user-owned parents', async () => {
		const before = baseline();
		const newCourse: RawCourseDTO = {
			...before.courses[0],
			id: COURSE_2,
			schedules: [{ ...schedule(SCHED_4), courseId: COURSE_2 }]
		};
		const next: ActivitiesState = {
			...before,
			courses: [...before.courses, newCourse],
			records: [...before.records, record(SCHED_1, DATE_3)]
		};
		const executor = fakeExecutor({});

		await adapterWith(executor, before).commit(next);

		const courseInsert = executor.inserts.find((entry) => entry.table === 'courses');
		const scheduleInsert = executor.inserts.find((entry) => entry.table === 'classSchedules');
		const recordInsert = executor.inserts.find((entry) => entry.table === 'attendanceRecords');
		expect(courseInsert?.conflict?.where).toBeDefined();
		expect(conflictParams(courseInsert!)).toContain(SEM_1);
		expect(scheduleInsert?.conflict?.where).toBeDefined();
		expect(conflictParams(scheduleInsert!)).toEqual(expect.arrayContaining([COURSE_1, COURSE_2]));
		expect(recordInsert?.conflict?.where).toBeDefined();
		expect(conflictParams(recordInsert!)).toEqual(expect.arrayContaining([COURSE_1, COURSE_2]));
	});
});
