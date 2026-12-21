import { describe, expect, it } from 'vitest';
import { Activities, type ActivitiesState } from '$lib/activities';
import { createServerActivitiesAdapter } from '$lib/activities/server';
import type {
	AttendanceRecordDTO,
	ClassNoteDTO,
	DayNoteDTO,
	LocationZoneDTO,
	RawCourseDTO,
	ScheduleSlotDTO,
	SemesterDTO
} from '$lib/types';
import { extractPresetKey, isPresetZoneId } from '$lib/locationPresets';
import type { ActivityDirection, UndoableActivity } from '$lib/types/history';
import { planActivityStep } from '$lib/activities';
import { applyActivityStep, type IdScope, type StepPlan } from './activityStep';
import { createFakeExecutor, type FakeExecutor } from './writes/testUtils';

const USER = '11111111-1111-4111-8111-111111111111';
const SEM_1 = '22222222-2222-4222-8222-222222222222';
const SEM_2 = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const COURSE_1 = '44444444-4444-4444-8444-444444444444';
const COURSE_2 = '55555555-5555-4555-8555-555555555555';
const COURSE_3 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SCHED_1 = '66666666-6666-4666-8666-666666666666';
const SCHED_2 = '77777777-7777-4777-8777-777777777777';
const SCHED_3 = '88888888-8888-4888-8888-888888888888';
const SCHED_4 = '99999999-9999-4999-8999-999999999999';
const SCHED_5 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const ZONE_1 = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const PRESET_ORION = 'preset:nitt_orion';
const PRESET_LOGOS = 'preset:nitt_logos';
const DATE = '2026-11-26';
const DATE_2 = '2026-11-27';
const UPDATED_AT = '2026-11-26T09:00:00.000Z';

const SEMESTER_IDS = new Set([SEM_1, SEM_2]);
const COURSE_IDS = new Set([COURSE_1, COURSE_2, COURSE_3]);
const SCHEDULE_IDS = new Set([SCHED_1, SCHED_2, SCHED_3, SCHED_4, SCHED_5]);
const ZONE_IDS = new Set([ZONE_1]);
const PRESET_KEYS = new Set(['nitt_orion', 'nitt_logos']);
const DATE_VALUES = new Set([DATE, DATE_2]);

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

function noteAt(
	scheduleId: string,
	date = DATE,
	note = 'Bring calculator',
	courseId = COURSE_1
): ClassNoteDTO {
	return { courseId, scheduleId, date, note, updatedAt: UPDATED_AT };
}

function dayNoteAt(date = DATE, note = 'Holiday', semesterId = SEM_1): DayNoteDTO {
	return { semesterId, date, note, updatedAt: UPDATED_AT };
}

