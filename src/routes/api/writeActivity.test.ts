import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthUser } from '$lib/types';
import type { UndoableActivity } from '$lib/types/history';

const holder = vi.hoisted(() => ({ db: null as unknown }));

vi.mock('$lib/server/db', () => ({ getDb: () => holder.db }));

import {
	ATTENDANCE_ACTIVITY_TYPES,
	COURSE_ACTIVITY_TYPES,
	DAY_NOTE_ACTIVITY_TYPES,
	NOTE_ACTIVITY_TYPES,
	SCHEDULE_ACTIVITY_TYPES,
	SEMESTER_ACTIVITY_TYPES
} from '$lib/server/writes/activity';
import { createFakeExecutor, type FakeExecutor } from '$lib/server/writes/testUtils';
import { DELETE as attendanceDelete, POST as attendancePost, PUT as attendancePut } from './attendance/+server';
import {
	DELETE as attendanceBulkDelete,
	PUT as attendanceBulkPut
} from './attendance/bulk/+server';
import { PUT as attendanceHolidaysPut } from './attendance/holidays/+server';
import { POST as coursesPost } from './courses/+server';
import { DELETE as courseDelete, PATCH as coursePatch } from './courses/[id]/+server';
import { DELETE as dayNoteDelete, PUT as dayNotePut } from './day-notes/+server';
import { DELETE as noteDelete, PUT as notePut } from './notes/+server';
import { POST as schedulePost } from './schedules/+server';
import { DELETE as scheduleDelete } from './schedules/[id]/+server';
import { POST as semesterPost } from './semesters/+server';
import { DELETE as semesterDelete, PATCH as semesterPatch } from './semesters/[id]/+server';

const USER = '11111111-1111-4111-8111-111111111111';
const SEM = '22222222-2222-4222-8222-222222222222';
const COURSE = '44444444-4444-4444-8444-444444444444';
const SCHED = '66666666-6666-4666-8666-666666666666';
const ACTIVITY = 'a0000000-0000-4000-8000-000000000001';
const DATE = '2026-11-26';
const user = { id: USER, defaultThreshold: 60, defaultOdIsPresent: true } as AuthUser;

type Handler = (input: {
	locals: { user: AuthUser };
	request: Request;
	params: Record<string, string>;
}) => Promise<Response>;

const invoke = (handler: Handler, body: unknown, id = COURSE) =>
	handler({
		locals: { user },
		request: { json: async () => body } as Request,
		params: { id }
	} as never);

const activity = (type: UndoableActivity['type']): UndoableActivity => ({
	id: ACTIVITY,
	type,
	semesterId: SEM,
	courseId: COURSE,
	scheduleId: SCHED,
	date: DATE,
	before: null,
	after: null
}) as UndoableActivity;

const semester = () => ({
	id: SEM,
	name: 'Autumn',
	startDate: '2026-08-01',
	endDate: '2026-12-31'
});

const semesterRow = () => ({ ...semester(), userId: USER, deletedAt: null });
const joinedCourse = () => ({
	course: { id: COURSE, semesterId: SEM, name: 'Math', deletedAt: null },
	semester: semesterRow()
});
const joinedSchedule = () => ({
	schedule: {
		id: SCHED,
		courseId: COURSE,
		scheduleType: 'REPEATING',
		deletedAt: null
	},
	course: { id: COURSE, semesterId: SEM, deletedAt: null },
	semester: semesterRow()
});

function operationCount(db: FakeExecutor): number {
	return (
		db.transactions +
		db.selectWheres.length +
		db.inserts.length +
		db.updates.length +
		db.deletes.length +
		db.executions.length
	);
}

function fakeDb(options: Parameters<typeof createFakeExecutor>[0] = {}): FakeExecutor {
	const db = createFakeExecutor(options);
	holder.db = db.executor;
	return db;
}

interface RouteCase {
	name: string;
	handler: Handler;
	body: (activity: UndoableActivity) => Record<string, unknown>;
	fixture: () => FakeExecutor;
	type: UndoableActivity['type'];
	status: number;
}

