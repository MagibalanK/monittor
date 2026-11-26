import { describe, expect, it } from 'vitest';
import { CourseWrites } from './course';
import { createFakeExecutor } from './testUtils';

const USER = '11111111-1111-4111-8111-111111111111';
const SEM = '22222222-2222-4222-8222-222222222222';
const COURSE = '44444444-4444-4444-8444-444444444444';
const KEEP = '66666666-6666-4666-8666-666666666666';
const NEW = '77777777-7777-4777-8777-777777777777';
const REMOVE = '88888888-8888-4888-8888-888888888888';
const FOREIGN_SCHED = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

function semesterRow() {
	return { id: SEM, userId: USER, name: 'Autumn', startDate: '2026-08-01', endDate: '2026-12-31' };
}

function joinedCourse() {
	return {
		course: {
			id: COURSE,
			semesterId: SEM,
			name: 'Math',
			color: '#86EFAC',
			iconSvg: 'book-open',
			threshold: '75.00',
			odIsPresent: false,
			deletedAt: null
		},
		semester: semesterRow()
	};
}

function ctx(executor: ReturnType<typeof createFakeExecutor>['executor']) {
	return {
		userId: USER,
		executor,
		defaults: { defaultThreshold: 60, defaultOdIsPresent: true }
	};
}

describe('Course writes', () => {
	it('creates a Course with clamped threshold, defaults and filtered weekdays in one CTE', async () => {
		const db = createFakeExecutor({ rows: { semesters: [semesterRow()] } });
		const { course } = await CourseWrites.create(
			{
				id: COURSE,
				semesterId: SEM,
				name: ' Math ',
				threshold: 250,
				schedules: [
					{ day: 'MON', startTime: '', endTime: '10:00' },
					{ day: 'NOT_A_DAY', startTime: '11:00' }
				]
			},
			ctx(db.executor)
		);

		expect(course).toMatchObject({
			id: COURSE,
			semesterId: SEM,
			name: 'Math',
			color: '#86EFAC',
			iconSvg: 'book-open',
			threshold: '100.00',
			odIsPresent: true
		});
		expect(db.transactions).toBe(0);
		expect(db.executions).toHaveLength(1);
		const [{ sql, params }] = db.executions;
		expect(sql).toContain('INSERT INTO courses');
		expect(sql).toContain('INSERT INTO class_schedules');
		expect(params).toEqual(
			expect.arrayContaining([
				SEM,
				USER,
				COURSE,
				'Math',
				'#86EFAC',
				'book-open',
				'100.00',
				true,
				JSON.stringify([{ id: null, day: 'MON', start_time: '', end_time: '10:00' }])
			])
		);
	});

	it('uses the canonical active Semester when the payload omits semesterId', async () => {
		const db = createFakeExecutor({
			rows: { users: [{ id: USER, activeSemesterId: null }], semesters: [semesterRow()] },
			joinedRows: { semesters: [semesterRow()] }
		});
		await CourseWrites.create({ name: 'Math' }, ctx(db.executor));
		expect(db.executions).toHaveLength(1);
		expect(db.executions[0].params).toContain(SEM);
		expect(db.updates.find((u) => u.table === 'users')?.values.activeSemesterId).toBe(SEM);
	});

	it('rejects a Semester that belongs to another user before writing', async () => {
		const db = createFakeExecutor({
			rows: { semesters: [{ ...semesterRow(), userId: 'someone-else' }] }
		});
		await expect(
			CourseWrites.create({ semesterId: SEM, name: 'Math' }, ctx(db.executor))
		).rejects.toMatchObject({ code: 'forbidden' });
		expect(db.executions).toHaveLength(1);
		expect(db.executions[0].sql).toContain('WHERE owner_id =');
	});

	it('rejects a foreign Schedule id before any write (the unscoped upsert blocker)', async () => {
		const db = createFakeExecutor({
			joinedRows: {
				courses: [joinedCourse()],
				classSchedules: [{ id: FOREIGN_SCHED }]
			}
		});
		await expect(
			CourseWrites.update(
				COURSE,
				{ schedules: [{ id: FOREIGN_SCHED, day: 'MON' }] },
				ctx(db.executor)
			)
		).rejects.toThrow(/foreign Schedule/);
		expect(db.executions).toHaveLength(1);
		expect(db.executions[0].sql).toContain('NOT EXISTS (SELECT 1 FROM foreign_sched)');
	});

	it('scopes schedule reconciliation to the owned Course in one CTE', async () => {
		const db = createFakeExecutor({
			joinedRows: { courses: [joinedCourse()], classSchedules: [] }
		});
		await CourseWrites.update(
			COURSE,
			{
				name: 'Renamed',
				threshold: 90,
				schedules: [
					{ id: KEEP, day: 'WED', startTime: '09:30' },
					{ id: NEW, day: 'FRI' },
					{ day: 'INVALID' }
				]
			},
			ctx(db.executor)
		);

		expect(db.transactions).toBe(0);
		expect(db.executions).toHaveLength(1);
		const [{ sql, params }] = db.executions;
		expect(sql).toContain('UPDATE courses');
		expect(sql).toContain('INSERT INTO class_schedules');
		expect(sql).toContain('WHERE class_schedules.course_id IN (SELECT course_id FROM authorized)');
		expect(sql).toContain('UPDATE class_schedules');
		expect(params).toEqual(expect.arrayContaining([COURSE, USER, 'Renamed', '90.00', KEEP, NEW]));
		const schedJson = params.find(
			(value) => typeof value === 'string' && value.startsWith('[') && value.includes(KEEP)
		) as string;
		const parsed = JSON.parse(schedJson) as { id: string; day: string; start_time: string | null }[];
		expect(parsed).toEqual([
			{ id: KEEP, day: 'WED', start_time: '09:30', end_time: null },
			{ id: NEW, day: 'FRI', start_time: null, end_time: null }
		]);
		expect(REMOVE).not.toBe(KEEP);
	});

	it('soft-deletes the Course and its Schedules and Attendance in one CTE', async () => {
		const db = createFakeExecutor({ joinedRows: { courses: [joinedCourse()] } });
		await CourseWrites.remove(COURSE, ctx(db.executor));

		expect(db.transactions).toBe(0);
		expect(db.executions).toHaveLength(1);
		const [{ sql, params }] = db.executions;
		expect(sql).toContain('UPDATE courses');
		expect(sql).toContain('UPDATE class_schedules');
		expect(sql).toContain('UPDATE attendance_records');
		expect(params).toEqual(expect.arrayContaining([COURSE, USER]));
	});
});
