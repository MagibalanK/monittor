import { describe, expect, it } from 'vitest';
import {
	buildCumulativeTimeline,
	buildForecastProjection,
	calculateBunks,
	calculatePercentage,
	computeCourseStats
} from './calculations';
import { formatShortDate, isWeekendIso } from './dates';

describe('calculatePercentage', () => {
	it('returns 0 when conducted is 0', () => {
		expect(calculatePercentage(0, 0)).toBe(0);
	});

	it('rounds to 2 decimal places', () => {
		expect(calculatePercentage(2, 3)).toBe(66.67);
		expect(calculatePercentage(3, 4)).toBe(75);
	});
});

describe('calculateBunks', () => {
	it('returns bunks_left when above or equal to threshold', () => {
		expect(calculateBunks(9, 10, 75)).toEqual({ type: 'bunks_left', count: 2 });
		expect(calculateBunks(3, 4, 75)).toEqual({ type: 'bunks_left', count: 0 });
		expect(calculateBunks(8, 10, 75)).toEqual({ type: 'bunks_left', count: 0 });
	});

	it('returns exact classes to recover when below threshold', () => {
		// 6/10 -> attend 6 more -> 12/16 = 75%
		expect(calculateBunks(6, 10, 75)).toEqual({ type: 'to_recover', count: 6 });
		// 0/1 -> attend 3 more -> 3/4 = 75%
		expect(calculateBunks(0, 1, 75)).toEqual({ type: 'to_recover', count: 3 });
		// 7/10 -> attend 2 more -> 9/12 = 75%
		expect(calculateBunks(7, 10, 75)).toEqual({ type: 'to_recover', count: 2 });
	});

	it('handles 0 conducted classes safely', () => {
		expect(calculateBunks(0, 0, 75)).toEqual({ type: 'bunks_left', count: 0 });
	});

	it('handles 100% threshold edge cases without division by zero', () => {
		expect(calculateBunks(5, 5, 100)).toEqual({ type: 'bunks_left', count: 0 });
		expect(calculateBunks(4, 5, 100)).toEqual({
			type: 'to_recover',
			count: 0,
			impossible: true
		});
	});
});

describe('computeCourseStats', () => {
	it('counts OD dynamically based on odIsPresent flag and excludes CANCELLED', () => {
		const counts = { attended: 6, absent: 2, od: 2, cancelled: 3 };

		const withOd = computeCourseStats(counts, 75, true);
		expect(withOd.totalPresent).toBe(8);
		expect(withOd.totalConducted).toBe(10);
		expect(withOd.percentage).toBe(80);
		expect(withOd.bunks).toEqual({ type: 'bunks_left', count: 0 });

		const withoutOd = computeCourseStats(counts, 75, false);
		expect(withoutOd.totalPresent).toBe(6);
		expect(withoutOd.totalConducted).toBe(10);
		expect(withoutOd.percentage).toBe(60);
		expect(withoutOd.bunks).toEqual({ type: 'to_recover', count: 6 });
	});
});

describe('buildCumulativeTimeline & buildForecastProjection', () => {
	it('excludes cancelled records and respects excludeWeekends except ad-hoc classes', () => {
		const timeline = buildCumulativeTimeline(
			[
				{ date: '2026-11-23', status: 'ATTENDED', isAdHoc: false }, // Mon
				{ date: '2026-11-24', status: 'CANCELLED', isAdHoc: false }, // Tue (ignored)
				{ date: '2026-11-25', status: 'OD', isAdHoc: false }, // Wed
				{ date: '2026-11-28', status: 'ATTENDED', isAdHoc: true }, // Sat AD_HOC (kept!)
				{ date: '2026-11-29', status: 'ABSENT', isAdHoc: false } // Sun regular (excluded!)
			],
			true,
			true,
			isWeekendIso,
			formatShortDate
		);

		expect(timeline).toHaveLength(3);
		expect(timeline.map((p) => p.date)).toEqual(['2026-11-23', '2026-11-25', '2026-11-28']);
		expect(timeline[2].percentage).toBe(100);
		expect(timeline[2].isAdHoc).toBe(true);
	});

	it('projects upcoming what-if classes monotonically', () => {
		const forecast = buildForecastProjection(6, 10, 4, 2);
		expect(forecast).toHaveLength(4);
		expect(forecast[3].attendedCumulative).toBe(8);
		expect(forecast[3].conductedCumulative).toBe(14);
		expect(forecast[3].isForecast).toBe(true);
	});
});