function recordAt(
	scheduleId: string,
	date = DATE,
	status: AttendanceRecordDTO['status'] = 'ATTENDED',
	courseId = COURSE_1
): AttendanceRecordDTO {
	return { courseId, scheduleId, date, status, updatedAt: UPDATED_AT };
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

function locationZone(id: string, name = 'CSE Lab 2'): LocationZoneDTO {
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

const importedCourse = course(COURSE_2, [repeating(SCHED_4, COURSE_2)]);
const importedCourse2 = { ...course(COURSE_3, [adHoc(SCHED_5, COURSE_3)]), name: 'Chemistry' };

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
			after: recordAt(SCHED_1)
		},
		before: state(),
		after: state({ records: [recordAt(SCHED_1)] })
	},
	{
		variant: 'ATTENDANCE change',
		activity: {
			id: 'a0000000-0000-4000-8000-00000000000d',
			type: 'ATTENDANCE',
			semesterId: SEM_1,
			courseId: COURSE_1,
			scheduleId: SCHED_1,
			date: DATE,
			before: recordAt(SCHED_1, DATE, 'ABSENT'),
			after: recordAt(SCHED_1, DATE, 'ATTENDED')
		},
		before: state({ records: [recordAt(SCHED_1, DATE, 'ABSENT')] }),
		after: state({ records: [recordAt(SCHED_1, DATE, 'ATTENDED')] })
	},
	{
		variant: 'ATTENDANCE clear',
		activity: {
			id: 'a0000000-0000-4000-8000-00000000000e',
			type: 'ATTENDANCE',
			semesterId: SEM_1,
			courseId: COURSE_1,
			scheduleId: SCHED_1,
			date: DATE,
			before: recordAt(SCHED_1),
			after: null
		},
		before: state({ records: [recordAt(SCHED_1)] }),
		after: state()
	},
	{
		variant: 'CLASS_NOTE add',
		activity: {
			id: 'a0000000-0000-4000-8000-000000000012',
			type: 'CLASS_NOTE',
			semesterId: SEM_1,
			courseId: COURSE_1,
			scheduleId: SCHED_1,
			date: DATE,
			before: null,
			after: noteAt(SCHED_1)
		},
		before: state({ notes: [] }),
		after: state({ notes: [noteAt(SCHED_1)] })
	},
	{
		variant: 'CLASS_NOTE update',
		activity: {
			id: 'a0000000-0000-4000-8000-000000000013',
			type: 'CLASS_NOTE',
			semesterId: SEM_1,
			courseId: COURSE_1,
			scheduleId: SCHED_1,
			date: DATE,
			before: noteAt(SCHED_1, DATE, 'Draft 1'),
			after: noteAt(SCHED_1, DATE, 'Draft 2')
		},
		before: state({ notes: [noteAt(SCHED_1, DATE, 'Draft 1')] }),
		after: state({ notes: [noteAt(SCHED_1, DATE, 'Draft 2')] })
	},
	{
		variant: 'CLASS_NOTE clear',
		activity: {
			id: 'a0000000-0000-4000-8000-000000000014',
			type: 'CLASS_NOTE',
			semesterId: SEM_1,
			courseId: COURSE_1,
			scheduleId: SCHED_1,
			date: DATE,
			before: noteAt(SCHED_1),
			after: null
		},
		before: state({ notes: [noteAt(SCHED_1)] }),
		after: state({ notes: [] })
	},
	{
		variant: 'DAY_NOTE add',
		activity: {
			id: 'a0000000-0000-4000-8000-000000000015',
			type: 'DAY_NOTE',
			semesterId: SEM_1,
			date: DATE,
			before: null,
			after: dayNoteAt(DATE)
		},
		before: state({ dayNotes: [] }),
		after: state({ dayNotes: [dayNoteAt(DATE)] })
	},
	{
		variant: 'DAY_NOTE update',
		activity: {
			id: 'a0000000-0000-4000-8000-000000000016',
			type: 'DAY_NOTE',
			semesterId: SEM_1,
			date: DATE,
			before: dayNoteAt(DATE, 'Draft 1'),
			after: dayNoteAt(DATE, 'Draft 2')
		},
		before: state({ dayNotes: [dayNoteAt(DATE, 'Draft 1')] }),
		after: state({ dayNotes: [dayNoteAt(DATE, 'Draft 2')] })
	},
	{
		variant: 'DAY_NOTE clear',
		activity: {
			id: 'a0000000-0000-4000-8000-000000000017',
			type: 'DAY_NOTE',
			semesterId: SEM_1,
			date: DATE,
			before: dayNoteAt(DATE),
			after: null
		},
		before: state({ dayNotes: [dayNoteAt(DATE)] }),
		after: state({ dayNotes: [] })
	},
	{
		variant: 'DAY_BULK_ATTENDANCE mark',
		activity: {
			id: 'a0000000-0000-4000-8000-000000000018',
			type: 'DAY_BULK_ATTENDANCE',
			semesterId: SEM_1,
			date: DATE,
			changes: [
				{
					courseId: COURSE_1,
					scheduleId: SCHED_1,
					date: DATE,
					before: null,
					after: recordAt(SCHED_1, DATE, 'ATTENDED')
				},
				{
					courseId: COURSE_1,
					scheduleId: SCHED_2,
					date: DATE,
					before: recordAt(SCHED_2, DATE, 'ABSENT'),
					after: recordAt(SCHED_2, DATE, 'ATTENDED')
				}
			]
		},
		before: state({ records: [recordAt(SCHED_2, DATE, 'ABSENT')] }),
		after: state({
			records: [recordAt(SCHED_1, DATE, 'ATTENDED'), recordAt(SCHED_2, DATE, 'ATTENDED')]
		})
	},
	{
		variant: 'DAY_BULK_ATTENDANCE clear',
		activity: {
			id: 'a0000000-0000-4000-8000-000000000019',
			type: 'DAY_BULK_ATTENDANCE',
			semesterId: SEM_1,
			date: DATE,
			changes: [
				{
					courseId: COURSE_1,
					scheduleId: SCHED_1,
					date: DATE,
					before: recordAt(SCHED_1, DATE, 'ATTENDED'),
					after: null
				}
			]
		},
		before: state({ records: [recordAt(SCHED_1, DATE, 'ATTENDED')] }),
		after: state({ records: [] })
	},
	{
		variant: 'HOLIDAYS',
		activity: {
			id: 'a0000000-0000-4000-8000-00000000001a',
			type: 'HOLIDAYS',
			semesterId: SEM_1,
			startDate: DATE,
			endDate: DATE_2,
			changes: [
				{
					courseId: COURSE_1,
					scheduleId: SCHED_1,
					date: DATE,
					before: null,
					after: recordAt(SCHED_1, DATE, 'CANCELLED')
				},
				{
					courseId: COURSE_1,
					scheduleId: SCHED_2,
					date: DATE_2,
					before: recordAt(SCHED_2, DATE_2, 'ATTENDED'),
					after: recordAt(SCHED_2, DATE_2, 'CANCELLED')
				}
			]
		},
		before: state({ records: [recordAt(SCHED_2, DATE_2, 'ATTENDED')] }),
		after: state({
			records: [recordAt(SCHED_1, DATE, 'CANCELLED'), recordAt(SCHED_2, DATE_2, 'CANCELLED')]
		})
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
			records: [recordAt(SCHED_3)]
		},
		before: state(),
		after: state({
			courses: [course(COURSE_1, [repeating(SCHED_1, COURSE_1), repeating(SCHED_2, COURSE_1), adHoc(SCHED_3, COURSE_1)])],
			records: [recordAt(SCHED_3)]
		})
	},
	{
		variant: 'COMP_DELETE',
		activity: {
			id: 'a0000000-0000-4000-8000-000000000004',
			type: 'COMP_DELETE',
			semesterId: SEM_1,
			schedule: adHoc(SCHED_3, COURSE_1),
			records: [recordAt(SCHED_3)]
		},
		before: state({
			courses: [course(COURSE_1, [repeating(SCHED_1, COURSE_1), repeating(SCHED_2, COURSE_1), adHoc(SCHED_3, COURSE_1)])],
			records: [recordAt(SCHED_3, DATE_2, 'ABSENT'), recordAt(SCHED_3)]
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
			droppedRecords: [recordAt(SCHED_3, DATE, 'ATTENDED', COURSE_2)]
		},
		before: state(),
		after: state({
			courses: [course(COURSE_1, [repeating(SCHED_1, COURSE_1), repeating(SCHED_2, COURSE_1)]), course(COURSE_2, [adHoc(SCHED_3, COURSE_2)])],
			records: [recordAt(SCHED_3, DATE, 'ATTENDED', COURSE_2)]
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
			droppedRecords: [recordAt(SCHED_2)]
		},
		before: state({ records: [recordAt(SCHED_2)] }),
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
			droppedRecords: [recordAt(SCHED_1), recordAt(SCHED_2)]
		},
		before: state({ records: [recordAt(SCHED_1), recordAt(SCHED_2)] }),
		after: state({ courses: [], records: [] })
	},
	{
		variant: 'COURSES_IMPORT',
		activity: {
			id: 'a0000000-0000-4000-8000-00000000000c',
			type: 'COURSES_IMPORT',
			semesterId: SEM_1,
			courses: [importedCourse, importedCourse2]
		},
		before: state(),
		after: state({
			courses: [course(COURSE_1, [repeating(SCHED_1, COURSE_1), repeating(SCHED_2, COURSE_1)]), importedCourse, importedCourse2],
			records: [recordAt(SCHED_4, DATE, 'ATTENDED', COURSE_2)]
		})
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
		variant: 'LOCATION_ZONE_CREATE',
		activity: {
			id: 'a0000000-0000-4000-8000-000000000013',
			type: 'LOCATION_ZONE_CREATE',
			beforeZone: null,
			afterZone: locationZone(ZONE_1)
		},
		before: state({ locationZones: [], courseZoneMap: {} }),
		after: state({ locationZones: [locationZone(ZONE_1)], courseZoneMap: {} })
	},
	{
		variant: 'LOCATION_ZONE_UPDATE',
		activity: {
			id: 'a0000000-0000-4000-8000-000000000014',
			type: 'LOCATION_ZONE_UPDATE',
			beforeZone: locationZone(ZONE_1, 'CSE Lab 2'),
			afterZone: { ...locationZone(ZONE_1, 'CSE Lab 3'), radiusMeters: 120, polygon: null }
		},
		before: state({ locationZones: [locationZone(ZONE_1, 'CSE Lab 2')], courseZoneMap: {} }),
		after: state({
			locationZones: [{ ...locationZone(ZONE_1, 'CSE Lab 3'), radiusMeters: 120, polygon: null }],
			courseZoneMap: {}
		})
	},
	{
		variant: 'LOCATION_ZONE_DELETE',
		activity: {
			id: 'a0000000-0000-4000-8000-000000000015',
			type: 'LOCATION_ZONE_DELETE',
			beforeZone: locationZone(ZONE_1),
			afterZone: null,
			droppedCourseIds: [COURSE_1]
		},
		before: state({
			locationZones: [locationZone(ZONE_1)],
			courseZoneMap: { [COURSE_1]: [ZONE_1, PRESET_ORION] }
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
			beforeZoneIds: [PRESET_ORION, ZONE_1],
			afterZoneIds: [PRESET_ORION, PRESET_LOGOS]
		},
		before: state({
			locationZones: [locationZone(ZONE_1)],
			courseZoneMap: { [COURSE_1]: [PRESET_ORION, ZONE_1] }
		}),
		after: state({
			locationZones: [locationZone(ZONE_1)],
			courseZoneMap: { [COURSE_1]: [PRESET_ORION, PRESET_LOGOS] }
		})
	}
];

function dbFor(source: ActivitiesState): FakeExecutor {
	return createFakeExecutor({
		rows: {
			users: [{ id: USER, activeSemesterId: source.activeSemesterId, dauthId: 'dauth-test-user' }],
			semesters: source.semesters.map((s, index) => ({
				...s,
				userId: USER,
				createdAt: new Date(`2026-01-0${index + 1}T00:00:00.000Z`),
				deletedAt: null
			})),
			courses: source.courses.map((c) => ({
				...c,
				threshold: String(c.threshold),
				deletedAt: null
			})),
			classSchedules: source.courses.flatMap((c) =>
				c.schedules.map((slot) => ({ ...slot, deletedAt: null }))
			),
			attendanceRecords: source.records.map((r) => ({
				...r,
				updatedAt: new Date(r.updatedAt),
				deletedAt: null
			})),
			classNotes: (source.notes ?? []).map((n) => ({
				...n,
				updatedAt: new Date(n.updatedAt),
				deletedAt: null
			})),
			dayNotes: (source.dayNotes ?? []).map((n) => ({
				...n,
				updatedAt: new Date(n.updatedAt),
				deletedAt: null
			})),
			userLocationZones: (source.locationZones ?? []).map((z) => ({
				...z,
				deletedAt: null,
				updatedAt: new Date(UPDATED_AT)
			})),
			courseLocationZones: Object.entries(source.courseZoneMap ?? {}).flatMap(
				([courseId, zoneIds]) =>
					zoneIds.map((targetId) => ({
						userId: USER,
						courseId,
						presetKey: isPresetZoneId(targetId) ? extractPresetKey(targetId) : null,
						zoneId: isPresetZoneId(targetId) ? null : targetId
					}))
			)
		},
		// The ownership pre-checks only look for foreign rows; none are seeded.
		joinedRows: {
			semesters: [],
			courses: [],
			classSchedules: [],
			attendanceRecords: [],
			classNotes: [],
			dayNotes: [],
			userLocationZones: []
		}
	});
}

interface NormalizedOp {
	kind: string;
	table: string;
	values: Record<string, unknown>;
	targets?: string[];
}

function normalizedValues(values: Record<string, unknown>): Record<string, unknown> {
	const result: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(values)) {
		result[key] = value instanceof Date ? 'TIMESTAMP' : value;
	}
	return result;
}

