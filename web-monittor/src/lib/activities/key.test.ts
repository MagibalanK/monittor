import type { AttendanceRecordDTO, RawCourseDTO, ScheduleSlotDTO, SemesterDTO } from '$lib/types';
import type { UndoableActivity } from '$lib/types/history';
import { describe, expect, it } from 'vitest';
import { ACTIVE_SEMESTER_SAVE_KEY, activitiesConflict, activitySaveKeys, canUndoActivityInStack } from './key';

const SEMESTER = 'sem-1';
const OTHER_SEMESTER = 'sem-2';
const COURSE = 'course-1';
const OTHER_COURSE = 'course-2';
const SCHEDULE = 'sched-1';
const COMP_SCHEDULE = 'comp-1';
const DATE = '2026-11-26';
const OTHER_DATE = '2026-11-27';

function record(
	scheduleId: string,
	date: string,
	status: AttendanceRecordDTO['status'] = 'ATTENDED'
): AttendanceRecordDTO {
	return { courseId: COURSE, scheduleId, date, status, updatedAt: '2026-11-26T09:00:00.000Z' };
}

function slot(id: string, specificDate: string | null = DATE): ScheduleSlotDTO {
	return {
		id,
		courseId: COURSE,
		scheduleType: 'AD_HOC',
		day: null,
		specificDate,
		startTime: '09:00',
		endTime: '10:00'
	};
}

function course(id: string, schedules: ScheduleSlotDTO[] = []): RawCourseDTO {
	return {
		id,
		semesterId: SEMESTER,
		name: id,
		color: '#86EFAC',
		iconSvg: 'book-open',
		threshold: 75,
		odIsPresent: false,
		schedules
	};
}

function semester(id: string): SemesterDTO {
	return { id, name: id, startDate: '2026-08-01', endDate: '2026-12-31' };
}

const attendance: UndoableActivity = {
	id: 'activity-attendance',
	type: 'ATTENDANCE',
	semesterId: SEMESTER,
	courseId: COURSE,
	scheduleId: SCHEDULE,
	date: DATE,
	before: null,
	after: record(SCHEDULE, DATE)
};

const classNote: UndoableActivity = {
	id: 'activity-note',
	type: 'CLASS_NOTE',
	semesterId: SEMESTER,
	courseId: COURSE,
	scheduleId: SCHEDULE,
	date: DATE,
	before: null,
	after: {
		courseId: COURSE,
		scheduleId: SCHEDULE,
		date: DATE,
		note: 'Lab note',
		updatedAt: '2026-11-26T09:00:00.000Z'
	}
};

const reschedule: UndoableActivity = {
	id: 'activity-reschedule',
	type: 'RESCHEDULE',
	semesterId: SEMESTER,
	cancelledBefore: null,
	cancelledAfter: record(SCHEDULE, DATE, 'CANCELLED'),
	compSchedule: slot(COMP_SCHEDULE)
};

const importActivity: UndoableActivity = {
	id: 'activity-import',
	type: 'COURSES_IMPORT',
	semesterId: SEMESTER,
	courses: [course(COURSE, [slot('import-sched')])]
};

const activateSemester: UndoableActivity = {
	id: 'activity-semester-activate',
	type: 'SEMESTER_ACTIVATE',
	beforeSemester: semester(SEMESTER),
	afterSemester: semester(SEMESTER),
	prevActiveSemesterId: OTHER_SEMESTER,
	nextActiveSemesterId: SEMESTER
};

