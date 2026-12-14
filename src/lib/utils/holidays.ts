import type { AttendanceRecordDTO, RawCourseDTO, SharedCancellationDTO } from '$lib/types';
import {
	addDaysIso,
	getDayOfWeekFromIso,
	isValidIsoDate,
	isWeekendIso,
	parseIsoDateUTC
} from './dates';
import { resolveEffectiveRecords } from './sharedSemester';

export const MAX_HOLIDAY_RANGE_DAYS = 366;
const MS_PER_DAY = 86_400_000;

export interface HolidayTarget {
	courseId: string;
	scheduleId: string;
	date: string;
	before: AttendanceRecordDTO | null;
	alreadySharedCancelled?: boolean;
}

export type HolidayRangePlan =
	| {
			valid: false;
			reason: 'invalid_date' | 'end_before_start' | 'range_too_large';
			dayCount?: number;
			maxDays: number;
	  }
	| {
			valid: true;
			dayCount: number;
			totalScheduledClasses: number;
			alreadyCancelledCount: number;
			targets: HolidayTarget[];
			overwrittenCount: number;
			overwrittenDates: string[];
	  };

/**
 * Counts inclusive calendar days between two valid ISO dates in UTC.
 */
export function countInclusiveDays(startDate: string, endDate: string): number {
	const diffMs = parseIsoDateUTC(endDate).getTime() - parseIsoDateUTC(startDate).getTime();
	return Math.round(diffMs / MS_PER_DAY) + 1;
}

/**
 * Enumerates every inclusive YYYY-MM-DD date from `startDate` through `endDate`.
 */
export function enumerateIsoDateRange(
	startDate: string,
	endDate: string,
	maxDays = MAX_HOLIDAY_RANGE_DAYS
): string[] {
	if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate) || endDate < startDate) {
		return [];
	}
	const dayCount = countInclusiveDays(startDate, endDate);
	if (dayCount > maxDays) return [];
	return Array.from({ length: dayCount }, (_, offset) => addDaysIso(startDate, offset));
}

/**
 * Computes every scheduled class slot in `[startDate, endDate]` that marking
 * holidays will set to `CANCELLED`, plus existing non-cancelled records that will
 * be overwritten.
 */
export function computeHolidayRangePlan(params: {
	startDate: string;
	endDate: string;
	rawCourses: readonly RawCourseDTO[];
	records: readonly AttendanceRecordDTO[];
	sharedCancellations?: readonly SharedCancellationDTO[];
	selectedCourseIds?: ReadonlySet<string>;
	excludeWeekends: boolean;
	maxDays?: number;
}): HolidayRangePlan {
	const {
		startDate,
		endDate,
		rawCourses,
		records,
		sharedCancellations = [],
		selectedCourseIds,
		excludeWeekends,
		maxDays = MAX_HOLIDAY_RANGE_DAYS
	} = params;

	if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate)) {
		return { valid: false, reason: 'invalid_date', maxDays };
	}
	if (endDate < startDate) {
		return { valid: false, reason: 'end_before_start', maxDays };
	}

	const dayCount = countInclusiveDays(startDate, endDate);
	if (dayCount > maxDays) {
		return { valid: false, reason: 'range_too_large', dayCount, maxDays };
	}

	const filteredCourses = selectedCourseIds
		? rawCourses.filter((c) => selectedCourseIds.has(c.id))
		: rawCourses;

	const liveScheduleIds = new Set<string>();
	for (const course of filteredCourses) {
		for (const sched of course.schedules) {
			liveScheduleIds.add(sched.id);
		}
	}

	const personalLookup = new Map<string, AttendanceRecordDTO>();
	for (const rec of records) {
		if (!liveScheduleIds.has(rec.scheduleId)) continue;
		personalLookup.set(`${rec.scheduleId}:${rec.date}`, rec);
	}

	const sharedCancelKeys = new Set<string>();
	for (const sc of sharedCancellations) {
		if (!liveScheduleIds.has(sc.scheduleId)) continue;
		sharedCancelKeys.add(`${sc.scheduleId}:${sc.date}`);
	}

	const effectiveRecords = resolveEffectiveRecords({
		rawCourses: filteredCourses,
		records,
		sharedCancellations
	});
	const effectiveLookup = new Map<string, AttendanceRecordDTO>();
	for (const rec of effectiveRecords) {
		effectiveLookup.set(`${rec.scheduleId}:${rec.date}`, rec);
	}

	const targets: HolidayTarget[] = [];
	const overwrittenDateSet = new Set<string>();
	let totalScheduledClasses = 0;
	let alreadyCancelledCount = 0;
	let overwrittenCount = 0;

	for (let offset = 0; offset < dayCount; offset += 1) {
		const date = addDaysIso(startDate, offset);
		const dayEnum = getDayOfWeekFromIso(date);
		const weekend = isWeekendIso(date);

		for (const course of filteredCourses) {
			for (const sched of course.schedules) {
				const matchesDate =
					(sched.scheduleType === 'REPEATING' && sched.day === dayEnum) ||
					(sched.scheduleType === 'AD_HOC' && sched.specificDate === date);
				if (!matchesDate) continue;

				const key = `${sched.id}:${date}`;
				const effective = effectiveLookup.get(key) ?? null;
				const personalBefore = personalLookup.get(key) ?? null;
				const isAlreadySharedCancelled = sharedCancelKeys.has(key);
				if (
					excludeWeekends &&
					weekend &&
					sched.scheduleType === 'REPEATING' &&
					effective === null &&
					personalBefore === null
				) {
					continue;
				}

				totalScheduledClasses += 1;
				if (effective?.status === 'CANCELLED' && (!sharedCancellations.length || isAlreadySharedCancelled)) {
					alreadyCancelledCount += 1;
					continue;
				}

				targets.push({
					courseId: course.id,
					scheduleId: sched.id,
					date,
					before: personalBefore,
					alreadySharedCancelled: isAlreadySharedCancelled
				});

				if (effective !== null && effective.status !== 'CANCELLED') {
					overwrittenCount += 1;
					overwrittenDateSet.add(date);
				}
			}
		}
	}

	return {
		valid: true,
		dayCount,
		totalScheduledClasses,
		alreadyCancelledCount,
		targets,
		overwrittenCount,
		overwrittenDates: [...overwrittenDateSet]
	};
}
