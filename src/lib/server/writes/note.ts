import { and, eq, inArray, sql } from 'drizzle-orm';
import { classNotes } from '$lib/server/db/schema';
import type { ClassNoteDTO } from '$lib/types';
import { MAX_CLASS_NOTE_LENGTH } from '$lib/utils/constants';
import { logActivityCte, validateActivityId } from './activity';
import type { AttendanceScope } from './attendance';
import { invalid } from './errors';
import { hasSemesterAccessSql, requireOwnedNoteTargets } from './ownership';
import {
	assertFoundAccess,
	executeCte,
	executorFor,
	requireDate,
	requireScheduleId,
	type Executor,
	type WriteContext
} from './shared';

export interface ClassNoteInput {
	scheduleId?: unknown;
	date?: unknown;
	note?: unknown;
}

function requireNoteText(value: unknown): string {
	if (typeof value !== 'string') {
		throw invalid('Note text is required.');
	}
	const trimmed = value.trim();
	if (!trimmed) {
		throw invalid('Note text cannot be empty.');
	}
	if (trimmed.length > MAX_CLASS_NOTE_LENGTH) {
		throw invalid(`Note must be at most ${MAX_CLASS_NOTE_LENGTH} characters.`);
	}
	return trimmed;
}

export const NoteWrites = {
	async set(input: ClassNoteInput, ctx: WriteContext): Promise<{ entry: ClassNoteDTO }> {
		const executor = executorFor(ctx);
		const scheduleId = requireScheduleId(input.scheduleId);
		const date = requireDate(input.date, 'date');
		const note = requireNoteText(input.note);
		validateActivityId(ctx.activity);

		const nowIso = new Date().toISOString();
		const [row] = await executeCte<{
			owner_id: string | null;
			has_access: boolean | null;
			course_id: string | null;
		}>(
			executor,
			sql`
				WITH target AS (
					SELECT cs.id AS schedule_id, c.id AS course_id, s.id AS semester_id, s.user_id AS owner_id,
						${hasSemesterAccessSql(sql`s.user_id`, sql`s.id`, ctx.userId)} AS has_access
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
					SELECT schedule_id, course_id FROM target WHERE owner_id = ${ctx.userId}::uuid OR has_access
				),
				upserted AS (
					INSERT INTO class_notes (user_id, course_id, schedule_id, date, note, deleted_at, updated_at)
					SELECT ${ctx.userId}::uuid, course_id, schedule_id, ${date}::date, ${note}, NULL, ${nowIso}::timestamptz
					FROM authorized
					ON CONFLICT (user_id, schedule_id, date) DO UPDATE
						SET course_id = EXCLUDED.course_id,
							note = EXCLUDED.note,
							deleted_at = NULL,
							updated_at = EXCLUDED.updated_at
						WHERE class_notes.course_id IN (SELECT course_id FROM authorized)
							AND class_notes.user_id = ${ctx.userId}::uuid
					RETURNING course_id
				),
				logged AS (${logActivityCte(ctx, 'upserted')})
				SELECT
					(SELECT owner_id FROM target) AS owner_id,
					(SELECT has_access FROM target) AS has_access,
					(SELECT course_id FROM upserted) AS course_id
			`
		);

		assertFoundAccess(row?.owner_id, Boolean(row?.has_access), 'Schedule slot');
		return {
			entry: {
				courseId: row!.course_id!,
				scheduleId,
				date,
				note,
				updatedAt: nowIso
			}
		};
	},

	async clear(input: ClassNoteInput, ctx: WriteContext): Promise<void> {
		const executor = executorFor(ctx);
		const scheduleId = requireScheduleId(input.scheduleId);
		const date = requireDate(input.date, 'date');
		validateActivityId(ctx.activity);

		const nowIso = new Date().toISOString();
		const [row] = await executeCte<{ owner_id: string | null; has_access: boolean | null }>(
			executor,
			sql`
				WITH target AS (
					SELECT cs.id AS schedule_id, c.id AS course_id, s.id AS semester_id, s.user_id AS owner_id,
						${hasSemesterAccessSql(sql`s.user_id`, sql`s.id`, ctx.userId)} AS has_access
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
					SELECT schedule_id, course_id FROM target WHERE owner_id = ${ctx.userId}::uuid OR has_access
				),
				cleared AS (
					UPDATE class_notes
					SET deleted_at = ${nowIso}::timestamptz,
						updated_at = ${nowIso}::timestamptz
					FROM authorized
					WHERE class_notes.user_id = ${ctx.userId}::uuid
						AND class_notes.course_id = authorized.course_id
						AND class_notes.schedule_id = authorized.schedule_id
						AND class_notes.date = ${date}::date
					RETURNING class_notes.course_id
				),
				logged AS (${logActivityCte(ctx, 'authorized')})
				SELECT
					(SELECT owner_id FROM target) AS owner_id,
					(SELECT has_access FROM target) AS has_access
			`
		);

		assertFoundAccess(row?.owner_id, Boolean(row?.has_access), 'Schedule slot');
	},

	async upsert(
		executor: Executor,
		target: ClassNoteDTO,
		scope: AttendanceScope
	): Promise<void> {
		const now = new Date();
		await executor
			.insert(classNotes)
			.values({
				userId: scope.userId,
				courseId: target.courseId,
				scheduleId: target.scheduleId,
				date: target.date,
				note: target.note,
				deletedAt: null,
				updatedAt: now
			})
			.onConflictDoUpdate({
				target: [classNotes.userId, classNotes.scheduleId, classNotes.date],
				set: {
					courseId: target.courseId,
					note: target.note,
					deletedAt: null,
					updatedAt: now
				},
				where: and(
					eq(classNotes.userId, scope.userId),
					inArray(classNotes.courseId, [...scope.ownedCourseIds])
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
				.update(classNotes)
				.set({ deletedAt: now, updatedAt: now })
				.where(
					and(
						eq(classNotes.userId, scope.userId),
						inArray(classNotes.courseId, [...scope.ownedCourseIds]),
						eq(classNotes.scheduleId, target.scheduleId),
						eq(classNotes.date, target.date)
					)
				);
		}
	},

	async rejectForeignIds(
		executor: Executor,
		userId: string,
		targets: { scheduleId: string; date: string }[]
	): Promise<void> {
		await requireOwnedNoteTargets(userId, targets, executor);
	}
};
