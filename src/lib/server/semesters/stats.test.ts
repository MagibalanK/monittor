import { describe, expect, it } from 'vitest';
import type { Executor } from '$lib/server/writes/shared';
import { getSharedSemesterStats } from './stats';

const OWNER = '11111111-1111-4111-8111-111111111111';
const MEMBER = '33333333-3333-4333-8333-333333333333';
const SEM = '22222222-2222-4222-8222-222222222222';
const COURSE = '44444444-4444-4444-8444-444444444444';
const SCHED = '55555555-5555-4555-8555-555555555555';

function createMockDb(params: {
	cteRows: unknown[];
	selectResults: unknown[][];
}) {
	let idx = 0;

	function makeSelectBuilder() {
		const resolve = () => Promise.resolve(params.selectResults[idx++] ?? []);
		const builder: Record<string, unknown> = {
			from: () => builder,
			innerJoin: () => builder,
			leftJoin: () => builder,
			where: () => builder,
			orderBy: () => builder,
			limit: () => builder,
			then: (onFulfilled: (v: unknown) => unknown, onRejected?: (e: unknown) => unknown) =>
				resolve().then(onFulfilled, onRejected)
		};
		return builder;
	}

	return {
		select: () => makeSelectBuilder(),
		execute: () => Promise.resolve(params.cteRows)
	} as unknown as Executor;
}

describe('getSharedSemesterStats', () => {
	it('returns empty payload when user has no accessible shared semesters', async () => {
		const executor = createMockDb({ cteRows: [], selectResults: [] });
		const res = await getSharedSemesterStats({ userId: OWNER, executor });
		expect(res).toEqual({
			sharedSemesters: [],
			selectedSemesterId: null,
			stats: null
		});
	});

	it('rejects invalid requested semester UUID and unshared semester', async () => {
		const invalidDb = createMockDb({ cteRows: [], selectResults: [] });
		await expect(
			getSharedSemesterStats({
				userId: OWNER,
				requestedSemesterId: 'not-a-uuid',
				executor: invalidDb
			})
		).rejects.toMatchObject({ code: 'invalid' });

		const unsharedDb = createMockDb({
			cteRows: [],
			selectResults: [
				[
					{
						id: SEM,
						userId: OWNER,
						name: 'Private',
						startDate: '2026-08-01',
						endDate: '2026-12-15',
						isShared: false,
						shareCode: null,
						deletedAt: null
					}
				]
			]
		});
		await expect(
			getSharedSemesterStats({
				userId: OWNER,
				requestedSemesterId: SEM,
				executor: unsharedDb
			})
		).rejects.toMatchObject({ code: 'not-found' });
	});

	it('aggregates anonymized stats across members for a shared semester', async () => {
		const db = createMockDb({
			cteRows: [
				{
					id: SEM,
					name: 'Odd 2026',
					start_date: '2026-08-01',
					end_date: '2026-12-15',
					member_count: 2,
					is_active: true
				}
			],
			selectResults: [
				// requireAccessibleSemester -> semesters
				[
					{
						id: SEM,
						userId: OWNER,
						name: 'Odd 2026',
						startDate: '2026-08-01',
						endDate: '2026-12-15',
						isShared: true,
						shareCode: 'ABC234',
						deletedAt: null
					}
				],
				// memberRows
				[{ userId: MEMBER, role: 'MEMBER' }],
				// adminCourseRows
				[],
				// courseRows
				[
					{
						id: COURSE,
						semesterId: SEM,
						name: 'Networks',
						description: null,
						color: '#93C5FD',
						iconSvg: 'globe',
						threshold: '75.00',
						odIsPresent: false,
						deletedAt: null
					}
				],
				// scheduleRows
				[
					{
						id: SCHED,
						courseId: COURSE,
						scheduleType: 'REPEATING',
						day: 'MON',
						specificDate: null,
						startTime: '09:00',
						endTime: '10:00',
						deletedAt: null
					}
				],
				// prefRows
				[],
				// sharedCancelRows
				[],
				// recordRows
				[
					{
						userId: OWNER,
						courseId: COURSE,
						scheduleId: SCHED,
						date: '2026-08-03',
						status: 'ATTENDED',
						updatedAt: new Date('2026-08-03T10:00:00Z')
					},
					{
						userId: MEMBER,
						courseId: COURSE,
						scheduleId: SCHED,
						date: '2026-08-03',
						status: 'ABSENT',
						updatedAt: new Date('2026-08-03T10:00:00Z')
					}
				]
			]
		});

		const res = await getSharedSemesterStats({ userId: OWNER, executor: db });
		expect(res.selectedSemesterId).toBe(SEM);
		expect(res.stats?.overview.activeMemberCount).toBe(2);
		expect(res.stats?.overview.classAverage).toBe(50);
		expect(res.stats?.subjects[0]).toMatchObject({
			courseId: COURSE,
			name: 'Networks',
			activeStudentCount: 2,
			average: 50
		});
		expect(res.stats?.subjects[0].viewer.percentage).toBe(100);
	});
});
