import { describe, expect, it } from 'vitest';
import { computeDashboardView } from './dashboardEngine';

describe('computeDashboardView', () => {
	const semester = {
		id: 'sem-1',
		name: 'Odd 2026',
		startDate: '2026-08-01',
		endDate: '2026-12-15'
	};

	const rawCourses = [
		{
			id: 'c-1',
			semesterId: 'sem-1',
			name: 'OS',
			color: '#86EFAC',
			iconSvg: 'cpu',
			threshold: 75,
			odIsPresent: true,
			schedules: [
				{
					id: 's-mon',
					courseId: 'c-1',
					scheduleType: 'REPEATING' as const,
					day: 'MON' as const,
					specificDate: null,
					startTime: '09:00',
					endTime: '09:50'
				},
				{
					id: 's-wed',
					courseId: 'c-1',
					scheduleType: 'REPEATING' as const,
					day: 'WED' as const,
					specificDate: null,
					startTime: '10:00',
					endTime: '10:50'
				},
				{
					id: 's-sat-comp',
					courseId: 'c-1',
					scheduleType: 'AD_HOC' as const,
					day: null,
					specificDate: '2026-11-28',
					startTime: '14:00',
					endTime: '15:00'
				}
			]
		}
	];

	it('generates sparse NO_DATA slots and reveals Saturday only when an AD_HOC comp exists', () => {
		const view = computeDashboardView({
			activeSemester: semester,
			rawCourses,
			records: [
				{
					courseId: 'c-1',
					scheduleId: 's-mon',
					date: '2026-11-23',
					status: 'ATTENDED',
					updatedAt: '2026-11-23T09:00:00Z'
				}
			],
			todayIso: '2026-11-25',
			weekAnchorIso: '2026-11-25',
			excludeWeekends: true
		});

		expect(view.weekColumns.map((c) => c.day)).toEqual(['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT']);
		expect(view.todayClasses).toHaveLength(1);
		expect(view.todayClasses[0].status).toBe('NO_DATA');
		expect(view.courses[0].stats.percentage).toBe(100);
		expect(view.timetableSlots['c-1:2026-11-28'][0].scheduleType).toBe('AD_HOC');
	});

	it('recomputes stats and today classes instantly when excludeWeekends or records change', () => {
		const view = computeDashboardView({
			activeSemester: semester,
			rawCourses,
			records: [
				{
					courseId: 'c-1',
					scheduleId: 's-mon',
					date: '2026-11-23',
					status: 'ATTENDED',
					updatedAt: '2026-11-23T09:00:00Z'
				},
				{
					courseId: 'c-1',
					scheduleId: 's-wed',
					date: '2026-11-25',
					status: 'ABSENT',
					updatedAt: '2026-11-25T10:00:00Z'
				}
			],
			todayIso: '2026-11-25',
			weekAnchorIso: '2026-11-25',
			excludeWeekends: false
		});

		expect(view.weekColumns.map((c) => c.day)).toEqual([
			'MON',
			'TUE',
			'WED',
			'THU',
			'FRI',
			'SAT',
			'SUN'
		]);
		expect(view.todayClasses[0].status).toBe('ABSENT');
		expect(view.globalStats.percentage).toBe(50);
	});
});
