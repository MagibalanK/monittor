import { env } from '$env/dynamic/private';
import { and, desc, eq, gt, isNull, sql } from 'drizzle-orm';
import type { ActivitiesState } from '$lib/activities';
import { describeActivity } from '$lib/activities/describe';
import { enrichStateFromHistory } from '$lib/activities/timeline';
import type { ClientSurface } from '$lib/pwa/clientSurface';
import type { RawCourseDTO, SemesterDTO } from '$lib/types';
import type { UndoableActivity } from '$lib/types/history';
import { isValidUuid } from '$lib/utils/ids';
import { getDb } from './db';
import {
	activityLogs,
	attendanceRecords,
	courses,
	semesters,
	sessions,
	users
} from './db/schema';

export interface AdminUserSummary {
	id: string;
	email: string;
	name: string | null;
	avatarUrl: string | null;
	rollNumber: string | null;
	department: string | null;
	hasGoogle: boolean;
	hasDauth: boolean;
	activeSemesterName: string | null;
	semesterCount: number;
	courseCount: number;
	attendanceCount: number;
	attendedCount: number;
	absentCount: number;
	odCount: number;
	cancelledCount: number;
	activityCount: number;
	undoneActivityCount: number;
	activeSessionCount: number;
	themeMode: string;
	darkPalette: string;
	launchOverviewView: string;
	compactMode: boolean;
	excludeWeekends: boolean;
	defaultThreshold: number;
	defaultOdIsPresent: boolean;
	lastClientSurface: ClientSurface | null;
	pwaInstalledAt: string | null;
	lastSeenAt: string | null;
	browserSessionCount: number;
	standaloneSessionCount: number;
	createdAt: string;
	lastActivityAt: string | null;
	lastAttendanceAt: string | null;
	latestSessionExpiry: string | null;
}

export interface AdminActivityEntry {
	id: string;
	userId: string;
	userEmail: string;
	userName: string | null;
	actionType: string;
	semesterId: string | null;
	description: string;
	undone: boolean;
	createdAt: string;
}

export interface AdminSelectedUserDetail {
	userId: string;
	semesters: (SemesterDTO & {
		isActive: boolean;
		courses: {
			id: string;
			name: string;
			threshold: number;
			odIsPresent: boolean;
		}[];
	})[];
	activities: AdminActivityEntry[];
}

export interface AdminDashboardPayload {
	generatedAt: string;
	stats: {
		totalUsers: number;
		activeLast24h: number;
		activeLast7d: number;
		activeSessions: number;
		pwaUsers: number;
		browserOnlyUsers: number;
		pwaSessions: number;
		browserSessions: number;
		totalSemesters: number;
		totalCourses: number;
		totalAttendanceRecords: number;
		totalActivityLogs: number;
		totalUndoneLogs: number;
	};
	users: AdminUserSummary[];
	recentActivities: AdminActivityEntry[];
	selectedUser: AdminSelectedUserDetail | null;
}

const GLOBAL_ACTIVITY_LIMIT = 200;
const USER_ACTIVITY_LIMIT = 200;

export function parseAdminEmails(raw: string | undefined): Set<string> {
	if (!raw) return new Set();
	return new Set(
		raw
			.split(',')
			.map((item) => item.trim().toLowerCase())
			.filter(Boolean)
	);
}

export function isAdminEmail(
	email: string | null | undefined,
	rawAdminEmails = env.ADMIN_EMAILS
): boolean {
	if (!email) return false;
	const allowlist = parseAdminEmails(rawAdminEmails);
	return allowlist.has(email.trim().toLowerCase());
}

export function isAdminUser(
	user: Pick<NonNullable<App.Locals['user']>, 'email'> | null | undefined
): boolean {
	return isAdminEmail(user?.email);
}

