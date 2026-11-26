import { and, eq, inArray, sql } from 'drizzle-orm';
import { attendanceRecords, type ClassScheduleRow } from '$lib/server/db/schema';
import type { AttendanceRecordDTO } from '$lib/types';
import type { AttendanceStatus } from '$lib/utils/calculations';
import { isValidIsoDate } from '$lib/utils/dates';
import { isValidUuid } from '$lib/utils/ids';
import { logActivityCte, validateActivityId } from './activity';
import { invalid, notFound } from './errors';
import { requireOwnedRecordTargets } from './ownership';
import { assertFoundOwner, executeCte, executorFor, type Executor, type WriteContext } from './shared';

const VALID_STATUSES = new Set<AttendanceStatus>(['ATTENDED', 'ABSENT', 'OD', 'CANCELLED']);

export interface AttendanceInput {
	scheduleId?: unknown;
	date?: unknown;
	status?: unknown;
}

export interface RescheduleInput {
	compScheduleId?: unknown;
	scheduleId?: unknown;
	sourceDate?: unknown;
	targetDate?: unknown;
	startTime?: unknown;
	endTime?: unknown;
}

export interface AttendanceScope {
	userId: string;
	ownedCourseIds: ReadonlySet<string>;
}

function requireScheduleId(value: unknown): string {
	if (typeof value !== 'string' || !value) throw invalid('A valid scheduleId is required.');
	if (!isValidUuid(value)) throw notFound('Schedule slot not found');
	return value;
}

function requireDate(value: unknown, label: string): string {
	if (typeof value !== 'string' || !isValidIsoDate(value)) {
		throw invalid(`${label} must be a calendar-valid YYYY-MM-DD date.`);
	}
	return value;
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
		const nowIso = new Date().toISOString();
		const [row] = await executeCte<{ owner_id: string | null; course_id: string | null }>(
			executor,
			sql`
				WITH target AS (
					SELECT cs.id AS schedule_id, c.id AS course_id, s.user_id AS owner_id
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
					SELECT schedule_id, course_id FROM target WHERE owner_id = ${ctx.userId}::uuid
				),
				upserted AS (
					INSERT INTO attendance_records (course_id, schedule_id, date, status, deleted_at, updated_at)
					SELECT course_id, schedule_id, ${date}::date, ${status}::attendance_status, NULL, ${nowIso}::timestamptz
					FROM authorized
					ON CONFLICT (schedule_id, date) DO UPDATE
						SET course_id = EXCLUDED.course_id,
							status = EXCLUDED.status,
							deleted_at = NULL,
							updated_at = EXCLUDED.updated_at
						WHERE attendance_records.course_id IN (SELECT course_id FROM authorized)
					RETURNING course_id
				),
				logged AS (${logActivityCte(ctx, 'upserted')})
				SELECT
					(SELECT owner_id FROM target) AS owner_id,
					(SELECT course_id FROM upserted) AS course_id
			`
		);

		assertFoundOwner(row?.owner_id, ctx.userId, 'Schedule slot');
		return {
			record: {
				courseId: row!.course_id!,
				scheduleId,
				date,
				status,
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
		const [row] = await executeCte<{ owner_id: string | null }>(
			executor,
			sql`
				WITH target AS (
					SELECT cs.id AS schedule_id, c.id AS course_id, s.user_id AS owner_id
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
					SELECT schedule_id, course_id FROM target WHERE owner_id = ${ctx.userId}::uuid
				),
				cleared AS (
					UPDATE attendance_records
					SET deleted_at = ${nowIso}::timestamptz,
						updated_at = ${nowIso}::timestamptz
					FROM authorized
					WHERE attendance_records.course_id = authorized.course_id
						AND attendance_records.schedule_id = authorized.schedule_id
						AND attendance_records.date = ${date}::date
					RETURNING attendance_records.course_id
				),
				logged AS (${logActivityCte(ctx, 'authorized')})
				SELECT (SELECT owner_id FROM target) AS owner_id
			`
		);

		assertFoundOwner(row?.owner_id, ctx.userId, 'Schedule slot');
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
		const nowIso = new Date().toISOString();

		const [row] = await executeCte<{
			owner_id: string | null;
			start_date: string | null;
			end_date: string | null;
			course_id: string | null;
			comp_schedule: RawScheduleJson | null;
		}>(
			executor,
			sql`
				WITH target AS (
					SELECT cs.id AS schedule_id, c.id AS course_id, cs.start_time, cs.end_time,
						s.user_id AS owner_id, s.start_date, s.end_date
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
					WHERE owner_id = ${ctx.userId}::uuid
						AND ${targetDate}::date >= start_date
						AND ${targetDate}::date <= end_date
				),
				cancelled AS (
					INSERT INTO attendance_records (course_id, schedule_id, date, status, deleted_at, updated_at)
					SELECT course_id, schedule_id, ${sourceDate}::date, 'CANCELLED'::attendance_status, NULL, ${nowIso}::timestamptz
					FROM authorized
					ON CONFLICT (schedule_id, date) DO UPDATE
						SET course_id = EXCLUDED.course_id,
							status = EXCLUDED.status,
							deleted_at = NULL,
							updated_at = EXCLUDED.updated_at
						WHERE attendance_records.course_id IN (SELECT course_id FROM authorized)
					RETURNING course_id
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
					(SELECT start_date FROM target) AS start_date,
					(SELECT end_date FROM target) AS end_date,
					(SELECT course_id FROM authorized) AS course_id,
					(SELECT row_to_json(comp.*) FROM comp) AS comp_schedule
			`
		);

		assertFoundOwner(row?.owner_id, ctx.userId, 'Schedule slot');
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
		},
		scope: AttendanceScope
	): Promise<void> {
		const now = new Date();
		await executor
			.insert(attendanceRecords)
			.values({
				courseId: target.courseId,
				scheduleId: target.scheduleId,
				date: target.date,
				status: target.status,
				deletedAt: null,
				updatedAt: now
			})
			.onConflictDoUpdate({
				target: [attendanceRecords.scheduleId, attendanceRecords.date],
				set: {
					courseId: target.courseId,
					status: target.status,
					deletedAt: null,
					updatedAt: now
				},
				where: inArray(attendanceRecords.courseId, [...scope.ownedCourseIds])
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
				.set({ deletedAt: now, updatedAt: now })
				.where(
					and(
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

	async rejectForeignIds(
		executor: Executor,
		userId: string,
		targets: { scheduleId: string; date: string }[]
	): Promise<void> {
		await requireOwnedRecordTargets(userId, targets, executor);
	}
};
