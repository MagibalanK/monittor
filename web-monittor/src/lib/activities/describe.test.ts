import { describe, expect, it } from 'vitest';
import type {
	AttendanceRecordDTO,
	RawCourseDTO,
	ScheduleSlotDTO,
	SemesterDTO
} from '$lib/types';
import type { UndoableActivity } from '$lib/types/history';
import { formatShortDate } from '$lib/utils/dates';
import type { ActivitiesState } from './index';
import { describeActivity } from './describe';

const COURSE_ID = '44444444-4444-4444-8444-444444444444';
const OTHER_COURSE_ID = '55555555-5555-4555-8555-555555555555';
const SEMESTER_ID = '22222222-2222-4222-8222-222222222222';
const OTHER_SEMESTER_ID = '33333333-3333-4333-8333-333333333333';
const SCHEDULE_ID = '66666666-6666-4666-8666-666666666666';
const UNKNOWN_ID = '99999999-9999-4999-8999-999999999999';
const DATE = '2026-11-26';
const TARGET_DATE = '2026-11-27';
const UPDATED_AT = '2026-11-26T09:00:00.000Z';

function course(id: string, name: string): RawCourseDTO {
	return {
		id,
		semesterId: SEMESTER_ID,
		name,
		color: '#86EFAC',
		iconSvg: 'book-open',
		threshold: 75,
		odIsPresent: false,
		schedules: []
	};
}

function semester(id: string, name: string): SemesterDTO {
	return { id, name, startDate: '2026-08-01', endDate: '2026-12-31' };
}

function schedule(courseId: string, specificDate: string | null = null): ScheduleSlotDTO {
	return {
		id: SCHEDULE_ID,
		courseId,
		scheduleType: specificDate ? 'AD_HOC' : 'REPEATING',
		day: specificDate ? null : 'MON',
		specificDate,
		startTime: '09:00',
		endTime: '10:00'
	};
}

function record(courseId: string, date: string): AttendanceRecordDTO {
	return { courseId, scheduleId: SCHEDULE_ID, date, status: 'ATTENDED', updatedAt: UPDATED_AT };
}

function state(courses: RawCourseDTO[], semesters: SemesterDTO[]): ActivitiesState {
	return { courses, semesters, activeSemesterId: semesters[0]?.id ?? null, records: [] };
}

const namedState = state([course(COURSE_ID, 'Mathematics')], [semester(SEMESTER_ID, 'Autumn 2026')]);
const emptyState = state([], []);

interface DescriptionCase {
	variant: string;
	activity: UndoableActivity;
	named: string;
	unnamedActivity: UndoableActivity;
	unnamed: string;
}

