import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import { dayNotes, semesters } from '$lib/server/db/schema';
import type { DayNoteDTO } from '$lib/types';
import { MAX_CLASS_NOTE_LENGTH } from '$lib/utils/constants';
import { logActivityCte, validateActivityId } from './activity';
import { forbidden, invalid } from './errors';
import {
	assertFoundOwner,
	executeCte,
	executorFor,
	requireDate,
	requireSemesterId,
	type Executor,
	type WriteContext
} from './shared';

export interface DayNoteInput {
	semesterId: string;
	date: string;
	note: string;
}

export interface DayNoteScope {
	userId: string;
	ownedSemesterIds?: ReadonlySet<string>;
}

function requireNoteText(value: unknown): string {
	if (typeof value !== 'string') throw invalid('Note text is required.');
	const trimmed = value.trim();
	if (!trimmed) throw invalid('Note text cannot be empty.');
	if (trimmed.length > MAX_CLASS_NOTE_LENGTH) {
		throw invalid(`Note cannot exceed ${MAX_CLASS_NOTE_LENGTH} characters.`);
	}
	return trimmed;
}

function assertValidSemester(semesterId: string, scope: DayNoteScope) {
	if (scope.ownedSemesterIds && !scope.ownedSemesterIds.has(semesterId)) {
		throw forbidden(`Cannot write day note for foreign Semester: ${semesterId}`);
	}
}

export const DayNoteWrites = {
	async set(input: DayNoteInput, ctx: WriteContext): Promise<{ entry: DayNoteDTO }> {
		const executor = executorFor(ctx);
		const semesterId = requireSemesterId(input.semesterId);
		const date = requireDate(input.date, 'date');
		const note = requireNoteText(input.note);
		validateActivityId(ctx.activity);

		const nowIso = new Date().toISOString();
		const [row] = await executeCte<{ owner_id: string | null }>(
			executor,
			sql`
				WITH target AS (
					SELECT id AS semester_id, user_id AS owner_id
					FROM semesters
					WHERE id = ${semesterId}::uuid AND deleted_at IS NULL
				),
				authorized AS (
					SELECT semester_id, owner_id
					FROM target
					WHERE owner_id = ${ctx.userId}::uuid
				),
				upserted AS (
					INSERT INTO day_notes (semester_id, date, note, deleted_at, updated_at)
					SELECT a.semester_id, ${date}::date, ${note}, NULL, ${nowIso}::timestamptz
					FROM authorized a
					ON CONFLICT (semester_id, date) DO UPDATE
						SET note = EXCLUDED.note,
							deleted_at = NULL,
							updated_at = EXCLUDED.updated_at
						WHERE day_notes.semester_id IN (SELECT semester_id FROM authorized)
					RETURNING semester_id
				),
				logged AS (${logActivityCte(ctx, 'upserted')})
				SELECT (SELECT owner_id FROM target) AS owner_id
			`
		);

		assertFoundOwner(row?.owner_id, ctx.userId, 'Semester');

		return {
			entry: {
				semesterId,
				date,
				note,
				updatedAt: nowIso
			}
		};
	},

	async clear(
		input: { semesterId: string; date: string },
		ctx: WriteContext
	): Promise<void> {
		const executor = executorFor(ctx);
		const semesterId = requireSemesterId(input.semesterId);
		const date = requireDate(input.date, 'date');
		validateActivityId(ctx.activity);

		const nowIso = new Date().toISOString();
		const [row] = await executeCte<{ owner_id: string | null }>(
			executor,
			sql`
				WITH target AS (
					SELECT id AS semester_id, user_id AS owner_id
					FROM semesters
					WHERE id = ${semesterId}::uuid AND deleted_at IS NULL
				),
				authorized AS (
					SELECT semester_id, owner_id
					FROM target
					WHERE owner_id = ${ctx.userId}::uuid
				),
				deleted AS (
					UPDATE day_notes
					SET deleted_at = ${nowIso}::timestamptz,
						updated_at = ${nowIso}::timestamptz
					FROM authorized a
					WHERE day_notes.semester_id = a.semester_id
						AND day_notes.date = ${date}::date
						AND day_notes.deleted_at IS NULL
					RETURNING day_notes.semester_id
				),
				logged AS (${logActivityCte(ctx, 'authorized')})
				SELECT (SELECT owner_id FROM target) AS owner_id
			`
		);

		assertFoundOwner(row?.owner_id, ctx.userId, 'Semester');
	},

	async upsert(
		executor: Executor,
		dto: DayNoteDTO,
		scope: DayNoteScope
	): Promise<void> {
		assertValidSemester(dto.semesterId, scope);
		await executor
			.insert(dayNotes)
			.values({
				semesterId: dto.semesterId,
				date: dto.date,
				note: dto.note,
				deletedAt: null,
				updatedAt: new Date(dto.updatedAt)
			})
			.onConflictDoUpdate({
				target: [dayNotes.semesterId, dayNotes.date],
				set: {
					note: dto.note,
					deletedAt: null,
					updatedAt: new Date(dto.updatedAt)
				},
				where: scope.ownedSemesterIds
					? inArray(dayNotes.semesterId, [...scope.ownedSemesterIds])
					: sql`EXISTS (SELECT 1 FROM semesters s WHERE s.id = ${dayNotes.semesterId} AND s.user_id = ${scope.userId}::uuid)`
			});
	},

	async softDelete(
		executor: Executor,
		keys: { semesterId: string; date: string }[],
		scope: DayNoteScope
	): Promise<void> {
		if (keys.length === 0) return;
		const now = new Date();
		for (const target of keys) {
			if (scope.ownedSemesterIds && !scope.ownedSemesterIds.has(target.semesterId)) continue;
			await executor
				.update(dayNotes)
				.set({ deletedAt: now, updatedAt: now })
				.where(
					and(
						eq(dayNotes.semesterId, target.semesterId),
						eq(dayNotes.date, target.date),
						sql`EXISTS (SELECT 1 FROM semesters s WHERE s.id = ${dayNotes.semesterId} AND s.user_id = ${scope.userId}::uuid)`
					)
				);
		}
	},

	async rejectForeignIds(
		executor: Executor,
		userId: string,
		targets: { semesterId: string; date: string }[]
	): Promise<void> {
		if (targets.length === 0) return;
		const semesterIds = [...new Set(targets.map((t) => t.semesterId))];
		const foreign = await executor
			.select({ semesterId: dayNotes.semesterId, date: dayNotes.date })
			.from(dayNotes)
			.innerJoin(semesters, eq(dayNotes.semesterId, semesters.id))
			.where(and(inArray(dayNotes.semesterId, semesterIds), ne(semesters.userId, userId)))
			.limit(1);

		if (foreign.length > 0) {
			throw forbidden(
				`Cannot write foreign DayNote: ${foreign[0].semesterId}|${foreign[0].date}`
			);
		}
	}
};
