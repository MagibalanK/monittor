import { describe, expect, it } from 'vitest';
import type { AttendanceRecordDTO, RawCourseDTO } from '$lib/types';
import type { UndoableActivity } from '$lib/types/history';
import { AttendanceWrites } from './attendance';
import { CourseWrites } from './course';
import { ScheduleWrites } from './schedule';
import { SemesterWrites } from './semester';
import { createFakeExecutor, type FakeExecutor } from './testUtils';

const USER = '11111111-1111-4111-8111-111111111111';
const SEM = '22222222-2222-4222-8222-222222222222';
const COURSE = '44444444-4444-4444-8444-444444444444';
const SCHED = '66666666-6666-4666-8666-666666666666';
const ALT_SEM = '33333333-3333-4333-8333-333333333333';
const ACTIVITY = 'a0000000-0000-4000-8000-000000000001';
const DATE = '2026-11-26';
const DEFAULTS = { defaultThreshold: 60, defaultOdIsPresent: true };

function joinedSchedule() {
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
			userId: USER,
			startDate: '2026-08-01',
			endDate: '2026-12-31',
			deletedAt: null
		}
	};
}

function record(): AttendanceRecordDTO {
	return {
		courseId: COURSE,
		scheduleId: SCHED,
		date: DATE,
		status: 'ATTENDED',
		updatedAt: '2026-11-26T09:00:00.000Z'
	};
}

function course(): RawCourseDTO {
	return {
		id: COURSE,
		semesterId: SEM,
		name: 'Mathematics',
		color: '#86EFAC',
		iconSvg: 'book-open',
		threshold: 75,
		odIsPresent: false,
		schedules: []
	};
}

function expectFoldedLog(
	db: FakeExecutor,
	activity: UndoableActivity,
	expected?: { semesterId?: string | null; overridesNextActive?: boolean }
) {
	expect(db.transactions).toBe(0);
	expect(db.executions).toHaveLength(1);
	const [{ sql, params }] = db.executions;
	expect(sql).toContain('INSERT INTO activity_logs');
	expect(sql).toContain('ON CONFLICT (id) DO UPDATE');
	expect(sql).toContain('WHERE activity_logs.user_id =');
	expect(params).toEqual(
		expect.arrayContaining([
			activity.id,
			USER,
			activity.type,
			JSON.stringify(activity)
		])
	);
	if (expected?.semesterId) expect(params).toContain(expected.semesterId);
	if (expected?.overridesNextActive) {
		expect(sql).toContain("jsonb_set(");
		expect(sql).toContain("'{nextActiveSemesterId}'");
	}
}

