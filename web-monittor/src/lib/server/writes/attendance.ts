import { randomUUID } from 'node:crypto';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { attendanceRecords, type ClassScheduleRow } from '$lib/server/db/schema';
import type { AttendanceRecordDTO } from '$lib/types';
import type { AttendanceStatus } from '$lib/utils/calculations';
import { isValidUuid } from '$lib/utils/ids';
import { logActivityCte, validateActivityId } from './activity';
import { forbidden, invalid, notFound } from './errors';
import {
	canEditCourseSql,
	clearSharedCancelOnWriteSql,
	hasSemesterAccessSql,
	isLockedSharedCancelSql,
	overwritePersonalAttendanceSql,
	requireOwnedRecordTargets,
	upsertSharedCancelSql
} from './ownership';
import {
	assertFoundAccess,
	executeCte,
	executorFor,
	requireDate,
	requireScheduleId,
	requireSemesterId,
	uuidArraySql,
	type Executor,
	type WriteContext
} from './shared';

const VALID_STATUSES = new Set<AttendanceStatus>(['ATTENDED', 'ABSENT', 'OD', 'CANCELLED']);

export interface AttendanceInput {
	scheduleId?: unknown;
	date?: unknown;
	status?: unknown;
	clearedOverride?: unknown;
	isSharedCancellation?: unknown;
	uncancelShared?: unknown;
}

export interface BulkAttendanceInput {
	semesterId?: unknown;
	date?: unknown;
	scheduleIds?: unknown;
	status?: unknown;
	isSharedCancellation?: unknown;
}

export interface BulkClearAttendanceInput {
	semesterId?: unknown;
	date?: unknown;
	scheduleIds?: unknown;
}

export interface BulkHolidayEntryInput {
	scheduleId?: unknown;
	date?: unknown;
}

export interface BulkHolidaysInput {
	semesterId?: unknown;
	entries?: unknown;
	isSharedCancellation?: unknown;
}

export interface RescheduleInput {
	compScheduleId?: unknown;
	scheduleId?: unknown;
	sourceDate?: unknown;
	targetDate?: unknown;
	startTime?: unknown;
	endTime?: unknown;
	isSharedCancellation?: unknown;
}

export interface AttendanceScope {
	userId: string;
	ownedCourseIds: ReadonlySet<string>;
}

function requireTime(value: unknown): string | null {
	return typeof value === 'string' ? value : null;
}

interface RawScheduleJson {
	id: string;
	course_id: string;
	schedule_type: 'REPEATING' | 'AD_HOC';
	day: ClassScheduleRow['day'];
	specific_date: string | null;
	start_time: string | null;
	end_time: string | null;
}

function toScheduleRow(raw: RawScheduleJson): ClassScheduleRow {
	return {
		id: raw.id,
		courseId: raw.course_id,
		scheduleType: raw.schedule_type,
		day: raw.day,
		specificDate: raw.specific_date,
		startTime: raw.start_time,
		endTime: raw.end_time,
		deletedAt: null
	};
}

function validateBulkScheduleIds(value: unknown): string[] {
	if (!Array.isArray(value) || value.length === 0) {
		throw invalid('At least one scheduleId is required.');
	}
	const unique = new Set<string>();
	for (const item of value) {
		unique.add(requireScheduleId(item));
	}
	return [...unique];
}

function validateBulkHolidayEntries(value: unknown): {
	scheduleIds: string[];
	entries: { scheduleId: string; date: string }[];
} {
	if (!Array.isArray(value) || value.length === 0) {
		throw invalid('At least one scheduled class entry is required.');
	}
	const scheduleIds = new Set<string>();
	const seen = new Set<string>();
	const entries: { scheduleId: string; date: string }[] = [];
	for (const item of value) {
		if (!item || typeof item !== 'object') {
			throw invalid('Each holiday entry must be an object.');
		}
		const scheduleId = requireScheduleId((item as BulkHolidayEntryInput).scheduleId);
		const date = requireDate((item as BulkHolidayEntryInput).date, 'date');
		const key = `${scheduleId}|${date}`;
		if (seen.has(key)) continue;
		seen.add(key);
		scheduleIds.add(scheduleId);
		entries.push({ scheduleId, date });
	}
	return { scheduleIds: [...scheduleIds], entries };
}

interface BulkDayRow extends Record<string, unknown> {
	sem_owner_id: string | null;
	sem_has_access?: boolean | null;
	missing_schedule_id: string | null;
	foreign_owner_id: string | null;
	mismatched_semester_id: string | null;
	rows?: { course_id: string; schedule_id: string }[];
}