const keyCases: { name: string; activity: UndoableActivity; expected: string[] }[] = [
	{ name: 'ATTENDANCE', activity: attendance, expected: [`attendance:${SCHEDULE}:${DATE}`] },
	{ name: 'CLASS_NOTE', activity: classNote, expected: [`note:${SCHEDULE}:${DATE}`] },
	{
		name: 'ATTENDANCE on another date',
		activity: { ...attendance, id: 'other-id', date: OTHER_DATE },
		expected: [`attendance:${SCHEDULE}:${OTHER_DATE}`]
	},
	{
		name: 'ATTENDANCE on another Schedule',
		activity: { ...attendance, id: 'other-id', scheduleId: 'sched-2' },
		expected: ['attendance:sched-2:2026-11-26']
	},
	{
		name: 'HOLIDAYS',
		activity: {
			id: 'activity-holidays',
			type: 'HOLIDAYS',
			semesterId: SEMESTER,
			startDate: DATE,
			endDate: OTHER_DATE,
			changes: [
				{
					courseId: COURSE,
					scheduleId: SCHEDULE,
					date: DATE,
					before: null,
					after: record(SCHEDULE, DATE, 'CANCELLED')
				},
				{
					courseId: COURSE,
					scheduleId: SCHEDULE,
					date: OTHER_DATE,
					before: record(SCHEDULE, OTHER_DATE, 'ATTENDED'),
					after: record(SCHEDULE, OTHER_DATE, 'CANCELLED')
				}
			]
		},
		expected: [`attendance:${SCHEDULE}:${DATE}`, `attendance:${SCHEDULE}:${OTHER_DATE}`]
	},
	{
		name: 'RESCHEDULE',
		activity: reschedule,
		expected: [`attendance:${SCHEDULE}:${DATE}`, `schedule:${COMP_SCHEDULE}`]
	},
	{
		name: 'COMP_ADD',
		activity: {
			id: 'activity-comp-add',
			type: 'COMP_ADD',
			semesterId: SEMESTER,
			schedule: slot(COMP_SCHEDULE),
			records: []
		},
		expected: [`schedule:${COMP_SCHEDULE}`]
	},
	{
		name: 'COMP_DELETE',
		activity: {
			id: 'activity-comp-delete',
			type: 'COMP_DELETE',
			semesterId: SEMESTER,
			schedule: slot(COMP_SCHEDULE),
			records: [record(COMP_SCHEDULE, DATE)]
		},
		expected: [`schedule:${COMP_SCHEDULE}`, `attendance:${COMP_SCHEDULE}:${DATE}`]
	},
	{
		name: 'COURSE_CREATE',
		activity: {
			id: 'activity-course-create',
			type: 'COURSE_CREATE',
			semesterId: SEMESTER,
			beforeCourse: null,
			afterCourse: course(COURSE),
			droppedRecords: []
		},
		expected: [`course:${COURSE}`]
	},
	{
		name: 'COURSE_UPDATE',
		activity: {
			id: 'activity-course-update',
			type: 'COURSE_UPDATE',
			semesterId: SEMESTER,
			beforeCourse: course(COURSE),
			afterCourse: course(COURSE),
			droppedRecords: []
		},
		expected: [`course:${COURSE}`]
	},
	{
		name: 'COURSE_DELETE',
		activity: {
			id: 'activity-course-delete',
			type: 'COURSE_DELETE',
			semesterId: SEMESTER,
			beforeCourse: course(OTHER_COURSE),
			afterCourse: null,
			droppedRecords: []
		},
		expected: [`course:${OTHER_COURSE}`]
	},
	{
		name: 'COURSES_IMPORT',
		activity: importActivity,
		expected: ['import:activity-import', `course:${COURSE}`, 'schedule:import-sched']
	},
	{
		name: 'SEMESTER_CREATE',
		activity: {
			id: 'activity-semester-create',
			type: 'SEMESTER_CREATE',
			beforeSemester: null,
			afterSemester: semester(SEMESTER),
			prevActiveSemesterId: null,
			nextActiveSemesterId: SEMESTER
		},
		expected: [`semester:${SEMESTER}`, ACTIVE_SEMESTER_SAVE_KEY]
	},
	{
		name: 'SEMESTER_UPDATE',
		activity: {
			id: 'activity-semester-update',
			type: 'SEMESTER_UPDATE',
			beforeSemester: semester(SEMESTER),
			afterSemester: semester(SEMESTER),
			prevActiveSemesterId: SEMESTER,
			nextActiveSemesterId: SEMESTER
		},
		expected: [`semester:${SEMESTER}`, ACTIVE_SEMESTER_SAVE_KEY]
	},
	{
		name: 'SEMESTER_ACTIVATE',
		activity: activateSemester,
		expected: [`semester:${SEMESTER}`, ACTIVE_SEMESTER_SAVE_KEY]
	},
	{
		name: 'SEMESTER_DELETE',
		activity: {
			id: 'activity-semester-delete',
			type: 'SEMESTER_DELETE',
			beforeSemester: semester(OTHER_SEMESTER),
			afterSemester: null,
			prevActiveSemesterId: OTHER_SEMESTER,
			nextActiveSemesterId: null
		},
		expected: [`semester:${OTHER_SEMESTER}`, ACTIVE_SEMESTER_SAVE_KEY]
	}
];

