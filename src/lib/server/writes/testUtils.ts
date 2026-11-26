import { sql } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import {
	attendanceRecords,
	classSchedules,
	courses,
	semesters,
	users
} from '$lib/server/db/schema';
import type { Executor } from './shared';

export type TableKey = 'users' | 'semesters' | 'courses' | 'classSchedules' | 'attendanceRecords';
type Row = Record<string, unknown>;

export interface CapturedInsert {
	table: TableKey;
	values: Row;
	conflict?: { where?: unknown };
}

export interface CapturedUpdate {
	table: TableKey;
	values: Row;
	where?: unknown;
}

/**
 * A stand-in for the database executor. Selects return configured rows (joined
 * selects use `joinedRows`), while inserts/updates/deletes are captured for
 * assertions. `transaction` runs its callback against the same fake.
 */
export function createFakeExecutor(options: {
	rows?: Partial<Record<TableKey, Row[]>>;
	joinedRows?: Partial<Record<TableKey, Row[]>>;
} = {}) {
	const rows: Record<TableKey, Row[]> = {
		users: [],
		semesters: [],
		courses: [],
		classSchedules: [],
		attendanceRecords: [],
		...options.rows
	};
	const joinedRows: Partial<Record<TableKey, Row[]>> = options.joinedRows ?? {};
	const inserts: CapturedInsert[] = [];
	const updates: CapturedUpdate[] = [];
	const selectWheres: unknown[] = [];
	const deletes: { table: TableKey; where?: unknown }[] = [];
	let transactions = 0;
	let sequence = 0;

	const tableOf = (table: unknown): TableKey =>
		table === users
			? 'users'
			: table === semesters
				? 'semesters'
				: table === courses
					? 'courses'
					: table === classSchedules
						? 'classSchedules'
						: 'attendanceRecords';

	function flattenSql(value: unknown, out: unknown[] = []): unknown[] {
		if (value && typeof value === 'object') {
			const chunks = (value as { queryChunks?: unknown[] }).queryChunks;
			if (Array.isArray(chunks)) {
				for (const chunk of chunks) flattenSql(chunk, out);
				return out;
			}
			const strings = (value as { value?: unknown[] }).value;
			if (Array.isArray(strings)) {
				for (const part of strings) out.push(part);
				return out;
			}
		}
		out.push(value);
		return out;
	}

	function orderOf(argument: unknown): { key: string; desc: boolean } | null {
		const parts = flattenSql(argument);
		const column = parts.find(
			(part) =>
				part && typeof part === 'object' && typeof (part as { name?: unknown }).name === 'string'
		);
		if (!column) return null;
		const table = (column as { table?: Record<symbol, unknown> }).table;
		const columns = table?.[Symbol.for('drizzle:Columns')] as
			| Record<string, unknown>
			| undefined;
		const property = columns
			? Object.entries(columns).find(([, value]) => value === column)?.[0]
			: undefined;
		return {
			key: property ?? (column as { name: string }).name,
			desc: parts.some((part) => typeof part === 'string' && /desc/i.test(part))
		};
	}

	const executor = {
		select(fields?: Record<string, unknown>) {
			const hasFields = Boolean(fields);
			let current: TableKey = 'users';
			let joined = false;
			const orders: { key: string; desc: boolean }[] = [];
			const builder: any = {
				from(table: unknown) {
					current = tableOf(table);
					return builder;
				},
				innerJoin() {
					joined = true;
					return builder;
				},
				where(condition: unknown) {
					selectWheres.push(condition);
					return builder;
				},
				orderBy(...args: unknown[]) {
					for (const arg of args) {
						const order = orderOf(arg);
						if (order) orders.push(order);
					}
					return builder;
				},
				limit() {
					return builder;
				},
				then(resolve: (value: unknown[]) => unknown, reject: (error: unknown) => unknown) {
					const source =
						(joined || hasFields ? joinedRows[current] : undefined) ?? rows[current] ?? [];
					const selected = source.map((row) => ({ ...row }));
					for (const order of [...orders].reverse()) {
						selected.sort((a, b) => {
							const left = String(a[order.key] ?? '');
							const right = String(b[order.key] ?? '');
							return order.desc ? right.localeCompare(left) : left.localeCompare(right);
						});
					}
					return Promise.resolve(selected).then(resolve, reject);
				}
			};
			return builder;
		},
		insert(table: unknown) {
			const key = tableOf(table);
			const entry: CapturedInsert = { table: key, values: {} };
			let conflict: { where?: unknown } | undefined;
			const builder: any = {
				values(values: Row) {
					entry.values = values;
					return builder;
				},
				onConflictDoUpdate(config: { where?: unknown }) {
					conflict = config;
					entry.conflict = config;
					return builder;
				},
				returning() {
					return builder;
				},
				then(resolve: (value: unknown[]) => unknown, reject: (error: unknown) => unknown) {
					const inserted = {
						...(entry.values.id ? {} : { id: `generated-${++sequence}` }),
						...entry.values
					};
					rows[key].push(inserted);
					return Promise.resolve([inserted]).then(resolve, reject);
				}
			};
			inserts.push(entry);
			return builder;
		},
		update(table: unknown) {
			const key = tableOf(table);
			const entry: CapturedUpdate = { table: key, values: {} };
			const builder: any = {
				set(values: Row) {
					entry.values = values;
					return builder;
				},
				where(condition: unknown) {
					entry.where = condition;
					return builder;
				},
				then(resolve: (value: unknown) => unknown, reject: (error: unknown) => unknown) {
					return Promise.resolve(entry).then(resolve, reject);
				}
			};
			updates.push(entry);
			return builder;
		},
		delete(table: unknown) {
			const entry = { table: tableOf(table), where: undefined as unknown };
			const builder: any = {
				where(condition: unknown) {
					entry.where = condition;
					return builder;
				},
				then(resolve: (value: unknown) => unknown, reject: (error: unknown) => unknown) {
					return Promise.resolve(entry).then(resolve, reject);
				}
			};
			deletes.push(entry);
			return builder;
		},
		transaction<T>(work: (tx: Executor) => Promise<T>) {
			transactions += 1;
			return work(executor as unknown as Executor);
		}
	};

	return {
		executor: executor as unknown as Executor,
		rows,
		inserts,
		updates,
		deletes,
		selectWheres,
		get transactions() {
			return transactions;
		},
		params(condition: unknown): unknown[] {
			if (!condition) return [];
			return new PgDialect().sqlToQuery(sql`${condition}`).params;
		}
	};
}

export type FakeExecutor = ReturnType<typeof createFakeExecutor>;
