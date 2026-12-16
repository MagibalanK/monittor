import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { getDb } from '$lib/server/db';
import {
	attendanceRecords,
	classSchedules,
	courses,
	semesterAdminCourses,
	semesterMembers,
	sharedCancellations,
	userCoursePreferences
} from '$lib/server/db/schema';
import type { RawCourseDTO, ScheduleSlotDTO } from '$lib/types';
import { isValidUuid } from '$lib/utils/ids';
import {
	computeSharedSemesterStats,
	type SharedMemberInput,
	type SharedPreferenceInput,
	type SharedRecordInput,
	type SharedSemesterStatsDTO,
	type SharedSemesterSummaryOption
} from '$lib/utils/sharedStats';
import { invalid, notFound } from '$lib/server/writes/errors';
import { hasSemesterAccessSql, requireAccessibleSemester } from '$lib/server/writes/ownership';
import { executeCte, type Executor } from '$lib/server/writes/shared';

export interface SharedStatsPagePayload {
	sharedSemesters: SharedSemesterSummaryOption[];
	selectedSemesterId: string | null;
	stats: SharedSemesterStatsDTO | null;
}

export async function getSharedSemesterStats(params: {
	userId: string;
	requestedSemesterId?: string | null;
	executor?: Executor;
}): Promise<SharedStatsPagePayload> {
	const { userId, requestedSemesterId = null, executor = getDb() } = params;

	const semRows = await executeCte<{
		id: string;
		name: string;
		start_date: string;
		end_date: string;
		member_count: number;
		is_active: boolean;
	}>(
		executor,
		sql`
			SELECT
				s.id,
				s.name,
				s.start_date,
				s.end_date,
				1 + COALESCE((
					SELECT count(*)::int
					FROM semester_members sm
					WHERE sm.semester_id = s.id
				), 0) AS member_count,
				EXISTS (
					SELECT 1 FROM users u
					WHERE u.id = ${userId}::uuid AND u.active_semester_id = s.id
				) AS is_active
			FROM semesters s
			WHERE ${hasSemesterAccessSql(sql`s.user_id`, sql`s.id`, userId)}
				AND s.is_shared = true
				AND s.deleted_at IS NULL
			ORDER BY s.start_date DESC, s.created_at DESC
		`
	);

	const sharedSemesters: SharedSemesterSummaryOption[] = semRows.map((row) => ({
		id: row.id,
		name: row.name,
		startDate: row.start_date,
		endDate: row.end_date,
		memberCount: Number(row.member_count)
	}));

	let targetSemesterId: string | null = null;
	if (requestedSemesterId !== null && requestedSemesterId !== '') {
		if (!isValidUuid(requestedSemesterId)) {
			throw invalid('Invalid semester identifier.');
		}
		targetSemesterId = requestedSemesterId;
	} else {
		const activeRow = semRows.find((r) => r.is_active);
		targetSemesterId = activeRow?.id ?? semRows[0]?.id ?? null;
	}

	if (!targetSemesterId) {
		return {
			sharedSemesters,
			selectedSemesterId: null,
			stats: null
		};
	}

	const { semester } = await requireAccessibleSemester(userId, targetSemesterId, executor);
	if (!semester.isShared) {
		throw notFound('Shared semester not found');
	}

	const [memberRows, adminCourseRows, courseRows] = await Promise.all([
		executor
			.select({
				userId: semesterMembers.userId,
				role: semesterMembers.role
			})
			.from(semesterMembers)
			.where(eq(semesterMembers.semesterId, semester.id)),
		executor
			.select({
				userId: semesterAdminCourses.userId,
				courseId: semesterAdminCourses.courseId
			})
			.from(semesterAdminCourses)
			.where(eq(semesterAdminCourses.semesterId, semester.id)),
		executor
			.select()
			.from(courses)
			.where(and(eq(courses.semesterId, semester.id), isNull(courses.deletedAt)))
			.orderBy(asc(courses.createdAt), asc(courses.name))
	]);

	const allowedByUser = new Map<string, string[]>();
	for (const row of adminCourseRows) {
		const list = allowedByUser.get(row.userId) ?? [];
		list.push(row.courseId);
		allowedByUser.set(row.userId, list);
	}

	const members: SharedMemberInput[] = [
		{ userId: semester.userId, role: 'OWNER', allowedCourseIds: [] },
		...memberRows
			.filter((m) => m.userId !== semester.userId)
			.map((m) => ({
				userId: m.userId,
				role: (m.role === 'ADMIN' ? 'ADMIN' : 'MEMBER') as 'ADMIN' | 'MEMBER',
				allowedCourseIds: m.role === 'ADMIN' ? (allowedByUser.get(m.userId) ?? []) : []
			}))
	];

	const courseIds = courseRows.map((c) => c.id);
	const memberIds = members.map((m) => m.userId);

	let scheduleRows: (typeof classSchedules.$inferSelect)[] = [];
	let prefRows: (typeof userCoursePreferences.$inferSelect)[] = [];
	let sharedCancelRows: (typeof sharedCancellations.$inferSelect)[] = [];
	let recordRows: {
		userId: string;
		courseId: string;
		scheduleId: string;
		date: string;
		status: SharedRecordInput['status'];
		updatedAt: Date;
	}[] = [];

	if (courseIds.length > 0 && memberIds.length > 0) {
		[scheduleRows, prefRows, sharedCancelRows, recordRows] = await Promise.all([
			executor
				.select()
				.from(classSchedules)
				.where(and(inArray(classSchedules.courseId, courseIds), isNull(classSchedules.deletedAt)))
				.orderBy(asc(classSchedules.startTime), asc(classSchedules.id)),
			executor
				.select()
				.from(userCoursePreferences)
				.where(
					and(
						inArray(userCoursePreferences.userId, memberIds),
						inArray(userCoursePreferences.courseId, courseIds)
					)
				),
			executor
				.select()
				.from(sharedCancellations)
				.where(
					and(
						eq(sharedCancellations.semesterId, semester.id),
						inArray(sharedCancellations.courseId, courseIds),
						isNull(sharedCancellations.deletedAt)
					)
				),
			executor
				.select({
					userId: attendanceRecords.userId,
					courseId: attendanceRecords.courseId,
					scheduleId: attendanceRecords.scheduleId,
					date: attendanceRecords.date,
					status: attendanceRecords.status,
					updatedAt: attendanceRecords.updatedAt
				})
				.from(attendanceRecords)
				.where(
					and(
						inArray(attendanceRecords.userId, memberIds),
						inArray(attendanceRecords.courseId, courseIds),
						eq(attendanceRecords.clearedOverride, false),
						isNull(attendanceRecords.deletedAt)
					)
				)
		]);
	}

	const schedulesByCourse = new Map<string, ScheduleSlotDTO[]>();
	for (const s of scheduleRows) {
		const list = schedulesByCourse.get(s.courseId) ?? [];
		list.push({
			id: s.id,
			courseId: s.courseId,
			scheduleType: s.scheduleType,
			day: s.day,
			specificDate: s.specificDate,
			startTime: s.startTime,
			endTime: s.endTime
		});
		schedulesByCourse.set(s.courseId, list);
	}

	const baseCourses: RawCourseDTO[] = courseRows.map((c) => ({
		id: c.id,
		semesterId: c.semesterId,
		name: c.name,
		description: c.description ?? null,
		color: c.color,
		iconSvg: c.iconSvg ?? 'book-open',
		threshold: Number(c.threshold ?? 75),
		odIsPresent: c.odIsPresent,
		schedules: schedulesByCourse.get(c.id) ?? []
	}));

	const preferences: SharedPreferenceInput[] = prefRows.map((p) => ({
		userId: p.userId,
		courseId: p.courseId,
		hidden: p.hidden,
		customName: p.customName,
		customColor: p.customColor,
		customIconSvg: p.customIconSvg,
		customThreshold: p.customThreshold !== null ? Number(p.customThreshold) : null,
		customOdIsPresent: p.customOdIsPresent
	}));

	const mappedRecords: SharedRecordInput[] = recordRows.map((r) => ({
		userId: r.userId,
		courseId: r.courseId,
		scheduleId: r.scheduleId,
		date: r.date,
		status: r.status,
		updatedAt: r.updatedAt.toISOString()
	}));

	const mappedCancels = sharedCancelRows.map((sc) => ({
		courseId: sc.courseId,
		scheduleId: sc.scheduleId,
		date: sc.date,
		updatedAt: sc.updatedAt.toISOString()
	}));

	const stats = computeSharedSemesterStats({
		semester: {
			id: semester.id,
			name: semester.name,
			startDate: semester.startDate,
			endDate: semester.endDate,
			shareCode: semester.shareCode ?? null
		},
		viewerUserId: userId,
		members,
		baseCourses,
		preferences,
		records: mappedRecords,
		sharedCancellations: mappedCancels
	});

	return {
		sharedSemesters,
		selectedSemesterId: semester.id,
		stats
	};
}
