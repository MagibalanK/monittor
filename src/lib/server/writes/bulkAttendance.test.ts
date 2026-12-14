import { describe, expect, it } from 'vitest';
import { AttendanceWrites } from './attendance';
import { createFakeExecutor } from './testUtils';

const USER = '11111111-1111-4111-8111-111111111111';
const SEM = '22222222-2222-4222-8222-222222222222';
const COURSE_1 = '44444444-4444-4444-8444-444444444444';
const COURSE_2 = '55555555-5555-4555-8555-555555555555';
const SCHED_1 = '66666666-6666-4666-8666-666666666666';
const SCHED_2 = '77777777-7777-4777-8777-777777777777';
const DATE = '2026-11-26';

function semesterRow(userId = USER) {
	return {
		id: SEM,
		userId,
		startDate: '2026-08-01',
		endDate: '2026-12-31',
		deletedAt: null
	};
}

function joinedSchedules(userId = USER, semesterId = SEM) {
	return [
		{
			schedule: { id: SCHED_1, courseId: COURSE_1, deletedAt: null },
			course: { id: COURSE_1, semesterId, deletedAt: null },
			semester: { id: semesterId, userId, deletedAt: null }
		},
		{
			schedule: { id: SCHED_2, courseId: COURSE_2, deletedAt: null },
			course: { id: COURSE_2, semesterId, deletedAt: null },
			semester: { id: semesterId, userId, deletedAt: null }
		}
	];
}

describe('Bulk day attendance writes', () => {
	it('rejects empty scheduleIds, bad dates, or invalid statuses before touching the DB', async () => {
		const db = createFakeExecutor({ rows: { semesters: [semesterRow()] } });

		await expect(
			AttendanceWrites.bulkSetForDay(
				{ semesterId: SEM, date: DATE, scheduleIds: [], status: 'ATTENDED' },
				{ userId: USER, executor: db.executor }
			)
		).rejects.toMatchObject({ code: 'invalid' });

		await expect(
			AttendanceWrites.bulkSetForDay(
				{ semesterId: SEM, date: '2026-02-30', scheduleIds: [SCHED_1], status: 'ATTENDED' },
				{ userId: USER, executor: db.executor }
			)
		).rejects.toMatchObject({ code: 'invalid' });

		await expect(
			AttendanceWrites.bulkSetForDay(
				{
					semesterId: SEM,
					date: DATE,
					scheduleIds: [SCHED_1],
					status: 'PRESENT' as unknown as 'ATTENDED'
				},
				{ userId: USER, executor: db.executor }
			)
		).rejects.toMatchObject({ code: 'invalid' });

		expect(db.executions).toHaveLength(0);
	});

	it('upserts multiple attendance records for a day in one CTE', async () => {
		const db = createFakeExecutor({
			rows: { semesters: [semesterRow()] },
			joinedRows: { classSchedules: joinedSchedules() }
		});

		const { entries } = await AttendanceWrites.bulkSetForDay(
			{
				semesterId: SEM,
				date: DATE,
				scheduleIds: [SCHED_1, SCHED_2, SCHED_1],
				status: 'CANCELLED'
			},
			{ userId: USER, executor: db.executor }
		);

		expect(entries).toHaveLength(2);
		expect(entries.map((e) => e.scheduleId)).toEqual([SCHED_1, SCHED_2]);
		expect(entries.every((e) => e.status === 'CANCELLED' && e.date === DATE)).toBe(true);
		expect(db.transactions).toBe(0);
		expect(db.executions).toHaveLength(1);
		expect(db.executions[0].sql).toContain('INSERT INTO attendance_records');
		expect(db.executions[0].sql).toContain('ON CONFLICT (user_id, schedule_id, date) DO UPDATE');
	});

	it('rejects foreign schedule targets and missing schedules atomically', async () => {
		const foreignDb = createFakeExecutor({
			rows: { semesters: [semesterRow()] },
			joinedRows: { classSchedules: joinedSchedules('other-user') }
		});

		await expect(
			AttendanceWrites.bulkSetForDay(
				{ semesterId: SEM, date: DATE, scheduleIds: [SCHED_1, SCHED_2], status: 'ABSENT' },
				{ userId: USER, executor: foreignDb.executor }
			)
		).rejects.toMatchObject({ code: 'forbidden' });

		const missingDb = createFakeExecutor({
			rows: { semesters: [semesterRow()] },
			joinedRows: { classSchedules: [] }
		});

		await expect(
			AttendanceWrites.bulkClearForDay(
				{ semesterId: SEM, date: DATE, scheduleIds: [SCHED_1] },
				{ userId: USER, executor: missingDb.executor }
			)
		).rejects.toMatchObject({ code: 'not-found' });
	});

	it('soft-deletes multiple attendance records for a day in one CTE', async () => {
		const db = createFakeExecutor({
			rows: { semesters: [semesterRow()] },
			joinedRows: { classSchedules: joinedSchedules() }
		});

		await AttendanceWrites.bulkClearForDay(
			{ semesterId: SEM, date: DATE, scheduleIds: [SCHED_1, SCHED_2] },
			{ userId: USER, executor: db.executor }
		);

		expect(db.transactions).toBe(0);
		expect(db.executions).toHaveLength(1);
		expect(db.executions[0].sql).toContain('UPDATE attendance_records');
		expect(db.executions[0].sql).toContain('deleted_at =');
	});

	it('upserts multi-date holiday cancellations in one CTE and rejects invalid inputs', async () => {
		const db = createFakeExecutor({
			rows: { semesters: [semesterRow()] },
			joinedRows: { classSchedules: joinedSchedules() }
		});

		await expect(
			AttendanceWrites.bulkSetHolidays(
				{ semesterId: SEM, entries: [] },
				{ userId: USER, executor: db.executor }
			)
		).rejects.toMatchObject({ code: 'invalid' });

		await expect(
			AttendanceWrites.bulkSetHolidays(
				{ semesterId: SEM, entries: [{ scheduleId: SCHED_1, date: '2026-02-30' }] },
				{ userId: USER, executor: db.executor }
			)
		).rejects.toMatchObject({ code: 'invalid' });

		expect(db.executions).toHaveLength(0);

		const { entries } = await AttendanceWrites.bulkSetHolidays(
			{
				semesterId: SEM,
				entries: [
					{ scheduleId: SCHED_1, date: '2026-11-26' },
					{ scheduleId: SCHED_2, date: '2026-11-27' },
					{ scheduleId: SCHED_1, date: '2026-11-26' }
				]
			},
			{ userId: USER, executor: db.executor }
		);

		expect(entries).toHaveLength(2);
		expect(entries.map((e) => `${e.scheduleId}:${e.date}:${e.status}`)).toEqual([
			`${SCHED_1}:2026-11-26:CANCELLED`,
			`${SCHED_2}:2026-11-27:CANCELLED`
		]);
		expect(db.transactions).toBe(0);
		expect(db.executions).toHaveLength(1);
		expect(db.executions[0].sql).toContain('INSERT INTO attendance_records');
		expect(db.executions[0].sql).toContain('jsonb_to_recordset');
		expect(db.executions[0].sql).toContain('ON CONFLICT (user_id, schedule_id, date) DO UPDATE');
	});
});
