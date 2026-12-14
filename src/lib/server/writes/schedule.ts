import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import { classSchedules, courses, semesters, type ClassScheduleRow } from '$lib/server/db/schema';
import type { ScheduleSlotDTO } from '$lib/types';
import type { DayOfWeek } from '$lib/utils/calculations';
import { isValidIsoDate } from '$lib/utils/dates';
import { isValidUuid } from '$lib/utils/ids';
import { logActivityCte, validateActivityId } from './activity';
import { forbidden, invalid, notFound } from './errors';
import { canEditCourseSql, isSemesterMemberSql } from './ownership';
import { assertFoundAccess, executeCte, executorFor, type Executor, type WriteContext } from './shared';

export interface AdHocInput {
	id?: unknown;
	courseId?: unknown;
	specificDate?: unknown;
	startTime?: unknown;
	endTime?: unknown;
}

export interface ScheduleScope {
	userId: string;
	ownedCourseIds: ReadonlySet<string>;
}

export interface RepeatingInput {
	id?: string;
	day: DayOfWeek;
	startTime: string | null;
	endTime: string | null;
}

type RepeatingRow = typeof classSchedules.$inferInsert;

function requireTime(value: unknown): string | null {
	return typeof value === 'string' ? value : null;
}

/** Pure row builder shared by single inserts and the batch import; ids are caller-supplied. */
export function repeatingScheduleRows(courseId: string, items: readonly RepeatingInput[]): RepeatingRow[] {
	return items.map((item) => ({
		...(item.id ? { id: item.id } : {}),
		courseId,
		scheduleType: 'REPEATING' as const,
		day: item.day,
		specificDate: null,
		startTime: item.startTime ?? null,
		endTime: item.endTime ?? null
	}));
}