const cases: DescriptionCase[] = [
	{
		variant: 'ATTENDANCE',
		activity: {
			id: 'a1', type: 'ATTENDANCE', semesterId: SEMESTER_ID, courseId: COURSE_ID,
			scheduleId: SCHEDULE_ID, date: DATE, before: null, after: record(COURSE_ID, DATE)
		},
		named: 'attendance marked for Mathematics on 26-11-2026',
		unnamedActivity: {
			id: 'a1', type: 'ATTENDANCE', semesterId: SEMESTER_ID, courseId: UNKNOWN_ID,
			scheduleId: SCHEDULE_ID, date: DATE, before: null, after: record(UNKNOWN_ID, DATE)
		},
		unnamed: 'attendance marked on 26-11-2026'
	},
	{
		variant: 'CLASS_NOTE',
		activity: {
			id: 'a1b',
			type: 'CLASS_NOTE',
			semesterId: SEMESTER_ID,
			courseId: COURSE_ID,
			scheduleId: SCHEDULE_ID,
			date: DATE,
			before: null,
			after: {
				courseId: COURSE_ID,
				scheduleId: SCHEDULE_ID,
				date: DATE,
				note: 'Quiz',
				updatedAt: '2026-11-26T09:00:00.000Z'
			}
		},
		named: 'note added for Mathematics on 26-11-2026',
		unnamedActivity: {
			id: 'a1b',
			type: 'CLASS_NOTE',
			semesterId: SEMESTER_ID,
			courseId: UNKNOWN_ID,
			scheduleId: SCHEDULE_ID,
			date: DATE,
			before: null,
			after: {
				courseId: UNKNOWN_ID,
				scheduleId: SCHEDULE_ID,
				date: DATE,
				note: 'Quiz',
				updatedAt: '2026-11-26T09:00:00.000Z'
			}
		},
		unnamed: 'note added on 26-11-2026'
	},
	{
		variant: 'DAY_NOTE',
		activity: {
			id: 'a1c',
			type: 'DAY_NOTE',
			semesterId: SEMESTER_ID,
			date: DATE,
			before: null,
			after: {
				semesterId: SEMESTER_ID,
				date: DATE,
				note: 'Holiday',
				updatedAt: UPDATED_AT
			}
		},
		named: 'day note added on 26-11-2026',
		unnamedActivity: {
			id: 'a1c',
			type: 'DAY_NOTE',
			semesterId: SEMESTER_ID,
			date: DATE,
			before: null,
			after: {
				semesterId: SEMESTER_ID,
				date: DATE,
				note: 'Holiday',
				updatedAt: UPDATED_AT
			}
		},
		unnamed: 'day note added on 26-11-2026'
	},
	{
		variant: 'DAY_BULK_ATTENDANCE',
		activity: {
			id: 'a1d',
			type: 'DAY_BULK_ATTENDANCE',
			semesterId: SEMESTER_ID,
			date: DATE,
			changes: [
				{
					courseId: COURSE_ID,
					scheduleId: SCHEDULE_ID,
					date: DATE,
					before: null,
					after: record(COURSE_ID, DATE)
				}
			]
		},
		named: 'all classes marked present on 26-11-2026',
		unnamedActivity: {
			id: 'a1d',
			type: 'DAY_BULK_ATTENDANCE',
			semesterId: SEMESTER_ID,
			date: DATE,
			changes: [
				{
					courseId: UNKNOWN_ID,
					scheduleId: SCHEDULE_ID,
					date: DATE,
					before: record(UNKNOWN_ID, DATE),
					after: null
				}
			]
		},
		unnamed: 'all classes unmarked on 26-11-2026'
	},
	{
		variant: 'HOLIDAYS',
		activity: {
			id: 'a1e',
			type: 'HOLIDAYS',
			semesterId: SEMESTER_ID,
			startDate: DATE,
			endDate: TARGET_DATE,
			changes: []
		},
		named: 'holidays added (26-11-2026 to 27-11-2026)',
		unnamedActivity: {
			id: 'a1e',
			type: 'HOLIDAYS',
			semesterId: SEMESTER_ID,
			startDate: DATE,
			endDate: DATE,
			changes: []
		},
		unnamed: 'holiday added on 26-11-2026'
	},
	{
		variant: 'RESCHEDULE',
		activity: {
			id: 'a2', type: 'RESCHEDULE', semesterId: SEMESTER_ID,
			cancelledBefore: null, cancelledAfter: record(COURSE_ID, DATE),
			compSchedule: schedule(COURSE_ID, TARGET_DATE)
		},
		named: 'class rescheduled for Mathematics',
		unnamedActivity: {
			id: 'a2', type: 'RESCHEDULE', semesterId: SEMESTER_ID,
			cancelledBefore: null, cancelledAfter: record(UNKNOWN_ID, DATE),
			compSchedule: schedule(UNKNOWN_ID, TARGET_DATE)
		},
		unnamed: 'class rescheduled'
	},
	{
		variant: 'COMP_ADD',
		activity: {
			id: 'a3', type: 'COMP_ADD', semesterId: SEMESTER_ID,
			schedule: schedule(COURSE_ID, TARGET_DATE), records: []
		},
		named: 'compensation class added for Mathematics',
		unnamedActivity: {
			id: 'a3', type: 'COMP_ADD', semesterId: SEMESTER_ID,
			schedule: schedule(UNKNOWN_ID, TARGET_DATE), records: []
		},
		unnamed: 'compensation class added'
	},
	{
		variant: 'COMP_DELETE',
		activity: {
			id: 'a4', type: 'COMP_DELETE', semesterId: SEMESTER_ID,
			schedule: schedule(COURSE_ID, TARGET_DATE), records: [record(COURSE_ID, TARGET_DATE)]
		},
		named: 'compensation class removed for Mathematics',
		unnamedActivity: {
			id: 'a4', type: 'COMP_DELETE', semesterId: SEMESTER_ID,
			schedule: schedule(UNKNOWN_ID, TARGET_DATE), records: [record(UNKNOWN_ID, TARGET_DATE)]
		},
		unnamed: 'compensation class removed'
	},
	{
		variant: 'COURSE_CREATE',
		activity: {
			id: 'a5', type: 'COURSE_CREATE', semesterId: SEMESTER_ID,
			beforeCourse: null, afterCourse: course(OTHER_COURSE_ID, 'Physics'), droppedRecords: []
		},
		named: "course 'Physics' created",
		unnamedActivity: {
			id: 'a5', type: 'COURSE_CREATE', semesterId: SEMESTER_ID,
			beforeCourse: null, afterCourse: course(OTHER_COURSE_ID, ''), droppedRecords: []
		},
		unnamed: 'course created'
	},
	{
		variant: 'COURSE_UPDATE',
		activity: {
			id: 'a6', type: 'COURSE_UPDATE', semesterId: SEMESTER_ID,
			beforeCourse: course(COURSE_ID, 'Maths'), afterCourse: course(COURSE_ID, 'Mathematics'),
			droppedRecords: []
		},
		named: "course 'Mathematics' updated",
		unnamedActivity: {
			id: 'a6', type: 'COURSE_UPDATE', semesterId: SEMESTER_ID,
			beforeCourse: course(COURSE_ID, ''), afterCourse: course(COURSE_ID, ''),
			droppedRecords: []
		},
		unnamed: 'course updated'
	},
	{
		variant: 'COURSE_DELETE',
		activity: {
			id: 'a7', type: 'COURSE_DELETE', semesterId: SEMESTER_ID,
			beforeCourse: course(COURSE_ID, 'Mathematics'), afterCourse: null, droppedRecords: []
		},
		named: "course 'Mathematics' deleted",
		unnamedActivity: {
			id: 'a7', type: 'COURSE_DELETE', semesterId: SEMESTER_ID,
			beforeCourse: course(COURSE_ID, ''), afterCourse: null, droppedRecords: []
		},
		unnamed: 'course deleted'
	},
	{
		variant: 'SEMESTER_CREATE',
		activity: {
			id: 'a8', type: 'SEMESTER_CREATE',
			beforeSemester: null, afterSemester: semester(OTHER_SEMESTER_ID, 'Spring 2027'),
			prevActiveSemesterId: SEMESTER_ID, nextActiveSemesterId: OTHER_SEMESTER_ID
		},
		named: "semester 'Spring 2027' created",
		unnamedActivity: {
			id: 'a8', type: 'SEMESTER_CREATE',
			beforeSemester: null, afterSemester: semester(OTHER_SEMESTER_ID, ''),
			prevActiveSemesterId: SEMESTER_ID, nextActiveSemesterId: OTHER_SEMESTER_ID
		},
		unnamed: 'semester created'
	},
	{
		variant: 'SEMESTER_UPDATE',
		activity: {
			id: 'a9', type: 'SEMESTER_UPDATE',
			beforeSemester: semester(SEMESTER_ID, 'Autumn'), afterSemester: semester(SEMESTER_ID, 'Autumn 2026'),
			prevActiveSemesterId: SEMESTER_ID, nextActiveSemesterId: SEMESTER_ID
		},
		named: "semester 'Autumn 2026' updated",
		unnamedActivity: {
			id: 'a9', type: 'SEMESTER_UPDATE',
			beforeSemester: semester(SEMESTER_ID, ''), afterSemester: semester(SEMESTER_ID, ''),
			prevActiveSemesterId: SEMESTER_ID, nextActiveSemesterId: SEMESTER_ID
		},
		unnamed: 'semester updated'
	},
	{
		variant: 'SEMESTER_ACTIVATE',
		activity: {
			id: 'a10', type: 'SEMESTER_ACTIVATE',
			beforeSemester: semester(SEMESTER_ID, 'Autumn 2026'), afterSemester: semester(SEMESTER_ID, 'Autumn 2026'),
			prevActiveSemesterId: null, nextActiveSemesterId: SEMESTER_ID
		},
		named: "semester 'Autumn 2026' activated",
		unnamedActivity: {
			id: 'a10', type: 'SEMESTER_ACTIVATE',
			beforeSemester: semester(SEMESTER_ID, ''), afterSemester: semester(SEMESTER_ID, ''),
			prevActiveSemesterId: null, nextActiveSemesterId: SEMESTER_ID
		},
		unnamed: 'semester activated'
	},
	{
		variant: 'SEMESTER_DELETE',
		activity: {
			id: 'a11', type: 'SEMESTER_DELETE',
			beforeSemester: semester(SEMESTER_ID, 'Autumn 2026'), afterSemester: null,
			prevActiveSemesterId: SEMESTER_ID, nextActiveSemesterId: null
		},
		named: "semester 'Autumn 2026' deleted",
		unnamedActivity: {
			id: 'a11', type: 'SEMESTER_DELETE',
			beforeSemester: semester(SEMESTER_ID, ''), afterSemester: null,
			prevActiveSemesterId: SEMESTER_ID, nextActiveSemesterId: null
		},
		unnamed: 'semester deleted'
	}
];

