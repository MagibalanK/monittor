import { sql, type ExtractTablesWithRelations, type SQL } from 'drizzle-orm';
import type { PgTransaction } from 'drizzle-orm/pg-core';
import type { PostgresJsDatabase, PostgresJsQueryResultHKT } from 'drizzle-orm/postgres-js';
import { getDb } from '$lib/server/db';
import type * as schema from '$lib/server/db/schema';
import type { UndoableActivity } from '$lib/types/history';
import { forbidden, notFound } from './errors';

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
	defaults?: { defaultThreshold: number; defaultOdIsPresent: boolean };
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

/** Maps a CTE target ownership probe to typed 404/403 write errors. */
export function assertFoundOwner(
	ownerId: string | null | undefined,
	userId: string,
	label: string
): void {
	if (!ownerId) throw notFound(`${label} not found`);
	if (ownerId !== userId) throw forbidden(`${label} not found`);
}

/** Builds a parameterized PostgreSQL `uuid[]` expression with an empty-array fallback. */
export function uuidArraySql(ids: readonly string[]): SQL {
	if (ids.length === 0) return sql`ARRAY[]::uuid[]`;
	return sql`ARRAY[${sql.join(
		ids.map((id) => sql`${id}::uuid`),
		sql`, `
	)}]::uuid[]`;
}
