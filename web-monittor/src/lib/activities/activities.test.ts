import { describe, expect, it } from 'vitest';
import type {
	AttendanceRecordDTO,
	LocationZoneDTO,
	RawCourseDTO,
	ScheduleSlotDTO,
	SemesterDTO
} from '$lib/types';
import type { UndoableActivity } from '$lib/types/history';
import { Activities } from './index';
import type { ActivitiesState } from './index';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const SEM_1 = '22222222-2222-4222-8222-222222222222';
const SEM_2 = '33333333-3333-4333-8333-333333333333';
const COURSE_1 = '44444444-4444-4444-8444-444444444444';
const COURSE_2 = '55555555-5555-4555-8555-555555555555';
const SCHED_1 = '66666666-6666-4666-8666-666666666666';
const SCHED_2 = '77777777-7777-4777-8777-777777777777';
const SCHED_3 = '88888888-8888-4888-8888-888888888888';
const ZONE_1 = '99999999-9999-4999-8999-999999999999';
const PRESET_ORION = 'preset:nitt_orion';
const DATE = '2026-11-26';
const DATE_2 = '2026-11-27';
const UPDATED_AT = '2026-11-26T09:00:00.000Z';

function semester(id: string, name: string): SemesterDTO {
	return { id, name, startDate: '2026-08-01', endDate: '2026-12-31' };
}

function repeating(id: string, courseId: string): ScheduleSlotDTO {
	return {
		id,
		courseId,
		scheduleType: 'REPEATING',
		day: 'MON',
		specificDate: null,
		startTime: '09:00',
		endTime: '10:00'
	};
}

function adHoc(id: string, courseId: string): ScheduleSlotDTO {
	return {
		id,
		courseId,
		scheduleType: 'AD_HOC',
		day: null,
		specificDate: DATE,
		startTime: '09:00',
		endTime: '10:00'
	};
}

function recordAt(
	scheduleId: string,
	date: string,
	status: AttendanceRecordDTO['status'] = 'ATTENDED',
	courseId = COURSE_1
): AttendanceRecordDTO {
	return { courseId, scheduleId, date, status, updatedAt: UPDATED_AT };
}

function record(scheduleId: string, courseId = COURSE_1): AttendanceRecordDTO {
	return recordAt(scheduleId, DATE, 'ATTENDED', courseId);
}

function course(id: string, schedules: ScheduleSlotDTO[]): RawCourseDTO {
	return {
		id,
		semesterId: SEM_1,
		name: id === COURSE_1 ? 'Mathematics' : 'Physics',
		color: '#86EFAC',
		iconSvg: 'book-open',
		threshold: 75,
		odIsPresent: false,
		schedules
	};
}

function zone(id: string, name = 'CSE Lab 2'): LocationZoneDTO {
	return {
		id,
		name,
		latitude: 10.76,
		longitude: 78.81,
		radiusMeters: 90,
		polygon: [
			{ latitude: 10.76, longitude: 78.81 },
			{ latitude: 10.761, longitude: 78.81 },
			{ latitude: 10.761, longitude: 78.811 }
		],
		isPreset: false,
		presetKey: null,
		editable: true,
		deletable: true
	};
}

function state(overrides: Partial<ActivitiesState> = {}): ActivitiesState {
	return {
		semesters: [semester(SEM_1, 'Autumn')],
		activeSemesterId: SEM_1,
		courses: [course(COURSE_1, [repeating(SCHED_1, COURSE_1), repeating(SCHED_2, COURSE_1)])],
		records: [],
		...overrides
	};
}

interface VariantCase {
	variant: string;
	activity: UndoableActivity;
	before: ActivitiesState;
	after: ActivitiesState;
}

