import { describe, expect, it } from 'vitest';
import type { CourseDTO } from '$lib/types';
import { computeCourseStats } from '$lib/utils/calculations';
import { projectForecast } from './index';

function courseWith(overrides: Partial<CourseDTO> = {}): CourseDTO {
	return {
		id: 'c-1',
		semesterId: 'sem-1',
		name: 'OS',
		color: '#86EFAC',
		iconSvg: 'cpu',
		threshold: 75,
		odIsPresent: true,
		schedules: [],
		stats: computeCourseStats(
			{ attended: 6, absent: 2, od: 2, cancelled: 0 },
			75,
			true
		),
		timeline: [],
		...overrides
	};
}

describe('Forecast with empty data', () => {
	const course = courseWith({
		stats: computeCourseStats({ attended: 0, absent: 0, od: 0, cancelled: 0 }, 75, true),
		timeline: []
	});

	it.each([
		{ name: 'no simulated classes', simTotal: 0, simAttended: 0 },
		{ name: 'non-finite simulation', simTotal: Number.NaN, simAttended: Number.NaN },
		{ name: 'negative simulation', simTotal: -4, simAttended: -2 }
	])('$name yields empty points and zeroed stats', ({ simTotal, simAttended }) => {
		const forecast = projectForecast({
			course,
			simTotal,
			simAttended,
			includeOd: true,
			excludeWeekends: true
		});

		expect(forecast.timeline).toEqual([]);
		expect(forecast.points).toEqual([]);
		expect(forecast.stats).toEqual({
			attended: 0,
			absent: 0,
			od: 0,
			cancelled: 0,
			totalPresent: 0,
			totalConducted: 0,
			percentage: 0,
			bunks: { type: 'bunks_left', count: 0 }
		});
	});
});

describe('Forecast weekend rules', () => {
	const course = courseWith({
		stats: computeCourseStats({ attended: 2, absent: 1, od: 1, cancelled: 1 }, 75, true),
		timeline: [
			{
				date: '2026-11-23',
				label: '23 Nov',
				percentage: 100,
				attendedCumulative: 1,
				conductedCumulative: 1,
				status: 'ATTENDED' as const
			},
			{
				date: '2026-11-24',
				label: '24 Nov',
				percentage: 100,
				attendedCumulative: 1,
				conductedCumulative: 2,
				status: 'CANCELLED' as const
			},
			{
				date: '2026-11-25',
				label: '25 Nov',
				percentage: 100,
				attendedCumulative: 2,
				conductedCumulative: 2,
				status: 'OD' as const
			},
			{
				date: '2026-11-28',
				label: '28 Nov',
				percentage: 100,
				attendedCumulative: 3,
				conductedCumulative: 3,
				status: 'ATTENDED' as const,
				isAdHoc: true
			},
			{
				date: '2026-11-29',
				label: '29 Nov',
				percentage: 75,
				attendedCumulative: 3,
				conductedCumulative: 4,
				status: 'ABSENT' as const
			}
		]
	});

	it.each([
		{
			name: 'weekends included keeps regular weekend classes but not CANCELLED',
			includeOd: true,
			excludeWeekends: false,
			dates: ['2026-11-23', '2026-11-25', '2026-11-28', '2026-11-29'],
			percentages: [100, 100, 100, 75]
		},
		{
			name: 'weekends excluded drops regular weekend classes but keeps AD_HOC',
			includeOd: true,
			excludeWeekends: true,
			dates: ['2026-11-23', '2026-11-25', '2026-11-28'],
			percentages: [100, 100, 100]
		},
		{
			name: 'weekend exclusion composes with a toggled OD rule',
			includeOd: false,
			excludeWeekends: true,
			dates: ['2026-11-23', '2026-11-25', '2026-11-28'],
			percentages: [100, 50, 66.67]
		}
	])('$name', ({ includeOd, excludeWeekends, dates, percentages }) => {
		const forecast = projectForecast({
			course,
			simTotal: 3,
			simAttended: 3,
			includeOd,
			excludeWeekends
		});

		expect(forecast.timeline.map((point) => point.date)).toEqual(dates);
		expect(forecast.timeline.map((point) => point.percentage)).toEqual(percentages);
	});
});