function targetsOf(db: FakeExecutor, table: string, where: unknown): string[] {
	if (table === 'users') return [];
	const params = db.params(where);
	const targets: string[] = [];
	for (const param of params) {
		if (typeof param !== 'string') continue;
		if (table === 'semesters' && SEMESTER_IDS.has(param)) targets.push(param);
		else if (table === 'courses' && COURSE_IDS.has(param)) targets.push(param);
		else if (table === 'classSchedules' && SCHEDULE_IDS.has(param)) targets.push(param);
		else if (
			(table === 'attendanceRecords' || table === 'classNotes') &&
			(SCHEDULE_IDS.has(param) || DATE_VALUES.has(param))
		) {
			targets.push(param);
		} else if (table === 'dayNotes' && (SEMESTER_IDS.has(param) || DATE_VALUES.has(param))) {
			targets.push(param);
		} else if (table === 'userLocationZones' && ZONE_IDS.has(param)) {
			targets.push(param);
		} else if (
			table === 'courseLocationZones' &&
			(COURSE_IDS.has(param) || ZONE_IDS.has(param) || PRESET_KEYS.has(param))
		) {
			targets.push(param);
		}
	}
	return targets.sort();
}

function capturedWrites(db: FakeExecutor): NormalizedOp[] {
	const ops: NormalizedOp[] = [];
	for (const insert of db.inserts) {
		ops.push({ kind: 'insert', table: insert.table, values: normalizedValues(insert.values) });
	}
	for (const update of db.updates) {
		if (update.table === 'activityLogs') continue;
		ops.push({
			kind: 'update',
			table: update.table,
			values: normalizedValues(update.values),
			targets: targetsOf(db, update.table, update.where)
		});
	}
	for (const del of db.deletes) {
		ops.push({
			kind: 'delete',
			table: del.table,
			values: {},
			targets: targetsOf(db, del.table, del.where)
		});
	}
	return ops.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
}

