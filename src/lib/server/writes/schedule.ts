import { and, eq, inArray, ne } from 'drizzle-orm';
import { classSchedules, courses, semesters, type ClassScheduleRow } from '$lib/server/db/schema';
import type { ScheduleSlotDTO } from '$lib/types';
import type { DayOfWeek } from '$lib/utils/calculations';
import { isValidIsoDate } from '$lib/utils/dates';
import { isValidUuid } from '$lib/utils/ids';
import { forbidden, invalid } from './errors';
import { requireOwnedCourse, requireOwnedSchedule } from './ownership';
import { executorFor, type Executor, type WriteContext } from './shared';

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

function requireTime(value: unknown): string | null {
	return typeof value === 'string' ? value : null;
}

/** The single AD_HOC insert used by both the route and the reschedule transaction. */
export async function insertAdHoc(
	executor: Executor,
	values: {
		id?: string;
		courseId: string;
		specificDate: string;
		startTime?: string | null;
		endTime?: string | null;
	}
): Promise<ClassScheduleRow> {
	const [schedule] = await executor
		.insert(classSchedules)
		.values({
			...(values.id ? { id: values.id } : {}),
			courseId: values.courseId,
			scheduleType: 'AD_HOC',
			day: null,
			specificDate: values.specificDate,
			startTime: values.startTime ?? null,
			endTime: values.endTime ?? null
		})
		.returning();
	return schedule;
}

export const ScheduleWrites = {
	async createAdHoc(input: AdHocInput, ctx: WriteContext): Promise<{ schedule: ClassScheduleRow }> {
		const executor = executorFor(ctx);
		if (typeof input.courseId !== 'string' || !input.courseId) {
			throw invalid('courseId is required.');
		}
		if (typeof input.specificDate !== 'string' || !isValidIsoDate(input.specificDate)) {
			throw invalid('A calendar-valid YYYY-MM-DD specificDate is required.');
		}

		const owned = await requireOwnedCourse(ctx.userId, input.courseId, executor);
		const { startDate, endDate } = owned.semester;
		if (input.specificDate < startDate || input.specificDate > endDate) {
			throw invalid('specificDate must be inside its Semester.');
		}

		const schedule = await insertAdHoc(executor, {
			...(isValidUuid(input.id) ? { id: input.id } : {}),
			courseId: owned.course.id,
			specificDate: input.specificDate,
			startTime: requireTime(input.startTime),
			endTime: requireTime(input.endTime)
		});
		return { schedule };
	},

	async remove(id: string, ctx: WriteContext): Promise<void> {
		const executor = executorFor(ctx);
		const owned = await requireOwnedSchedule(ctx.userId, id, executor);
		if (owned.schedule.scheduleType !== 'AD_HOC') {
			throw invalid('Only AD_HOC compensation slots can be deleted directly here.');
		}
		await ScheduleWrites.softDelete(executor, [owned.schedule.id], {
			userId: ctx.userId,
			ownedCourseIds: new Set([owned.course.id])
		});
	},

	/** Per-domain primitives used by the Activities and Course modules. */
	async insertRepeating(
		executor: Executor,
		courseId: string,
		items: RepeatingInput[]
	): Promise<void> {
		if (items.length === 0) return;
		await executor.insert(classSchedules).values(
			items.map((item) => ({
				...(item.id ? { id: item.id } : {}),
				courseId,
				scheduleType: 'REPEATING' as const,
				day: item.day,
				specificDate: null,
				startTime: item.startTime ?? null,
				endTime: item.endTime ?? null
			}))
		);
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
				.where(and(inArray(classSchedules.id, ids), ne(semesters.userId, userId)))
		)[0];
		if (foreign) throw forbidden(`Cannot write foreign Schedule: ${foreign.id}`);
	}
};
