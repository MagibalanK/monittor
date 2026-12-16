export type AttendanceStatus = 'ATTENDED' | 'ABSENT' | 'OD' | 'CANCELLED';
export type DayOfWeek = 'MON' | 'TUE' | 'WED' | 'THU' | 'FRI' | 'SAT' | 'SUN';
export type ScheduleType = 'REPEATING' | 'AD_HOC';

export interface BunkResult {
	type: 'bunks_left' | 'to_recover';
	count: number;
	impossible?: boolean;
}

export interface CourseCounts {
	attended: number;
	absent: number;
	od: number;
	cancelled: number;
}

export interface CourseStats extends CourseCounts {
	totalPresent: number;
	totalConducted: number;
	percentage: number;
	bunks: BunkResult;
}

export interface AttendanceTimelineRecord {
	date: string;
	status: AttendanceStatus;
	isAdHoc: boolean;
}

export interface TimelinePoint {
	date: string;
	label: string;
	percentage: number;
	attendedCumulative: number;
	conductedCumulative: number;
	status: AttendanceStatus;
	isAdHoc?: boolean;
	isForecast?: boolean;
}

/**
 * Computes attendance percentage rounded to 2 decimal places.
 * Matches SQL query behavior: 0.00 when totalConducted is 0.
 */
export function calculatePercentage(totalPresent: number, totalConducted: number): number {
	if (totalConducted <= 0) return 0;
	return Math.round((totalPresent / totalConducted) * 10000) / 100;
}

/**
 * Calculates how many classes a student can miss ("bunks_left") while staying >= thresholdPercent,
 * or how many consecutive classes must be attended ("to_recover") to reach thresholdPercent.
 */
export function calculateBunks(
	attended: number,
	conducted: number,
	thresholdPercent: number
): BunkResult {
	const safeAttended = Math.max(0, attended);
	const safeConducted = Math.max(0, conducted);
	const clampedThreshold = Math.min(100, Math.max(0, thresholdPercent));

	if (safeConducted === 0) {
		return { type: 'bunks_left', count: 0 };
	}

	if (clampedThreshold <= 0) {
		return { type: 'bunks_left', count: 999 };
	}

	const ratio = clampedThreshold / 100;
	const eps = 1e-9;

	if (clampedThreshold >= 100) {
		if (safeAttended >= safeConducted) {
			return { type: 'bunks_left', count: 0 };
		}
		return { type: 'to_recover', count: 0, impossible: true };
	}

	const meetsThreshold = safeAttended / safeConducted >= ratio - eps;

	if (meetsThreshold) {
		const maxConductedAllowed = Math.floor((safeAttended + eps) / ratio);
		const maxMissable = Math.max(0, maxConductedAllowed - safeConducted);
		return { type: 'bunks_left', count: maxMissable };
	}

	const needed = Math.max(
		1,
		Math.ceil((ratio * safeConducted - safeAttended - eps) / (1 - ratio))
	);
	return { type: 'to_recover', count: needed };
}

/**
 * Computes full course statistics from raw status counts and course preferences.
 */
export function computeCourseStats(
	counts: CourseCounts,
	thresholdPercent: number,
	odIsPresent: boolean
): CourseStats {
	const totalPresent = counts.attended + (odIsPresent ? counts.od : 0);
	const totalConducted = counts.attended + counts.absent + counts.od;
	const percentage = calculatePercentage(totalPresent, totalConducted);
	const bunks = calculateBunks(totalPresent, totalConducted, thresholdPercent);

	return {
		...counts,
		totalPresent,
		totalConducted,
		percentage,
		bunks
	};
}

/**
 * Generates cumulative attendance timeline points sorted chronologically.
 * Excludes CANCELLED slots from conducted denominator.
 * When excludeWeekends is true, weekend records are omitted UNLESS they come from an AD_HOC slot.
 */
export function buildCumulativeTimeline(
	records: AttendanceTimelineRecord[],
	odIsPresent: boolean,
	excludeWeekends: boolean,
	isWeekendDate: (isoDate: string) => boolean,
	formatShortDate: (isoDate: string) => string
): TimelinePoint[] {
	const sorted = [...records]
		.filter((r) => r.status !== 'CANCELLED')
		.filter((r) => !excludeWeekends || r.isAdHoc || !isWeekendDate(r.date))
		.sort((a, b) => a.date.localeCompare(b.date));

	let attendedCumulative = 0;
	let conductedCumulative = 0;
	const points: TimelinePoint[] = [];

	for (const rec of sorted) {
		conductedCumulative += 1;
		if (rec.status === 'ATTENDED' || (rec.status === 'OD' && odIsPresent)) {
			attendedCumulative += 1;
		}
		points.push({
			date: rec.date,
			label: formatShortDate(rec.date),
			percentage: calculatePercentage(attendedCumulative, conductedCumulative),
			attendedCumulative,
			conductedCumulative,
			status: rec.status,
			isAdHoc: rec.isAdHoc
		});
	}

	return points;
}

/**
 * Projects upcoming "what-if" classes onto the current cumulative timeline for Forecast Mode.
 * Assumes planned attended classes are distributed evenly across upcoming classes so the curve is smooth.
 */
export function buildForecastProjection(
	baseAttended: number,
	baseConducted: number,
	upcomingTotal: number,
	upcomingAttended: number
): TimelinePoint[] {
	const safeTotal = Math.max(0, Math.round(upcomingTotal));
	const safeAttended = Math.min(safeTotal, Math.max(0, Math.round(upcomingAttended)));

	if (safeTotal === 0) return [];

	const points: TimelinePoint[] = [];
	let curAttended = baseAttended;
	let curConducted = baseConducted;

	// Distribute upcoming attended classes deterministically via Bresenham-like error accumulation
	let acc = 0;
	for (let step = 1; step <= safeTotal; step++) {
		curConducted += 1;
		acc += safeAttended;
		let stepStatus: AttendanceStatus = 'ABSENT';
		if (acc >= safeTotal) {
			acc -= safeTotal;
			curAttended += 1;
			stepStatus = 'ATTENDED';
		}
		points.push({
			date: `forecast-${step}`,
			label: `+${step}`,
			percentage: calculatePercentage(curAttended, curConducted),
			attendedCumulative: curAttended,
			conductedCumulative: curConducted,
			status: stepStatus,
			isForecast: true
		});
	}

	return points;
}