const routes: RouteCase[] = [
	{
		name: 'attendance PUT',
		handler: attendancePut as Handler,
		body: (a) => ({ scheduleId: SCHED, date: DATE, status: 'ATTENDED', activity: a }),
		fixture: () => fakeDb({ joinedRows: { classSchedules: [joinedSchedule()] } }),
		type: 'ATTENDANCE',
		status: 200
	},
	{
		name: 'attendance DELETE',
		handler: attendanceDelete as Handler,
		body: (a) => ({ scheduleId: SCHED, date: DATE, activity: a }),
		fixture: () => fakeDb({ joinedRows: { classSchedules: [joinedSchedule()] } }),
		type: 'ATTENDANCE',
		status: 200
	},
	{
		name: 'notes PUT',
		handler: notePut as Handler,
		body: (a) => ({ scheduleId: SCHED, date: DATE, note: 'Read chapter 4', activity: a }),
		fixture: () => fakeDb({ joinedRows: { classSchedules: [joinedSchedule()] } }),
		type: 'CLASS_NOTE',
		status: 200
	},
	{
		name: 'notes DELETE',
		handler: noteDelete as Handler,
		body: (a) => ({ scheduleId: SCHED, date: DATE, activity: a }),
		fixture: () => fakeDb({ joinedRows: { classSchedules: [joinedSchedule()] } }),
		type: 'CLASS_NOTE',
		status: 200
	},
	{
		name: 'day-notes PUT',
		handler: dayNotePut as Handler,
		body: (a) => ({ semesterId: SEM, date: DATE, note: 'Exam briefing', activity: a }),
		fixture: () => fakeDb({ rows: { semesters: [semesterRow()] } }),
		type: 'DAY_NOTE',
		status: 200
	},
	{
		name: 'day-notes DELETE',
		handler: dayNoteDelete as Handler,
		body: (a) => ({ semesterId: SEM, date: DATE, activity: a }),
		fixture: () => fakeDb({ rows: { semesters: [semesterRow()] } }),
		type: 'DAY_NOTE',
		status: 200
	},
	{
		name: 'attendance bulk PUT',
		handler: attendanceBulkPut as Handler,
		body: (a) => ({
			semesterId: SEM,
			date: DATE,
			scheduleIds: [SCHED],
			status: 'ATTENDED',
			activity: a
		}),
		fixture: () =>
			fakeDb({
				rows: { semesters: [semesterRow()] },
				joinedRows: { classSchedules: [joinedSchedule()] }
			}),
		type: 'DAY_BULK_ATTENDANCE',
		status: 200
	},
	{
		name: 'attendance bulk DELETE',
		handler: attendanceBulkDelete as Handler,
		body: (a) => ({ semesterId: SEM, date: DATE, scheduleIds: [SCHED], activity: a }),
		fixture: () =>
			fakeDb({
				rows: { semesters: [semesterRow()] },
				joinedRows: { classSchedules: [joinedSchedule()] }
			}),
		type: 'DAY_BULK_ATTENDANCE',
		status: 200
	},
	{
		name: 'attendance holidays PUT',
		handler: attendanceHolidaysPut as Handler,
		body: (a) => ({
			semesterId: SEM,
			entries: [{ scheduleId: SCHED, date: DATE }],
			activity: a
		}),
		fixture: () =>
			fakeDb({
				rows: { semesters: [semesterRow()] },
				joinedRows: { classSchedules: [joinedSchedule()] }
			}),
		type: 'HOLIDAYS',
		status: 200
	},
	{
		name: 'attendance POST',
		handler: attendancePost as Handler,
		body: (a) => ({
			compScheduleId: '88888888-8888-4888-8888-888888888888',
			scheduleId: SCHED,
			sourceDate: DATE,
			targetDate: '2026-11-28',
			activity: a
		}),
		fixture: () => fakeDb({ joinedRows: { classSchedules: [joinedSchedule()] } }),
		type: 'RESCHEDULE',
		status: 201
	},
	{
		name: 'courses POST',
		handler: coursesPost as Handler,
		body: (a) => ({ id: COURSE, semesterId: SEM, name: 'Math', activity: a }),
		fixture: () => fakeDb({ rows: { semesters: [semesterRow()] } }),
		type: 'COURSE_CREATE',
		status: 201
	},
	{
		name: 'courses PATCH',
		handler: coursePatch as Handler,
		body: (a) => ({ name: 'Math', activity: a }),
		fixture: () => fakeDb({ joinedRows: { courses: [joinedCourse()] } }),
		type: 'COURSE_UPDATE',
		status: 200
	},
	{
		name: 'courses DELETE',
		handler: courseDelete as Handler,
		body: (a) => ({ activity: a }),
		fixture: () => fakeDb({ joinedRows: { courses: [joinedCourse()] } }),
		type: 'COURSE_DELETE',
		status: 200
	},
	{
		name: 'schedules POST',
		handler: schedulePost as Handler,
		body: (a) => ({ id: SCHED, courseId: COURSE, specificDate: DATE, activity: a }),
		fixture: () => fakeDb({ joinedRows: { courses: [joinedCourse()] } }),
		type: 'COMP_ADD',
		status: 201
	},
	{
		name: 'schedules DELETE',
		handler: scheduleDelete as Handler,
		body: (a) => ({ activity: a }),
		fixture: () =>
			fakeDb({
				joinedRows: {
					classSchedules: [
						{
							...joinedSchedule(),
							schedule: { ...joinedSchedule().schedule, scheduleType: 'AD_HOC' }
						}
					]
				}
			}),
		type: 'COMP_DELETE',
		status: 200
	},
	{
		name: 'semesters POST',
		handler: semesterPost as Handler,
		body: (a) => ({
			id: SEM,
			name: 'Spring',
			startDate: '2027-01-01',
			endDate: '2027-05-31',
			setActive: true,
			activity: a
		}),
		fixture: () => fakeDb(),
		type: 'SEMESTER_CREATE',
		status: 201
	},
	{
		name: 'semesters PATCH',
		handler: semesterPatch as Handler,
		body: (a) => ({ name: 'Autumn 2', activity: a }),
		fixture: () => fakeDb({ rows: { semesters: [semesterRow()] } }),
		type: 'SEMESTER_UPDATE',
		status: 200
	},
	{
		name: 'semesters DELETE',
		handler: semesterDelete as Handler,
		body: (a) => ({ activity: a }),
		fixture: () => fakeDb({ rows: { semesters: [semesterRow()] } }),
		type: 'SEMESTER_DELETE',
		status: 200
	}
];

