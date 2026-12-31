import { and, desc, eq, inArray, isNull, ne, or, sql, type SQL } from 'drizzle-orm';
import { getDb } from '$lib/server/db';
import {
	semesterAdminCourses,
	semesterMembers,
	semesterTimetableImages,
	semesters,
	users,
	type SemesterRow
} from '$lib/server/db/schema';
import type { SemesterDTO } from '$lib/types';
import type { UndoableActivity } from '$lib/types/history';
import { isValidIsoDate } from '$lib/utils/dates';
import { isValidUuid } from '$lib/utils/ids';
import { logActivityCte, validateActivityId } from './activity';
import { forbidden, invalid, notFound } from './errors';
import { activeSemesterFallbackSql, hasSemesterAccessSql, isSemesterMemberSql } from './ownership';
import {
	assertFoundAccess,
	assertFoundOwner,
	executeCte,
	executorFor,
	type Executor,
	type WriteContext
} from './shared';

export interface SemesterInput {
	id?: unknown;
	name?: unknown;
	startDate?: unknown;
	endDate?: unknown;
	setActive?: unknown;
	activate?: unknown;
}

/** What the active-Semester rule needs from a non-deleted, owned Semester row. */
export interface ActiveSemesterCandidate {
	id: string;
	startDate: string;
	createdAt: Date;
}

export function toSemesterDTO(row: {
	id: string;
	name: string;
	startDate: string;
	endDate: string;
	isShared?: boolean;
	isOwner?: boolean;
	isAdmin?: boolean;
	shareCode?: string | null;
	shareCodeLocked?: boolean;
	memberCount?: number;
	allowedCourseIds?: string[];
	syncVersion?: number;
	timetableImageVersion?: string | null;
}): SemesterDTO {
	return {
		id: row.id,
		name: row.name,
		startDate: row.startDate,
		endDate: row.endDate,
		...(row.isShared !== undefined ? { isShared: row.isShared } : {}),
		...(row.isOwner !== undefined ? { isOwner: row.isOwner } : {}),
		...(row.isAdmin !== undefined ? { isAdmin: row.isAdmin } : {}),
		...(row.shareCode !== undefined ? { shareCode: row.shareCode } : {}),
		...(row.shareCodeLocked !== undefined ? { shareCodeLocked: row.shareCodeLocked } : {}),
		...(row.memberCount !== undefined ? { memberCount: row.memberCount } : {}),
		...(row.allowedCourseIds !== undefined ? { allowedCourseIds: row.allowedCourseIds } : {}),
		...(row.syncVersion !== undefined ? { syncVersion: row.syncVersion } : {}),
		...(row.timetableImageVersion !== undefined
			? { timetableImageVersion: row.timetableImageVersion }
			: {})
	};
}

function requireName(value: unknown): string {
	if (typeof value !== 'string' || !value.trim()) {
		throw invalid('Semester name is required.');
	}
	return value.trim();
}

function requireDate(value: unknown, label: string): string {
	if (typeof value !== 'string' || !isValidIsoDate(value)) {
		throw invalid(`${label} must be a calendar-valid YYYY-MM-DD date.`);
	}
	return value;
}

export async function setActive(
	executor: Executor,
	userId: string,
	activeSemesterId: string | null
): Promise<void> {
	await executor.update(users).set({ activeSemesterId }).where(eq(users.id, userId));
}

/**
 * Builds the Activity payload expression, substituting the server-resolved active
 * Semester id when the Activity carries `prevActiveSemesterId`.
 */
function resolvedActivityPayloadSql(activity: UndoableActivity | undefined): SQL | undefined {
	if (!activity || !('prevActiveSemesterId' in activity)) return undefined;
	return sql`jsonb_set(
		${JSON.stringify(activity)}::jsonb,
		'{nextActiveSemesterId}',
		COALESCE(to_jsonb((SELECT active_id FROM resolved)::text), 'null'::jsonb)
	)`;
}

interface RawSemesterJson {
	id: string;
	user_id: string;
	name: string;
	start_date: string;
	end_date: string;
	deleted_at: string | null;
	created_at: string;
}

function toSemesterRow(
	raw: RawSemesterJson & {
		is_shared?: boolean;
		share_code?: string | null;
		share_code_locked?: boolean;
		sync_version?: number;
	}
): SemesterRow {
	return {
		id: raw.id,
		userId: raw.user_id,
		name: raw.name,
		startDate: raw.start_date,
		endDate: raw.end_date,
		isShared: raw.is_shared ?? false,
		shareCode: raw.share_code ?? null,
		shareCodeLocked: raw.share_code_locked ?? false,
		syncVersion: raw.sync_version ?? 1,
		deletedAt: raw.deleted_at ? new Date(raw.deleted_at) : null,
		createdAt: new Date(raw.created_at)
	};
}