function activeSemesterId(db: FakeExecutor): string | null | undefined {
	return db.updates.find((update) => update.table === 'users')?.values
		.activeSemesterId as string | null | undefined;
}

async function oldPath(
	source: ActivitiesState,
	activity: UndoableActivity,
	direction: ActivityDirection
): Promise<FakeExecutor> {
	const db = dbFor(source);
	const adapter = createServerActivitiesAdapter({ userId: USER, executor: db.executor });
	const state = await adapter.load();
	await adapter.commit(Activities.apply(state, activity, direction, USER));
	return db;
}

async function newPath(
	source: ActivitiesState,
	activity: UndoableActivity,
	direction: ActivityDirection
): Promise<FakeExecutor> {
	const db = dbFor(source);
	await applyActivityStep(USER, activity, direction, db.executor);
	return db;
}

function planToWrites(plan: StepPlan): NormalizedOp[] {
	const ops: NormalizedOp[] = [];
	for (const s of plan.semesters.upserts) {
		ops.push({
			kind: 'insert',
			table: 'semesters',
			values: { id: s.id, userId: USER, name: s.name, startDate: s.startDate, endDate: s.endDate, deletedAt: null }
		});
	}
	if (plan.semesters.softDeletes.length > 0) {
		ops.push({
			kind: 'update',
			table: 'semesters',
			values: { deletedAt: 'TIMESTAMP' },
			targets: [...plan.semesters.softDeletes].sort()
		});
	}
	for (const c of plan.courses.upserts) {
		ops.push({
			kind: 'insert',
			table: 'courses',
			values: {
				id: c.id,
				semesterId: c.semesterId,
				name: c.name,
				description: c.description ?? null,
				color: c.color,
				iconSvg: c.iconSvg ?? 'book-open',
				threshold: Number(c.threshold ?? 75).toFixed(2),
				odIsPresent: c.odIsPresent,
				deletedAt: null
			}
		});
	}
	if (plan.courses.softDeletes.length > 0) {
		ops.push({
			kind: 'update',
			table: 'courses',
			values: { deletedAt: 'TIMESTAMP' },
			targets: [...plan.courses.softDeletes].sort()
		});
	}
	for (const s of plan.schedules.upserts) {
		ops.push({
			kind: 'insert',
			table: 'classSchedules',
			values: {
				id: s.id,
				courseId: s.courseId,
				scheduleType: s.scheduleType,
				day: s.day,
				specificDate: s.specificDate,
				startTime: s.startTime,
				endTime: s.endTime,
				deletedAt: null
			}
		});
	}
	if (plan.schedules.softDeletes.length > 0) {
		ops.push({
			kind: 'update',
			table: 'classSchedules',
			values: { deletedAt: 'TIMESTAMP' },
			targets: [...plan.schedules.softDeletes].sort()
		});
	}
	for (const r of plan.records.upserts) {
		ops.push({
			kind: 'insert',
			table: 'attendanceRecords',
			values: {
				userId: USER,
				courseId: r.courseId,
				scheduleId: r.scheduleId,
				date: r.date,
				status: r.status,
				clearedOverride: Boolean(r.clearedOverride),
				deletedAt: null,
				updatedAt: 'TIMESTAMP'
			}
		});
	}
	for (const r of plan.records.softDeletes) {
		ops.push({
			kind: 'update',
			table: 'attendanceRecords',
			values: { clearedOverride: false, deletedAt: 'TIMESTAMP', updatedAt: 'TIMESTAMP' },
			targets: [r.scheduleId, r.date].sort()
		});
	}
	for (const n of plan.notes?.upserts ?? []) {
		ops.push({
			kind: 'insert',
			table: 'classNotes',
			values: {
				userId: USER,
				courseId: n.courseId,
				scheduleId: n.scheduleId,
				date: n.date,
				note: n.note,
				deletedAt: null,
				updatedAt: 'TIMESTAMP'
			}
		});
	}
	for (const n of plan.notes?.softDeletes ?? []) {
		ops.push({
			kind: 'update',
			table: 'classNotes',
			values: { deletedAt: 'TIMESTAMP', updatedAt: 'TIMESTAMP' },
			targets: [n.scheduleId, n.date].sort()
		});
	}
	for (const n of plan.dayNotes?.upserts ?? []) {
		ops.push({
			kind: 'insert',
			table: 'dayNotes',
			values: {
				userId: USER,
				semesterId: n.semesterId,
				date: n.date,
				note: n.note,
				deletedAt: null,
				updatedAt: 'TIMESTAMP'
			}
		});
	}
	for (const n of plan.dayNotes?.softDeletes ?? []) {
		ops.push({
			kind: 'update',
			table: 'dayNotes',
			values: { deletedAt: 'TIMESTAMP', updatedAt: 'TIMESTAMP' },
			targets: [n.semesterId, n.date].sort()
		});
	}
	for (const z of plan.locationZones?.upserts ?? []) {
		ops.push({
			kind: 'insert',
			table: 'userLocationZones',
			values: {
				id: z.id,
				userId: USER,
				name: z.name,
				latitude: z.latitude,
				longitude: z.longitude,
				radiusMeters: z.radiusMeters,
				polygon: z.polygon ?? null,
				deletedAt: null,
				updatedAt: 'TIMESTAMP'
			}
		});
	}
	if ((plan.locationZones?.softDeletes.length ?? 0) > 0) {
		ops.push({
			kind: 'update',
			table: 'userLocationZones',
			values: { deletedAt: 'TIMESTAMP', updatedAt: 'TIMESTAMP' },
			targets: [...plan.locationZones!.softDeletes].sort()
		});
	}
	if ((plan.courseLocationZones?.clearZoneIds.length ?? 0) > 0) {
		ops.push({
			kind: 'delete',
			table: 'courseLocationZones',
			values: {},
			targets: [...plan.courseLocationZones!.clearZoneIds].sort()
		});
	}
	for (const d of plan.courseLocationZones?.deletes ?? []) {
		const target = isPresetZoneId(d.targetId)
			? extractPresetKey(d.targetId)!
			: d.targetId;
		ops.push({
			kind: 'delete',
			table: 'courseLocationZones',
			values: {},
			targets: [d.courseId, target].sort()
		});
	}
	for (const i of plan.courseLocationZones?.inserts ?? []) {
		const isPreset = isPresetZoneId(i.targetId);
		ops.push({
			kind: 'insert',
			table: 'courseLocationZones',
			values: {
				userId: USER,
				courseId: i.courseId,
				presetKey: isPreset ? extractPresetKey(i.targetId) : null,
				zoneId: isPreset ? null : i.targetId
			}
		});
	}
	if (plan.activeSemesterId !== undefined) {
		ops.push({
			kind: 'update',
			table: 'users',
			values: { activeSemesterId: plan.activeSemesterId },
			targets: []
		});
	}
	return ops.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
}

