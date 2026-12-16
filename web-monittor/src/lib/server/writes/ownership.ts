import { and, eq, inArray, isNull, ne, sql, type SQL } from 'drizzle-orm';
import {
	attendanceRecords,
	classNotes,
	classSchedules,
	courses,
	semesterAdminCourses,
	semesterMembers,
	semesters
} from '$lib/server/db/schema';
import { forbidden, notFound } from './errors';
import type { Executor } from './shared';

export function isSemesterMemberSql(semesterIdExpr: unknown, userId: string): SQL {
	return sql`EXISTS (
		SELECT 1 FROM semester_members sm
		WHERE sm.semester_id = ${semesterIdExpr}
			AND sm.user_id = ${userId}::uuid
	)`;
}

export function isCourseAdminSql(
	semesterIdExpr: unknown,
	courseIdExpr: unknown,
	userId: string
): SQL {
	return sql`EXISTS (
		SELECT 1
		FROM semester_members sm
		INNER JOIN semester_admin_courses sac
			ON sac.semester_id = sm.semester_id
			AND sac.user_id = sm.user_id
		WHERE sm.semester_id = ${semesterIdExpr}
			AND sm.user_id = ${userId}::uuid
			AND sm.role = 'ADMIN'
			AND sac.course_id = ${courseIdExpr}
	)`;
}

export function hasSemesterAccessSql(
	ownerIdExpr: unknown,
	semesterIdExpr: unknown,
	userId: string
): SQL {
	return sql`(${ownerIdExpr} = ${userId}::uuid OR ${isSemesterMemberSql(semesterIdExpr, userId)})`;
}

export function canEditCourseSql(
	ownerIdExpr: unknown,
	isSharedExpr: unknown,
	semesterIdExpr: unknown,
	courseIdExpr: unknown,
	userId: string
): SQL {
	return sql`(${ownerIdExpr} = ${userId}::uuid OR (${isSharedExpr} AND ${isCourseAdminSql(semesterIdExpr, courseIdExpr, userId)}))`;
}

export function isLockedSharedCancelSql(
	isSharedExpr: unknown,
	canEditExpr: unknown,
	scheduleIdExpr: unknown,
	dateExpr: SQL
): SQL {
	return sql`(
		${isSharedExpr}
		AND NOT (${canEditExpr})
		AND EXISTS (
			SELECT 1 FROM shared_cancellations sc
			WHERE sc.schedule_id = ${scheduleIdExpr}
				AND sc.date = ${dateExpr}
				AND sc.deleted_at IS NULL
		)
	)`;
}

/**
 * Single SQL realization of the active-Semester fallback rule inside write CTEs:
 * preserve the user's persisted active Semester if still accessible & live, else
 * pick the newest by (start_date DESC, created_at DESC).
 */
export function activeSemesterFallbackSql(
	userId: string,
	options?: {
		excludeAuthorized?: boolean;
		startOverrideAlias?: string;
	}
): SQL {
	const excludeClause = options?.excludeAuthorized
		? sql`AND s.id <> (SELECT id FROM authorized)`
		: sql``;
	const startOrderExpr = options?.startOverrideAlias
		? sql`COALESCE(${sql.raw(options.startOverrideAlias)}.new_start, s.start_date)`
		: sql`s.start_date`;
	const startOverrideJoin = options?.startOverrideAlias
		? sql`LEFT JOIN authorized ${sql.raw(options.startOverrideAlias)} ON ${sql.raw(options.startOverrideAlias)}.id = s.id`
		: sql``;

	return sql`COALESCE(
		(
			SELECT s.id
			FROM semesters s
			INNER JOIN users u ON u.id = ${userId}::uuid
			WHERE ${hasSemesterAccessSql(sql`s.user_id`, sql`s.id`, userId)}
				AND s.deleted_at IS NULL
				${excludeClause}
				AND s.id = u.active_semester_id
			LIMIT 1
		),
		(
			SELECT s.id
			FROM semesters s
			${startOverrideJoin}
			WHERE ${hasSemesterAccessSql(sql`s.user_id`, sql`s.id`, userId)}
				AND s.deleted_at IS NULL
				${excludeClause}
			ORDER BY ${startOrderExpr} DESC, s.created_at DESC
			LIMIT 1
		)
	)`;
}