function toIsoTimestamp(value: Date | string | null | undefined): string | null {
	if (!value) return null;
	if (value instanceof Date) {
		return Number.isNaN(value.getTime()) ? null : value.toISOString();
	}
	const parsed = new Date(value);
	return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function normalizeClientSurface(value: string | null | undefined): ClientSurface | null {
	return value === 'browser' || value === 'standalone' || value === 'android' ? value : null;
}

function capitalize(value: string): string {
	return value ? value[0].toUpperCase() + value.slice(1) : value;
}

function formatFallbackActionType(actionType: string): string {
	return actionType
		.toLowerCase()
		.split('_')
		.map((part) => capitalize(part))
		.join(' ');
}

function isUndoablePayload(payload: unknown): payload is UndoableActivity {
	return Boolean(
		payload &&
			typeof payload === 'object' &&
			'type' in payload &&
			typeof (payload as { type?: unknown }).type === 'string'
	);
}

function describeLogRows(
	rows: {
		id: string;
		userId: string;
		actionType: string;
		semesterId: string | null;
		payload: Record<string, unknown>;
		undone: boolean;
		createdAt: Date | string;
	}[],
	userById: Map<string, { email: string; name: string | null }>,
	stateByUser: Map<string, ActivitiesState>
): AdminActivityEntry[] {
	const activitiesByUser = new Map<string, UndoableActivity[]>();
	for (const row of rows) {
		if (!isUndoablePayload(row.payload)) continue;
		const existing = activitiesByUser.get(row.userId) ?? [];
		existing.push(row.payload);
		activitiesByUser.set(row.userId, existing);
	}

	const enrichedStateByUser = new Map<string, ActivitiesState>();
	for (const [userId, userActivities] of activitiesByUser) {
		const baseState = stateByUser.get(userId) ?? {
			semesters: [],
			activeSemesterId: null,
			courses: [],
			records: []
		};
		enrichedStateByUser.set(userId, enrichStateFromHistory(baseState, userActivities));
	}

	return rows.map((row) => {
		const owner = userById.get(row.userId);
		let description = formatFallbackActionType(row.actionType);
		if (isUndoablePayload(row.payload)) {
			const state = enrichedStateByUser.get(row.userId) ?? {
				semesters: [],
				activeSemesterId: null,
				courses: [],
				records: []
			};
			description = capitalize(describeActivity(row.payload, state));
		}

		return {
			id: row.id,
			userId: row.userId,
			userEmail: owner?.email ?? 'Unknown user',
			userName: owner?.name ?? null,
			actionType: row.actionType,
			semesterId: row.semesterId,
			description,
			undone: row.undone,
			createdAt: toIsoTimestamp(row.createdAt) ?? new Date(0).toISOString()
		};
	});
}

export async function getAdminDashboardData(
	selectedUserId?: string | null
): Promise<AdminDashboardPayload> {
	const db = getDb();
	const now = new Date();
	const validSelectedUserId = selectedUserId && isValidUuid(selectedUserId) ? selectedUserId : null;

	const [
		userRows,
		sessionStatsRows,
		semesterRows,
		courseRows,
		attendanceStatsRows,
		activityStatsRows,
		recentLogRows,
		selectedUserLogRows
	] = await Promise.all([
		db
			.select({
				id: users.id,
				email: users.email,
				name: users.name,
				avatarUrl: users.avatarUrl,
				rollNumber: users.rollNumber,
				department: users.department,
				googleId: users.googleId,
				dauthId: users.dauthId,
				excludeWeekends: users.excludeWeekends,
				defaultThreshold: users.defaultThreshold,
				defaultOdIsPresent: users.defaultOdIsPresent,
				compactMode: users.compactMode,
				launchOverviewView: users.launchOverviewView,
				themeMode: users.themeMode,
				darkPalette: users.darkPalette,
				activeSemesterId: users.activeSemesterId,
				lastClientSurface: users.lastClientSurface,
				pwaInstalledAt: users.pwaInstalledAt,
				lastSeenAt: users.lastSeenAt,
				createdAt: users.createdAt
			})
			.from(users)
			.orderBy(desc(users.createdAt)),
		db
			.select({
				userId: sessions.userId,
				activeCount: sql<number>`count(*)::int`,
				browserCount: sql<number>`count(*) filter (where ${sessions.clientSurface} = 'browser')::int`,
				standaloneCount: sql<number>`count(*) filter (where ${sessions.clientSurface} IN ('standalone', 'android'))::int`,
				latestExpiry: sql<Date | string | null>`max(${sessions.expiresAt})`
			})
			.from(sessions)
			.where(gt(sessions.expiresAt, now))
			.groupBy(sessions.userId),
		db
			.select({
				id: semesters.id,
				userId: semesters.userId,
				name: semesters.name,
				startDate: semesters.startDate,
				endDate: semesters.endDate
			})
			.from(semesters)
			.where(isNull(semesters.deletedAt)),
		db
			.select({
				id: courses.id,
				semesterId: courses.semesterId,
				userId: semesters.userId,
				name: courses.name,
				color: courses.color,
				iconSvg: courses.iconSvg,
				threshold: courses.threshold,
				odIsPresent: courses.odIsPresent
			})
			.from(courses)
			.innerJoin(semesters, eq(courses.semesterId, semesters.id))
			.where(and(isNull(courses.deletedAt), isNull(semesters.deletedAt))),
		db
			.select({
				userId: attendanceRecords.userId,
				totalCount: sql<number>`count(*)::int`,
				attendedCount: sql<number>`count(*) filter (where ${attendanceRecords.status} = 'ATTENDED')::int`,
				absentCount: sql<number>`count(*) filter (where ${attendanceRecords.status} = 'ABSENT')::int`,
				odCount: sql<number>`count(*) filter (where ${attendanceRecords.status} = 'OD')::int`,
				cancelledCount: sql<number>`count(*) filter (where ${attendanceRecords.status} = 'CANCELLED')::int`,
				lastUpdatedAt: sql<Date | string | null>`max(${attendanceRecords.updatedAt})`
			})
			.from(attendanceRecords)
			.innerJoin(courses, eq(attendanceRecords.courseId, courses.id))
			.innerJoin(semesters, eq(courses.semesterId, semesters.id))
			.where(
				and(
					isNull(attendanceRecords.deletedAt),
					eq(attendanceRecords.clearedOverride, false),
					isNull(courses.deletedAt),
					isNull(semesters.deletedAt)
				)
			)
			.groupBy(attendanceRecords.userId),
		db
			.select({
				userId: activityLogs.userId,
				totalCount: sql<number>`count(*)::int`,
				undoneCount: sql<number>`count(*) filter (where ${activityLogs.undone} = true)::int`,
				lastActivityAt: sql<Date | string | null>`max(${activityLogs.createdAt})`
			})
			.from(activityLogs)
			.groupBy(activityLogs.userId),
		db
			.select()
			.from(activityLogs)
			.orderBy(desc(activityLogs.createdAt))
			.limit(GLOBAL_ACTIVITY_LIMIT),
		validSelectedUserId
			? db
					.select()
					.from(activityLogs)
					.where(eq(activityLogs.userId, validSelectedUserId))
					.orderBy(desc(activityLogs.createdAt))
					.limit(USER_ACTIVITY_LIMIT)
			: Promise.resolve([])
	]);

	const sessionByUser = new Map(sessionStatsRows.map((row) => [row.userId, row]));
	const attendanceByUser = new Map(attendanceStatsRows.map((row) => [row.userId, row]));
	const activityByUser = new Map(activityStatsRows.map((row) => [row.userId, row]));

	const semesterById = new Map<string, SemesterDTO>();
	const semestersByUser = new Map<string, SemesterDTO[]>();
	for (const row of semesterRows) {
		const dto: SemesterDTO = {
			id: row.id,
			name: row.name,
			startDate: row.startDate,
			endDate: row.endDate
		};
		semesterById.set(row.id, dto);
		const list = semestersByUser.get(row.userId) ?? [];
		list.push(dto);
		semestersByUser.set(row.userId, list);
	}

	const coursesByUser = new Map<string, RawCourseDTO[]>();
	const coursesBySemester = new Map<string, RawCourseDTO[]>();
	for (const row of courseRows) {
		const dto: RawCourseDTO = {
			id: row.id,
			semesterId: row.semesterId,
			name: row.name,
			color: row.color,
			iconSvg: row.iconSvg ?? 'book-open',
			threshold: Number(row.threshold),
			odIsPresent: row.odIsPresent,
			schedules: []
		};
		const userList = coursesByUser.get(row.userId) ?? [];
		userList.push(dto);
		coursesByUser.set(row.userId, userList);

		const semList = coursesBySemester.get(row.semesterId) ?? [];
		semList.push(dto);
		coursesBySemester.set(row.semesterId, semList);
	}

	const userMetaById = new Map<string, { email: string; name: string | null }>();
	const stateByUser = new Map<string, ActivitiesState>();

	const oneDayAgoMs = now.getTime() - 24 * 60 * 60 * 1000;
	const sevenDaysAgoMs = now.getTime() - 7 * 24 * 60 * 60 * 1000;
	let activeLast24h = 0;
	let activeLast7d = 0;
	let activeSessions = 0;
	let pwaUsers = 0;
	let browserOnlyUsers = 0;
	let pwaSessions = 0;
	let browserSessions = 0;
	let totalAttendanceRecords = 0;
	let totalActivityLogs = 0;
	let totalUndoneLogs = 0;

	const userSummaries: AdminUserSummary[] = userRows.map((row) => {
		const sessionStats = sessionByUser.get(row.id);
		const attendanceStats = attendanceByUser.get(row.id);
		const activityStats = activityByUser.get(row.id);
		const userSemesters = semestersByUser.get(row.id) ?? [];
		const userCourses = coursesByUser.get(row.id) ?? [];

		const lastActivityAt = toIsoTimestamp(activityStats?.lastActivityAt);
		if (lastActivityAt) {
			const ms = new Date(lastActivityAt).getTime();
			if (ms >= oneDayAgoMs) activeLast24h += 1;
			if (ms >= sevenDaysAgoMs) activeLast7d += 1;
		}

		const activeSessionCount = sessionStats?.activeCount ?? 0;
		const browserSessionCount = sessionStats?.browserCount ?? 0;
		const standaloneSessionCount = sessionStats?.standaloneCount ?? 0;
		const lastClientSurface = normalizeClientSurface(row.lastClientSurface);
		const pwaInstalledAt = toIsoTimestamp(row.pwaInstalledAt);
		const lastSeenAt = toIsoTimestamp(row.lastSeenAt);
		const isPwaUser = Boolean(
			pwaInstalledAt ||
				lastClientSurface === 'standalone' ||
				lastClientSurface === 'android' ||
				standaloneSessionCount > 0
		);
		const isBrowserOnly =
			!isPwaUser && (lastClientSurface === 'browser' || browserSessionCount > 0);
		if (isPwaUser) pwaUsers += 1;
		else if (isBrowserOnly) browserOnlyUsers += 1;

		const attendanceCount = attendanceStats?.totalCount ?? 0;
		const activityCount = activityStats?.totalCount ?? 0;
		const undoneActivityCount = activityStats?.undoneCount ?? 0;

		activeSessions += activeSessionCount;
		pwaSessions += standaloneSessionCount;
		browserSessions += browserSessionCount;
		totalAttendanceRecords += attendanceCount;
		totalActivityLogs += activityCount;
		totalUndoneLogs += undoneActivityCount;

		userMetaById.set(row.id, { email: row.email, name: row.name });
		stateByUser.set(row.id, {
			semesters: userSemesters,
			activeSemesterId: row.activeSemesterId,
			courses: userCourses,
			records: []
		});

		return {
			id: row.id,
			email: row.email,
			name: row.name,
			avatarUrl: row.avatarUrl,
			rollNumber: row.rollNumber,
			department: row.department,
			hasGoogle: Boolean(row.googleId),
			hasDauth: Boolean(row.dauthId),
			activeSemesterName: row.activeSemesterId
				? (semesterById.get(row.activeSemesterId)?.name ?? null)
				: null,
			semesterCount: userSemesters.length,
			courseCount: userCourses.length,
			attendanceCount,
			attendedCount: attendanceStats?.attendedCount ?? 0,
			absentCount: attendanceStats?.absentCount ?? 0,
			odCount: attendanceStats?.odCount ?? 0,
			cancelledCount: attendanceStats?.cancelledCount ?? 0,
			activityCount,
			undoneActivityCount,
			activeSessionCount,
			themeMode: row.themeMode,
			darkPalette: row.darkPalette,
			launchOverviewView: row.launchOverviewView,
			compactMode: row.compactMode,
			excludeWeekends: row.excludeWeekends,
			defaultThreshold: Number(row.defaultThreshold),
			defaultOdIsPresent: row.defaultOdIsPresent,
			lastClientSurface,
			pwaInstalledAt,
			lastSeenAt,
			browserSessionCount,
			standaloneSessionCount,
			createdAt: toIsoTimestamp(row.createdAt) ?? now.toISOString(),
			lastActivityAt,
			lastAttendanceAt: toIsoTimestamp(attendanceStats?.lastUpdatedAt),
			latestSessionExpiry: toIsoTimestamp(sessionStats?.latestExpiry)
		};
	});

	const recentActivities = describeLogRows(recentLogRows, userMetaById, stateByUser);

	const selectedUserRow = validSelectedUserId
		? userRows.find((row) => row.id === validSelectedUserId)
		: undefined;

	const selectedUser: AdminSelectedUserDetail | null = selectedUserRow
		? {
				userId: selectedUserRow.id,
				semesters: (semestersByUser.get(selectedUserRow.id) ?? []).map((sem) => ({
					...sem,
					isActive: selectedUserRow.activeSemesterId === sem.id,
					courses: (coursesBySemester.get(sem.id) ?? []).map((course) => ({
						id: course.id,
						name: course.name,
						threshold: course.threshold,
						odIsPresent: course.odIsPresent
					}))
				})),
				activities: describeLogRows(selectedUserLogRows, userMetaById, stateByUser)
			}
		: null;

	return {
		generatedAt: now.toISOString(),
		stats: {
			totalUsers: userSummaries.length,
			activeLast24h,
			activeLast7d,
			activeSessions,
			pwaUsers,
			browserOnlyUsers,
			pwaSessions,
			browserSessions,
			totalSemesters: semesterRows.length,
			totalCourses: courseRows.length,
			totalAttendanceRecords,
			totalActivityLogs,
			totalUndoneLogs
		},
		users: userSummaries,
		recentActivities,
		selectedUser
	};
}
