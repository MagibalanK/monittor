import { describe, expect, it } from 'vitest';
import {
	buildPercentageHistogram,
	computeBeatsPercent,
	computeSharedSemesterStats,
	summarizePercentages
} from './sharedStats';

describe('sharedStats helpers', () => {
	it('buckets [0, 100] percentages cleanly including 0%, threshold 75%, and 100%', () => {
		const bins5 = buildPercentageHistogram([0, 49.9, 74.9, 75, 79.9, 95, 100], 5);
		expect(bins5).toHaveLength(20);
		expect(bins5[0].count).toBe(1); // 0-5%
		expect(bins5[9].count).toBe(1); // 45-50% (49.9)
		expect(bins5[14]).toMatchObject({ from: 70, to: 75, count: 1 }); // 74.9
		expect(bins5[15]).toMatchObject({ from: 75, to: 80, count: 2 }); // 75 & 79.9
		expect(bins5[19]).toMatchObject({ from: 95, to: 100, count: 2 }); // 95 & 100

		const bins10 = buildPercentageHistogram([0, 74.9, 75, 100], 10);
		expect(bins10).toHaveLength(10);
		expect(bins10[0].count).toBe(1);
		expect(bins10[7]).toMatchObject({ from: 70, to: 80, count: 2 });
		expect(bins10[9]).toMatchObject({ from: 90, to: 100, count: 1 });
	});

	it('summarizes avg, median, min, max, and population stdDev', () => {
		expect(summarizePercentages([])).toEqual({
			average: 0,
			median: 0,
			min: 0,
			max: 0,
			stdDev: 0
		});
		expect(summarizePercentages([60, 80, 100])).toEqual({
			average: 80,
			median: 80,
			min: 60,
			max: 100,
			stdDev: 16.3
		});
		expect(summarizePercentages([50, 70, 90, 100])).toEqual({
			average: 77.5,
			median: 80,
			min: 50,
			max: 100,
			stdDev: 19.2
		});
	});

	it('computes anonymized cohort stats, hidden exclusions, OD prefs, and shared cancellations', () => {
		const stats = computeSharedSemesterStats({
			semester: {
				id: 'sem-1',
				name: 'Odd 2026',
				startDate: '2026-08-01',
				endDate: '2026-12-15',
				shareCode: 'ABC234'
			},
			viewerUserId: 'u2',
			members: [
				{ userId: 'u1', role: 'OWNER', allowedCourseIds: [] },
				{ userId: 'u2', role: 'MEMBER', allowedCourseIds: [] },
				{ userId: 'u3', role: 'MEMBER', allowedCourseIds: [] },
				{ userId: 'u4', role: 'ADMIN', allowedCourseIds: ['c1'] }
			],
			baseCourses: [
				{
					id: 'c1',
					semesterId: 'sem-1',
					name: 'Algorithms',
					color: '#93C5FD',
					iconSvg: 'code-2',
					threshold: 75,
					odIsPresent: false,
					schedules: [
						{
							id: 's1',
							courseId: 'c1',
							scheduleType: 'REPEATING',
							day: 'MON',
							specificDate: null,
							startTime: '09:00',
							endTime: '10:00'
						},
						{
							id: 's2',
							courseId: 'c1',
							scheduleType: 'REPEATING',
							day: 'FRI',
							specificDate: null,
							startTime: '09:00',
							endTime: '10:00'
						}
					]
				},
				{
					id: 'c2',
					semesterId: 'sem-1',
					name: 'Elective',
					color: '#86EFAC',
					iconSvg: 'atom',
					threshold: 75,
					odIsPresent: false,
					schedules: [
						{
							id: 's3',
							courseId: 'c2',
							scheduleType: 'REPEATING',
							day: 'TUE',
							specificDate: null,
							startTime: '10:00',
							endTime: '11:00'
						}
					]
				}
			],
			preferences: [
				// u3 hides Elective -> should count in inactiveCount and NOT as 0%
				{
					userId: 'u3',
					courseId: 'c2',
					hidden: true,
					customName: null,
					customColor: null,
					customIconSvg: null,
					customThreshold: null,
					customOdIsPresent: null
				},
				// u2 overrides name & OD=present
				{
					userId: 'u2',
					courseId: 'c1',
					hidden: false,
					customName: 'Algo (Honors)',
					customColor: null,
					customIconSvg: null,
					customThreshold: 80,
					customOdIsPresent: true
				}
			],
			sharedCancellations: [
				{
					courseId: 'c1',
					scheduleId: 's2',
					date: '2026-08-07',
					updatedAt: '2026-08-07T10:00:00Z'
				}
			],
			records: [
				// u1 (owner): c1 MON P, FRI P (overrides shared cancel), MON2 A => 2/3 = 66.67%
				{ userId: 'u1', courseId: 'c1', scheduleId: 's1', date: '2026-08-03', status: 'ATTENDED', updatedAt: '2026-08-03T10:00:00Z' },
				{ userId: 'u1', courseId: 'c1', scheduleId: 's2', date: '2026-08-07', status: 'ATTENDED', updatedAt: '2026-08-07T12:00:00Z' },
				{ userId: 'u1', courseId: 'c1', scheduleId: 's1', date: '2026-08-10', status: 'ABSENT', updatedAt: '2026-08-10T10:00:00Z' },
				// u2 (viewer, MEMBER): c1 MON P, FRI marked ATTENDED personally BEFORE shared cancel -> locked CANCELLED! MON2 OD (counted present via customOdIsPresent=true) => 2/2 = 100%
				{ userId: 'u2', courseId: 'c1', scheduleId: 's1', date: '2026-08-03', status: 'ATTENDED', updatedAt: '2026-08-03T10:00:00Z' },
				{ userId: 'u2', courseId: 'c1', scheduleId: 's2', date: '2026-08-07', status: 'ATTENDED', updatedAt: '2026-08-07T09:00:00Z' },
				{ userId: 'u2', courseId: 'c1', scheduleId: 's1', date: '2026-08-10', status: 'OD', updatedAt: '2026-08-10T10:00:00Z' },
				// u3 (MEMBER): c1 MON P, FRI CANCELLED (shared), MON2 P => 2/2 = 100%
				{ userId: 'u3', courseId: 'c1', scheduleId: 's1', date: '2026-08-03', status: 'ATTENDED', updatedAt: '2026-08-03T10:00:00Z' },
				{ userId: 'u3', courseId: 'c1', scheduleId: 's1', date: '2026-08-10', status: 'ATTENDED', updatedAt: '2026-08-10T10:00:00Z' },
				// u4 (ADMIN for c1): c1 MON P, FRI P (admin allowed to override shared cancel), c2 TUE A => c1=100% (2/2), c2=0% (0/1)
				{ userId: 'u4', courseId: 'c1', scheduleId: 's1', date: '2026-08-03', status: 'ATTENDED', updatedAt: '2026-08-03T10:00:00Z' },
				{ userId: 'u4', courseId: 'c1', scheduleId: 's2', date: '2026-08-07', status: 'ATTENDED', updatedAt: '2026-08-07T12:00:00Z' },
				{ userId: 'u4', courseId: 'c2', scheduleId: 's3', date: '2026-08-04', status: 'ABSENT', updatedAt: '2026-08-04T10:00:00Z' }
			]
		});

		// Ensure no PII leaks anywhere in output
		const serialized = JSON.stringify(stats);
		expect(serialized).not.toContain('u1');
		expect(serialized).not.toContain('u3');
		expect(serialized).not.toContain('u4');

		expect(stats.semester.viewerRole).toBe('MEMBER');
		expect(stats.overview.totalMemberCount).toBe(4);
		expect(stats.overview.activeMemberCount).toBe(4);
		expect(stats.overview.sharedCancellationCount).toBe(1);

		const c1 = stats.subjects.find((s) => s.courseId === 'c1')!;
		expect(c1.name).toBe('Algo (Honors)');
		expect(c1.viewerThreshold).toBe(80);
		expect(c1.sharedThreshold).toBe(75);
		expect(c1.activeStudentCount).toBe(4);
		expect(c1.inactiveCount).toBe(0);
		expect(c1.viewer.percentage).toBe(100);
		expect(c1.viewer.totalPresent).toBe(2);
		expect(c1.viewer.totalConducted).toBe(2);
		// u1=66.67, u2=100, u3=100, u4=100 => average = 91.7
		expect(c1.average).toBe(91.7);
		expect(c1.aboveThresholdCount).toBe(3);
		expect(c1.atRiskCount).toBe(1);

		const c2 = stats.subjects.find((s) => s.courseId === 'c2')!;
		// Only u4 marked c2; u1 & u2 didn't mark (inactive), u3 hid (inactive) => activeStudentCount=1, inactiveCount=3
		expect(c2.activeStudentCount).toBe(1);
		expect(c2.inactiveCount).toBe(3);
		expect(c2.average).toBe(0);
		expect(c2.viewer.percentage).toBeNull();
	});

	it('computes beatsPercent cleanly excluding self when >= 3 active peers exist', () => {
		expect(computeBeatsPercent([80, 90], 90)).toBeNull();
		expect(computeBeatsPercent([60, 75, 90, 95], 90)).toBe(67); // beats 2 out of 3 peers
	});
});