describe('Activity log folded into single-statement CTE writes', () => {
	it('inserts the ATTENDANCE log in the same CTE as the status write', async () => {
		const db = createFakeExecutor({ joinedRows: { classSchedules: [joinedSchedule()] } });
		const activity: UndoableActivity = {
			id: ACTIVITY,
			type: 'ATTENDANCE',
			semesterId: SEM,
			courseId: COURSE,
			scheduleId: SCHED,
			date: DATE,
			before: null,
			after: record()
		};

		await AttendanceWrites.set(
			{ scheduleId: SCHED, date: DATE, status: 'ATTENDED' },
			{ userId: USER, executor: db.executor, activity }
		);

		expectFoldedLog(db, activity, { semesterId: SEM });
		expect(db.executions[0].sql).toContain('INSERT INTO attendance_records');
	});

	it('inserts the COURSE_CREATE log in the same CTE as the Course row', async () => {
		const db = createFakeExecutor({ rows: { semesters: [{ id: SEM, userId: USER }] } });
		const activity: UndoableActivity = {
			id: ACTIVITY,
			type: 'COURSE_CREATE',
			semesterId: SEM,
			beforeCourse: null,
			afterCourse: course(),
			droppedRecords: []
		};

		await CourseWrites.create(
			{ id: COURSE, semesterId: SEM, name: 'Mathematics' },
			{ userId: USER, executor: db.executor, defaults: DEFAULTS, activity }
		);

		expectFoldedLog(db, activity, { semesterId: SEM });
		expect(db.executions[0].sql).toContain('INSERT INTO courses');
	});

	const semesterDto = () => ({
		id: SEM,
		name: 'Autumn',
		startDate: '2026-08-01',
		endDate: '2026-12-31'
	});
	const semesterRow = () => ({ ...semesterDto(), userId: USER });
	const joinedCourse = () => ({
		course: { id: COURSE, semesterId: SEM, name: 'Math', deletedAt: null },
		semester: semesterRow()
	});
	const adHoc = () => ({
		schedule: { id: SCHED, courseId: COURSE, scheduleType: 'AD_HOC', deletedAt: null },
		course: { id: COURSE, deletedAt: null },
		semester: semesterRow()
	});
	const semesterActivity = (
		type: 'SEMESTER_CREATE' | 'SEMESTER_UPDATE' | 'SEMESTER_ACTIVATE' | 'SEMESTER_DELETE',
		nextActiveSemesterId: string | null
	): UndoableActivity => ({
		id: ACTIVITY,
		type,
		beforeSemester: type === 'SEMESTER_CREATE' ? null : semesterDto(),
		afterSemester: type === 'SEMESTER_DELETE' ? null : semesterDto(),
		prevActiveSemesterId: type === 'SEMESTER_CREATE' ? null : SEM,
		nextActiveSemesterId
	});

	const cases: {
		name: string;
		activity: UndoableActivity;
		makeDb: () => FakeExecutor;
		write: (db: FakeExecutor, activity: UndoableActivity) => Promise<unknown>;
		logged?: Record<string, unknown>;
	}[] = [
		{
			name: 'ATTENDANCE clear',
			activity: {
				id: ACTIVITY,
				type: 'ATTENDANCE',
				semesterId: SEM,
				courseId: COURSE,
				scheduleId: SCHED,
				date: DATE,
				before: record(),
				after: null
			},
			makeDb: () => createFakeExecutor({ joinedRows: { classSchedules: [joinedSchedule()] } }),
			write: (db, activity) =>
				AttendanceWrites.clear(
					{ scheduleId: SCHED, date: DATE },
					{ userId: USER, executor: db.executor, activity }
				)
		},
		{
			name: 'RESCHEDULE',
			activity: {
				id: ACTIVITY,
				type: 'RESCHEDULE',
				semesterId: SEM,
				cancelledBefore: record(),
				cancelledAfter: { ...record(), status: 'CANCELLED' },
				compSchedule: {
					id: '88888888-8888-4888-8888-888888888888',
					courseId: COURSE,
					scheduleType: 'AD_HOC',
					day: null,
					specificDate: '2026-11-28',
					startTime: '09:00',
					endTime: '10:00'
				}
			},
			makeDb: () => createFakeExecutor({ joinedRows: { classSchedules: [joinedSchedule()] } }),
			write: (db, activity) =>
				AttendanceWrites.reschedule(
					{
						compScheduleId: '88888888-8888-4888-8888-888888888888',
						scheduleId: SCHED,
						sourceDate: DATE,
						targetDate: '2026-11-28'
					},
					{ userId: USER, executor: db.executor, activity }
				)
		},
		{
			name: 'COURSE_UPDATE',
			activity: {
				id: ACTIVITY,
				type: 'COURSE_UPDATE',
				semesterId: SEM,
				beforeCourse: course(),
				afterCourse: course(),
				droppedRecords: []
			},
			makeDb: () => createFakeExecutor({ joinedRows: { courses: [joinedCourse()] } }),
			write: (db, activity) =>
				CourseWrites.update(
					COURSE,
					{ name: 'Mathematics' },
					{ userId: USER, executor: db.executor, activity }
				)
		},
		{
			name: 'COURSE_DELETE',
			activity: {
				id: ACTIVITY,
				type: 'COURSE_DELETE',
				semesterId: SEM,
				beforeCourse: course(),
				afterCourse: null,
				droppedRecords: []
			},
			makeDb: () => createFakeExecutor({ joinedRows: { courses: [joinedCourse()] } }),
			write: (db, activity) =>
				CourseWrites.remove(COURSE, { userId: USER, executor: db.executor, activity })
		},
		{
			name: 'COMP_ADD',
			activity: {
				id: ACTIVITY,
				type: 'COMP_ADD',
				semesterId: SEM,
				schedule: {
					id: SCHED,
					courseId: COURSE,
					scheduleType: 'AD_HOC',
					day: null,
					specificDate: DATE,
					startTime: '09:00',
					endTime: '10:00'
				},
				records: []
			},
			makeDb: () => createFakeExecutor({ joinedRows: { courses: [joinedCourse()] } }),
			write: (db, activity) =>
				ScheduleWrites.createAdHoc(
					{ id: SCHED, courseId: COURSE, specificDate: DATE },
					{ userId: USER, executor: db.executor, activity }
				)
		},
		{
			name: 'COMP_DELETE',
			activity: {
				id: ACTIVITY,
				type: 'COMP_DELETE',
				semesterId: SEM,
				schedule: {
					id: SCHED,
					courseId: COURSE,
					scheduleType: 'AD_HOC',
					day: null,
					specificDate: DATE,
					startTime: '09:00',
					endTime: '10:00'
				},
				records: []
			},
			makeDb: () => createFakeExecutor({ joinedRows: { classSchedules: [adHoc()] } }),
			write: (db, activity) =>
				ScheduleWrites.remove(SCHED, { userId: USER, executor: db.executor, activity })
		},
		{
			name: 'SEMESTER_CREATE',
			activity: semesterActivity('SEMESTER_CREATE', ALT_SEM),
			makeDb: () => createFakeExecutor(),
			write: (db, activity) =>
				SemesterWrites.create(
					{
						id: ALT_SEM,
						name: 'Spring',
						startDate: '2027-01-01',
						endDate: '2027-05-31',
						setActive: true
					},
					{ userId: USER, executor: db.executor, activity }
				)
		},
		{
			name: 'SEMESTER_UPDATE resolves the active id in the logged payload',
			activity: semesterActivity('SEMESTER_UPDATE', null),
			makeDb: () => createFakeExecutor({ rows: { semesters: [semesterRow()] } }),
			write: (db, activity) =>
				SemesterWrites.update(
					SEM,
					{ name: 'Autumn' },
					{ userId: USER, executor: db.executor, activity }
				),
			logged: {
				payload: {
					...semesterActivity('SEMESTER_UPDATE', null),
					nextActiveSemesterId: SEM
				}
			}
		},
		{
			name: 'SEMESTER_ACTIVATE resolves the active id in the logged payload',
			activity: semesterActivity('SEMESTER_ACTIVATE', ALT_SEM),
			makeDb: () => createFakeExecutor({ rows: { semesters: [semesterRow()] } }),
			write: (db, activity) =>
				SemesterWrites.update(
					SEM,
					{ activate: true },
					{ userId: USER, executor: db.executor, activity }
				),
			logged: {
				payload: {
					...semesterActivity('SEMESTER_ACTIVATE', ALT_SEM),
					nextActiveSemesterId: SEM
				}
			}
		},
		{
			name: 'SEMESTER_DELETE resolves the active id in the logged payload',
			activity: semesterActivity('SEMESTER_DELETE', null),
			makeDb: () =>
				createFakeExecutor({
					rows: { semesters: [{ ...semesterRow(), id: ALT_SEM }] },
					joinedRows: { semesters: [semesterRow()] }
				}),
			write: (db, activity) =>
				SemesterWrites.remove(ALT_SEM, { userId: USER, executor: db.executor, activity }),
			logged: {
				payload: {
					...semesterActivity('SEMESTER_DELETE', null),
					nextActiveSemesterId: SEM
				}
			}
		}
	];

	for (const { name, activity, makeDb, write, logged } of cases) {
		it(`folds ${name} into one CTE statement`, async () => {
			const db = makeDb();
			const result = (await write(db, activity)) as { activeSemesterId?: string | null } | undefined;

			expectFoldedLog(db, activity, { overridesNextActive: Boolean(logged) });
			if (logged?.payload && typeof logged.payload === 'object' && 'nextActiveSemesterId' in logged.payload) {
				expect(result?.activeSemesterId).toBe(
					(logged.payload as { nextActiveSemesterId: string | null }).nextActiveSemesterId
				);
			}
		});
	}

	it('rejects a non-UUID Activity id before any write', async () => {
		const db = createFakeExecutor({ joinedRows: { classSchedules: [joinedSchedule()] } });
		await expect(
			AttendanceWrites.set(
				{ scheduleId: SCHED, date: DATE, status: 'ATTENDED' },
				{
					userId: USER,
					executor: db.executor,
					activity: {
						id: 'not-a-uuid',
						type: 'ATTENDANCE',
						semesterId: SEM,
						courseId: COURSE,
						scheduleId: SCHED,
						date: DATE,
						before: null,
						after: record()
					}
				}
			)
		).rejects.toMatchObject({ code: 'invalid', message: expect.stringContaining('UUID') });
		expect(db.executions).toHaveLength(0);
	});

	it('does not log when a write carries no Activity', async () => {
		const db = createFakeExecutor({ joinedRows: { classSchedules: [joinedSchedule()] } });
		await AttendanceWrites.clear(
			{ scheduleId: SCHED, date: DATE },
			{ userId: USER, executor: db.executor }
		);
		expect(db.executions).toHaveLength(1);
		expect(db.executions[0].sql).not.toContain('INSERT INTO activity_logs');
	});
});