const WRONG_TYPES: UndoableActivity['type'][] = [
	'COURSE_CREATE',
	'ATTENDANCE',
	'COURSES_IMPORT',
	'SEMESTER_UPDATE',
	'COMP_ADD'
];

const allowedFor = (type: UndoableActivity['type']) =>
	type.startsWith('SEMESTER')
		? SEMESTER_ACTIVITY_TYPES
		: type.startsWith('COURSE')
			? COURSE_ACTIVITY_TYPES
			: type.startsWith('COMP')
				? SCHEDULE_ACTIVITY_TYPES
				: type === 'CLASS_NOTE'
					? NOTE_ACTIVITY_TYPES
					: type === 'DAY_NOTE'
						? DAY_NOTE_ACTIVITY_TYPES
						: ATTENDANCE_ACTIVITY_TYPES;

describe('write routes fold one Activity into one transaction', () => {
	beforeEach(() => {
		fakeDb();
	});

	it('rejects a mismatched Activity type with a typed 400 before any DB operation', async () => {
		for (const route of routes) {
			for (const wrong of WRONG_TYPES) {
				if (allowedFor(route.type).includes(wrong)) continue;
				const db = route.fixture();
				await expect(
					invoke(route.handler, route.body(activity(wrong)))
				).rejects.toMatchObject({
					status: 400,
					body: { message: expect.stringContaining('Activity') }
				});
				expect({ route: route.name, wrong, operations: operationCount(db) }).toEqual({
					route: route.name,
					wrong,
					operations: 0
				});
			}
		}
	});

	it('rejects a non-UUID Activity id before any DB operation', async () => {
		for (const route of routes) {
			const db = route.fixture();
			await expect(
				invoke(route.handler, route.body({ ...activity(route.type), id: 'not-a-uuid' }))
			).rejects.toMatchObject({
				status: 400,
				body: { message: expect.stringContaining('Activity') }
			});
			expect({ route: route.name, operations: operationCount(db) }).toEqual({
				route: route.name,
				operations: 0
			});
		}
	});

	it('logs the Activity in the same single-CTE execution as each route write', async () => {
		for (const route of routes) {
			const db = route.fixture();
			const payload = activity(route.type);
			const response = await invoke(route.handler, route.body(payload));

			expect(response.status).toBe(route.status);
			expect(db.transactions).toBe(0);
			expect(db.executions).toHaveLength(1);
			const [{ sql, params }] = db.executions;
			expect(sql).toContain('INSERT INTO activity_logs');
			expect(sql).toContain('WHERE activity_logs.user_id =');
			expect(params).toEqual(expect.arrayContaining([ACTIVITY, USER, route.type]));
		}
	});
});