describe('Forecast stitching onto the last real point', () => {
	it.each([
		{
			name: 'a weekend-filtered timeline anchors the projection at its last point',
			counts: { attended: 3, absent: 2, od: 0, cancelled: 0 },
			timeline: [
				{
					date: '2026-11-23',
					label: '23 Nov',
					percentage: 100,
					attendedCumulative: 1,
					conductedCumulative: 1,
					status: 'ATTENDED' as const
				},
				{
					date: '2026-11-24',
					label: '24 Nov',
					percentage: 50,
					attendedCumulative: 1,
					conductedCumulative: 2,
					status: 'ABSENT' as const
				},
				{
					date: '2026-11-28',
					label: '28 Nov',
					percentage: 66.67,
					attendedCumulative: 2,
					conductedCumulative: 3,
					status: 'ATTENDED' as const,
					isAdHoc: true
				},
				{
					date: '2026-11-29',
					label: '29 Nov',
					percentage: 50,
					attendedCumulative: 2,
					conductedCumulative: 4,
					status: 'ABSENT' as const
				}
			],
			simTotal: 7,
			simAttended: 4,
			first: { attended: 2, conducted: 4 },
			last: { attended: 3, conducted: 5 }
		},
		{
			name: 'an empty timeline starts the projection cleanly from +1',
			counts: { attended: 0, absent: 0, od: 0, cancelled: 0 },
			timeline: [],
			simTotal: 2,
			simAttended: 1,
			first: { attended: 0, conducted: 1 },
			last: { attended: 1, conducted: 2 }
		}
	])('$name', ({ counts, timeline, simTotal, simAttended, first, last }) => {
		const course = courseWith({ stats: computeCourseStats(counts, 75, true), timeline });
		const forecast = projectForecast({
			course,
			simTotal,
			simAttended,
			includeOd: true,
			excludeWeekends: true
		});

		expect(forecast.points.map((point) => point.date)).toEqual(['forecast-1', 'forecast-2']);
		expect(forecast.points.map((point) => point.label)).toEqual(['+1', '+2']);
		expect(forecast.points.every((point) => point.isForecast)).toBe(true);
		expect(forecast.points[0].attendedCumulative).toBe(first.attended);
		expect(forecast.points[0].conductedCumulative).toBe(first.conducted);
		expect(forecast.points[1].attendedCumulative).toBe(last.attended);
		expect(forecast.points[1].conductedCumulative).toBe(last.conducted);
	});
});

describe('Forecast OD re-derivation', () => {
	const course = courseWith({
		odIsPresent: false,
		stats: computeCourseStats({ attended: 1, absent: 1, od: 1, cancelled: 0 }, 75, false),
		timeline: [
			{
				date: '2026-11-23',
				label: '23 Nov',
				percentage: 100,
				attendedCumulative: 1,
				conductedCumulative: 1,
				status: 'ATTENDED'
			},
			{
				date: '2026-11-24',
				label: '24 Nov',
				percentage: 50,
				attendedCumulative: 1,
				conductedCumulative: 2,
				status: 'OD'
			},
			{
				date: '2026-11-25',
				label: '25 Nov',
				percentage: 33.33,
				attendedCumulative: 1,
				conductedCumulative: 3,
				status: 'ABSENT'
			}
		]
	});

	it.each([
		{
			name: 'saved OD rule keeps the saved timeline and stats',
			includeOd: false,
			percentages: [100, 50, 33.33],
			totalPresent: 1,
			percentage: 33.33
		},
		{
			name: 'toggling OD present re-derives both timeline and stats',
			includeOd: true,
			percentages: [100, 100, 66.67],
			totalPresent: 2,
			percentage: 66.67
		}
	])('$name', ({ includeOd, percentages, totalPresent, percentage }) => {
		const forecast = projectForecast({
			course,
			simTotal: course.stats.totalConducted,
			simAttended: totalPresent,
			includeOd,
			excludeWeekends: false
		});

		expect(forecast.timeline.map((point) => point.percentage)).toEqual(percentages);
		expect(forecast.baseStats.totalPresent).toBe(totalPresent);
		expect(forecast.stats.percentage).toBe(percentage);
	});
});

