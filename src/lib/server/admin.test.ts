import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthUser } from '$lib/types';

const { envState, selectResults } = vi.hoisted(() => ({
	envState: { ADMIN_EMAILS: '' as string | undefined },
	selectResults: [] as unknown[][]
}));

vi.mock('$env/dynamic/private', () => ({
	env: envState
}));

function makeQueryBuilder() {
	const result = selectResults.shift() ?? [];
	const builder = {
		from: () => builder,
		innerJoin: () => builder,
		where: () => builder,
		groupBy: () => builder,
		orderBy: () => builder,
		limit: () => builder,
		then: (resolve: (rows: unknown[]) => unknown) => Promise.resolve(result).then(resolve)
	};
	return builder;
}

vi.mock('$lib/server/db', () => ({
	getDb: () => ({ select: () => makeQueryBuilder() })
}));

import { getAdminDashboardData, isAdminEmail, parseAdminEmails } from './admin';
import { load as adminLoad } from '../../routes/admin/+page.server';

describe('admin allowlist', () => {
	beforeEach(() => {
		envState.ADMIN_EMAILS = '';
		selectResults.length = 0;
	});

	it('parses comma-separated emails case-insensitively and fails closed when unset', () => {
		expect(parseAdminEmails(undefined)).toEqual(new Set());
		expect(parseAdminEmails('  ')).toEqual(new Set());
		expect(isAdminEmail('admin@nitt.edu', '')).toBe(false);

		const list = ' Boss@NITT.edu , ops@example.com ';
		expect(isAdminEmail('boss@nitt.edu', list)).toBe(true);
		expect(isAdminEmail('OPS@example.com', list)).toBe(true);
		expect(isAdminEmail('student@nitt.edu', list)).toBe(false);
	});
});