const variants: VariantCase[] = [
	{
		variant: 'ATTENDANCE',
		activity: {
			id: 'a0000000-0000-4000-8000-000000000001',
			type: 'ATTENDANCE',
			semesterId: SEM_1,
			courseId: COURSE_1,
			scheduleId: SCHED_1,
			date: DATE,
			before: null,
			after: record(SCHED_1)
		},
		before: state(),
		after: state({ records: [record(SCHED_1)] })
	},
	{
		variant: 'RESCHEDULE',
		activity: {
			id: 'a0000000-0000-4000-8000-000000000002',
			type: 'RESCHEDULE',
			semesterId: SEM_1,
			cancelledBefore: null,
			cancelledAfter: recordAt(SCHED_1, DATE, 'CANCELLED'),
			compSchedule: adHoc(SCHED_3, COURSE_1)
		},
		before: state(),
		after: state({
			courses: [course(COURSE_1, [repeating(SCHED_1, COURSE_1), repeating(SCHED_2, COURSE_1), adHoc(SCHED_3, COURSE_1)])],
			records: [recordAt(SCHED_1, DATE, 'CANCELLED')]
		})
	},
	{
		variant: 'COMP_ADD',
		activity: {
			id: 'a0000000-0000-4000-8000-000000000003',
			type: 'COMP_ADD',
			semesterId: SEM_1,
			schedule: adHoc(SCHED_3, COURSE_1),
			records: [record(SCHED_3)]
		},
		before: state(),
		after: state({
			courses: [course(COURSE_1, [repeating(SCHED_1, COURSE_1), repeating(SCHED_2, COURSE_1), adHoc(SCHED_3, COURSE_1)])],
			records: [record(SCHED_3)]
		})
	},
	{
		variant: 'COMP_DELETE',
		activity: {
			id: 'a0000000-0000-4000-8000-000000000004',
			type: 'COMP_DELETE',
			semesterId: SEM_1,
			schedule: adHoc(SCHED_3, COURSE_1),
			records: [record(SCHED_3)]
		},
		before: state({
			courses: [course(COURSE_1, [repeating(SCHED_1, COURSE_1), repeating(SCHED_2, COURSE_1), adHoc(SCHED_3, COURSE_1)])],
			records: [recordAt(SCHED_3, DATE_2, 'ABSENT'), record(SCHED_3)]
		}),
		after: state({ records: [recordAt(SCHED_3, DATE_2, 'ABSENT')] })
	},
	{
		variant: 'COURSE_CREATE',
		activity: {
			id: 'a0000000-0000-4000-8000-000000000005',
			type: 'COURSE_CREATE',
			semesterId: SEM_1,
			beforeCourse: null,
			afterCourse: course(COURSE_2, [adHoc(SCHED_3, COURSE_2)]),
			droppedRecords: [record(SCHED_3, COURSE_2)]
		},
		before: state(),
		after: state({
			courses: [course(COURSE_1, [repeating(SCHED_1, COURSE_1), repeating(SCHED_2, COURSE_1)]), course(COURSE_2, [adHoc(SCHED_3, COURSE_2)])],
			records: [record(SCHED_3, COURSE_2)]
		})
	},
	{
		variant: 'COURSE_UPDATE',
		activity: {
			id: 'a0000000-0000-4000-8000-000000000006',
			type: 'COURSE_UPDATE',
			semesterId: SEM_1,
			beforeCourse: course(COURSE_1, [repeating(SCHED_1, COURSE_1), repeating(SCHED_2, COURSE_1)]),
			afterCourse: course(COURSE_1, [repeating(SCHED_1, COURSE_1)]),
			droppedRecords: [record(SCHED_2)]
		},
		before: state({ records: [record(SCHED_2)] }),
		after: state({
			courses: [course(COURSE_1, [repeating(SCHED_1, COURSE_1)])],
			records: []
		})
	},
	{
		variant: 'COURSE_DELETE',
		activity: {
			id: 'a0000000-0000-4000-8000-000000000007',
			type: 'COURSE_DELETE',
			semesterId: SEM_1,
			beforeCourse: course(COURSE_1, [repeating(SCHED_1, COURSE_1), repeating(SCHED_2, COURSE_1)]),
			afterCourse: null,
			droppedRecords: [record(SCHED_1), record(SCHED_2)]
		},
		before: state({ records: [record(SCHED_1), record(SCHED_2)] }),
		after: state({ courses: [], records: [] })
	},
	{
		variant: 'SEMESTER_CREATE',
		activity: {
			id: 'a0000000-0000-4000-8000-000000000008',
			type: 'SEMESTER_CREATE',
			beforeSemester: null,
			afterSemester: semester(SEM_2, 'Spring'),
			prevActiveSemesterId: SEM_1,
			nextActiveSemesterId: SEM_2
		},
		before: state(),
		after: state({
			semesters: [semester(SEM_2, 'Spring'), semester(SEM_1, 'Autumn')],
			activeSemesterId: SEM_2
		})
	},
	{
		variant: 'SEMESTER_UPDATE',
		activity: {
			id: 'a0000000-0000-4000-8000-000000000009',
			type: 'SEMESTER_UPDATE',
			beforeSemester: semester(SEM_1, 'Autumn'),
			afterSemester: semester(SEM_1, 'Autumn 2026'),
			prevActiveSemesterId: SEM_1,
			nextActiveSemesterId: SEM_1
		},
		before: state(),
		after: state({ semesters: [semester(SEM_1, 'Autumn 2026')] })
	},
	{
		variant: 'SEMESTER_ACTIVATE',
		activity: {
			id: 'a0000000-0000-4000-8000-000000000010',
			type: 'SEMESTER_ACTIVATE',
			beforeSemester: semester(SEM_2, 'Spring'),
			afterSemester: semester(SEM_2, 'Spring'),
			prevActiveSemesterId: SEM_1,
			nextActiveSemesterId: SEM_2
		},
		before: state({ semesters: [semester(SEM_1, 'Autumn'), semester(SEM_2, 'Spring')] }),
		after: state({
			semesters: [semester(SEM_1, 'Autumn'), semester(SEM_2, 'Spring')],
			activeSemesterId: SEM_2
		})
	},
	{
		variant: 'SEMESTER_DELETE',
		activity: {
			id: 'a0000000-0000-4000-8000-000000000011',
			type: 'SEMESTER_DELETE',
			beforeSemester: semester(SEM_1, 'Autumn'),
			afterSemester: null,
			prevActiveSemesterId: SEM_1,
			nextActiveSemesterId: SEM_2
		},
		before: state({ semesters: [semester(SEM_1, 'Autumn'), semester(SEM_2, 'Spring')] }),
		after: state({
			semesters: [semester(SEM_2, 'Spring')],
			activeSemesterId: SEM_2
		})
	},
	{
		variant: 'HOLIDAYS',
		activity: {
			id: 'a0000000-0000-4000-8000-000000000012',
			type: 'HOLIDAYS',
			semesterId: SEM_1,
			startDate: DATE,
			endDate: DATE_2,
			changes: [
				{
					courseId: COURSE_1,
					scheduleId: SCHED_1,
					date: DATE,
					before: recordAt(SCHED_1, DATE, 'ATTENDED'),
					after: recordAt(SCHED_1, DATE, 'CANCELLED')
				},
				{
					courseId: COURSE_1,
					scheduleId: SCHED_2,
					date: DATE_2,
					before: null,
					after: recordAt(SCHED_2, DATE_2, 'CANCELLED')
				}
			]
		},
		before: state({ records: [recordAt(SCHED_1, DATE, 'ATTENDED')] }),
		after: state({
			records: [recordAt(SCHED_1, DATE, 'CANCELLED'), recordAt(SCHED_2, DATE_2, 'CANCELLED')]
		})
	},
	{
		variant: 'LOCATION_ZONE_CREATE',
		activity: {
			id: 'a0000000-0000-4000-8000-000000000013',
			type: 'LOCATION_ZONE_CREATE',
			beforeZone: null,
			afterZone: zone(ZONE_1)
		},
		before: state({ locationZones: [], courseZoneMap: {} }),
		after: state({ locationZones: [zone(ZONE_1)], courseZoneMap: {} })
	},
	{
		variant: 'LOCATION_ZONE_UPDATE',
		activity: {
			id: 'a0000000-0000-4000-8000-000000000014',
			type: 'LOCATION_ZONE_UPDATE',
			beforeZone: zone(ZONE_1, 'CSE Lab 2'),
			afterZone: { ...zone(ZONE_1, 'CSE Lab 3'), radiusMeters: 120, polygon: null }
		},
		before: state({ locationZones: [zone(ZONE_1, 'CSE Lab 2')] }),
		after: state({ locationZones: [{ ...zone(ZONE_1, 'CSE Lab 3'), radiusMeters: 120, polygon: null }] })
	},
	{
		variant: 'LOCATION_ZONE_DELETE',
		activity: {
			id: 'a0000000-0000-4000-8000-000000000015',
			type: 'LOCATION_ZONE_DELETE',
			beforeZone: zone(ZONE_1),
			afterZone: null,
			droppedCourseIds: [COURSE_1]
		},
		before: state({
			locationZones: [zone(ZONE_1)],
			courseZoneMap: { [COURSE_1]: [PRESET_ORION, ZONE_1] }
		}),
		after: state({
			locationZones: [],
			courseZoneMap: { [COURSE_1]: [PRESET_ORION] }
		})
	},
	{
		variant: 'COURSE_LOCATION_ZONES_UPDATE',
		activity: {
			id: 'a0000000-0000-4000-8000-000000000016',
			type: 'COURSE_LOCATION_ZONES_UPDATE',
			semesterId: SEM_1,
			courseId: COURSE_1,
			courseName: 'Mathematics',
			beforeZoneIds: [PRESET_ORION, ZONE_1],
			afterZoneIds: [PRESET_ORION]
		},
		before: state({ courseZoneMap: { [COURSE_1]: [PRESET_ORION, ZONE_1] } }),
		after: state({ courseZoneMap: { [COURSE_1]: [PRESET_ORION] } })
	}
];