/** Shared upsert SQL for `shared_cancellations`, parameterized by source SELECT and course scope. */
export function upsertSharedCancelSql(params: {
	selectSql: SQL;
	courseScopeWhereSql: SQL;
	nowIso: string;
	returningSql: SQL;
}): SQL {
	return sql`
		INSERT INTO shared_cancellations (semester_id, course_id, schedule_id, date, deleted_at, updated_at)
		${params.selectSql}
		ON CONFLICT (schedule_id, date) DO UPDATE
			SET course_id = EXCLUDED.course_id,
				semester_id = EXCLUDED.semester_id,
				deleted_at = NULL,
				updated_at = EXCLUDED.updated_at
			WHERE ${params.courseScopeWhereSql}
		RETURNING ${params.returningSql}
	`;
}

/** Soft-deletes personal attendance records overwritten by a shared cancellation. */
export function overwritePersonalAttendanceSql(params: {
	fromSql: SQL;
	scheduleIdExpr: SQL;
	dateExpr: SQL;
	nowIso: string;
	extraWhereSql?: SQL;
	returningSql?: SQL;
}): SQL {
	return sql`
		UPDATE attendance_records
		SET deleted_at = ${params.nowIso}::timestamptz,
			cleared_override = false,
			updated_at = ${params.nowIso}::timestamptz
		FROM ${params.fromSql}
		WHERE attendance_records.schedule_id = ${params.scheduleIdExpr}
			AND attendance_records.date = ${params.dateExpr}
			AND attendance_records.deleted_at IS NULL
			${params.extraWhereSql ?? sql``}
		${params.returningSql ? sql`RETURNING ${params.returningSql}` : sql``}
	`;
}

/** Soft-deletes active shared cancellations when an owner/course-admin writes personal attendance. */
export function clearSharedCancelOnWriteSql(params: {
	fromSql: SQL;
	scheduleIdExpr: SQL;
	dateExpr: SQL;
	nowIso: string;
	extraWhereSql?: SQL;
	returningSql?: SQL;
}): SQL {
	return sql`
		UPDATE shared_cancellations
		SET deleted_at = ${params.nowIso}::timestamptz,
			updated_at = ${params.nowIso}::timestamptz
		FROM ${params.fromSql}
		WHERE shared_cancellations.schedule_id = ${params.scheduleIdExpr}
			AND shared_cancellations.date = ${params.dateExpr}
			AND shared_cancellations.deleted_at IS NULL
			${params.extraWhereSql ?? sql``}
		RETURNING ${params.returningSql ?? sql`shared_cancellations.schedule_id`}
	`;
}

/** Ownership is derived through the parent chain, never from a caller-supplied flag. */
export async function requireOwnedSemester(userId: string, id: string, executor: Executor) {
	const rows = await executor
		.select()
		.from(semesters)
		.where(and(eq(semesters.id, id), isNull(semesters.deletedAt)));
	const row = rows[0];
	if (!row) throw notFound('Semester not found');
	if (row.userId !== userId) throw forbidden('Semester not found');
	return row;
}

export async function requireAccessibleSemester(userId: string, id: string, executor: Executor) {
	const rows = await executor
		.select()
		.from(semesters)
		.where(and(eq(semesters.id, id), isNull(semesters.deletedAt)));
	const row = rows[0];
	if (!row) throw notFound('Semester not found');
	if (row.userId === userId) return { semester: row, isOwner: true, isAdmin: false };

	const [member] = await executor
		.select()
		.from(semesterMembers)
		.where(and(eq(semesterMembers.semesterId, id), eq(semesterMembers.userId, userId)))
		.limit(1);
	if (!member) throw forbidden('Semester not found');
	return { semester: row, isOwner: false, isAdmin: member.role === 'ADMIN' };
}