describe('/admin route access & aggregation', () => {
	beforeEach(() => {
		envState.ADMIN_EMAILS = 'admin@nitt.edu';
		selectResults.length = 0;
	});

	it('redirects unauthenticated requests to /login and rejects non-admins with 403', async () => {
		const setHeaders = vi.fn();

		await expect(
			adminLoad({
				locals: { user: null, sessionToken: null, dbConfigured: true },
				url: new URL('https://monittor.test/admin'),
				setHeaders
			} as unknown as Parameters<typeof adminLoad>[0])
		).rejects.toMatchObject({ status: 302, location: '/login' });

		expect(setHeaders).toHaveBeenCalledWith({ 'cache-control': 'no-store' });

		await expect(
			adminLoad({
				locals: {
					user: { id: 'u1', email: 'student@nitt.edu' } as AuthUser,
					sessionToken: null,
					dbConfigured: true
				},
				url: new URL('https://monittor.test/admin'),
				setHeaders
			} as unknown as Parameters<typeof adminLoad>[0])
		).rejects.toMatchObject({ status: 403 });
	});

	it('aggregates user metrics, recent activity descriptions, and selected user details for admins', async () => {
		const userId = '11111111-1111-4111-8111-111111111111';
		const semId = '22222222-2222-4222-8222-222222222222';
		const courseId = '33333333-3333-4333-8333-333333333333';
		const schedId = '44444444-4444-4444-8444-444444444444';
		const actId = '55555555-5555-4555-8555-555555555555';
		const now = new Date();

		// Matches Promise.all order in getAdminDashboardData:
		// 1. userRows, 2. sessionStatsRows, 3. semesterRows, 4. courseRows,
		// 5. attendanceStatsRows, 6. activityStatsRows, 7. recentLogRows, 8. selectedUserLogRows
		selectResults.push(
			[
				{
					id: userId,
					email: 'student@nitt.edu',
					name: 'Student One',
					avatarUrl: null,
					rollNumber: '106123001',
					department: 'CSE',
					googleId: 'g-1',
					dauthId: 'd-1',
					excludeWeekends: true,
					defaultThreshold: '75.00',
					defaultOdIsPresent: false,
					compactMode: true,
					launchOverviewView: 'donut',
					themeMode: 'system',
					backgroundStyle: 'plain',
					activeSemesterId: semId,
					lastClientSurface: 'standalone',
					pwaInstalledAt: now,
					lastSeenAt: now,
					createdAt: now
				}
			],
			[{ userId, activeCount: 2, browserCount: 1, standaloneCount: 1, latestExpiry: now }],
			[{ id: semId, userId, name: 'Odd Sem', startDate: '2026-08-01', endDate: '2026-12-15' }],
			[
				{
					id: courseId,
					semesterId: semId,
					userId,
					name: 'OS',
					color: '#86EFAC',
					iconSvg: 'cpu',
					threshold: '75.00',
					odIsPresent: false
				}
			],
			[
				{
					userId,
					totalCount: 5,
					attendedCount: 4,
					absentCount: 1,
					odCount: 0,
					cancelledCount: 0,
					lastUpdatedAt: now
				}
			],
			[{ userId, totalCount: 1, undoneCount: 0, lastActivityAt: now }],
			[
				{
					id: actId,
					userId,
					actionType: 'ATTENDANCE',
					semesterId: semId,
					payload: {
						id: actId,
						type: 'ATTENDANCE',
						semesterId: semId,
						courseId,
						scheduleId: schedId,
						date: '2026-11-28',
						before: null,
						after: {
							courseId,
							scheduleId: schedId,
							date: '2026-11-28',
							status: 'ATTENDED',
							updatedAt: now.toISOString()
						}
					},
					undone: false,
					createdAt: now
				}
			],
			[
				{
					id: actId,
					userId,
					actionType: 'ATTENDANCE',
					semesterId: semId,
					payload: {
						id: actId,
						type: 'ATTENDANCE',
						semesterId: semId,
						courseId,
						scheduleId: schedId,
						date: '2026-11-28',
						before: null,
						after: {
							courseId,
							scheduleId: schedId,
							date: '2026-11-28',
							status: 'ATTENDED',
							updatedAt: now.toISOString()
						}
					},
					undone: false,
					createdAt: now
				}
			]
		);

		const payload = await adminLoad({
			locals: {
				user: { id: 'admin-1', email: 'admin@nitt.edu' } as AuthUser,
				sessionToken: null,
				dbConfigured: true
			},
			url: new URL(`https://monittor.test/admin?user=${userId}`),
			setHeaders: vi.fn()
		} as unknown as Parameters<typeof adminLoad>[0]);
		if (!payload) throw new Error('adminLoad returned no data');

		expect(payload.admin.stats).toEqual({
			totalUsers: 1,
			activeLast24h: 1,
			activeLast7d: 1,
			activeSessions: 2,
			pwaUsers: 1,
			browserOnlyUsers: 0,
			pwaSessions: 1,
			browserSessions: 1,
			totalSemesters: 1,
			totalCourses: 1,
			totalAttendanceRecords: 5,
			totalActivityLogs: 1,
			totalUndoneLogs: 0
		});
		expect(payload.admin.users[0]).toMatchObject({
			email: 'student@nitt.edu',
			hasGoogle: true,
			hasDauth: true,
			activeSemesterName: 'Odd Sem',
			courseCount: 1,
			attendanceCount: 5,
			activityCount: 1,
			lastClientSurface: 'standalone',
			browserSessionCount: 1,
			standaloneSessionCount: 1
		});
		expect(payload.admin.recentActivities[0].description).toBe(
			'Attendance marked for OS on 28-11-2026'
		);
		expect(payload.admin.selectedUser?.semesters[0].courses[0].name).toBe('OS');
	});

	it('skips selected user log query when no valid userId is selected', async () => {
		selectResults.push([], [], [], [], [], [], []);
		const data = await getAdminDashboardData('not-a-uuid');
		expect(data.selectedUser).toBeNull();
		expect(data.users).toEqual([]);
	});

	it('distinguishes browser-only users from PWA users and summarizes active sessions', async () => {
		const now = new Date();
		selectResults.push(
			[
				{
					id: '11111111-1111-4111-8111-111111111111',
					email: 'pwa@nitt.edu',
					name: 'PWA User',
					avatarUrl: null,
					rollNumber: null,
					department: null,
					googleId: 'g-1',
					dauthId: null,
					excludeWeekends: true,
					defaultThreshold: '75.00',
					defaultOdIsPresent: false,
					compactMode: true,
					launchOverviewView: 'donut',
					themeMode: 'system',
					backgroundStyle: 'plain',
					activeSemesterId: null,
					lastClientSurface: 'standalone',
					pwaInstalledAt: now,
					lastSeenAt: now,
					createdAt: now
				},
				{
					id: '22222222-2222-4222-8222-222222222222',
					email: 'web@nitt.edu',
					name: 'Web User',
					avatarUrl: null,
					rollNumber: null,
					department: null,
					googleId: 'g-2',
					dauthId: null,
					excludeWeekends: true,
					defaultThreshold: '75.00',
					defaultOdIsPresent: false,
					compactMode: true,
					launchOverviewView: 'donut',
					themeMode: 'system',
					backgroundStyle: 'plain',
					activeSemesterId: null,
					lastClientSurface: 'browser',
					pwaInstalledAt: null,
					lastSeenAt: now,
					createdAt: now
				}
			],
			[
				{
					userId: '11111111-1111-4111-8111-111111111111',
					activeCount: 1,
					browserCount: 0,
					standaloneCount: 1,
					latestExpiry: now
				},
				{
					userId: '22222222-2222-4222-8222-222222222222',
					activeCount: 1,
					browserCount: 1,
					standaloneCount: 0,
					latestExpiry: now
				}
			],
			[],
			[],
			[],
			[],
			[]
		);

		const data = await getAdminDashboardData();
		expect(data.stats.pwaUsers).toBe(1);
		expect(data.stats.browserOnlyUsers).toBe(1);
		expect(data.stats.pwaSessions).toBe(1);
		expect(data.stats.browserSessions).toBe(1);
	});
});