describe('Activities.apply — one implementation for every Activity variant', () => {
	it.each(variants)('$variant: redo reaches the after state, undo reaches the before state', ({ activity, before, after }) => {
		expect(Activities.apply(before, activity, 'redo', USER_ID)).toEqual(after);
		expect(Activities.apply(after, activity, 'undo', USER_ID)).toEqual(before);
	});

	it('leaves the input state untouched', () => {
		const input = state();
		const snapshot = structuredClone(input);
		Activities.apply(input, variants[0].activity, 'redo', USER_ID);
		expect(input).toEqual(snapshot);
	});

	it('rejects an unknown Activity type loudly', () => {
		const unknown = { ...variants[0].activity, type: 'MYSTERY' } as unknown as UndoableActivity;
		expect(() => Activities.apply(state(), unknown, 'redo', USER_ID)).toThrow(
			'Unknown Activity type: MYSTERY'
		);
	});

	it('rejects invalid ids loudly', () => {
		const invalidId = { ...variants[0].activity, id: 'not-a-uuid' } as UndoableActivity;
		expect(() => Activities.apply(state(), invalidId, 'redo', USER_ID)).toThrow(
			'Invalid Activity id: not-a-uuid'
		);
	});

	it('rejects an invalid direction loudly', () => {
		expect(() =>
			Activities.apply(state(), variants[0].activity, 'sideways' as 'redo', USER_ID)
		).toThrow('Invalid Activity direction: sideways');
	});
});