describe('describeActivity', () => {
	it.each(cases)('$variant names the subject when a name is available', ({ activity, named }) => {
		expect(describeActivity(activity, namedState)).toBe(named);
	});

	it.each(cases)('$variant falls back gracefully when no name is available', ({ unnamedActivity, unnamed }) => {
		expect(describeActivity(unnamedActivity, emptyState)).toBe(unnamed);
	});

	it('prefers the payload name over the same id in the current state', () => {
		const activity: UndoableActivity = {
			id: 'a12', type: 'COURSE_UPDATE', semesterId: SEMESTER_ID,
			beforeCourse: course(COURSE_ID, 'Mathematics'), afterCourse: course(COURSE_ID, 'Physics'),
			droppedRecords: []
		};
		expect(describeActivity(activity, namedState)).toBe("course 'Physics' updated");

		const semesterActivity: UndoableActivity = {
			id: 'a13', type: 'SEMESTER_UPDATE',
			beforeSemester: semester(SEMESTER_ID, 'Autumn 2026'), afterSemester: semester(SEMESTER_ID, 'Spring 2027'),
			prevActiveSemesterId: SEMESTER_ID, nextActiveSemesterId: SEMESTER_ID
		};
		expect(describeActivity(semesterActivity, namedState)).toBe("semester 'Spring 2027' updated");
	});

	it.each([
		['2026-11-26', '26-11-2026'],
		['2026-01-05', '05-01-2026'],
		['2026-12-31', '31-12-2026']
	])('formats the attendance date %s as %s', (date, expected) => {
		const activity: UndoableActivity = {
			id: 'a14', type: 'ATTENDANCE', semesterId: SEMESTER_ID, courseId: COURSE_ID,
			scheduleId: SCHEDULE_ID, date, before: null, after: record(COURSE_ID, date)
		};
		expect(formatShortDate(date)).toBe(expected);
		expect(describeActivity(activity, namedState)).toBe(`attendance marked for Mathematics on ${expected}`);
	});

	it('omits the date phrase when the attendance date is missing or invalid', () => {
		const activity: UndoableActivity = {
			id: 'a15', type: 'ATTENDANCE', semesterId: SEMESTER_ID, courseId: COURSE_ID,
			scheduleId: SCHEDULE_ID, date: 'not-a-date', before: null, after: record(COURSE_ID, 'not-a-date')
		};
		expect(describeActivity(activity, namedState)).toBe('attendance marked for Mathematics');
	});

	it('describes removed attendance as removed', () => {
		const activity: UndoableActivity = {
			id: 'a16', type: 'ATTENDANCE', semesterId: SEMESTER_ID, courseId: COURSE_ID,
			scheduleId: SCHEDULE_ID, date: DATE, before: record(COURSE_ID, DATE), after: null
		};
		expect(describeActivity(activity, namedState)).toBe('attendance removed for Mathematics on 26-11-2026');
	});
});
