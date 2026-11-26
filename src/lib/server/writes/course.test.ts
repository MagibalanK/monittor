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
	it('creates a Course with clamped threshold, defaults and filtered weekdays in one transaction', async () => {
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

		expect(course.id).toBe(COURSE);
		expect(db.transactions).toBe(1);
		expect(db.inserts[0].values).toMatchObject({
			id: COURSE,
			semesterId: SEM,
			name: 'Math',
			color: '#86EFAC',
			iconSvg: 'book-open',
			threshold: '100.00',
			odIsPresent: true
		});
		expect(db.inserts).toHaveLength(2);
		expect(db.inserts[1].values).toEqual([
			expect.objectContaining({
				courseId: COURSE,
				scheduleType: 'REPEATING',
				day: 'MON',
				startTime: '',
				endTime: '10:00'
			})
		]);
	});

	it('uses the canonical active Semester when the payload omits semesterId', async () => {
		const db = createFakeExecutor({
			rows: { users: [{ id: USER, activeSemesterId: null }], semesters: [semesterRow()] },
			joinedRows: { semesters: [semesterRow()] }
		});
		await CourseWrites.create({ name: 'Math' }, ctx(db.executor));
		expect(db.inserts[0].values.semesterId).toBe(SEM);
		expect(db.updates.find((u) => u.table === 'users')?.values.activeSemesterId).toBe(SEM);
	});

	it('rejects a Semester that belongs to another user before writing', async () => {
		const db = createFakeExecutor({
			rows: { semesters: [{ ...semesterRow(), userId: 'someone-else' }] }
		});
		await expect(
			CourseWrites.create({ semesterId: SEM, name: 'Math' }, ctx(db.executor))
		).rejects.toMatchObject({ code: 'forbidden' });
		expect(db.inserts).toHaveLength(0);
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
		expect(db.inserts).toHaveLength(0);
		expect(db.updates).toHaveLength(0);
		expect(db.transactions).toBe(0);
	});

	it('scopes schedule reconciliation to the owned Course', async () => {
		const db = createFakeExecutor({
			joinedRows: { courses: [joinedCourse()], classSchedules: [] },
			rows: {
				classSchedules: [
					{ id: KEEP, courseId: COURSE, day: 'MON', scheduleType: 'REPEATING', deletedAt: null },
					{
						id: REMOVE,
						courseId: COURSE,
						day: 'TUE',
						scheduleType: 'REPEATING',
						deletedAt: null
					}
				]
			}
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

		expect(db.transactions).toBe(1);
		const courseUpdate = db.updates.find((u) => u.table === 'courses');
		expect(courseUpdate?.values.threshold).toBe('90.00');
		const newInsert = db.inserts.find((entry) => entry.values.id === NEW);
		expect(newInsert?.conflict?.where).toBeDefined();
		expect(db.params(newInsert?.conflict?.where)).toContain(COURSE);
		const keepUpdate = db.updates.find(
			(u) => u.table === 'classSchedules' && db.params(u.where).includes(KEEP)
		);
		expect(keepUpdate?.values.day).toBe('WED');
		const removed = db.updates.find(
			(u) => u.table === 'classSchedules' && db.params(u.where).includes(REMOVE)
		);
		expect(removed?.values.deletedAt).toBeInstanceOf(Date);
		expect(
			db.inserts.some((entry) => entry.values.day === 'INVALID' || entry.values.startTime === '11:00')
		).toBe(false);
	});

	it('soft-deletes the Course and its Schedules and Attendance in one transaction', async () => {
		const db = createFakeExecutor({ joinedRows: { courses: [joinedCourse()] } });
		await CourseWrites.remove(COURSE, ctx(db.executor));

		expect(db.transactions).toBe(1);
		expect(db.updates.map((u) => u.table)).toEqual([
			'courses',
			'classSchedules',
			'attendanceRecords'
		]);
		for (const update of db.updates) {
			expect(update.values.deletedAt).toBeInstanceOf(Date);
		}
		expect(db.params(db.updates[1].where)).toContain(COURSE);
		expect(db.params(db.updates[2].where)).toContain(COURSE);
	});
});
