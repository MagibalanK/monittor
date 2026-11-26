import { describe, expect, it } from 'vitest';
import { AttendanceWrites } from './attendance';
import { createFakeExecutor } from './testUtils';

const USER = '11111111-1111-4111-8111-111111111111';
const SEM = '22222222-2222-4222-8222-222222222222';
const COURSE = '44444444-4444-4444-8444-444444444444';
const SCHED = '66666666-6666-4666-8666-666666666666';
const COMP = '88888888-8888-4888-8888-888888888888';
const DATE = '2026-11-26';
const TARGET = '2026-11-28';

function joinedSchedule(userId = USER) {
	return {
		schedule: {
			id: SCHED,
			courseId: COURSE,
			scheduleType: 'REPEATING',
			startTime: '09:00',
			endTime: '10:00',
			deletedAt: null
		},
		course: { id: COURSE, semesterId: SEM, deletedAt: null },
		semester: {
			id: SEM,
			userId,
			startDate: '2026-08-01',
			endDate: '2026-12-31',
			deletedAt: null
		}
	};
}

function ctx(executor: ReturnType<typeof createFakeExecutor>['executor']) {
	return { userId: USER, executor };
}

describe('Attendance writes', () => {
	it('rejects a calendar-invalid date and an unknown status without writing', async () => {
		const db = createFakeExecutor({ joinedRows: { classSchedules: [joinedSchedule()] } });
		await expect(
			AttendanceWrites.set(
				{ scheduleId: SCHED, date: '2026-02-30', status: 'ATTENDED' },
				ctx(db.executor)
			)
		).rejects.toMatchObject({ code: 'invalid' });
		await expect(
			AttendanceWrites.set(
				{ scheduleId: SCHED, date: DATE, status: 'LATE' as 'ATTENDED' },
				ctx(db.executor)
			)
		).rejects.toMatchObject({ code: 'invalid' });
		expect(db.inserts).toHaveLength(0);
	});

	it('rejects a Schedule that belongs to another user', async () => {
		const db = createFakeExecutor({
			joinedRows: { classSchedules: [joinedSchedule('someone-else')] }
		});
		await expect(
			AttendanceWrites.set(
				{ scheduleId: SCHED, date: DATE, status: 'ATTENDED' },
				ctx(db.executor)
			)
		).rejects.toMatchObject({ code: 'forbidden' });
		expect(db.inserts).toHaveLength(0);
		expect(db.updates).toHaveLength(0);
	});

	it('sets a status and resurrects a soft-deleted Attendance record', async () => {
		const db = createFakeExecutor({ joinedRows: { classSchedules: [joinedSchedule()] } });
		const { record } = await AttendanceWrites.set(
			{ scheduleId: SCHED, date: DATE, status: 'ATTENDED' },
			ctx(db.executor)
		);

		expect(record.date).toBe(DATE);
		expect(db.inserts[0].values).toMatchObject({
			courseId: COURSE,
			scheduleId: SCHED,
			status: 'ATTENDED',
			deletedAt: null
		});
		expect(db.inserts[0].values.updatedAt).toBeInstanceOf(Date);
		expect(db.params(db.inserts[0].conflict?.where)).toContain(COURSE);
	});

	it('clears Attendance with both soft-delete timestamps', async () => {
		const db = createFakeExecutor({ joinedRows: { classSchedules: [joinedSchedule()] } });
		await AttendanceWrites.clear({ scheduleId: SCHED, date: DATE }, ctx(db.executor));

		expect(db.updates[0].values.deletedAt).toBeInstanceOf(Date);
		expect(db.updates[0].values.updatedAt).toBeInstanceOf(Date);
		expect(db.params(db.updates[0].where)).toEqual(expect.arrayContaining([COURSE, SCHED, DATE]));
	});

	it('rejects a reschedule onto the same date or outside the Semester', async () => {
		const db = createFakeExecutor({ joinedRows: { classSchedules: [joinedSchedule()] } });
		await expect(
			AttendanceWrites.reschedule(
				{ scheduleId: SCHED, sourceDate: DATE, targetDate: DATE },
				ctx(db.executor)
			)
		).rejects.toMatchObject({ code: 'invalid' });
		await expect(
			AttendanceWrites.reschedule(
				{ scheduleId: SCHED, sourceDate: DATE, targetDate: '2027-02-01' },
				ctx(db.executor)
			)
		).rejects.toMatchObject({ code: 'invalid' });
		expect(db.transactions).toBe(0);
		expect(db.inserts).toHaveLength(0);
	});

	it('cancels the source and creates the AD_HOC slot in one transaction', async () => {
		const db = createFakeExecutor({ joinedRows: { classSchedules: [joinedSchedule()] } });
		const result = await AttendanceWrites.reschedule(
			{ compScheduleId: COMP, scheduleId: SCHED, sourceDate: DATE, targetDate: TARGET },
			ctx(db.executor)
		);

		expect(db.transactions).toBe(1);
		expect(db.inserts[0].table).toBe('attendanceRecords');
		expect(db.inserts[0].values).toMatchObject({
			courseId: COURSE,
			scheduleId: SCHED,
			date: DATE,
			status: 'CANCELLED'
		});
		expect(result.cancelledRecord.status).toBe('CANCELLED');
		expect(db.inserts[1].table).toBe('classSchedules');
		expect(db.inserts[1].values).toMatchObject({
			id: COMP,
			courseId: COURSE,
			scheduleType: 'AD_HOC',
			specificDate: TARGET,
			startTime: '09:00',
			endTime: '10:00'
		});
		expect(result.compSchedule.id).toBe(COMP);
	});

	it('scopes conflict updates in the Activities plan primitive to owned Courses', async () => {
		const db = createFakeExecutor();
		await AttendanceWrites.upsert(
			db.executor,
			{
				courseId: COURSE,
				scheduleId: SCHED,
				date: DATE,
				status: 'OD'
			},
			{ userId: USER, ownedCourseIds: new Set([COURSE]) }
		);
		expect(db.params(db.inserts[0].conflict?.where)).toContain(COURSE);
	});
});
