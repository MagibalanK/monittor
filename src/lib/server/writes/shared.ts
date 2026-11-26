import type { ExtractTablesWithRelations } from 'drizzle-orm';
import type { PgTransaction } from 'drizzle-orm/pg-core';
import type { PostgresJsDatabase, PostgresJsQueryResultHKT } from 'drizzle-orm/postgres-js';
import { getDb } from '$lib/server/db';
import type * as schema from '$lib/server/db/schema';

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
}

export function executorFor(ctx: WriteContext): Executor {
	return ctx.executor ?? getDb();
}

/** Every multi-write operation is one transaction, including when called inside one. */
export function transact<T>(executor: Executor, work: (tx: Executor) => Promise<T>): Promise<T> {
	return (executor as PostgresJsDatabase<typeof schema>).transaction((tx) => work(tx as Executor));
}