describe('activitySaveKeys', () => {
	it.each(keyCases)('$name maps to every resource key it writes', ({ activity, expected }) => {
		expect(activitySaveKeys(activity)).toEqual(expected);
	});

	it('gives forward and reverse directions of one Activity the same keys', () => {
		const reversedCases: { activity: UndoableActivity; reversed: UndoableActivity }[] = [
			{
				activity: attendance,
				reversed: {
					...attendance,
					before: record(SCHEDULE, DATE),
					after: null
				}
			},
			{
				activity: reschedule,
				reversed: {
					...reschedule,
					cancelledBefore: record(SCHEDULE, DATE, 'CANCELLED'),
					cancelledAfter: record(SCHEDULE, DATE)
				}
			},
			{
				// Undo uses the same payload with the opposite direction.
				activity: importActivity,
				reversed: { ...importActivity }
			},
			{
				activity: activateSemester,
				reversed: {
					...activateSemester,
					prevActiveSemesterId: SEMESTER,
					nextActiveSemesterId: OTHER_SEMESTER
				}
			}
		];

		for (const { activity, reversed } of reversedCases) {
			expect(activitySaveKeys(reversed)).toEqual(activitySaveKeys(activity));
		}
	});

	it('shares the Attendance key with a reschedule of the same row', () => {
		expect(activitySaveKeys(reschedule)).toContain(activitySaveKeys(attendance)[0]);
	});

	it('serialises every Semester Activity on the shared Active Semester row', () => {
		const semesters = keyCases.filter(({ name }) => name.startsWith('SEMESTER'));
		expect(semesters).toHaveLength(4);
		for (const { activity } of semesters) {
			expect(activitySaveKeys(activity)).toContain(ACTIVE_SEMESTER_SAVE_KEY);
		}
		expect(activitySaveKeys(activateSemester)).not.toContain(`semester:${OTHER_SEMESTER}`);
	});

	it('covers the Schedules and Attendance rows a Course change also writes', () => {
		const activity: UndoableActivity = {
			id: 'course-multi-row',
			type: 'COURSE_UPDATE',
			semesterId: SEMESTER,
			beforeCourse: course(COURSE, [slot('old-sched')]),
			afterCourse: course(COURSE, [slot('new-sched')]),
			droppedRecords: [record('old-sched', DATE)]
		};
		expect(activitySaveKeys(activity)).toEqual([
			`course:${COURSE}`,
			'schedule:old-sched',
			'schedule:new-sched',
			`attendance:old-sched:${DATE}`
		]);
	});

	it('dedupes repeated resource keys', () => {
		const activity: UndoableActivity = {
			id: 'course-duplicate-schedule',
			type: 'COURSE_UPDATE',
			semesterId: SEMESTER,
			beforeCourse: course(COURSE, [slot('same-sched')]),
			afterCourse: course(COURSE, [slot('same-sched')]),
			droppedRecords: []
		};
		expect(activitySaveKeys(activity)).toEqual([`course:${COURSE}`, 'schedule:same-sched']);
	});

	it('keeps distinct records on distinct keys', () => {
		const keys = keyCases.map(({ activity }) => activitySaveKeys(activity).join('|'));
		expect(new Set(keys).size).toBeGreaterThan(1);
		expect(activitySaveKeys({ ...attendance, id: 'different-activity', date: OTHER_DATE })).not.toEqual(
			activitySaveKeys(attendance)
		);
	});
});

describe('activitiesConflict and canUndoActivityInStack', () => {
	it('allows non-conflicting out-of-order undo while blocking superseded actions', () => {
		const ttMark: UndoableActivity = { ...attendance, id: 'tt-mark' };
		const todayOther: UndoableActivity = {
			...attendance,
			id: 'today-other',
			courseId: OTHER_COURSE,
			scheduleId: 'sched-2',
			date: OTHER_DATE
		};
		const sameSlot: UndoableActivity = { ...attendance, id: 'same-slot' };
		const deleteCourseActivity: UndoableActivity = {
			id: 'delete-course',
			type: 'COURSE_DELETE',
			semesterId: SEMESTER,
			beforeCourse: course(COURSE, [slot(SCHEDULE)]),
			afterCourse: null,
			droppedRecords: []
		};

		expect(activitiesConflict(ttMark, todayOther)).toBe(false);
		expect(activitiesConflict(ttMark, sameSlot)).toBe(true);
		expect(canUndoActivityInStack(ttMark.id, [ttMark, todayOther])).toBe(true);
		expect(canUndoActivityInStack(ttMark.id, [ttMark, sameSlot])).toBe(false);
		expect(canUndoActivityInStack(ttMark.id, [ttMark, deleteCourseActivity])).toBe(false);
	});
});
