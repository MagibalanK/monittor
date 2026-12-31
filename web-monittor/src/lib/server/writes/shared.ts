import { sql, type ExtractTablesWithRelations, type SQL } from 'drizzle-orm';
import type { PgTransaction } from 'drizzle-orm/pg-core';
import type { PostgresJsDatabase, PostgresJsQueryResultHKT } from 'drizzle-orm/postgres-js';
import { getDb } from '$lib/server/db';
import type * as schema from '$lib/server/db/schema';
import type { UndoableActivity } from '$lib/types/history';
import { isValidIsoDate } from '$lib/utils/dates';
import { isValidUuid } from '$lib/utils/ids';
import { forbidden, invalid, notFound } from './errors';

export type Tx = PgTransaction<
	PostgresJsQueryResultHKT,
	typeof schema,
	ExtractTablesWithRelations<typeof schema>
>;

export type Executor = PostgresJsDatabase<typeof schema> | Tx;

/** What every write module needs from its caller: an owner and an optional DB handle. */
export interface WriteContext {
	userId: string;
	executor?: Executor;
	/** Saved Preferences used when a payload omits a default. */
	defaults?: {
		defaultThreshold: number;
		defaultOdIsPresent: boolean;
		defaultLocationPresetKey?: string | null;
	};
	/** Forward Activity to persist atomically with this write's domain rows. */
	activity?: UndoableActivity;
}

export function executorFor(ctx: WriteContext): Executor {
	return ctx.executor ?? getDb();
}

/** Every multi-write operation is one transaction, including when called inside one. */
export function transact<T>(executor: Executor, work: (tx: Executor) => Promise<T>): Promise<T> {
	return (executor as PostgresJsDatabase<typeof schema>).transaction((tx) => work(tx as Executor));
}

/** Executes a single-statement CTE query and returns normalized row objects. */
export async function executeCte<T extends Record<string, unknown>>(
	executor: Executor,
	query: SQL
): Promise<T[]> {
	const result = await (executor as { execute(statement: SQL): Promise<unknown> }).execute(query);
	if (Array.isArray(result)) return result as T[];
	if (result && typeof result === 'object' && 'rows' in result && Array.isArray((result as { rows: unknown }).rows)) {
		return (result as { rows: T[] }).rows;
	}
	return [];
}

/** Maps a CTE target ownership probe + authorization flag to typed 404/403 write errors. */
export function assertFoundAccess(
	ownerId: string | null | undefined,
	allowed: boolean | null | undefined,
	label: string
): void {
	if (!ownerId) throw notFound(`${label} not found`);
	if (!allowed) throw forbidden(`${label} not found`);
}

/** Maps a CTE target ownership probe to typed 404/403 write errors. */
export function assertFoundOwner(
	ownerId: string | null | undefined,
	userId: string,
	label: string
): void {
	assertFoundAccess(ownerId, ownerId === userId, label);
}

/** Validates a scheduleId UUID before running any domain CTE. */
export function requireScheduleId(value: unknown): string {
	if (typeof value !== 'string' || !value) throw invalid('A valid scheduleId is required.');
	if (!isValidUuid(value)) throw notFound('Schedule slot not found');
	return value;
}

/** Validates a semesterId UUID before running any domain CTE. */
export function requireSemesterId(value: unknown): string {
	if (typeof value !== 'string' || !value) throw invalid('A valid semesterId is required.');
	if (!isValidUuid(value)) throw notFound('Semester not found');
	return value;
}

/** Validates a calendar-valid YYYY-MM-DD date string before running any write. */
export function requireDate(value: unknown, label: string): string {
	if (typeof value !== 'string' || !isValidIsoDate(value)) {
		throw invalid(`${label} must be a calendar-valid YYYY-MM-DD date.`);
	}
	return value;
}

/** Builds a parameterized PostgreSQL `uuid[]` expression with an empty-array fallback. */
export function uuidArraySql(ids: readonly string[]): SQL {
	if (ids.length === 0) return sql`ARRAY[]::uuid[]`;
	return sql`ARRAY[${sql.join(
		ids.map((id) => sql`${id}::uuid`),
		sql`, `
	)}]::uuid[]`;
}
