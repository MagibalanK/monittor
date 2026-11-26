import { describe, expect, it, vi } from 'vitest';
import type { AuthUser } from '$lib/types';

const holder = vi.hoisted(() => ({
	execute: vi.fn(async () => [])
}));

// The database is the system boundary: no semesters means the loader reads no further state.
const emptySelect = {
	from: () => emptySelect,
	where: () => emptySelect,
	orderBy: () => emptySelect,
	then: (resolve: (rows: unknown[]) => unknown) => Promise.resolve([]).then(resolve)
};

vi.mock('$lib/server/db', () => ({
	getDb: () => ({ select: () => emptySelect, execute: holder.execute })
}));

import { getDashboardData, getOwnedSemesterRawState } from './attendance';

const user = { id: 'user-1' } as AuthUser;

describe('getDashboardData', () => {
	it('falls back to today when the requested week is not a calendar date', async () => {
		const data = await getDashboardData(user, '2026-02-30', '2026-11-26');

		expect(data.todayIso).toBe('2026-11-26');
		expect(data.weekMondayIso).toBe('2026-11-23');
	});

	it('falls back to the current day when today is not a calendar date', async () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-11-26T12:00:00.000Z'));
		try {
			const data = await getDashboardData(user, null, '2026-13-45');

			expect(data.todayIso).toBe('2026-11-26');
			expect(data.weekMondayIso).toBe('2026-11-23');
		} finally {
			vi.useRealTimers();
		}
	});
});

describe('getOwnedSemesterRawState', () => {
	it('returns null for a non-UUID or unowned Semester and maps single-CTE JSON results', async () => {
		holder.execute.mockClear();
		expect(await getOwnedSemesterRawState('11111111-1111-4111-8111-111111111111', 'bad-id')).toBeNull();
		expect(holder.execute).not.toHaveBeenCalled();

		const semId = '22222222-2222-4222-8222-222222222222';
		const courseId = '44444444-4444-4444-8444-444444444444';
		const schedId = '66666666-6666-4666-8666-666666666666';
		holder.execute.mockResolvedValueOnce([
			{
				found: true,
				courses: [
					{
						id: courseId,
						semester_id: semId,
						name: 'Math',
						color: '#86EFAC',
						icon_svg: null,
						threshold: '75.00',
						od_is_present: true
					}
				],
				schedules: [
					{
						id: schedId,
						course_id: courseId,
						schedule_type: 'REPEATING',
						day: 'MON',
						specific_date: null,
						start_time: '09:00',
						end_time: '10:00'
					}
				],
				records: [
					{
						course_id: courseId,
						schedule_id: schedId,
						date: '2026-11-26',
						status: 'ATTENDED',
						updated_at: '2026-11-26T09:00:00+00:00'
					}
				]
			}
		] as never);

		const state = await getOwnedSemesterRawState('11111111-1111-4111-8111-111111111111', semId);
		expect(holder.execute).toHaveBeenCalledTimes(1);
		expect(state).toEqual({
			rawCourses: [
				{
					id: courseId,
					semesterId: semId,
					name: 'Math',
					color: '#86EFAC',
					iconSvg: 'book-open',
					threshold: 75,
					odIsPresent: true,
					schedules: [
						{
							id: schedId,
							courseId,
							scheduleType: 'REPEATING',
							day: 'MON',
							specificDate: null,
							startTime: '09:00',
							endTime: '10:00'
						}
					]
				}
			],
			records: [
				{
					courseId,
					scheduleId: schedId,
					date: '2026-11-26',
					status: 'ATTENDED',
					updatedAt: '2026-11-26T09:00:00.000Z'
				}
			]
		});
	});
});