describe('Forecast simulation clamping', () => {
	const course = courseWith();

	it.each([
		{
			name: 'non-finite values fall back to the saved baseline',
			simTotal: Number.NaN,
			simAttended: Number.POSITIVE_INFINITY,
			totalConducted: 10,
			totalPresent: 8,
			pointsLength: 0
		},
		{
			name: 'negative infinity and negative attended clamp to 0',
			simTotal: Number.NEGATIVE_INFINITY,
			simAttended: -5,
			totalConducted: 0,
			totalPresent: 0,
			pointsLength: 0
		},
		{
			name: 'totals below the saved baseline are allowed down to 0 and cap attended',
			simTotal: 5,
			simAttended: 20,
			totalConducted: 5,
			totalPresent: 5,
			pointsLength: 0
		},
		{
			name: 'attended below the saved baseline is allowed down to 0',
			simTotal: 10,
			simAttended: 3,
			totalConducted: 10,
			totalPresent: 3,
			pointsLength: 0
		},
		{
			name: 'zero total and zero attended yield 0/0',
			simTotal: 0,
			simAttended: 0,
			totalConducted: 0,
			totalPresent: 0,
			pointsLength: 0
		},
		{
			name: 'total at the upper boundary keeps all upcoming classes',
			simTotal: 14,
			simAttended: 14,
			totalConducted: 14,
			totalPresent: 12,
			pointsLength: 4
		},
		{
			name: 'attended above the simulated total clamps to that total',
			simTotal: 14,
			simAttended: 99,
			totalConducted: 14,
			totalPresent: 12,
			pointsLength: 4
		},
		{
			name: 'fractional inputs round before deriving upcoming deltas',
			simTotal: 12.6,
			simAttended: 9.6,
			totalConducted: 13,
			totalPresent: 10,
			pointsLength: 3
		},
		{
			name: 'a non-finite attended value clamps to the baseline while total grows',
			simTotal: 60,
			simAttended: Number.NaN,
			totalConducted: 60,
			totalPresent: 8,
			pointsLength: 50
		}
	])('$name', ({ simTotal, simAttended, totalConducted, totalPresent, pointsLength }) => {
		const forecast = projectForecast({
			course,
			simTotal,
			simAttended,
			includeOd: true,
			excludeWeekends: false
		});

		expect(forecast.stats.totalConducted).toBe(totalConducted);
		expect(forecast.stats.totalPresent).toBe(totalPresent);
		expect(forecast.points).toHaveLength(pointsLength);
	});
});

describe('Forecast threshold override', () => {
	const course = courseWith({
		threshold: 75,
		stats: computeCourseStats({ attended: 6, absent: 4, od: 0, cancelled: 0 }, 75, true)
	});

	it('evaluates bunks and impossible state against the simulated threshold', () => {
		const lower = projectForecast({
			course,
			simTotal: 10,
			simAttended: 6,
			includeOd: true,
			excludeWeekends: false,
			threshold: 50
		});
		expect(lower.stats.bunks).toEqual({ type: 'bunks_left', count: 2 });

		const exactHundred = projectForecast({
			course,
			simTotal: 10,
			simAttended: 6,
			includeOd: true,
			excludeWeekends: false,
			threshold: 100
		});
		expect(exactHundred.stats.bunks).toEqual({
			type: 'to_recover',
			count: 0,
			impossible: true
		});
	});

	it('clamps out-of-range thresholds and falls back on non-finite values', () => {
		const above = projectForecast({
			course,
			simTotal: 10,
			simAttended: 6,
			includeOd: true,
			excludeWeekends: false,
			threshold: 150
		});
		expect(above.stats.bunks).toEqual({
			type: 'to_recover',
			count: 0,
			impossible: true
		});

		const below = projectForecast({
			course,
			simTotal: 10,
			simAttended: 6,
			includeOd: true,
			excludeWeekends: false,
			threshold: 0
		});
		expect(below.stats.bunks).toEqual({ type: 'bunks_left', count: 590 });

		const fallback = projectForecast({
			course,
			simTotal: 10,
			simAttended: 6,
			includeOd: true,
			excludeWeekends: false,
			threshold: Number.NaN
		});
		expect(fallback.stats.bunks).toEqual({ type: 'to_recover', count: 6 });
	});
});