describe('Activities.apply — invalid nested ids', () => {
	it.each([
		{
			label: 'Course id inside an afterCourse',
			activity: {
				...variants[4].activity,
				afterCourse: { ...course(COURSE_2, []), id: 'not-a-uuid' }
			},
			message: 'Invalid course id: not-a-uuid'
		},
		{
			label: 'Semester id inside a course',
			activity: {
				...variants[4].activity,
				afterCourse: { ...course(COURSE_2, []), semesterId: 'not-a-uuid' }
			},
			message: 'Invalid course semesterId: not-a-uuid'
		},
		{
			label: 'Schedule id inside a course',
			activity: {
				...variants[4].activity,
				afterCourse: course(COURSE_2, [{ ...adHoc(SCHED_3, COURSE_2), id: 'not-a-uuid' }])
			},
			message: 'Invalid schedule id: not-a-uuid'
		},
		{
			label: 'Schedule courseId',
			activity: {
				...variants[2].activity,
				schedule: { ...adHoc(SCHED_3, COURSE_1), courseId: 'not-a-uuid' }
			},
			message: 'Invalid schedule courseId: not-a-uuid'
		},
		{
			label: 'Semester id inside a Semester Activity',
			activity: {
				...variants[7].activity,
				afterSemester: { ...semester(SEM_2, 'Spring'), id: 'not-a-uuid' }
			},
			message: 'Invalid semester id: not-a-uuid'
		},
		{
			label: 'previous active Semester id',
			activity: { ...variants[9].activity, prevActiveSemesterId: 'not-a-uuid' },
			message: 'Invalid prevActiveSemesterId: not-a-uuid'
		},
		{
			label: 'Course id on a nested Attendance after record',
			activity: {
				...variants[0].activity,
				after: { ...record(SCHED_1), courseId: 'not-a-uuid' }
			},
			message: 'Invalid record courseId: not-a-uuid'
		},
		{
			label: 'Schedule id on a nested Attendance before record',
			activity: {
				...variants[0].activity,
				before: { ...record(SCHED_1), scheduleId: 'not-a-uuid' },
				after: null
			},
			message: 'Invalid record scheduleId: not-a-uuid'
		},
		{
			label: 'Course id on a cancelled Attendance record',
			activity: {
				...variants[1].activity,
				cancelledAfter: { ...recordAt(SCHED_1, DATE, 'CANCELLED'), courseId: 'not-a-uuid' }
			},
			message: 'Invalid record courseId: not-a-uuid'
		}
	])('rejects an invalid $label loudly', ({ activity, message }) => {
		expect(() =>
			Activities.apply(state(), activity as unknown as UndoableActivity, 'redo', USER_ID)
		).toThrow(message);
	});
});
