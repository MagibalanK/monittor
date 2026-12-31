import { sql, type SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import {
	activityLogs,
	attendanceRecords,
	classNotes,
	classSchedules,
	courseLocationZones,
	courses,
	dayNotes,
	semesterAdminCourses,
	semesterMembers,
	semesters,
	semesterTimetableImages,
	sharedCancellations,
	userCoursePreferences,
	userLocationZones,
	users
} from '$lib/server/db/schema';
import type { Executor } from './shared';

export type TableKey =
	| 'users'
	| 'semesters'
	| 'semesterTimetableImages'
	| 'semesterMembers'
	| 'semesterAdminCourses'
	| 'courses'
	| 'userCoursePreferences'
	| 'classSchedules'
	| 'attendanceRecords'
	| 'sharedCancellations'
	| 'classNotes'
	| 'dayNotes'
	| 'userLocationZones'
	| 'courseLocationZones'
	| 'activityLogs';
type Row = Record<string, unknown>;

export interface CapturedInsert {
	table: TableKey;
	values: Row;
	conflict?: { where?: unknown };
	/** True when the insert was issued on the handle passed into transaction(). */
	viaTx?: boolean;
}

export interface CapturedUpdate {
	table: TableKey;
	values: Row;
	where?: unknown;
}

export interface CapturedExecution {
	sql: string;
	params: unknown[];
}

function matchParam(querySql: string, params: unknown[], pattern: RegExp): unknown {
	const match = querySql.match(pattern);
	return match ? params[Number(match[1]) - 1] : undefined;
}

function resolveActiveSemester(
	candidates: Row[],
	persistedActiveId: unknown
): string | null {
	const ordered = [...candidates].sort((a, b) => {
		const dateCmp = String(b.startDate ?? '').localeCompare(String(a.startDate ?? ''));
		if (dateCmp !== 0) return dateCmp;
		const aTime = a.createdAt instanceof Date ? a.createdAt.getTime() : 0;
		const bTime = b.createdAt instanceof Date ? b.createdAt.getTime() : 0;
		return bTime - aTime;
	});
	const kept = ordered.find((row) => row.id === persistedActiveId);
	return (kept?.id ?? ordered[0]?.id ?? null) as string | null;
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
		semesterTimetableImages: [],
		semesterMembers: [],
		semesterAdminCourses: [],
		courses: [],
		userCoursePreferences: [],
		classSchedules: [],
		attendanceRecords: [],
		sharedCancellations: [],
		classNotes: [],
		dayNotes: [],
		userLocationZones: [],
		courseLocationZones: [],
		activityLogs: [],
		...options.rows
	};
	const joinedRows: Partial<Record<TableKey, Row[]>> = options.joinedRows ?? {};
	const inserts: CapturedInsert[] = [];
	const updates: CapturedUpdate[] = [];
	const selectWheres: unknown[] = [];
	const deletes: { table: TableKey; where?: unknown }[] = [];
	const executions: CapturedExecution[] = [];
	let transactions = 0;
	let sequence = 0;

	const tableOf = (table: unknown): TableKey =>
		table === users
			? 'users'
			: table === semesters
				? 'semesters'
				: table === semesterTimetableImages
					? 'semesterTimetableImages'
					: table === semesterMembers
					? 'semesterMembers'
					: table === semesterAdminCourses
						? 'semesterAdminCourses'
						: table === courses
							? 'courses'
							: table === userCoursePreferences
								? 'userCoursePreferences'
								: table === classSchedules
									? 'classSchedules'
									: table === sharedCancellations
										? 'sharedCancellations'
										: table === classNotes
											? 'classNotes'
											: table === dayNotes
												? 'dayNotes'
												: table === userLocationZones
													? 'userLocationZones'
													: table === courseLocationZones
														? 'courseLocationZones'
														: table === activityLogs
															? 'activityLogs'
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
				onConflictDoNothing() {
					return builder;
				},
				returning() {
					return builder;
				},
				then(resolve: (value: unknown[]) => unknown, reject: (error: unknown) => unknown) {
					// A multi-row insert passes an array to values(); model one returned row per value.
					const values = Array.isArray(entry.values) ? entry.values : [entry.values];
					const inserted = values.map((value) => ({
						...(value.id ? {} : { id: `generated-${++sequence}` }),
						...value
					}));
					rows[key].push(...inserted);
					return Promise.resolve(inserted).then(resolve, reject);
				}
			};
			inserts.push(entry);
			return builder;
		},
		update(table: unknown) {
			const key = tableOf(table);
			const entry: CapturedUpdate = { table: key, values: {} };
			let returningRequested = false;
			const builder: any = {
				set(values: Row) {
					entry.values = values;
					return builder;
				},
				where(condition: unknown) {
					entry.where = condition;
					return builder;
				},
				returning() {
					returningRequested = true;
					return builder;
				},
				then(resolve: (value: unknown) => unknown, reject: (error: unknown) => unknown) {
					if (returningRequested) {
						const existing = rows[key]?.[0];
						return Promise.resolve(existing ? [{ ...existing, ...entry.values }] : []).then(
							resolve,
							reject
						);
					}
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
			// A distinct handle that records which writes really went through the
			// transaction, so tests can tell an atomic fold from a separate write.
			const tx = {
				...executor,
				insert(table: unknown) {
					const builder = executor.insert(table);
					inserts[inserts.length - 1].viaTx = true;
					return builder;
				}
			} as unknown as Executor;
			return work(tx);
		},
		async execute(statement: SQL) {
			const rendered = new PgDialect().sqlToQuery(statement);
			const querySql = rendered.sql;
			const params = rendered.params;
			executions.push({ sql: querySql, params });

			if (querySql.includes('WITH foreign_hit AS')) {
				if (joinedRows.semesters?.length) {
					return [{ foreign_kind: 'Semester', foreign_id: joinedRows.semesters[0].id }];
				}
				if (joinedRows.courses?.length) {
					return [{ foreign_kind: 'Course', foreign_id: joinedRows.courses[0].id }];
				}
				if (joinedRows.classSchedules?.length) {
					return [{ foreign_kind: 'Schedule', foreign_id: joinedRows.classSchedules[0].id }];
				}
				if (joinedRows.attendanceRecords?.length) {
					const rec = joinedRows.attendanceRecords[0];
					return [{ foreign_kind: 'Attendance', foreign_id: `${rec.scheduleId}|${rec.date}` }];
				}
				if (joinedRows.classNotes?.length) {
					const note = joinedRows.classNotes[0];
					return [{ foreign_kind: 'Note', foreign_id: `${note.scheduleId}|${note.date}` }];
				}
				if (joinedRows.dayNotes?.length) {
					const dn = joinedRows.dayNotes[0];
					return [{ foreign_kind: 'DayNote', foreign_id: `${dn.semesterId}|${dn.date}` }];
				}
				if (joinedRows.userLocationZones?.length) {
					return [
						{ foreign_kind: 'LocationZone', foreign_id: joinedRows.userLocationZones[0].id }
					];
				}
				return [{ foreign_kind: null, foreign_id: null }];
			}

			const callerId = matchParam(querySql, params, /user_id = \$(\d+)::uuid/) as
				| string
				| undefined;
			const isOwnerOf = (ownerId: unknown) => Boolean(ownerId && callerId && ownerId === callerId);
			const isMemberOf = (semesterId: unknown) =>
				Boolean(
					semesterId &&
						callerId &&
						rows.semesterMembers.some(
							(m) => m.semesterId === semesterId && m.userId === callerId
						)
				);
			const isCourseAdminOf = (semesterId: unknown, courseId: unknown, isShared: unknown) =>
				Boolean(
					isShared &&
						semesterId &&
						courseId &&
						callerId &&
						rows.semesterMembers.some(
							(m) => m.semesterId === semesterId && m.userId === callerId && m.role === 'ADMIN'
						) &&
						rows.semesterAdminCourses.some(
							(ac) =>
								ac.semesterId === semesterId &&
								ac.userId === callerId &&
								ac.courseId === courseId
						)
				);

			if (
				querySql.includes('FROM semesters') &&
				(querySql.includes('INSERT INTO day_notes') || querySql.includes('UPDATE day_notes'))
			) {
				const sem = (rows.semesters[0] ?? joinedRows.semesters?.[0]) as Row | undefined;
				const ownerId = (sem?.userId as string | null) ?? null;
				return [
					{
						owner_id: ownerId,
						has_access: isOwnerOf(ownerId) || isMemberOf(sem?.id)
					}
				];
			}

			if (querySql.includes('AS sem_owner_id') && querySql.includes('missing_schedule_id')) {
				const sem = (rows.semesters[0] ?? joinedRows.semesters?.[0]) as Row | undefined;
				const semOwnerId = (sem?.userId as string | null) ?? null;
				const schedList = (joinedRows.classSchedules ?? []) as {
					schedule?: Row;
					course?: Row;
					semester?: Row;
				}[];
				const missing =
					schedList.length === 0
						? { schedule: { id: 'missing-schedule' } }
						: schedList.find((item) => !item.schedule);
				const foreign = schedList.find(
					(item) =>
						item.schedule &&
						(item.semester?.userId !== sem?.userId || item.course?.semesterId !== sem?.id)
				);
				const upserted =
					!missing && !foreign && querySql.includes('INSERT INTO attendance_records')
						? schedList.map((item) => ({
								course_id: item.course?.id ?? item.schedule?.courseId ?? null,
								schedule_id: item.schedule?.id ?? null
							}))
						: [];
				return [
					{
						sem_owner_id: semOwnerId,
						sem_has_access: isOwnerOf(semOwnerId) || isMemberOf(sem?.id),
						missing_schedule_id: missing ? (missing.schedule?.id ?? 'missing-schedule') : null,
						foreign_owner_id: foreign ? (foreign.semester?.userId ?? 'other-user') : null,
						mismatched_semester_id: foreign ? (foreign.course?.semesterId ?? null) : null,
						rows: upserted
					}
				];
			}

			if (querySql.includes('AS foreign_sched_id')) {
				const joined = joinedRows.courses?.[0] as
					| { course?: Row; semester?: Row }
					| undefined;
				const ownerId = (joined?.semester?.userId as string | null) ?? null;
				const foreignSched = joinedRows.classSchedules?.[0];
				return [
					{
						owner_id: ownerId,
						can_edit:
							isOwnerOf(ownerId) ||
							isCourseAdminOf(
								joined?.semester?.id,
								joined?.course?.id,
								joined?.semester?.isShared
							),
						foreign_sched_id: foreignSched?.id ?? null
					}
				];
			}

			if (querySql.includes('FROM courses c') && querySql.includes('del_records AS')) {
				const joined = joinedRows.courses?.[0] as
					| { course?: Row; semester?: Row }
					| undefined;
				return [{ owner_id: joined?.semester?.userId ?? null }];
			}

			if (/\bAS schedule_type\b/.test(querySql)) {
				const joined = joinedRows.classSchedules?.[0] as
					| { schedule?: Row; course?: Row; semester?: Row }
					| undefined;
				const ownerId = (joined?.semester?.userId as string | null) ?? null;
				return [
					{
						owner_id: ownerId,
						can_edit:
							isOwnerOf(ownerId) ||
							isCourseAdminOf(
								joined?.semester?.id,
								joined?.course?.id ?? joined?.schedule?.courseId,
								joined?.semester?.isShared
							),
						schedule_type: joined?.schedule?.scheduleType ?? null
					}
				];
			}

			if (querySql.includes('INSERT INTO class_schedules') && /\bAS schedule\b/.test(querySql)) {
				const joined = joinedRows.courses?.[0] as
					| { course?: Row; semester?: Row }
					| undefined;
				const ownerId = (joined?.semester?.userId as string | null) ?? null;
				const id =
					(matchParam(querySql, params, /COALESCE\(\$(\d+)::uuid, gen_random_uuid\(\)\)/) as
						| string
						| null) ?? `generated-${++sequence}`;
				const specificDate = matchParam(querySql, params, /NULL,\s*\$(\d+)::date/) as
					| string
					| null;
				const timeMatches = [...querySql.matchAll(/NULLIF\(\$(\d+), ''\)::time/g)].map(
					(m) => params[Number(m[1]) - 1]
				);
				return [
					{
						owner_id: ownerId,
						can_edit:
							isOwnerOf(ownerId) ||
							isCourseAdminOf(
								joined?.semester?.id,
								joined?.course?.id,
								joined?.semester?.isShared
							),
						start_date: joined?.semester?.startDate ?? null,
						end_date: joined?.semester?.endDate ?? null,
						schedule: {
							id,
							course_id: joined?.course?.id ?? null,
							schedule_type: 'AD_HOC',
							day: null,
							specific_date: specificDate,
							start_time: timeMatches[0] ?? null,
							end_time: timeMatches[1] ?? null
						}
					}
				];
			}

			if (querySql.includes('FROM class_schedules cs') && querySql.includes('WITH target AS')) {
				const joined = joinedRows.classSchedules?.[0] as
					| { schedule?: Row; course?: Row; semester?: Row }
					| undefined;
				const ownerId = (joined?.semester?.userId as string | null) ?? null;
				const canEdit =
					isOwnerOf(ownerId) ||
					isCourseAdminOf(
						joined?.semester?.id,
						joined?.course?.id,
						joined?.semester?.isShared
					);
				const hasAccess = isOwnerOf(ownerId) || isMemberOf(joined?.semester?.id);
				if (querySql.includes('AS comp_schedule')) {
					const compId =
						(matchParam(querySql, params, /COALESCE\(\$(\d+)::uuid, gen_random_uuid\(\)\)/) as
							| string
							| null) ?? `generated-${++sequence}`;
					const targetDate = matchParam(
						querySql,
						params,
						/'AD_HOC'::schedule_type,\s*NULL,\s*\$(\d+)::date/
					) as string | null;
					const timeNullifs = [...querySql.matchAll(/NULLIF\(\$(\d+), ''\)::time/g)].map(
						(m) => params[Number(m[1]) - 1] as string | null
					);
					return [
						{
							owner_id: ownerId,
							can_edit: canEdit,
							start_date: joined?.semester?.startDate ?? null,
							end_date: joined?.semester?.endDate ?? null,
							course_id: joined?.course?.id ?? null,
							comp_schedule: {
								id: compId,
								course_id: joined?.course?.id ?? null,
								schedule_type: 'AD_HOC',
								day: null,
								specific_date: targetDate,
								start_time: timeNullifs[0] ?? joined?.schedule?.startTime ?? null,
								end_time: timeNullifs[1] ?? joined?.schedule?.endTime ?? null
							}
						}
					];
				}
				return [
					{
						owner_id: ownerId,
						has_access: hasAccess,
						can_edit: canEdit,
						can_personal_cancel: true,
						is_locked_shared_cancel: false,
						course_id: joined?.course?.id ?? null
					}
				];
			}

			if (querySql.includes('json_agg(id) FROM ins_courses')) {
				const sem = (rows.semesters[0] ?? joinedRows.semesters?.[0]) as Row | undefined;
				const coursesJson = matchParam(
					querySql,
					params,
					/FROM jsonb_to_recordset\(\$(\d+)::jsonb\)/
				) as string | undefined;
				const parsed = coursesJson ? (JSON.parse(coursesJson) as { id: string }[]) : [];
				return [{ owner_id: sem?.userId ?? null, ids: parsed.map((c) => c.id) }];
			}

			if (querySql.includes('WITH sem AS') && /\bAS course\b/.test(querySql)) {
				const sem = (rows.semesters[0] ?? joinedRows.semesters?.[0]) as Row | undefined;
				const id =
					(matchParam(querySql, params, /COALESCE\(\$(\d+)::uuid, gen_random_uuid\(\)\)/) as
						| string
						| null) ?? `generated-${++sequence}`;
				const insertMatch = querySql.match(
					/INSERT INTO courses[\s\S]*?semester_id,\s*\$(\d+),\s*\$(\d+),\s*\$(\d+),\s*\$(\d+),\s*\$(\d+)::numeric\(5,2\),\s*\$(\d+)/
				);
				return [
					{
						owner_id: sem?.userId ?? null,
						course: {
							id,
							semester_id: sem?.id ?? null,
							name: insertMatch ? params[Number(insertMatch[1]) - 1] : null,
							description: insertMatch ? params[Number(insertMatch[2]) - 1] : null,
							color: insertMatch ? params[Number(insertMatch[3]) - 1] : null,
							icon_svg: insertMatch ? params[Number(insertMatch[4]) - 1] : null,
							threshold: insertMatch ? params[Number(insertMatch[5]) - 1] : '75.00',
							od_is_present: insertMatch ? params[Number(insertMatch[6]) - 1] : false,
							deleted_at: null,
							created_at: new Date().toISOString()
						}
					}
				];
			}

			if (querySql.includes('WITH ins_sem AS')) {
				const semId =
					(matchParam(querySql, params, /COALESCE\(\$(\d+)::uuid, gen_random_uuid\(\)\)/) as
						| string
						| null) ?? `generated-${++sequence}`;
				const userId = matchParam(querySql, params, /gen_random_uuid\(\)\),\s*\$(\d+)::uuid/) as
					| string
					| undefined;
				const name = matchParam(querySql, params, /::uuid,\s*\$(\d+),\s*\$\d+::date/) as
					| string
					| undefined;
				const dates = [...querySql.matchAll(/\$(\d+)::date/g)].map(
					(m) => params[Number(m[1]) - 1] as string
				);
				const activateNew = querySql.includes('SELECT id AS active_id FROM ins_sem');
				const candidates = (joinedRows.semesters?.length
					? joinedRows.semesters
					: rows.semesters) as Row[];
				const activeId = activateNew
					? semId
					: resolveActiveSemester(candidates, rows.users?.[0]?.activeSemesterId);
				return [
					{
						semester: {
							id: semId,
							user_id: userId ?? null,
							name: name ?? '',
							start_date: dates[0] ?? '',
							end_date: dates[1] ?? '',
							deleted_at: null,
							created_at: new Date().toISOString()
						},
						active_semester_id: activeId
					}
				];
			}

			if (querySql.includes('AS new_start')) {
				const sem = (rows.semesters[0] ?? joinedRows.semesters?.[0]) as Row | undefined;
				const startMatch = querySql.match(/COALESCE\(\$(\d+)::date, start_date\)/);
				const endMatch = querySql.match(/COALESCE\(\$(\d+)::date, end_date\)/);
				const newStart = (startMatch ? params[Number(startMatch[1]) - 1] : null) ?? sem?.startDate ?? null;
				const newEnd = (endMatch ? params[Number(endMatch[1]) - 1] : null) ?? sem?.endDate ?? null;
				const activate = querySql.includes('resolved AS (\n\t\t\t\t\tSELECT id AS active_id FROM authorized') ||
					querySql.includes('SELECT id AS active_id FROM authorized');
				const candidates = (joinedRows.semesters?.length
					? joinedRows.semesters
					: rows.semesters) as Row[];
				const activeId = activate
					? (sem?.id as string | null) ?? null
					: resolveActiveSemester(
							candidates.map((c) => (c.id === sem?.id && newStart ? { ...c, startDate: newStart } : c)),
							rows.users?.[0]?.activeSemesterId
						);
				const semOwnerId = (sem?.userId as string | null) ?? null;
				return [
					{
						owner_id: semOwnerId,
						has_access: isOwnerOf(semOwnerId) || isMemberOf(sem?.id),
						new_start: newStart,
						new_end: newEnd,
						active_semester_id: activeId
					}
				];
			}

			if (querySql.includes('AS day_notes') && querySql.includes('WITH sem AS')) {
				const semId = matchParam(querySql, params, /WHERE id = \$(\d+)::uuid/) as
					| string
					| undefined;
				const sem = rows.semesters.find((s) => s.id === semId && !s.deletedAt);
				if (!sem) return [{ found: false }];
				const semCourses = rows.courses.filter((c) => c.semesterId === sem.id && !c.deletedAt);
				const courseIds = new Set(semCourses.map((c) => c.id));
				const prefByCourse = new Map(
					rows.userCoursePreferences.map((p) => [p.courseId as string, p])
				);
				return [
					{
						found: true,
						name: sem.name,
						start_date: sem.startDate,
						end_date: sem.endDate,
						share_code: sem.shareCode ?? null,
						share_code_locked: Boolean(sem.shareCodeLocked),
						sync_version: sem.syncVersion ?? 1,
						member_count: 1 + rows.semesterMembers.filter((m) => m.semesterId === sem.id).length,
						is_shared: Boolean(sem.isShared),
						is_owner: isOwnerOf(sem.userId),
						is_admin: false,
						allowed_course_ids: [],
						courses: semCourses.map((c) => {
							const pref = prefByCourse.get(c.id as string);
							return {
								id: c.id,
								semester_id: c.semesterId,
								name: c.name,
								description: c.description ?? null,
								color: c.color,
								icon_svg: c.iconSvg ?? null,
								threshold: c.threshold ?? 75,
								od_is_present: Boolean(c.odIsPresent),
								hidden: pref?.hidden ?? false,
								custom_name: pref?.customName ?? null,
								custom_color: pref?.customColor ?? null,
								custom_icon_svg: pref?.customIconSvg ?? null,
								custom_threshold: pref?.customThreshold ?? null,
								custom_od_is_present: pref?.customOdIsPresent ?? null
							};
						}),
						schedules: rows.classSchedules
							.filter((s) => courseIds.has(s.courseId) && !s.deletedAt)
							.map((s) => ({
								id: s.id,
								course_id: s.courseId,
								schedule_type: s.scheduleType,
								day: s.day,
								specific_date: s.specificDate ?? null,
								start_time: s.startTime ?? null,
								end_time: s.endTime ?? null
							})),
						records: rows.attendanceRecords
							.filter((r) => courseIds.has(r.courseId) && !r.deletedAt)
							.map((r) => ({
								course_id: r.courseId,
								schedule_id: r.scheduleId,
								date: r.date,
								status: r.status,
								cleared_override: Boolean(r.clearedOverride),
								updated_at:
									r.updatedAt instanceof Date
										? r.updatedAt.toISOString()
										: String(r.updatedAt ?? new Date().toISOString())
							})),
						shared_cancellations: rows.sharedCancellations
							.filter((sc) => sc.semesterId === sem.id && courseIds.has(sc.courseId) && !sc.deletedAt)
							.map((sc) => ({
								course_id: sc.courseId,
								schedule_id: sc.scheduleId,
								date: sc.date,
								updated_at:
									sc.updatedAt instanceof Date
										? sc.updatedAt.toISOString()
										: String(sc.updatedAt ?? new Date().toISOString())
							})),
						notes: rows.classNotes
							.filter((n) => courseIds.has(n.courseId) && !n.deletedAt)
							.map((n) => ({
								course_id: n.courseId,
								schedule_id: n.scheduleId,
								date: n.date,
								note: n.note,
								updated_at:
									n.updatedAt instanceof Date
										? n.updatedAt.toISOString()
										: String(n.updatedAt ?? new Date().toISOString())
							})),
						day_notes: rows.dayNotes
							.filter((dn) => dn.semesterId === sem.id && !dn.deletedAt)
							.map((dn) => ({
								semester_id: dn.semesterId,
								date: dn.date,
								note: dn.note,
								updated_at:
									dn.updatedAt instanceof Date
										? dn.updatedAt.toISOString()
										: String(dn.updatedAt ?? new Date().toISOString())
							}))
					}
				];
			}

			if (querySql.includes('del_sem AS')) {
				const sem = (rows.semesters[0] ?? joinedRows.semesters?.[0]) as Row | undefined;
				const candidates = (joinedRows.semesters?.length
					? joinedRows.semesters
					: rows.semesters.filter((r) => r.id !== sem?.id)) as Row[];
				return [
					{
						owner_id: sem?.userId ?? null,
						active_semester_id: resolveActiveSemester(
							candidates,
							rows.users?.[0]?.activeSemesterId
						)
					}
				];
			}

			return [];
		}
	};

	return {
		executor: executor as unknown as Executor,
		rows,
		inserts,
		updates,
		deletes,
		selectWheres,
		executions,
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
