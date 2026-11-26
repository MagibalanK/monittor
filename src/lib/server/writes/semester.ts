import { and, desc, eq, inArray, isNull, ne } from 'drizzle-orm';
import { getDb } from '$lib/server/db';
import { semesters, users, type SemesterRow } from '$lib/server/db/schema';
import type { SemesterDTO } from '$lib/types';
import { isValidIsoDate } from '$lib/utils/dates';
import { isValidUuid } from '$lib/utils/ids';
import { forbidden, invalid } from './errors';
import { requireOwnedSemester } from './ownership';
import { executorFor, transact, type Executor, type WriteContext } from './shared';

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
}): SemesterDTO {
	return { id: row.id, name: row.name, startDate: row.startDate, endDate: row.endDate };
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
			name: semesters.name,
			startDate: semesters.startDate,
			endDate: semesters.endDate,
			createdAt: semesters.createdAt
		})
		.from(semesters)
		.where(and(eq(semesters.userId, userId), isNull(semesters.deletedAt)))
		.orderBy(desc(semesters.startDate), desc(semesters.createdAt));

	const activeSemesterId = resolve(candidates, userRow?.activeSemesterId);

	if (activeSemesterId !== (userRow?.activeSemesterId ?? null)) {
		await setActive(executor, userId, activeSemesterId);
	}

	return { activeSemesterId, semesters: candidates.map(toSemesterDTO) };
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

		return transact(executor, async (tx) => {
			// Resolve before the new candidate exists when it must not become active.
			const keptActive =
				input.setActive === false ? (await ensureActive(ctx.userId, tx)).activeSemesterId : null;
			const [created] = await tx
				.insert(semesters)
				.values({
					...(isValidUuid(input.id) ? { id: input.id } : {}),
					userId: ctx.userId,
					name,
					startDate,
					endDate
				})
				.returning();
			if (input.setActive !== false) {
				await setActive(tx, ctx.userId, created.id);
				return { semester: created, activeSemesterId: created.id };
			}
			return { semester: created, activeSemesterId: keptActive };
		});
	},

	async update(
		id: string,
		input: SemesterInput,
		ctx: WriteContext
	): Promise<{ activeSemesterId: string | null }> {
		const executor = executorFor(ctx);
		const owned = await requireOwnedSemester(ctx.userId, id, executor);
		const hasPatch =
			input.name !== undefined || input.startDate !== undefined || input.endDate !== undefined;
		const name = input.name === undefined ? owned.name : requireName(input.name);
		const startDate =
			input.startDate === undefined ? owned.startDate : requireDate(input.startDate, 'Start date');
		const endDate =
			input.endDate === undefined ? owned.endDate : requireDate(input.endDate, 'End date');
		if (endDate < startDate) throw invalid('End date must be on or after start date.');

		return transact(executor, async (tx) => {
			if (hasPatch) {
				await tx
					.update(semesters)
					.set({ name, startDate, endDate })
					.where(and(eq(semesters.id, owned.id), eq(semesters.userId, ctx.userId)));
			}
			if (input.activate) {
				await setActive(tx, ctx.userId, owned.id);
				return { activeSemesterId: owned.id };
			}
			const { activeSemesterId } = await ensureActive(ctx.userId, tx);
			return { activeSemesterId };
		});
	},

	async remove(id: string, ctx: WriteContext): Promise<{ activeSemesterId: string | null }> {
		const executor = executorFor(ctx);
		const owned = await requireOwnedSemester(ctx.userId, id, executor);
		return transact(executor, async (tx) => {
			await SemesterWrites.softDelete(tx, ctx.userId, [owned.id]);
			const { activeSemesterId } = await ensureActive(ctx.userId, tx);
			return { activeSemesterId };
		});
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
