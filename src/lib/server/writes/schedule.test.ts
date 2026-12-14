import { describe, expect, it } from 'vitest';
import { ScheduleWrites } from './schedule';
import { createFakeExecutor } from './testUtils';

const USER = '11111111-1111-4111-8111-111111111111';
const SEM = '22222222-2222-4222-8222-222222222222';
const COURSE = '44444444-4444-4444-8444-444444444444';
const SCHED = '66666666-6666-4666-8666-666666666666';

function joinedCourse(userId = USER) {
	return {
		course: { id: COURSE, semesterId: SEM, name: 'Math', deletedAt: null },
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

describe('Schedule writes', () => {
	it('rejects a calendar-invalid specificDate without writing', async () => {
		const db = createFakeExecutor({ joinedRows: { courses: [joinedCourse()] } });
		await expect(
			ScheduleWrites.createAdHoc(
				{ courseId: COURSE, specificDate: '2026-02-30' },
				ctx(db.executor)
			)
		).rejects.toMatchObject({ code: 'invalid' });
		expect(db.executions).toHaveLength(0);
	});

	it('rejects an AD_HOC specificDate outside its Semester', async () => {
		const db = createFakeExecutor({ joinedRows: { courses: [joinedCourse()] } });
		for (const specificDate of ['2026-07-31', '2027-01-01']) {
			await expect(
				ScheduleWrites.createAdHoc({ courseId: COURSE, specificDate }, ctx(db.executor))
			).rejects.toMatchObject({ code: 'invalid' });
		}
		expect(db.executions).toHaveLength(2);
		expect(db.executions[0].sql).toContain('>= start_date');
		expect(db.executions[0].sql).toContain('<= end_date');
	});

	it('creates an AD_HOC slot with client id and times preserved in one CTE', async () => {
		const db = createFakeExecutor({ joinedRows: { courses: [joinedCourse()] } });
		const { schedule } = await ScheduleWrites.createAdHoc(
			{
				id: SCHED,
				courseId: COURSE,
				specificDate: '2026-11-26',
				startTime: '',
				endTime: '10:00'
			},
			ctx(db.executor)
		);

		expect(db.executions).toHaveLength(1);
		expect(schedule).toMatchObject({
			id: SCHED,
			courseId: COURSE,
			scheduleType: 'AD_HOC',
			day: null,
			specificDate: '2026-11-26',
			startTime: '',
			endTime: '10:00'
		});
	});

	it('rejects a Schedule that belongs to another user before writing', async () => {
		const db = createFakeExecutor({
			joinedRows: {
				classSchedules: [
					{
						schedule: { id: SCHED, scheduleType: 'AD_HOC', deletedAt: null },
						course: { id: COURSE, deletedAt: null },
						semester: { id: SEM, userId: 'someone-else', deletedAt: null }
					}
				]
			}
		});
		await expect(ScheduleWrites.remove(SCHED, ctx(db.executor))).rejects.toMatchObject({
			code: 'forbidden'
		});
		expect(db.executions).toHaveLength(1);
		expect(db.executions[0].sql).toContain('WHERE (owner_id =');
	});

	it('soft-deletes an AD_HOC slot with a timestamp in one CTE', async () => {
		const db = createFakeExecutor({
			joinedRows: {
				classSchedules: [
					{
						schedule: { id: SCHED, courseId: COURSE, scheduleType: 'AD_HOC', deletedAt: null },
						course: { id: COURSE, deletedAt: null },
						semester: { id: SEM, userId: USER, deletedAt: null }
					}
				]
			}
		});
		await ScheduleWrites.remove(SCHED, ctx(db.executor));

		expect(db.executions).toHaveLength(1);
		expect(db.executions[0].sql).toContain('UPDATE class_schedules');
		expect(db.executions[0].sql).toContain('deleted_at =');
		expect(db.executions[0].params).toContain(SCHED);
	});

	it('refuses to delete a REPEATING slot directly', async () => {
		const db = createFakeExecutor({
			joinedRows: {
				classSchedules: [
					{
						schedule: { id: SCHED, courseId: COURSE, scheduleType: 'REPEATING', deletedAt: null },
						course: { id: COURSE, deletedAt: null },
						semester: { id: SEM, userId: USER, deletedAt: null }
					}
				]
			}
		});
		await expect(ScheduleWrites.remove(SCHED, ctx(db.executor))).rejects.toMatchObject({
			code: 'invalid'
		});
		expect(db.executions).toHaveLength(1);
		expect(db.executions[0].sql).toContain("schedule_type = 'AD_HOC'");
	});
});