async function runBulkDayMutation(
	ctx: WriteContext,
	semesterId: string,
	scheduleIds: string[],
	mutationCte: ReturnType<typeof sql>,
	selectRowsExpr: ReturnType<typeof sql>,
	accessMode: 'member' | 'editor' = 'member'
): Promise<BulkDayRow | undefined> {
	const executor = executorFor(ctx);
	const schedArray = uuidArraySql(scheduleIds);
	const [row] = await executeCte<BulkDayRow>(
		executor,
		sql`
			WITH sem AS (
				SELECT id AS semester_id, user_id AS sem_owner_id,
					${hasSemesterAccessSql(sql`semesters.user_id`, sql`semesters.id`, ctx.userId)} AS sem_has_access
				FROM semesters
				WHERE id = ${semesterId}::uuid AND deleted_at IS NULL
			),
			targets AS (
				SELECT
					req.schedule_id,
					cs.id AS found_schedule_id,
					cs.course_id,
					s.user_id AS owner_id,
					c.semester_id AS sched_semester_id,
					COALESCE(s.is_shared, false) AS is_shared,
					${hasSemesterAccessSql(sql`s.user_id`, sql`s.id`, ctx.userId)} AS has_access,
					${canEditCourseSql(sql`s.user_id`, sql`s.is_shared`, sql`s.id`, sql`c.id`, ctx.userId)} AS can_edit
				FROM unnest(${schedArray}) AS req(schedule_id)
				LEFT JOIN class_schedules cs ON cs.id = req.schedule_id AND cs.deleted_at IS NULL
				LEFT JOIN courses c ON cs.course_id = c.id AND c.deleted_at IS NULL
				LEFT JOIN semesters s ON c.semester_id = s.id AND s.deleted_at IS NULL
			),
			missing_sched AS (
				SELECT schedule_id FROM targets WHERE found_schedule_id IS NULL LIMIT 1
			),
			foreign_or_mismatched AS (
				SELECT schedule_id, owner_id, sched_semester_id
				FROM targets
				WHERE found_schedule_id IS NOT NULL
					AND (
						owner_id IS NULL
						OR NOT (${accessMode === 'editor' ? sql`can_edit` : sql`has_access`})
						OR sched_semester_id <> ${semesterId}::uuid
					)
				LIMIT 1
			),
			sem_ok AS (
				SELECT semester_id, sem_owner_id
				FROM sem
				WHERE (sem_owner_id = ${ctx.userId}::uuid OR sem_has_access)
					AND NOT EXISTS (SELECT 1 FROM missing_sched)
					AND NOT EXISTS (SELECT 1 FROM foreign_or_mismatched)
			),
			authorized AS (
				SELECT t.schedule_id, t.course_id, t.can_edit, t.is_shared
				FROM targets t
				CROSS JOIN sem_ok
			),
			${mutationCte},
			logged AS (${logActivityCte(ctx, 'sem_ok')})
			SELECT
				(SELECT sem_owner_id FROM sem) AS sem_owner_id,
				(SELECT sem_has_access FROM sem) AS sem_has_access,
				(SELECT schedule_id FROM missing_sched) AS missing_schedule_id,
				(SELECT owner_id FROM foreign_or_mismatched) AS foreign_owner_id,
				(SELECT sched_semester_id FROM foreign_or_mismatched) AS mismatched_semester_id,
				${selectRowsExpr} AS rows
		`
	);

	assertFoundAccess(row?.sem_owner_id, Boolean(row?.sem_has_access), 'Semester');
	if (row?.missing_schedule_id) {
		throw notFound('Schedule slot not found');
	}
	if (row?.mismatched_semester_id && row.foreign_owner_id === ctx.userId) {
		throw invalid('All schedule slots must belong to the target Semester.');
	}
	if (row?.foreign_owner_id || row?.mismatched_semester_id) {
		throw forbidden('Schedule slot not found');
	}
	return row;
}

