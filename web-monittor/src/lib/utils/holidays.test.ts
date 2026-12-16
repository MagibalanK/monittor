import { describe, expect, it } from 'vitest';
import type { AttendanceRecordDTO, RawCourseDTO } from '$lib/types';
import {
	computeHolidayRangePlan,
	enumerateIsoDateRange,
	MAX_HOLIDAY_RANGE_DAYS
} from './holidays';

const SEM = '22222222-2222-4222-8222-222222222222';
const COURSE_1 = '44444444-4444-4444-8444-444444444444';
const COURSE_2 = '55555555-5555-4555-8555-555555555555';
const MON_SCHED = '66666666-6666-4666-8666-666666666666';
const TUE_SCHED = '77777777-7777-4777-8777-777777777777';
const SAT_SCHED = '88888888-8888-4888-8888-888888888888';
const COMP_SCHED = '99999999-9999-4999-8999-999999999999';
const UPDATED_AT = '2026-12-10T09:00:00.000Z';

function makeCourses(): RawCourseDTO[] {
	return [
		{
			id: COURSE_1,
			semesterId: SEM,
			name: 'Math',
			color: '#86EFAC',
			iconSvg: 'book-open',
			threshold: 75,
			odIsPresent: false,
			schedules: [
				{
					id: MON_SCHED,
					courseId: COURSE_1,
					scheduleType: 'REPEATING',
					day: 'MON',
					specificDate: null,
					startTime: '09:00',
					endTime: '10:00'
				},
				{
					id: SAT_SCHED,
					courseId: COURSE_1,
					scheduleType: 'REPEATING',
					day: 'SAT',
					specificDate: null,
					startTime: '10:00',
					endTime: '11:00'
				}
			]
		},
		{
			id: COURSE_2,
			semesterId: SEM,
			name: 'Physics',
			color: '#93C5FD',
			iconSvg: 'atom',
			threshold: 75,
			odIsPresent: false,
			schedules: [
				{
					id: TUE_SCHED,
					courseId: COURSE_2,
					scheduleType: 'REPEATING',
					day: 'TUE',
					specificDate: null,
					startTime: '11:00',
					endTime: '12:00'
				},
				{
					id: COMP_SCHED,
					courseId: COURSE_2,
					scheduleType: 'AD_HOC',
					day: null,
					specificDate: '2026-12-12', // Saturday
					startTime: '14:00',
					endTime: '15:00'
				}
			]
		}
	];
}

function makeRecord(
	scheduleId: string,
	courseId: string,
	date: string,
	status: AttendanceRecordDTO['status']
): AttendanceRecordDTO {
	return { courseId, scheduleId, date, status, updatedAt: UPDATED_AT };
}

describe('enumerateIsoDateRange', () => {
	it('returns inclusive dates for valid ranges and empty for invalid ranges', () => {
		expect(enumerateIsoDateRange('2026-12-14', '2026-12-16')).toEqual([
			'2026-12-14',
			'2026-12-15',
			'2026-12-16'
		]);
		expect(enumerateIsoDateRange('2026-12-14', '2026-12-14')).toEqual(['2026-12-14']);
		expect(enumerateIsoDateRange('2026-12-16', '2026-12-14')).toEqual([]);
		expect(enumerateIsoDateRange('2026-02-30', '2026-03-01')).toEqual([]);
	});
});