/**
 * The one active-Semester rule, as a pure function: among non-deleted, owned
 * candidates ordered desc(startDate), desc(createdAt), keep the persisted choice
 * if it is still a candidate, else take the first, else no active Semester.
 * Reads call this directly; only `ensureActive` persists the result.
 */
export function resolve(
	candidates: readonly ActiveSemesterCandidate[],
	persistedActiveId: string | null | undefined
): string | null {
	const ordered = [...candidates].sort(
		(a, b) =>
			b.startDate.localeCompare(a.startDate) || b.createdAt.getTime() - a.createdAt.getTime()
	);
	return ordered.find((candidate) => candidate.id === persistedActiveId)?.id ?? ordered[0]?.id ?? null;
}

/** The persisting half of the rule: read candidates, resolve, persist if changed. */
export async function ensureActive(userId: string, executor: Executor = getDb()) {
	const [userRow] = await executor.select().from(users).where(eq(users.id, userId));
	const candidates = await executor
		.select({
			id: semesters.id,
			userId: semesters.userId,
			name: semesters.name,
			startDate: semesters.startDate,
			endDate: semesters.endDate,
			isShared: semesters.isShared,
			shareCode: semesters.shareCode,
			shareCodeLocked: semesters.shareCodeLocked,
			syncVersion: semesters.syncVersion,
			createdAt: semesters.createdAt
		})
		.from(semesters)
		.where(
			and(
				or(eq(semesters.userId, userId), isSemesterMemberSql(semesters.id, userId)),
				isNull(semesters.deletedAt)
			)
		)
		.orderBy(desc(semesters.startDate), desc(semesters.createdAt));

	const activeSemesterId = resolve(candidates, userRow?.activeSemesterId);

	if (activeSemesterId !== (userRow?.activeSemesterId ?? null)) {
		await setActive(executor, userId, activeSemesterId);
	}

	const sharedIds = candidates.filter((c) => c.isShared).map((c) => c.id);
	const allCandidateIds = candidates.map((c) => c.id);
	const imageVersionBySem = new Map<string, string>();
	const memberCountBySem = new Map<string, number>();
	const myRoleBySem = new Map<string, 'ADMIN' | 'MEMBER'>();
	const myAdminCoursesBySem = new Map<string, string[]>();

	if (allCandidateIds.length > 0) {
		const imageRows = await executor
			.select({
				semesterId: semesterTimetableImages.semesterId,
				version: semesterTimetableImages.version
			})
			.from(semesterTimetableImages)
			.where(inArray(semesterTimetableImages.semesterId, allCandidateIds));
		for (const img of imageRows) {
			if (img.semesterId && img.version) {
				imageVersionBySem.set(img.semesterId, img.version);
			}
		}
	}

	if (sharedIds.length > 0) {
		const [memberRows, adminCourseRows] = await Promise.all([
			executor
				.select({
					semesterId: semesterMembers.semesterId,
					userId: semesterMembers.userId,
					role: semesterMembers.role
				})
				.from(semesterMembers)
				.where(inArray(semesterMembers.semesterId, sharedIds)),
			executor
				.select({
					semesterId: semesterAdminCourses.semesterId,
					courseId: semesterAdminCourses.courseId
				})
				.from(semesterAdminCourses)
				.where(
					and(
						inArray(semesterAdminCourses.semesterId, sharedIds),
						eq(semesterAdminCourses.userId, userId)
					)
				)
		]);

		for (const m of memberRows) {
			memberCountBySem.set(m.semesterId, (memberCountBySem.get(m.semesterId) ?? 0) + 1);
			if (m.userId === userId) {
				myRoleBySem.set(m.semesterId, m.role);
			}
		}
		for (const ac of adminCourseRows) {
			const list = myAdminCoursesBySem.get(ac.semesterId) ?? [];
			list.push(ac.courseId);
			myAdminCoursesBySem.set(ac.semesterId, list);
		}
	}

	return {
		activeSemesterId,
		semesters: candidates.map((c) => {
			const timetableImageVersion = imageVersionBySem.get(c.id) ?? null;
			const isOwner = !c.userId || c.userId === userId;
			if (!c.isShared && isOwner) {
				return toSemesterDTO({ ...c, timetableImageVersion });
			}
			const isAdmin = !isOwner && myRoleBySem.get(c.id) === 'ADMIN';
			return toSemesterDTO({
				...c,
				isShared: Boolean(c.isShared),
				isOwner,
				isAdmin,
				shareCode: c.shareCode ?? null,
				shareCodeLocked: Boolean(c.shareCodeLocked),
				memberCount: 1 + (memberCountBySem.get(c.id) ?? 0),
				...(isAdmin ? { allowedCourseIds: myAdminCoursesBySem.get(c.id) ?? [] } : {}),
				timetableImageVersion
			});
		})
	};
}