export async function requireAccessibleCourse(
	userId: string,
	id: string,
	executor: Executor
) {
	const rows = await executor
		.select({ course: courses, semester: semesters })
		.from(courses)
		.innerJoin(semesters, eq(courses.semesterId, semesters.id))
		.where(and(eq(courses.id, id), isNull(courses.deletedAt), isNull(semesters.deletedAt)))
		.limit(1);
	const row = rows[0];
	if (!row) throw notFound('Course not found');
	if (row.semester.userId === userId) {
		return { course: row.course, semester: row.semester, isOwner: true, isAdmin: false };
	}

	const [member] = await executor
		.select()
		.from(semesterMembers)
		.where(and(eq(semesterMembers.semesterId, row.semester.id), eq(semesterMembers.userId, userId)))
		.limit(1);
	if (!member) throw forbidden('Course not found');

	let isAdmin = false;
	if (member.role === 'ADMIN' && row.semester.isShared) {
		const [adminCourse] = await executor
			.select({ id: semesterAdminCourses.id })
			.from(semesterAdminCourses)
			.where(
				and(
					eq(semesterAdminCourses.semesterId, row.semester.id),
					eq(semesterAdminCourses.userId, userId),
					eq(semesterAdminCourses.courseId, id)
				)
			)
			.limit(1);
		isAdmin = Boolean(adminCourse);
	}
	return { course: row.course, semester: row.semester, isOwner: false, isAdmin };
}

export async function requireEditableCourse(userId: string, id: string, executor: Executor) {
	const accessible = await requireAccessibleCourse(userId, id, executor);
	if (!accessible.isOwner && !accessible.isAdmin) throw forbidden('Course not found');
	return { course: accessible.course, semester: accessible.semester };
}

export async function requireOwnedCourse(userId: string, id: string, executor: Executor) {
	const rows = await executor
		.select({ course: courses, semester: semesters })
		.from(courses)
		.innerJoin(semesters, eq(courses.semesterId, semesters.id))
		.where(
			and(eq(courses.id, id), isNull(courses.deletedAt), isNull(semesters.deletedAt))
		);
	const row = rows[0];
	if (!row) throw notFound('Course not found');
	if (row.semester.userId !== userId) throw forbidden('Course not found');
	return row;
}

export async function requireOwnedSchedule(userId: string, id: string, executor: Executor) {
	const rows = await executor
		.select({ schedule: classSchedules, course: courses, semester: semesters })
		.from(classSchedules)
		.innerJoin(courses, eq(classSchedules.courseId, courses.id))
		.innerJoin(semesters, eq(courses.semesterId, semesters.id))
		.where(
			and(
				eq(classSchedules.id, id),
				isNull(classSchedules.deletedAt),
				isNull(courses.deletedAt),
				isNull(semesters.deletedAt)
			)
		);
	const row = rows[0];
	if (!row) throw notFound('Schedule slot not found');
	if (row.semester.userId !== userId) throw forbidden('Schedule slot not found');
	return row;
}

async function requireOwnedDatedTargets(
	table: typeof attendanceRecords | typeof classNotes,
	label: string,
	userId: string,
	targets: { scheduleId: string; date: string }[],
	executor: Executor
) {
	if (targets.length === 0) return;
	const keys = new Set(targets.map((target) => `${target.scheduleId}|${target.date}`));
	const rows = await executor
		.select({ scheduleId: table.scheduleId, date: table.date })
		.from(table)
		.innerJoin(courses, eq(table.courseId, courses.id))
		.innerJoin(semesters, eq(courses.semesterId, semesters.id))
		.where(
			and(
				eq(table.userId, userId),
				ne(semesters.userId, userId),
				sql`NOT (${isSemesterMemberSql(semesters.id, userId)})`,
				inArray(
					table.scheduleId,
					[...new Set(targets.map((target) => target.scheduleId))]
				)
			)
		);
	const foreign = rows.find((row) => keys.has(`${row.scheduleId}|${row.date}`));
	if (foreign) {
		throw forbidden(`Cannot write foreign ${label}: ${foreign.scheduleId}|${foreign.date}`);
	}
}

/** The record ownership pre-check keyed by (schedule, date), not by a caller id. */
export async function requireOwnedRecordTargets(
	userId: string,
	targets: { scheduleId: string; date: string }[],
	executor: Executor
) {
	await requireOwnedDatedTargets(attendanceRecords, 'Attendance', userId, targets, executor);
}

/** The note ownership pre-check keyed by (schedule, date), not by a caller id. */
export async function requireOwnedNoteTargets(
	userId: string,
	targets: { scheduleId: string; date: string }[],
	executor: Executor
) {
	await requireOwnedDatedTargets(classNotes, 'Note', userId, targets, executor);
}