describe('targeted Activity step matches the adapter + diff write seam', () => {
	it.each(variants)('$variant agrees on every write in both directions', async ({ activity, before, after }) => {
		for (const direction of ['redo', 'undo'] as const) {
			const source = direction === 'redo' ? before : after;
			const oldDb = await oldPath(source, activity, direction);
			const newDb = await newPath(source, activity, direction);

			const oldWrites = capturedWrites(oldDb);
			const scope: IdScope = {
				semesterIds: new Set<string>(),
				courseIds: new Set<string>(),
				scheduleIds: new Set<string>()
			};
			const plan = planActivityStep(activity, direction, undefined, scope).plan;
			if (activity.type === 'COURSES_IMPORT' && direction === 'undo') {
				for (const rec of source.records) {
					if (scope.courseIds.has(rec.courseId)) {
						plan.records.softDeletes.push({ scheduleId: rec.scheduleId, date: rec.date });
					}
				}
				for (const note of source.notes ?? []) {
					if (scope.courseIds.has(note.courseId)) {
						plan.notes?.softDeletes.push({ scheduleId: note.scheduleId, date: note.date });
					}
				}
			}
			const newWrites = planToWrites(plan);

			expect(oldWrites.length, `${activity.type} ${direction} has writes to compare`).toBeGreaterThan(0);
			for (const op of oldWrites) {
				if (op.kind === 'update' && op.table !== 'users') {
					expect(op.targets?.length, `${activity.type} ${direction} update targets`).toBeGreaterThan(0);
				}
			}
			expect(newWrites, `${activity.type} ${direction} writes`).toEqual(oldWrites);
			expect(plan.activeSemesterId, `${activity.type} ${direction} active Semester`).toBe(
				activeSemesterId(oldDb)
			);
			expect(newDb.transactions).toBe(0);
			expect(newDb.executions).toHaveLength(1);
			const [{ sql }] = newDb.executions;
			if (plan.semesters.upserts.length > 0) expect(sql).toContain('sem_upserts AS');
			if (plan.semesters.softDeletes.length > 0) expect(sql).toContain('sem_deletes AS');
			if (plan.courses.upserts.length > 0) expect(sql).toContain('course_upserts AS');
			if (plan.courses.softDeletes.length > 0) expect(sql).toContain('course_deletes AS');
			if (plan.schedules.upserts.length > 0) expect(sql).toContain('sched_upserts AS');
			if (plan.schedules.softDeletes.length > 0) expect(sql).toContain('sched_deletes AS');
			if (plan.records.upserts.length > 0) expect(sql).toContain('rec_upserts AS');
			if (activity.type === 'COURSES_IMPORT' && direction === 'undo') {
				expect(sql).toContain('rec_import_deletes AS');
				expect(sql).toContain('note_import_deletes AS');
			} else if (plan.records.softDeletes.length > 0) {
				expect(sql).toContain('rec_deletes AS');
			}
			if ((plan.notes?.upserts.length ?? 0) > 0) expect(sql).toContain('note_upserts AS');
			if (!(activity.type === 'COURSES_IMPORT' && direction === 'undo') && (plan.notes?.softDeletes.length ?? 0) > 0) {
				expect(sql).toContain('note_deletes AS');
			}
			if ((plan.dayNotes?.upserts.length ?? 0) > 0) expect(sql).toContain('day_note_upserts AS');
			if ((plan.dayNotes?.softDeletes.length ?? 0) > 0) expect(sql).toContain('day_note_deletes AS');
			if ((plan.locationZones?.upserts.length ?? 0) > 0) expect(sql).toContain('loc_upserts AS');
			if ((plan.locationZones?.softDeletes.length ?? 0) > 0) expect(sql).toContain('loc_deletes AS');
			if ((plan.courseLocationZones?.clearZoneIds.length ?? 0) > 0) expect(sql).toContain('loc_binding_clears AS');
			if ((plan.courseLocationZones?.deletes.length ?? 0) > 0) expect(sql).toContain('course_loc_deletes AS');
			if ((plan.courseLocationZones?.inserts.length ?? 0) > 0) expect(sql).toContain('course_loc_inserts AS');
			if (plan.activeSemesterId !== undefined) expect(sql).toContain('set_active AS');
			expect(sql).toContain('mark_log AS');
		}
	});
});
