import { PgDialect } from 'drizzle-orm/pg-core';
import { describe, expect, it, vi } from 'vitest';
import type { AuthUser } from '$lib/types';
import { createFakeExecutor } from './writes/testUtils';

const holder = vi.hoisted(() => {
	const defaultSelect = {
		from: () => defaultSelect,
		where: () => defaultSelect,
		orderBy: () => defaultSelect,
		then: (resolve: (rows: unknown[]) => unknown) => Promise.resolve([]).then(resolve)
	};
	return {
		defaultSelect,
		execute: vi.fn(async (_query: unknown) => []),
		dbOverride: null as ReturnType<typeof createFakeExecutor>['executor'] | null
	};
});

vi.mock('$lib/server/db', () => ({
	getDb: () =>
		holder.dbOverride ?? {
			select: () => holder.defaultSelect,
			execute: holder.execute
		}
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

	it('anchors an ended active semester to its last entried week unless ?week= is given', async () => {
		const semId = '22222222-2222-4222-8222-222222222222';
		const courseId = '44444444-4444-4444-8444-444444444444';
		const schedId = '66666666-6666-4666-8666-666666666666';
		const fake = createFakeExecutor({
			rows: {
				users: [{ id: user.id, activeSemesterId: semId }],
				semesters: [
					{
						id: semId,
						userId: user.id,
						name: 'Even 2026',
						startDate: '2026-01-05',
						endDate: '2026-05-15',
						createdAt: new Date('2026-01-05T00:00:00Z')
					}
				],
				courses: [
					{
						id: courseId,
						semesterId: semId,
						name: 'OS',
						color: '#86EFAC',
						iconSvg: 'cpu',
						threshold: '75.00',
						odIsPresent: true,
						createdAt: new Date('2026-01-05T00:00:00Z')
					}
				],
				classSchedules: [
					{
						id: schedId,
						courseId,
						scheduleType: 'REPEATING',
						day: 'MON',
						specificDate: null,
						startTime: '09:00',
						endTime: '10:00'
					}
				],
				attendanceRecords: [
					{
						courseId,
						scheduleId: schedId,
						date: '2026-05-06',
						status: 'ATTENDED',
						createdAt: new Date('2026-05-06T09:00:00Z'),
						updatedAt: new Date('2026-05-06T09:00:00Z')
					}
				]
			}
		});
		holder.dbOverride = fake.executor;
		try {
			const defaultLoad = await getDashboardData(user, null, '2026-12-02');
			expect(defaultLoad.weekMondayIso).toBe('2026-05-04');

			const explicitLoad = await getDashboardData(user, '2026-04-08', '2026-12-02');
			expect(explicitLoad.weekMondayIso).toBe('2026-04-06');
		} finally {
			holder.dbOverride = null;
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
				is_shared: false,
				is_owner: true,
				is_admin: false,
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
				],
				notes: [
					{
						course_id: courseId,
						schedule_id: schedId,
						date: '2026-11-26',
						note: 'Bring lab manual',
						updated_at: '2026-11-26T09:05:00+00:00'
					}
				],
				day_notes: [
					{
						semester_id: semId,
						date: '2026-11-26',
						note: 'Guest lecture',
						updated_at: '2026-11-26T08:00:00+00:00'
					}
				]
			}
		] as never);

		const state = await getOwnedSemesterRawState('11111111-1111-4111-8111-111111111111', semId);
		expect(holder.execute).toHaveBeenCalledTimes(1);
		const executedSql = new PgDialect().sqlToQuery(holder.execute.mock.calls[0][0] as never).sql;
		expect(executedSql).toContain('sm.semester_id = semesters.id');
		expect(executedSql).not.toContain('sm.semester_id = id');
		expect(state).toEqual({
			rawCourses: [
				{
					id: courseId,
					semesterId: semId,
					name: 'Math',
					description: null,
					color: '#86EFAC',
					iconSvg: 'book-open',
					threshold: 75,
					odIsPresent: true,
					hidden: false,
					canEditShared: true,
					isCustomized: false,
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
			],
			sharedCancellations: [],
			notes: [
				{
					courseId,
					scheduleId: schedId,
					date: '2026-11-26',
					note: 'Bring lab manual',
					updatedAt: '2026-11-26T09:05:00.000Z'
				}
			],
			dayNotes: [
				{
					semesterId: semId,
					date: '2026-11-26',
					note: 'Guest lecture',
					updatedAt: '2026-11-26T08:00:00.000Z'
				}
			]
		});
	});
});
