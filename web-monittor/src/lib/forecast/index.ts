import type { CourseDTO } from '$lib/types';
import { clampThreshold } from '$lib/preferences';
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
	/** Optional simulated threshold override (1-100); defaults to course.threshold. */
	threshold?: number;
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

function clampTotal(value: number, fallback: number): number {
	if (Number.isNaN(value) || value === Number.POSITIVE_INFINITY) {
		return Math.max(0, fallback);
	}
	if (value === Number.NEGATIVE_INFINITY) return 0;
	return Math.max(0, Math.round(value));
}

function clampAttended(value: number, max: number, fallback: number): number {
	if (Number.isNaN(value)) return Math.min(max, Math.max(0, fallback));
	if (value === Number.POSITIVE_INFINITY) return max;
	if (value === Number.NEGATIVE_INFINITY) return 0;
	return Math.min(max, Math.max(0, Math.round(value)));
}

/** Computes the valid simulated attended ceiling and clamps a candidate attended count against it. */
export function clampForecastAttended(params: {
	stats: Pick<CourseDTO['stats'], 'attended' | 'absent' | 'od'>;
	includeOd: boolean;
	simTotal: number;
	candidateAttended: number;
	maxTotalCap?: number;
}): number {
	const basePresent = params.stats.attended + (params.includeOd ? params.stats.od : 0);
	const baseConducted = params.stats.attended + params.stats.absent + params.stats.od;
	const upcoming = Math.max(0, params.simTotal - baseConducted);
	const cap =
		params.maxTotalCap !== undefined
			? Math.max(params.maxTotalCap, baseConducted)
			: Number.POSITIVE_INFINITY;
	const maxAttended = Math.min(cap, Math.max(0, params.simTotal), basePresent + upcoming);
	return Math.min(maxAttended, Math.max(0, params.candidateAttended));
}

function clampThresholdInput(value: number | undefined, fallback: number): number {
	if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
	return clampThreshold(value);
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
	excludeWeekends,
	threshold
}: ForecastInput): ForecastResult {
	const effectiveThreshold = clampThresholdInput(threshold, course.threshold);
	const baseStats = computeCourseStats(course.stats, effectiveThreshold, includeOd);
	const total = clampTotal(simTotal, baseStats.totalConducted);
	const upcomingTotal = Math.max(0, total - baseStats.totalConducted);
	const maxAttended = Math.min(total, baseStats.totalPresent + upcomingTotal);
	const attended = clampAttended(simAttended, maxAttended, baseStats.totalPresent);
	const canProjectForward = attended >= baseStats.totalPresent;
	const upcomingAttended = canProjectForward ? attended - baseStats.totalPresent : 0;

	const stats =
		total >= baseStats.totalConducted && canProjectForward
			? computeCourseStats(
					{
						attended: course.stats.attended + upcomingAttended,
						absent: course.stats.absent + (upcomingTotal - upcomingAttended),
						od: course.stats.od,
						cancelled: course.stats.cancelled
					},
					effectiveThreshold,
					includeOd
				)
			: computeCourseStats(
					{
						attended,
						absent: total - attended,
						od: 0,
						cancelled: course.stats.cancelled
					},
					effectiveThreshold,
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
	const points =
		upcomingTotal > 0 && canProjectForward
			? buildForecastProjection(
					lastReal?.attendedCumulative ?? 0,
					lastReal?.conductedCumulative ?? 0,
					upcomingTotal,
					upcomingAttended
				)
			: [];

	return { baseStats, stats, timeline, points };
}
