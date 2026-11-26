import type { CourseDTO } from '$lib/types';
import {
	buildCumulativeTimeline,
	buildForecastProjection,
	computeCourseStats,
	type CourseStats,
	type TimelinePoint
} from '$lib/utils/calculations';
import { formatShortDate, isWeekendIso } from '$lib/utils/dates';

/** Inputs a caller supplies to a Forecast projection. */
export interface ForecastInput {
	course: CourseDTO;
	simTotal: number;
	simAttended: number;
	/** The one effective OD rule, already resolved by the caller. */
	includeOd: boolean;
	excludeWeekends: boolean;
}

/** Everything the caller needs to display a Forecast without re-deriving it. */
export interface ForecastResult {
	/** Stats of the saved course under the effective OD rule. */
	baseStats: CourseStats;
	/** Stats of the saved course plus the simulated upcoming classes. */
	stats: CourseStats;
	/** Real points under the effective OD and weekend rules. */
	timeline: TimelinePoint[];
	/** Simulated points, stitched onto the last real point. */
	points: TimelinePoint[];
}

function clampTotal(value: number, baseline: number): number {
	if (!Number.isFinite(value)) return baseline;
	return Math.max(baseline, Math.round(value));
}

function clampAttended(value: number, baseline: number, max: number): number {
	if (!Number.isFinite(value)) return Math.min(baseline, max);
	return Math.min(max, Math.max(baseline, Math.round(value)));
}

/**
 * Pure Forecast engine. Clamps the simulation, re-derives the real timeline
 * under the effective OD/weekend rules, projects upcoming classes from the
 * last real point and returns the projected stats.
 */
export function projectForecast({
	course,
	simTotal,
	simAttended,
	includeOd,
	excludeWeekends
}: ForecastInput): ForecastResult {
	const baseStats = computeCourseStats(course.stats, course.threshold, includeOd);
	const total = clampTotal(simTotal, baseStats.totalConducted);
	const upcomingTotal = total - baseStats.totalConducted;
	const attended = clampAttended(
		simAttended,
		baseStats.totalPresent,
		baseStats.totalPresent + upcomingTotal
	);
	const upcomingAttended = Math.min(upcomingTotal, attended - baseStats.totalPresent);

	const stats = computeCourseStats(
		{
			attended: course.stats.attended + upcomingAttended,
			absent: course.stats.absent + (upcomingTotal - upcomingAttended),
			od: course.stats.od,
			cancelled: course.stats.cancelled
		},
		course.threshold,
		includeOd
	);

	const timeline = buildCumulativeTimeline(
		course.timeline.map((point) => ({
			date: point.date,
			status: point.status,
			isAdHoc: Boolean(point.isAdHoc)
		})),
		includeOd,
		excludeWeekends,
		isWeekendIso,
		formatShortDate
	);

	const lastReal = timeline[timeline.length - 1];
	const points = buildForecastProjection(
		lastReal?.attendedCumulative ?? 0,
		lastReal?.conductedCumulative ?? 0,
		upcomingTotal,
		upcomingAttended
	);

	return { baseStats, stats, timeline, points };
}