export const SemesterWrites = {
	resolve,
	ensureActive,
	setActive,

	async create(
		input: SemesterInput,
		ctx: WriteContext
	): Promise<{ semester: SemesterRow; activeSemesterId: string | null }> {
		const executor = executorFor(ctx);
		const name = requireName(input.name);
		const startDate = requireDate(input.startDate, 'Start date');
		const endDate = requireDate(input.endDate, 'End date');
		if (endDate < startDate) throw invalid('End date must be on or after start date.');
		validateActivityId(ctx.activity);

		const semId = isValidUuid(input.id) ? input.id : null;
		const activateNew = input.setActive !== false;

		const [row] = await executeCte<{
			semester: RawSemesterJson;
			active_semester_id: string | null;
		}>(
			executor,
			sql`
				WITH ins_sem AS (
					INSERT INTO semesters (id, user_id, name, start_date, end_date)
					VALUES (
						COALESCE(${semId}::uuid, gen_random_uuid()),
						${ctx.userId}::uuid,
						${name},
						${startDate}::date,
						${endDate}::date
					)
					RETURNING id, user_id, name, start_date, end_date, deleted_at, created_at
				),
				resolved AS (
					${activateNew
						? sql`SELECT id AS active_id FROM ins_sem`
						: sql`SELECT ${activeSemesterFallbackSql(ctx.userId)} AS active_id`}
				),
				upd_user AS (
					UPDATE users
					SET active_semester_id = (SELECT active_id FROM resolved)
					WHERE id = ${ctx.userId}::uuid
						AND active_semester_id IS DISTINCT FROM (SELECT active_id FROM resolved)
				),
				logged AS (${logActivityCte(ctx, 'ins_sem', ctx.activity, resolvedActivityPayloadSql(ctx.activity))})
				SELECT
					(SELECT row_to_json(ins_sem.*) FROM ins_sem) AS semester,
					(SELECT active_id FROM resolved) AS active_semester_id
			`
		);

		return {
			semester: toSemesterRow(row!.semester),
			activeSemesterId: row!.active_semester_id
		};
	},

	async update(
		id: string,
		input: SemesterInput,
		ctx: WriteContext
	): Promise<{ activeSemesterId: string | null }> {
		if (!isValidUuid(id)) throw notFound('Semester not found');
		const executor = executorFor(ctx);
		const namePatch = input.name === undefined ? null : requireName(input.name);
		const startPatch =
			input.startDate === undefined ? null : requireDate(input.startDate, 'Start date');
		const endPatch =
			input.endDate === undefined ? null : requireDate(input.endDate, 'End date');
		if (startPatch && endPatch && endPatch < startPatch) {
			throw invalid('End date must be on or after start date.');
		}
		validateActivityId(ctx.activity);

		const hasPatch = namePatch !== null || startPatch !== null || endPatch !== null;
		const activate = Boolean(input.activate);

		const [row] = await executeCte<{
			owner_id: string | null;
			has_access?: boolean | null;
			new_start: string | null;
			new_end: string | null;
			active_semester_id: string | null;
		}>(
			executor,
			sql`
				WITH target AS (
					SELECT id, user_id AS owner_id, name, start_date, end_date,
						${hasSemesterAccessSql(sql`semesters.user_id`, sql`semesters.id`, ctx.userId)} AS has_access
					FROM semesters
					WHERE id = ${id}::uuid AND deleted_at IS NULL
					LIMIT 1
				),
				checked AS (
					SELECT
						id,
						owner_id,
						has_access,
						COALESCE(${namePatch}, name) AS new_name,
						COALESCE(${startPatch}::date, start_date) AS new_start,
						COALESCE(${endPatch}::date, end_date) AS new_end
					FROM target
				),
				authorized AS (
					SELECT * FROM checked
					WHERE ${hasPatch ? sql`owner_id = ${ctx.userId}::uuid` : sql`(owner_id = ${ctx.userId}::uuid OR has_access)`}
						AND new_end >= new_start
				),
				upd_sem AS (
					${hasPatch
						? sql`
							UPDATE semesters
							SET name = authorized.new_name,
								start_date = authorized.new_start,
								end_date = authorized.new_end
							FROM authorized
							WHERE semesters.id = authorized.id
								AND semesters.user_id = ${ctx.userId}::uuid
							RETURNING semesters.id
						`
						: sql`SELECT NULL::uuid AS id WHERE false`}
				),
				resolved AS (
					${activate
						? sql`SELECT id AS active_id FROM authorized`
						: sql`
							SELECT CASE
								WHEN EXISTS (SELECT 1 FROM authorized) THEN ${activeSemesterFallbackSql(ctx.userId, { startOverrideAlias: 'a' })}
								ELSE NULL::uuid
							END AS active_id
						`}
				),
				upd_user AS (
					UPDATE users
					SET active_semester_id = (SELECT active_id FROM resolved)
					WHERE id = ${ctx.userId}::uuid
						AND EXISTS (SELECT 1 FROM authorized)
						AND active_semester_id IS DISTINCT FROM (SELECT active_id FROM resolved)
				),
				logged AS (${logActivityCte(ctx, 'authorized', ctx.activity, resolvedActivityPayloadSql(ctx.activity))})
				SELECT
					(SELECT owner_id FROM target) AS owner_id,
					(SELECT has_access FROM target) AS has_access,
					(SELECT new_start FROM checked) AS new_start,
					(SELECT new_end FROM checked) AS new_end,
					(SELECT active_id FROM resolved) AS active_semester_id
			`
		);

		assertFoundAccess(
			row?.owner_id,
			hasPatch ? row?.owner_id === ctx.userId : Boolean(row?.has_access),
			'Semester'
		);
		if (row!.new_end! < row!.new_start!) {
			throw invalid('End date must be on or after start date.');
		}
		return { activeSemesterId: row!.active_semester_id };
	},

	async remove(id: string, ctx: WriteContext): Promise<{ activeSemesterId: string | null }> {
		if (!isValidUuid(id)) throw notFound('Semester not found');
		validateActivityId(ctx.activity);
		const executor = executorFor(ctx);
		const nowIso = new Date().toISOString();

		const [row] = await executeCte<{
			owner_id: string | null;
			active_semester_id: string | null;
		}>(
			executor,
			sql`
				WITH target AS (
					SELECT id, user_id AS owner_id
					FROM semesters
					WHERE id = ${id}::uuid AND deleted_at IS NULL
					LIMIT 1
				),
				authorized AS (
					SELECT id FROM target WHERE owner_id = ${ctx.userId}::uuid
				),
				del_sem AS (
					UPDATE semesters
					SET deleted_at = ${nowIso}::timestamptz
					FROM authorized
					WHERE semesters.id = authorized.id
						AND semesters.user_id = ${ctx.userId}::uuid
					RETURNING semesters.id
				),
				resolved AS (
					SELECT CASE
						WHEN EXISTS (SELECT 1 FROM authorized) THEN ${activeSemesterFallbackSql(ctx.userId, { excludeAuthorized: true })}
						ELSE NULL::uuid
					END AS active_id
				),
				upd_user AS (
					UPDATE users
					SET active_semester_id = (SELECT active_id FROM resolved)
					WHERE id = ${ctx.userId}::uuid
						AND EXISTS (SELECT 1 FROM authorized)
						AND active_semester_id IS DISTINCT FROM (SELECT active_id FROM resolved)
				),
				logged AS (${logActivityCte(ctx, 'authorized', ctx.activity, resolvedActivityPayloadSql(ctx.activity))})
				SELECT
					(SELECT owner_id FROM target) AS owner_id,
					(SELECT active_id FROM resolved) AS active_semester_id
			`
		);

		assertFoundOwner(row?.owner_id, ctx.userId, 'Semester');
		return { activeSemesterId: row!.active_semester_id };
	},

	/** Per-domain primitives used by the Activities adapter. */
	async upsert(executor: Executor, userId: string, target: SemesterDTO): Promise<void> {
		await executor
			.insert(semesters)
			.values({
				id: target.id,
				userId,
				name: target.name,
				startDate: target.startDate,
				endDate: target.endDate,
				deletedAt: null
			})
			.onConflictDoUpdate({
				target: semesters.id,
				set: {
					name: target.name,
					startDate: target.startDate,
					endDate: target.endDate,
					deletedAt: null
				},
				where: eq(semesters.userId, userId)
			});
	},

	async softDelete(executor: Executor, userId: string, ids: string[]): Promise<void> {
		if (ids.length === 0) return;
		await executor
			.update(semesters)
			.set({ deletedAt: new Date() })
			.where(and(eq(semesters.userId, userId), inArray(semesters.id, ids)));
	},

	async rejectForeignIds(executor: Executor, userId: string, ids: string[]): Promise<void> {
		if (ids.length === 0) return;
		const foreign = (
			await executor
				.select({ id: semesters.id })
				.from(semesters)
				.where(and(inArray(semesters.id, ids), ne(semesters.userId, userId)))
		)[0];
		if (foreign) throw forbidden(`Cannot write foreign Semester: ${foreign.id}`);
	}
};