export const ScheduleWrites = {
	async createAdHoc(input: AdHocInput, ctx: WriteContext): Promise<{ schedule: ClassScheduleRow }> {
		const executor = executorFor(ctx);
		if (typeof input.courseId !== 'string' || !input.courseId) {
			throw invalid('courseId is required.');
		}
		if (!isValidUuid(input.courseId)) throw notFound('Course not found');
		if (typeof input.specificDate !== 'string' || !isValidIsoDate(input.specificDate)) {
			throw invalid('A calendar-valid YYYY-MM-DD specificDate is required.');
		}
		validateActivityId(ctx.activity);

		const scheduleId = isValidUuid(input.id) ? input.id : null;
		const specificDate = input.specificDate;
		const startTime = requireTime(input.startTime);
		const endTime = requireTime(input.endTime);

		const [row] = await executeCte<{
			owner_id: string | null;
			can_edit: boolean | null;
			start_date: string | null;
			end_date: string | null;
			schedule: {
				id: string;
				course_id: string;
				schedule_type: 'REPEATING' | 'AD_HOC';
				day: ClassScheduleRow['day'];
				specific_date: string | null;
				start_time: string | null;
				end_time: string | null;
			} | null;
		}>(
			executor,
			sql`
				WITH target AS (
					SELECT c.id AS course_id, s.id AS semester_id, s.user_id AS owner_id, s.start_date, s.end_date,
						${canEditCourseSql(sql`s.user_id`, sql`s.is_shared`, sql`s.id`, sql`c.id`, ctx.userId)} AS can_edit
					FROM courses c
					INNER JOIN semesters s ON c.semester_id = s.id
					WHERE c.id = ${input.courseId}::uuid
						AND c.deleted_at IS NULL
						AND s.deleted_at IS NULL
					LIMIT 1
				),
				authorized AS (
					SELECT course_id FROM target
					WHERE (owner_id = ${ctx.userId}::uuid OR can_edit)
						AND ${specificDate}::date >= start_date
						AND ${specificDate}::date <= end_date
				),
				ins_schedule AS (
					INSERT INTO class_schedules (id, course_id, schedule_type, day, specific_date, start_time, end_time)
					SELECT
						COALESCE(${scheduleId}::uuid, gen_random_uuid()),
						course_id,
						'AD_HOC'::schedule_type,
						NULL,
						${specificDate}::date,
						NULLIF(${startTime}, '')::time,
						NULLIF(${endTime}, '')::time
					FROM authorized
					RETURNING id, course_id, schedule_type, day, specific_date, start_time, end_time
				),
				logged AS (${logActivityCte(ctx, 'authorized')})
				SELECT
					(SELECT owner_id FROM target) AS owner_id,
					(SELECT can_edit FROM target) AS can_edit,
					(SELECT start_date FROM target) AS start_date,
					(SELECT end_date FROM target) AS end_date,
					(SELECT row_to_json(ins_schedule.*) FROM ins_schedule) AS schedule
			`
		);

		assertFoundAccess(row?.owner_id, Boolean(row?.can_edit), 'Course');
		if (specificDate < row!.start_date! || specificDate > row!.end_date!) {
			throw invalid('specificDate must be inside its Semester.');
		}

		const s = row!.schedule!;
		return {
			schedule: {
				id: s.id,
				courseId: s.course_id,
				scheduleType: s.schedule_type,
				day: s.day,
				specificDate: s.specific_date,
				startTime: s.start_time,
				endTime: s.end_time,
				deletedAt: null
			}
		};
	},

	async remove(id: string, ctx: WriteContext): Promise<void> {
		if (!isValidUuid(id)) throw notFound('Schedule slot not found');
		validateActivityId(ctx.activity);
		const executor = executorFor(ctx);
		const nowIso = new Date().toISOString();

		const [row] = await executeCte<{
			owner_id: string | null;
			can_edit: boolean | null;
			schedule_type: string | null;
		}>(
			executor,
			sql`
				WITH target AS (
					SELECT cs.id AS schedule_id, cs.schedule_type::text AS schedule_type, s.user_id AS owner_id,
						${canEditCourseSql(sql`s.user_id`, sql`s.is_shared`, sql`s.id`, sql`c.id`, ctx.userId)} AS can_edit
					FROM class_schedules cs
					INNER JOIN courses c ON cs.course_id = c.id
					INNER JOIN semesters s ON c.semester_id = s.id
					WHERE cs.id = ${id}::uuid
						AND cs.deleted_at IS NULL
						AND c.deleted_at IS NULL
						AND s.deleted_at IS NULL
					LIMIT 1
				),
				authorized AS (
					SELECT schedule_id FROM target
					WHERE (owner_id = ${ctx.userId}::uuid OR can_edit)
						AND schedule_type = 'AD_HOC'
				),
				del_schedule AS (
					UPDATE class_schedules
					SET deleted_at = ${nowIso}::timestamptz
					FROM authorized
					WHERE class_schedules.id = authorized.schedule_id
					RETURNING class_schedules.id
				),
				logged AS (${logActivityCte(ctx, 'authorized')})
				SELECT
					(SELECT owner_id FROM target) AS owner_id,
					(SELECT can_edit FROM target) AS can_edit,
					(SELECT schedule_type FROM target) AS schedule_type
			`
		);

		assertFoundAccess(row?.owner_id, Boolean(row?.can_edit), 'Schedule slot');
		if (row?.schedule_type !== 'AD_HOC') {
			throw invalid('Only AD_HOC compensation slots can be deleted directly here.');
		}
	},

	/** Per-domain primitives used by the Activities and Course modules. */
	async insertRepeating(
		executor: Executor,
		courseId: string,
		items: RepeatingInput[]
	): Promise<void> {
		if (items.length === 0) return;
		await executor.insert(classSchedules).values(repeatingScheduleRows(courseId, items));
	},

	async updateRepeating(
		executor: Executor,
		id: string,
		courseId: string,
		item: RepeatingInput
	): Promise<void> {
		await executor
			.update(classSchedules)
			.set({
				day: item.day,
				startTime: item.startTime ?? null,
				endTime: item.endTime ?? null,
				deletedAt: null
			})
			.where(and(eq(classSchedules.id, id), eq(classSchedules.courseId, courseId)));
	},

	async upsertRepeating(
		executor: Executor,
		id: string,
		courseId: string,
		item: RepeatingInput
	): Promise<void> {
		await executor
			.insert(classSchedules)
			.values({
				id,
				courseId,
				scheduleType: 'REPEATING',
				day: item.day,
				specificDate: null,
				startTime: item.startTime ?? null,
				endTime: item.endTime ?? null,
				deletedAt: null
			})
			.onConflictDoUpdate({
				target: classSchedules.id,
				set: {
					day: item.day,
					startTime: item.startTime ?? null,
					endTime: item.endTime ?? null,
					deletedAt: null
				},
				where: eq(classSchedules.courseId, courseId)
			});
	},

	async softDeleteForCourse(executor: Executor, courseId: string): Promise<void> {
		await executor
			.update(classSchedules)
			.set({ deletedAt: new Date() })
			.where(eq(classSchedules.courseId, courseId));
	},

	async upsert(
		executor: Executor,
		target: ScheduleSlotDTO,
		scope: ScheduleScope
	): Promise<void> {
		await executor
			.insert(classSchedules)
			.values({
				id: target.id,
				courseId: target.courseId,
				scheduleType: target.scheduleType,
				day: target.day,
				specificDate: target.specificDate,
				startTime: target.startTime,
				endTime: target.endTime,
				deletedAt: null
			})
			.onConflictDoUpdate({
				target: classSchedules.id,
				set: {
					scheduleType: target.scheduleType,
					day: target.day,
					specificDate: target.specificDate,
					startTime: target.startTime,
					endTime: target.endTime,
					deletedAt: null
				},
				where: inArray(classSchedules.courseId, [...scope.ownedCourseIds])
			});
	},

	async softDelete(
		executor: Executor,
		ids: string[],
		scope: ScheduleScope
	): Promise<void> {
		if (ids.length === 0 || scope.ownedCourseIds.size === 0) return;
		await executor
			.update(classSchedules)
			.set({ deletedAt: new Date() })
			.where(
				and(
					inArray(classSchedules.id, ids),
					inArray(classSchedules.courseId, [...scope.ownedCourseIds])
				)
			);
	},

	async rejectForeignIds(executor: Executor, userId: string, ids: string[]): Promise<void> {
		if (ids.length === 0) return;
		const foreign = (
			await executor
				.select({ id: classSchedules.id })
				.from(classSchedules)
				.innerJoin(courses, eq(classSchedules.courseId, courses.id))
				.innerJoin(semesters, eq(courses.semesterId, semesters.id))
				.where(
					and(
						inArray(classSchedules.id, ids),
						ne(semesters.userId, userId),
						sql`NOT (${isSemesterMemberSql(semesters.id, userId)})`
					)
				)
		)[0];
		if (foreign) throw forbidden(`Cannot write foreign Schedule: ${foreign.id}`);
	},

	async rejectForeignEditIds(executor: Executor, userId: string, ids: string[]): Promise<void> {
		if (ids.length === 0) return;
		const foreign = (
			await executor
				.select({ id: classSchedules.id })
				.from(classSchedules)
				.innerJoin(courses, eq(classSchedules.courseId, courses.id))
				.innerJoin(semesters, eq(courses.semesterId, semesters.id))
				.where(
					and(
						inArray(classSchedules.id, ids),
						sql`NOT ${canEditCourseSql(semesters.userId, semesters.isShared, semesters.id, courses.id, userId)}`
					)
				)
		)[0];
		if (foreign) throw forbidden(`Cannot write foreign Schedule: ${foreign.id}`);
	}
};