export const AttendanceWrites = {
	async set(
		input: AttendanceInput,
		ctx: WriteContext
	): Promise<{ record: AttendanceRecordDTO }> {
		const executor = executorFor(ctx);
		const scheduleId = requireScheduleId(input.scheduleId);
		const date = requireDate(input.date, 'date');
		if (typeof input.status !== 'string' || !VALID_STATUSES.has(input.status as AttendanceStatus)) {
			throw invalid('A valid attendance status is required.');
		}
		validateActivityId(ctx.activity);

		const status = input.status as AttendanceStatus;
		const clearedOverride = input.clearedOverride === true;
		const isSharedCancellation = input.isSharedCancellation === true;
		const nowIso = new Date().toISOString();

		if (isSharedCancellation && status === 'CANCELLED' && !clearedOverride) {
			const [row] = await executeCte<{
				owner_id: string | null;
				can_edit?: boolean | null;
				course_id: string | null;
			}>(
				executor,
				sql`
					WITH target AS (
						SELECT cs.id AS schedule_id, c.id AS course_id, s.id AS semester_id, s.user_id AS owner_id,
							${canEditCourseSql(sql`s.user_id`, sql`s.is_shared`, sql`s.id`, sql`c.id`, ctx.userId)} AS can_edit
						FROM class_schedules cs
						INNER JOIN courses c ON cs.course_id = c.id
						INNER JOIN semesters s ON c.semester_id = s.id
						WHERE cs.id = ${scheduleId}::uuid
							AND cs.deleted_at IS NULL
							AND c.deleted_at IS NULL
							AND s.deleted_at IS NULL
						LIMIT 1
					),
					authorized AS (
						SELECT schedule_id, course_id, semester_id FROM target WHERE owner_id = ${ctx.userId}::uuid OR can_edit
					),
					upserted_cancel AS (${upsertSharedCancelSql({
						selectSql: sql`SELECT semester_id, course_id, schedule_id, ${date}::date, NULL, ${nowIso}::timestamptz FROM authorized`,
						courseScopeWhereSql: sql`shared_cancellations.course_id IN (SELECT course_id FROM authorized)`,
						nowIso,
						returningSql: sql`course_id`
					})}),
					overwritten_personal AS (${overwritePersonalAttendanceSql({
						fromSql: sql`authorized`,
						scheduleIdExpr: sql`authorized.schedule_id`,
						dateExpr: sql`${date}::date`,
						nowIso
					})}),
					logged AS (${logActivityCte(ctx, 'upserted_cancel')})
					SELECT
						(SELECT owner_id FROM target) AS owner_id,
						(SELECT can_edit FROM target) AS can_edit,
						(SELECT course_id FROM upserted_cancel) AS course_id
				`
			);

			assertFoundAccess(row?.owner_id, Boolean(row?.can_edit), 'Schedule slot');
			return {
				record: {
					courseId: row!.course_id!,
					scheduleId,
					date,
					status: 'CANCELLED',
					updatedAt: nowIso
				}
			};
		}

		const [row] = await executeCte<{
			owner_id: string | null;
			has_access?: boolean | null;
			can_personal_cancel?: boolean | null;
			is_locked_shared_cancel?: boolean | null;
			course_id: string | null;
		}>(
			executor,
			sql`
				WITH target AS (
					SELECT cs.id AS schedule_id, c.id AS course_id, s.id AS semester_id, s.user_id AS owner_id,
						s.is_shared,
						${hasSemesterAccessSql(sql`s.user_id`, sql`s.id`, ctx.userId)} AS has_access,
						${canEditCourseSql(sql`s.user_id`, sql`s.is_shared`, sql`s.id`, sql`c.id`, ctx.userId)} AS can_edit,
						(NOT s.is_shared OR (NOT ${clearedOverride} AND ${status} <> 'CANCELLED')) AS can_personal_cancel,
						${isLockedSharedCancelSql(
							sql`s.is_shared`,
							canEditCourseSql(sql`s.user_id`, sql`s.is_shared`, sql`s.id`, sql`c.id`, ctx.userId),
							sql`cs.id`,
							sql`${date}::date`
						)} AS is_locked_shared_cancel
					FROM class_schedules cs
					INNER JOIN courses c ON cs.course_id = c.id
					INNER JOIN semesters s ON c.semester_id = s.id
					WHERE cs.id = ${scheduleId}::uuid
						AND cs.deleted_at IS NULL
						AND c.deleted_at IS NULL
						AND s.deleted_at IS NULL
					LIMIT 1
				),
				authorized AS (
					SELECT schedule_id, course_id, is_shared, can_edit FROM target
					WHERE (owner_id = ${ctx.userId}::uuid OR has_access)
						AND can_personal_cancel
						AND NOT is_locked_shared_cancel
				),
				upserted AS (
					INSERT INTO attendance_records (user_id, course_id, schedule_id, date, status, cleared_override, deleted_at, updated_at)
					SELECT ${ctx.userId}::uuid, course_id, schedule_id, ${date}::date, ${status}::attendance_status, ${clearedOverride}, NULL, ${nowIso}::timestamptz
					FROM authorized
					ON CONFLICT (user_id, schedule_id, date) DO UPDATE
						SET course_id = EXCLUDED.course_id,
							status = EXCLUDED.status,
							cleared_override = EXCLUDED.cleared_override,
							deleted_at = NULL,
							updated_at = EXCLUDED.updated_at
						WHERE attendance_records.course_id IN (SELECT course_id FROM authorized)
							AND attendance_records.user_id = ${ctx.userId}::uuid
					RETURNING course_id
				),
				uncancelled_shared AS (${clearSharedCancelOnWriteSql({
					fromSql: sql`authorized`,
					scheduleIdExpr: sql`authorized.schedule_id`,
					dateExpr: sql`${date}::date`,
					nowIso,
					extraWhereSql: sql`AND authorized.is_shared AND authorized.can_edit`
				})}),
				logged AS (${logActivityCte(ctx, 'upserted')})
				SELECT
					(SELECT owner_id FROM target) AS owner_id,
					(SELECT has_access FROM target) AS has_access,
					(SELECT can_personal_cancel FROM target) AS can_personal_cancel,
					(SELECT is_locked_shared_cancel FROM target) AS is_locked_shared_cancel,
					(SELECT course_id FROM upserted) AS course_id
			`
		);

		assertFoundAccess(
			row?.owner_id,
			Boolean(row?.has_access) &&
				row?.can_personal_cancel !== false &&
				row?.is_locked_shared_cancel !== true,
			'Schedule slot'
		);
		return {
			record: {
				courseId: row!.course_id!,
				scheduleId,
				date,
				status,
				...(clearedOverride ? { clearedOverride: true } : {}),
				updatedAt: nowIso
			}
		};
	},

	async clear(input: AttendanceInput, ctx: WriteContext): Promise<void> {
		const executor = executorFor(ctx);
		const scheduleId = requireScheduleId(input.scheduleId);
		const date = requireDate(input.date, 'date');
		validateActivityId(ctx.activity);

		const nowIso = new Date().toISOString();
		if (input.uncancelShared === true) {
			const [row] = await executeCte<{ owner_id: string | null; can_edit?: boolean | null }>(
				executor,
				sql`
					WITH target AS (
						SELECT cs.id AS schedule_id, c.id AS course_id, s.user_id AS owner_id,
							${canEditCourseSql(sql`s.user_id`, sql`s.is_shared`, sql`s.id`, sql`c.id`, ctx.userId)} AS can_edit
						FROM class_schedules cs
						INNER JOIN courses c ON cs.course_id = c.id
						INNER JOIN semesters s ON c.semester_id = s.id
						WHERE cs.id = ${scheduleId}::uuid
							AND cs.deleted_at IS NULL
							AND c.deleted_at IS NULL
							AND s.deleted_at IS NULL
						LIMIT 1
					),
					authorized AS (
						SELECT schedule_id, course_id FROM target WHERE owner_id = ${ctx.userId}::uuid OR can_edit
					),
					cleared_shared AS (${clearSharedCancelOnWriteSql({
						fromSql: sql`authorized`,
						scheduleIdExpr: sql`authorized.schedule_id`,
						dateExpr: sql`${date}::date`,
						nowIso,
						returningSql: sql`shared_cancellations.course_id`
					})}),
					cleared_overrides AS (${overwritePersonalAttendanceSql({
						fromSql: sql`authorized`,
						scheduleIdExpr: sql`authorized.schedule_id`,
						dateExpr: sql`${date}::date`,
						nowIso,
						extraWhereSql: sql`AND (attendance_records.cleared_override = true OR attendance_records.user_id = ${ctx.userId}::uuid)`
					})}),
					logged AS (${logActivityCte(ctx, 'authorized')})
					SELECT
						(SELECT owner_id FROM target) AS owner_id,
						(SELECT can_edit FROM target) AS can_edit
				`
			);

			assertFoundAccess(row?.owner_id, Boolean(row?.can_edit), 'Schedule slot');
			return;
		}

		const [row] = await executeCte<{
			owner_id: string | null;
			has_access?: boolean | null;
			is_locked_shared_cancel?: boolean | null;
		}>(
			executor,
			sql`
				WITH target AS (
					SELECT cs.id AS schedule_id, c.id AS course_id, s.user_id AS owner_id,
						${hasSemesterAccessSql(sql`s.user_id`, sql`s.id`, ctx.userId)} AS has_access,
						${isLockedSharedCancelSql(
							sql`s.is_shared`,
							canEditCourseSql(sql`s.user_id`, sql`s.is_shared`, sql`s.id`, sql`c.id`, ctx.userId),
							sql`cs.id`,
							sql`${date}::date`
						)} AS is_locked_shared_cancel
					FROM class_schedules cs
					INNER JOIN courses c ON cs.course_id = c.id
					INNER JOIN semesters s ON c.semester_id = s.id
					WHERE cs.id = ${scheduleId}::uuid
						AND cs.deleted_at IS NULL
						AND c.deleted_at IS NULL
						AND s.deleted_at IS NULL
					LIMIT 1
				),
				authorized AS (
					SELECT schedule_id, course_id FROM target
					WHERE (owner_id = ${ctx.userId}::uuid OR has_access)
						AND NOT is_locked_shared_cancel
				),
				cleared AS (
					UPDATE attendance_records
					SET deleted_at = ${nowIso}::timestamptz,
						cleared_override = false,
						updated_at = ${nowIso}::timestamptz
					FROM authorized
					WHERE attendance_records.user_id = ${ctx.userId}::uuid
						AND attendance_records.course_id = authorized.course_id
						AND attendance_records.schedule_id = authorized.schedule_id
						AND attendance_records.date = ${date}::date
					RETURNING attendance_records.course_id
				),
				logged AS (${logActivityCte(ctx, 'authorized')})
				SELECT
					(SELECT owner_id FROM target) AS owner_id,
					(SELECT has_access FROM target) AS has_access,
					(SELECT is_locked_shared_cancel FROM target) AS is_locked_shared_cancel
			`
		);

		assertFoundAccess(
			row?.owner_id,
			Boolean(row?.has_access) && row?.is_locked_shared_cancel !== true,
			'Schedule slot'
		);
	},

	async bulkSetForDay(
		input: BulkAttendanceInput,
		ctx: WriteContext
	): Promise<{ entries: AttendanceRecordDTO[] }> {
		const semesterId = requireSemesterId(input.semesterId);
		const date = requireDate(input.date, 'date');
		if (
			typeof input.status !== 'string' ||
			!VALID_STATUSES.has(input.status as AttendanceStatus)
		) {
			throw invalid('A valid attendance status is required.');
		}
		const status = input.status as AttendanceStatus;
		const scheduleIds = validateBulkScheduleIds(input.scheduleIds);
		validateActivityId(ctx.activity);

		const nowIso = new Date().toISOString();
		if (input.isSharedCancellation === true && status === 'CANCELLED') {
			const row = await runBulkDayMutation(
				ctx,
				semesterId,
				scheduleIds,
				sql`upserted AS (${upsertSharedCancelSql({
					selectSql: sql`SELECT ${semesterId}::uuid, a.course_id, a.schedule_id, ${date}::date, NULL, ${nowIso}::timestamptz FROM authorized a`,
					courseScopeWhereSql: sql`shared_cancellations.course_id IN (SELECT course_id FROM authorized)`,
					nowIso,
					returningSql: sql`course_id, schedule_id`
				})}),
				overwritten_personal AS (${overwritePersonalAttendanceSql({
					fromSql: sql`authorized a`,
					scheduleIdExpr: sql`a.schedule_id`,
					dateExpr: sql`${date}::date`,
					nowIso
				})})`,
				sql`COALESCE((SELECT json_agg(row_to_json(u)) FROM upserted u), '[]'::json)`,
				'editor'
			);

			return {
				entries: (row?.rows ?? []).map((u) => ({
					courseId: u.course_id,
					scheduleId: u.schedule_id,
					date,
					status: 'CANCELLED',
					updatedAt: nowIso
				}))
			};
		}

		const row = await runBulkDayMutation(
			ctx,
			semesterId,
			scheduleIds,
			sql`upserted AS (
				INSERT INTO attendance_records (user_id, course_id, schedule_id, date, status, cleared_override, deleted_at, updated_at)
				SELECT ${ctx.userId}::uuid, a.course_id, a.schedule_id, ${date}::date, ${status}::attendance_status, false, NULL, ${nowIso}::timestamptz
				FROM authorized a
				WHERE (NOT a.is_shared OR ${status} <> 'CANCELLED')
					AND NOT ${isLockedSharedCancelSql(sql`a.is_shared`, sql`a.can_edit`, sql`a.schedule_id`, sql`${date}::date`)}
				ON CONFLICT (user_id, schedule_id, date) DO UPDATE
					SET course_id = EXCLUDED.course_id,
						status = EXCLUDED.status,
						cleared_override = false,
						deleted_at = NULL,
						updated_at = EXCLUDED.updated_at
					WHERE attendance_records.course_id IN (SELECT course_id FROM authorized)
						AND attendance_records.user_id = ${ctx.userId}::uuid
				RETURNING course_id, schedule_id
			),
			uncancelled_shared AS (${clearSharedCancelOnWriteSql({
				fromSql: sql`authorized a`,
				scheduleIdExpr: sql`a.schedule_id`,
				dateExpr: sql`${date}::date`,
				nowIso,
				extraWhereSql: sql`AND a.is_shared AND a.can_edit`
			})})`,
			sql`COALESCE((SELECT json_agg(row_to_json(u)) FROM upserted u), '[]'::json)`
		);

		return {
			entries: (row?.rows ?? []).map((u) => ({
				courseId: u.course_id,
				scheduleId: u.schedule_id,
				date,
				status,
				updatedAt: nowIso
			}))
		};
	},

	async bulkClearForDay(input: BulkClearAttendanceInput, ctx: WriteContext): Promise<void> {
		const semesterId = requireSemesterId(input.semesterId);
		const date = requireDate(input.date, 'date');
		const scheduleIds = validateBulkScheduleIds(input.scheduleIds);
		validateActivityId(ctx.activity);

		const nowIso = new Date().toISOString();
		await runBulkDayMutation(
			ctx,
			semesterId,
			scheduleIds,
			sql`deleted AS (
				UPDATE attendance_records
				SET deleted_at = ${nowIso}::timestamptz,
					cleared_override = false,
					updated_at = ${nowIso}::timestamptz
				FROM authorized a
				WHERE attendance_records.user_id = ${ctx.userId}::uuid
					AND attendance_records.schedule_id = a.schedule_id
					AND attendance_records.course_id = a.course_id
					AND attendance_records.date = ${date}::date
					AND attendance_records.deleted_at IS NULL
					AND NOT ${isLockedSharedCancelSql(sql`a.is_shared`, sql`a.can_edit`, sql`a.schedule_id`, sql`${date}::date`)}
				RETURNING attendance_records.schedule_id
			)`,
			sql`'[]'::json`
		);
	},

	async bulkSetHolidays(
		input: BulkHolidaysInput,
		ctx: WriteContext
	): Promise<{ entries: AttendanceRecordDTO[] }> {
		const semesterId = requireSemesterId(input.semesterId);
		const { scheduleIds, entries } = validateBulkHolidayEntries(input.entries);
		validateActivityId(ctx.activity);

		const nowIso = new Date().toISOString();
		const entriesJson = JSON.stringify(
			entries.map((e) => ({ schedule_id: e.scheduleId, date: e.date }))
		);

		if (input.isSharedCancellation === true) {
			const row = await runBulkDayMutation(
				ctx,
				semesterId,
				scheduleIds,
				sql`upserted AS (${upsertSharedCancelSql({
					selectSql: sql`SELECT ${semesterId}::uuid, a.course_id, e.schedule_id, e.date, NULL, ${nowIso}::timestamptz FROM jsonb_to_recordset(${entriesJson}::jsonb) AS e(schedule_id uuid, date date) INNER JOIN authorized a ON a.schedule_id = e.schedule_id`,
					courseScopeWhereSql: sql`shared_cancellations.course_id IN (SELECT course_id FROM authorized)`,
					nowIso,
					returningSql: sql`course_id, schedule_id`
				})}),
				overwritten_personal AS (${overwritePersonalAttendanceSql({
					fromSql: sql`jsonb_to_recordset(${entriesJson}::jsonb) AS e(schedule_id uuid, date date) INNER JOIN authorized a ON a.schedule_id = e.schedule_id`,
					scheduleIdExpr: sql`e.schedule_id`,
					dateExpr: sql`e.date`,
					nowIso
				})})`,
				sql`COALESCE((SELECT json_agg(row_to_json(u)) FROM upserted u), '[]'::json)`,
				'editor'
			);

			const courseBySchedule = new Map(
				(row?.rows ?? []).map((u) => [u.schedule_id, u.course_id])
			);

			return {
				entries: entries.map((e) => ({
					courseId: courseBySchedule.get(e.scheduleId)!,
					scheduleId: e.scheduleId,
					date: e.date,
					status: 'CANCELLED',
					updatedAt: nowIso
				}))
			};
		}

		const row = await runBulkDayMutation(
			ctx,
			semesterId,
			scheduleIds,
			sql`upserted AS (
				INSERT INTO attendance_records (user_id, course_id, schedule_id, date, status, cleared_override, deleted_at, updated_at)
				SELECT ${ctx.userId}::uuid, a.course_id, e.schedule_id, e.date, 'CANCELLED'::attendance_status, false, NULL, ${nowIso}::timestamptz
				FROM jsonb_to_recordset(${entriesJson}::jsonb) AS e(schedule_id uuid, date date)
				INNER JOIN authorized a ON a.schedule_id = e.schedule_id
				ON CONFLICT (user_id, schedule_id, date) DO UPDATE
					SET course_id = EXCLUDED.course_id,
						status = EXCLUDED.status,
						cleared_override = false,
						deleted_at = NULL,
						updated_at = EXCLUDED.updated_at
					WHERE attendance_records.course_id IN (SELECT course_id FROM authorized)
						AND attendance_records.user_id = ${ctx.userId}::uuid
				RETURNING course_id, schedule_id
			)`,
			sql`COALESCE((SELECT json_agg(row_to_json(u)) FROM upserted u), '[]'::json)`,
			'editor'
		);

		const courseBySchedule = new Map(
			(row?.rows ?? []).map((u) => [u.schedule_id, u.course_id])
		);

		return {
			entries: entries.map((e) => ({
				courseId: courseBySchedule.get(e.scheduleId)!,
				scheduleId: e.scheduleId,
				date: e.date,
				status: 'CANCELLED',
				updatedAt: nowIso
			}))
		};
	},

	async reschedule(
		input: RescheduleInput,
		ctx: WriteContext
	): Promise<{ cancelledRecord: AttendanceRecordDTO; compSchedule: ClassScheduleRow }> {
		const executor = executorFor(ctx);
		const scheduleId = requireScheduleId(input.scheduleId);
		const sourceDate = requireDate(input.sourceDate, 'sourceDate');
		const targetDate = requireDate(input.targetDate, 'targetDate');
		if (sourceDate === targetDate) {
			throw invalid('sourceDate and targetDate must differ.');
		}
		validateActivityId(ctx.activity);

		const compId = isValidUuid(input.compScheduleId) ? input.compScheduleId : null;
		const reqStartTime = requireTime(input.startTime);
		const reqEndTime = requireTime(input.endTime);
		const isSharedCancellation = input.isSharedCancellation === true;
		const nowIso = new Date().toISOString();

		const [row] = await executeCte<{
			owner_id: string | null;
			can_edit?: boolean | null;
			is_shared?: boolean | null;
			start_date: string | null;
			end_date: string | null;
			course_id: string | null;
			comp_schedule: RawScheduleJson | null;
		}>(
			executor,
			sql`
				WITH target AS (
					SELECT cs.id AS schedule_id, c.id AS course_id, cs.start_time, cs.end_time,
						s.id AS semester_id, s.user_id AS owner_id, s.is_shared, s.start_date, s.end_date,
						${canEditCourseSql(sql`s.user_id`, sql`s.is_shared`, sql`s.id`, sql`c.id`, ctx.userId)} AS can_edit
					FROM class_schedules cs
					INNER JOIN courses c ON cs.course_id = c.id
					INNER JOIN semesters s ON c.semester_id = s.id
					WHERE cs.id = ${scheduleId}::uuid
						AND cs.deleted_at IS NULL
						AND c.deleted_at IS NULL
						AND s.deleted_at IS NULL
					LIMIT 1
				),
				authorized AS (
					SELECT * FROM target
					WHERE (owner_id = ${ctx.userId}::uuid OR can_edit)
						AND ${targetDate}::date >= start_date
						AND ${targetDate}::date <= end_date
				),
				cancelled AS (
					${isSharedCancellation
						? upsertSharedCancelSql({
								selectSql: sql`SELECT semester_id, course_id, schedule_id, ${sourceDate}::date, NULL, ${nowIso}::timestamptz FROM authorized`,
								courseScopeWhereSql: sql`shared_cancellations.course_id IN (SELECT course_id FROM authorized)`,
								nowIso,
								returningSql: sql`course_id`
							})
						: sql`
							INSERT INTO attendance_records (user_id, course_id, schedule_id, date, status, cleared_override, deleted_at, updated_at)
							SELECT ${ctx.userId}::uuid, course_id, schedule_id, ${sourceDate}::date, 'CANCELLED'::attendance_status, false, NULL, ${nowIso}::timestamptz
							FROM authorized
							ON CONFLICT (user_id, schedule_id, date) DO UPDATE
								SET course_id = EXCLUDED.course_id,
									status = EXCLUDED.status,
									cleared_override = false,
									deleted_at = NULL,
									updated_at = EXCLUDED.updated_at
								WHERE attendance_records.course_id IN (SELECT course_id FROM authorized)
									AND attendance_records.user_id = ${ctx.userId}::uuid
							RETURNING course_id
						`}
				),
				overwritten_personal AS (
					${isSharedCancellation
						? overwritePersonalAttendanceSql({
								fromSql: sql`authorized`,
								scheduleIdExpr: sql`authorized.schedule_id`,
								dateExpr: sql`${sourceDate}::date`,
								nowIso
							})
						: sql`SELECT NULL::uuid AS id WHERE false`}
				),
				comp AS (
					INSERT INTO class_schedules (id, course_id, schedule_type, day, specific_date, start_time, end_time)
					SELECT
						COALESCE(${compId}::uuid, gen_random_uuid()),
						course_id,
						'AD_HOC'::schedule_type,
						NULL,
						${targetDate}::date,
						CASE WHEN ${reqStartTime !== null} THEN NULLIF(${reqStartTime}, '')::time ELSE start_time END,
						CASE WHEN ${reqEndTime !== null} THEN NULLIF(${reqEndTime}, '')::time ELSE end_time END
					FROM authorized
					RETURNING id, course_id, schedule_type, day, specific_date, start_time, end_time
				),
				logged AS (${logActivityCte(ctx, 'authorized')})
				SELECT
					(SELECT owner_id FROM target) AS owner_id,
					(SELECT can_edit FROM target) AS can_edit,
					(SELECT start_date FROM target) AS start_date,
					(SELECT end_date FROM target) AS end_date,
					(SELECT course_id FROM authorized) AS course_id,
					(SELECT row_to_json(comp.*) FROM comp) AS comp_schedule
			`
		);

		assertFoundAccess(row?.owner_id, Boolean(row?.can_edit), 'Schedule slot');
		if (targetDate < row!.start_date! || targetDate > row!.end_date!) {
			throw invalid('targetDate must be inside its Semester.');
		}

		return {
			cancelledRecord: {
				courseId: row!.course_id!,
				scheduleId,
				date: sourceDate,
				status: 'CANCELLED',
				updatedAt: nowIso
			},
			compSchedule: toScheduleRow(row!.comp_schedule!)
		};
	},

	/** Per-domain primitives used by the Activities module. */
	async upsert(
		executor: Executor,
		target: {
			courseId: string;
			scheduleId: string;
			date: string;
			status: AttendanceStatus;
			clearedOverride?: boolean;
		},
		scope: AttendanceScope
	): Promise<void> {
		const now = new Date();
		const clearedOverride = Boolean(target.clearedOverride);
		await executor
			.insert(attendanceRecords)
			.values({
				userId: scope.userId,
				courseId: target.courseId,
				scheduleId: target.scheduleId,
				date: target.date,
				status: target.status,
				clearedOverride,
				deletedAt: null,
				updatedAt: now
			})
			.onConflictDoUpdate({
				target: [attendanceRecords.userId, attendanceRecords.scheduleId, attendanceRecords.date],
				set: {
					courseId: target.courseId,
					status: target.status,
					clearedOverride,
					deletedAt: null,
					updatedAt: now
				},
				where: and(
					eq(attendanceRecords.userId, scope.userId),
					inArray(attendanceRecords.courseId, [...scope.ownedCourseIds])
				)
			});
	},

	async softDelete(
		executor: Executor,
		targets: { scheduleId: string; date: string }[],
		scope: AttendanceScope
	): Promise<void> {
		if (targets.length === 0 || scope.ownedCourseIds.size === 0) return;
		const now = new Date();
		for (const target of targets) {
			await executor
				.update(attendanceRecords)
				.set({ deletedAt: now, clearedOverride: false, updatedAt: now })
				.where(
					and(
						eq(attendanceRecords.userId, scope.userId),
						inArray(attendanceRecords.courseId, [...scope.ownedCourseIds]),
						eq(attendanceRecords.scheduleId, target.scheduleId),
						eq(attendanceRecords.date, target.date)
					)
				);
		}
	},

	async softDeleteForCourse(executor: Executor, courseId: string): Promise<void> {
		const now = new Date();
		await executor
			.update(attendanceRecords)
			.set({ deletedAt: now, updatedAt: now })
			.where(eq(attendanceRecords.courseId, courseId));
	},

	async setIfUnmarked(
		input: {
			scheduleId?: unknown;
			date?: unknown;
			status?: unknown;
		},
		ctx: WriteContext
	): Promise<
		| {
				applied: true;
				record: AttendanceRecordDTO;
				courseName: string;
				activity: {
					id: string;
					type: 'ATTENDANCE';
					semesterId: string;
					courseId: string;
					scheduleId: string;
					date: string;
					before: null;
					after: AttendanceRecordDTO;
				};
		  }
		| {
				applied: false;
				reason:
					| 'auto_disabled'
					| 'absent_disabled'
					| 'outside_schedule'
					| 'course_hidden'
					| 'shared_cancelled'
					| 'already_marked';
				existingStatus?: AttendanceStatus;
		  }
	> {
		const executor = executorFor(ctx);
		const scheduleId = requireScheduleId(input.scheduleId);
		const date = requireDate(input.date, 'date');
		if (input.status !== 'ATTENDED' && input.status !== 'ABSENT') {
			throw invalid('Auto-attendance status must be ATTENDED or ABSENT.');
		}
		const status = input.status;
		const activityId = ctx.activity?.id ?? randomUUID();
		const nowIso = new Date().toISOString();

		const [row] = await executeCte<{
			owner_id: string | null;
			has_access: boolean | null;
			auto_attendance_enabled: boolean | null;
			auto_mark_absent_on_miss: boolean | null;
			in_bounds: boolean | null;
			course_hidden: boolean | null;
			is_shared_cancelled: boolean | null;
			existing_status: AttendanceStatus | null;
			applied_course_id: string | null;
			semester_id: string | null;
			course_name: string | null;
		}>(
			executor,
			sql`
				WITH target AS (
					SELECT
						cs.id AS schedule_id,
						c.id AS course_id,
						COALESCE(ucp.custom_name, c.name) AS course_name,
						s.id AS semester_id,
						s.user_id AS owner_id,
						u.auto_attendance_enabled,
						u.auto_mark_absent_on_miss,
						COALESCE(ucp.hidden, false) AS course_hidden,
						${hasSemesterAccessSql(sql`s.user_id`, sql`s.id`, ctx.userId)} AS has_access,
						(
							${date}::date >= s.start_date
							AND ${date}::date <= s.end_date
							AND (
								NOT u.exclude_weekends
								OR cs.schedule_type = 'AD_HOC'
								OR EXTRACT(ISODOW FROM ${date}::date) < 6
							)
						) AS in_bounds,
						EXISTS (
							SELECT 1 FROM shared_cancellations sc
							WHERE sc.schedule_id = cs.id
								AND sc.date = ${date}::date
								AND sc.deleted_at IS NULL
						) AS is_shared_cancelled,
						(
							SELECT ar.status FROM attendance_records ar
							WHERE ar.user_id = ${ctx.userId}::uuid
								AND ar.schedule_id = cs.id
								AND ar.date = ${date}::date
								AND ar.deleted_at IS NULL
							LIMIT 1
						) AS existing_status
					FROM class_schedules cs
					INNER JOIN courses c ON cs.course_id = c.id
					INNER JOIN semesters s ON c.semester_id = s.id
					INNER JOIN users u ON u.id = ${ctx.userId}::uuid
					LEFT JOIN user_course_preferences ucp
						ON ucp.course_id = c.id
						AND ucp.user_id = ${ctx.userId}::uuid
					WHERE cs.id = ${scheduleId}::uuid
						AND cs.deleted_at IS NULL
						AND c.deleted_at IS NULL
						AND s.deleted_at IS NULL
					LIMIT 1
				),
				authorized AS (
					SELECT schedule_id, course_id, course_name, semester_id
					FROM target
					WHERE (owner_id = ${ctx.userId}::uuid OR has_access)
						AND auto_attendance_enabled
						AND (${status} <> 'ABSENT' OR auto_mark_absent_on_miss)
						AND in_bounds
						AND NOT course_hidden
						AND NOT is_shared_cancelled
						AND existing_status IS NULL
				),
				upserted AS (
					INSERT INTO attendance_records (user_id, course_id, schedule_id, date, status, cleared_override, deleted_at, updated_at)
					SELECT ${ctx.userId}::uuid, course_id, schedule_id, ${date}::date, ${status}::attendance_status, false, NULL, ${nowIso}::timestamptz
					FROM authorized
					ON CONFLICT (user_id, schedule_id, date) DO UPDATE
						SET course_id = EXCLUDED.course_id,
							status = EXCLUDED.status,
							cleared_override = false,
							deleted_at = NULL,
							updated_at = EXCLUDED.updated_at
						WHERE attendance_records.deleted_at IS NOT NULL
							AND attendance_records.user_id = ${ctx.userId}::uuid
					RETURNING course_id, schedule_id
				),
				logged AS (
					INSERT INTO activity_logs (id, user_id, action_type, semester_id, payload, undone)
					SELECT
						${activityId}::uuid,
						${ctx.userId}::uuid,
						'ATTENDANCE',
						a.semester_id,
						jsonb_build_object(
							'id', ${activityId}::text,
							'type', 'ATTENDANCE',
							'semesterId', a.semester_id::text,
							'courseId', u.course_id::text,
							'scheduleId', u.schedule_id::text,
							'date', ${date}::text,
							'before', NULL,
							'after', jsonb_build_object(
								'courseId', u.course_id::text,
								'scheduleId', u.schedule_id::text,
								'date', ${date}::text,
								'status', ${status}::text,
								'updatedAt', ${nowIso}::text
							)
						),
						false
					FROM upserted u
					CROSS JOIN authorized a
					ON CONFLICT (id) DO UPDATE
						SET payload = EXCLUDED.payload,
							undone = false
						WHERE activity_logs.user_id = ${ctx.userId}::uuid
					RETURNING id
				)
				SELECT
					(SELECT owner_id FROM target) AS owner_id,
					(SELECT has_access FROM target) AS has_access,
					(SELECT auto_attendance_enabled FROM target) AS auto_attendance_enabled,
					(SELECT auto_mark_absent_on_miss FROM target) AS auto_mark_absent_on_miss,
					(SELECT in_bounds FROM target) AS in_bounds,
					(SELECT course_hidden FROM target) AS course_hidden,
					(SELECT is_shared_cancelled FROM target) AS is_shared_cancelled,
					(SELECT existing_status FROM target) AS existing_status,
					(SELECT course_id FROM upserted) AS applied_course_id,
					(SELECT semester_id FROM authorized) AS semester_id,
					(SELECT course_name FROM authorized) AS course_name
			`
		);

		assertFoundAccess(row?.owner_id, Boolean(row?.has_access), 'Schedule slot');

		if (!row?.auto_attendance_enabled) {
			return { applied: false, reason: 'auto_disabled' };
		}
		if (status === 'ABSENT' && !row.auto_mark_absent_on_miss) {
			return { applied: false, reason: 'absent_disabled' };
		}
		if (!row.in_bounds) {
			return { applied: false, reason: 'outside_schedule' };
		}
		if (row.course_hidden) {
			return { applied: false, reason: 'course_hidden' };
		}
		if (row.is_shared_cancelled) {
			return { applied: false, reason: 'shared_cancelled' };
		}
		if (row.existing_status || !row.applied_course_id || !row.semester_id) {
			return {
				applied: false,
				reason: 'already_marked',
				...(row.existing_status ? { existingStatus: row.existing_status } : {})
			};
		}

		const record: AttendanceRecordDTO = {
			courseId: row.applied_course_id,
			scheduleId,
			date,
			status,
			updatedAt: nowIso
		};

		return {
			applied: true,
			record,
			courseName: row.course_name ?? 'Course',
			activity: {
				id: activityId,
				type: 'ATTENDANCE',
				semesterId: row.semester_id,
				courseId: row.applied_course_id,
				scheduleId,
				date,
				before: null,
				after: record
			}
		};
	},

	async rejectForeignIds(
		executor: Executor,
		userId: string,
		targets: { scheduleId: string; date: string }[]
	): Promise<void> {
		await requireOwnedRecordTargets(userId, targets, executor);
	}
};