describe('computeHolidayRangePlan', () => {
	it('rejects invalid dates, inverted ranges, and oversized ranges', () => {
		const rawCourses = makeCourses();
		expect(
			computeHolidayRangePlan({
				startDate: '2026-02-30',
				endDate: '2026-03-02',
				rawCourses,
				records: [],
				excludeWeekends: true
			})
		).toMatchObject({ valid: false, reason: 'invalid_date' });

		expect(
			computeHolidayRangePlan({
				startDate: '2026-12-16',
				endDate: '2026-12-14',
				rawCourses,
				records: [],
				excludeWeekends: true
			})
		).toMatchObject({ valid: false, reason: 'end_before_start' });

		expect(
			computeHolidayRangePlan({
				startDate: '2026-01-01',
				endDate: '2027-01-10',
				rawCourses,
				records: [],
				excludeWeekends: true
			})
		).toMatchObject({ valid: false, reason: 'range_too_large', maxDays: MAX_HOLIDAY_RANGE_DAYS });
	});

	it('collects scheduled repeating and ad-hoc classes while respecting excludeWeekends', () => {
		const rawCourses = makeCourses();
		// 2026-12-12 (Sat) to 2026-12-15 (Tue)
		const excludedPlan = computeHolidayRangePlan({
			startDate: '2026-12-12',
			endDate: '2026-12-15',
			rawCourses,
			records: [],
			excludeWeekends: true
		});
		expect(excludedPlan).toMatchObject({
			valid: true,
			dayCount: 4,
			totalScheduledClasses: 3, // Sat comp + Mon + Tue (Sat repeating omitted)
			alreadyCancelledCount: 0,
			overwrittenCount: 0,
			overwrittenDates: []
		});
		if (!excludedPlan.valid) throw new Error('expected valid plan');
		expect(excludedPlan.targets.map((t) => `${t.scheduleId}:${t.date}`)).toEqual([
			`${COMP_SCHED}:2026-12-12`,
			`${MON_SCHED}:2026-12-14`,
			`${TUE_SCHED}:2026-12-15`
		]);

		const includedPlan = computeHolidayRangePlan({
			startDate: '2026-12-12',
			endDate: '2026-12-15',
			rawCourses,
			records: [],
			excludeWeekends: false
		});
		if (!includedPlan.valid) throw new Error('expected valid plan');
		expect(includedPlan.totalScheduledClasses).toBe(4);
		expect(includedPlan.targets.map((t) => `${t.scheduleId}:${t.date}`)).toEqual([
			`${SAT_SCHED}:2026-12-12`,
			`${COMP_SCHED}:2026-12-12`,
			`${MON_SCHED}:2026-12-14`,
			`${TUE_SCHED}:2026-12-15`
		]);
	});

	it('skips already-cancelled classes and reports non-cancelled existing records for overwrite warning', () => {
		const rawCourses = makeCourses();
		const records: AttendanceRecordDTO[] = [
			makeRecord(MON_SCHED, COURSE_1, '2026-12-14', 'ATTENDED'),
			makeRecord(TUE_SCHED, COURSE_2, '2026-12-15', 'CANCELLED'),
			// Even with excludeWeekends=true, an already-marked weekend repeating record is surfaced & overwritten
			makeRecord(SAT_SCHED, COURSE_1, '2026-12-12', 'OD'),
			// Orphaned record for unknown schedule should be ignored
			makeRecord('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', COURSE_1, '2026-12-14', 'ABSENT')
		];

		const plan = computeHolidayRangePlan({
			startDate: '2026-12-12',
			endDate: '2026-12-15',
			rawCourses,
			records,
			excludeWeekends: true
		});

		if (!plan.valid) throw new Error('expected valid plan');
		expect(plan.totalScheduledClasses).toBe(4);
		expect(plan.alreadyCancelledCount).toBe(1);
		expect(plan.targets).toHaveLength(3);
		expect(plan.overwrittenCount).toBe(2);
		expect(plan.overwrittenDates).toEqual(['2026-12-12', '2026-12-14']);
	});

	it('filters to selectedCourseIds and treats sharedCancellations as already cancelled unless overridden', () => {
		const rawCourses = makeCourses();
		const plan = computeHolidayRangePlan({
			startDate: '2026-12-12',
			endDate: '2026-12-15',
			rawCourses,
			records: [],
			sharedCancellations: [
				{
					courseId: COURSE_1,
					scheduleId: MON_SCHED,
					date: '2026-12-14',
					updatedAt: UPDATED_AT
				}
			],
			excludeWeekends: true,
			selectedCourseIds: new Set([COURSE_1])
		});

		if (!plan.valid) throw new Error('expected valid plan');
		// Only Math (COURSE_1) on Mon is in range with excludeWeekends=true, and it is already shared-cancelled
		expect(plan.totalScheduledClasses).toBe(1);
		expect(plan.alreadyCancelledCount).toBe(1);
		expect(plan.targets).toEqual([]);
	});
});
