import { and, eq, inArray, isNull, ne } from 'drizzle-orm';
import { clampThreshold, DEFAULT_PREFERENCES } from '$lib/preferences';
import { classSchedules, courses, semesters, type CourseRow } from '$lib/server/db/schema';
import type { RawCourseDTO } from '$lib/types';
import type { DayOfWeek } from '$lib/utils/calculations';
import { isValidUuid } from '$lib/utils/ids';
import { AttendanceWrites } from './attendance';
import { forbidden, invalid } from './errors';
import { requireOwnedCourse, requireOwnedSemester } from './ownership';
import {
	ScheduleWrites,
	type RepeatingInput
} from './schedule';
import { SemesterWrites } from './semester';
import { executorFor, transact, type Executor, type WriteContext } from './shared';

const VALID_DAYS = new Set<DayOfWeek>(['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN']);

export interface CourseInput {
	id?: unknown;
	semesterId?: unknown;
	name?: unknown;
	color?: unknown;
	iconSvg?: unknown;
	threshold?: unknown;
	odIsPresent?: unknown;
	schedules?: unknown;
}

export interface CourseScope {
	userId: string;
	ownedSemesterIds: ReadonlySet<string>;
}

function trimmed(value: unknown, fallback: string): string {
	return typeof value === 'string' && value.trim() ? value.trim() : fallback;
}

function requireName(value: unknown): string {
	if (typeof value !== 'string' || !value.trim()) throw invalid('Course name is required.');
	return value.trim();
}

function threshold(value: unknown, fallback: number): string {
	return (
		typeof value === 'number' && Number.isFinite(value) ? clampThreshold(value) : fallback
	).toFixed(2);
}

function time(value: unknown): string | null {
	return typeof value === 'string' ? value : null;
}

/** Unknown weekdays are silently filtered; invalid row shapes are ignored. */
function repeatingSchedules(value: unknown): RepeatingInput[] {
	if (!Array.isArray(value)) return [];
	const result: RepeatingInput[] = [];
	for (const raw of value) {
		if (!raw || typeof raw !== 'object') continue;
		const item = raw as Record<string, unknown>;
		if (typeof item.day !== 'string' || !VALID_DAYS.has(item.day as DayOfWeek)) continue;
		result.push({
			...(isValidUuid(item.id) ? { id: item.id } : {}),
			day: item.day as DayOfWeek,
			startTime: time(item.startTime),
			endTime: time(item.endTime)
		});
	}
	return result;
}

export const CourseWrites = {
	async create(input: CourseInput, ctx: WriteContext): Promise<{ course: CourseRow }> {
		const executor = executorFor(ctx);
		let semesterId: string | undefined =
			typeof input.semesterId === 'string' && input.semesterId ? input.semesterId : undefined;
		if (!semesterId) {
			const { activeSemesterId } = await SemesterWrites.ensureActive(ctx.userId, executor);
			if (!activeSemesterId) throw invalid('No active semester found.');
			semesterId = activeSemesterId;
		}
		const semester = await requireOwnedSemester(ctx.userId, semesterId, executor);
		const name = requireName(input.name);
		const defaultThreshold = ctx.defaults?.defaultThreshold ?? DEFAULT_PREFERENCES.defaultThreshold;
		const defaultOdIsPresent =
			ctx.defaults?.defaultOdIsPresent ?? DEFAULT_PREFERENCES.defaultOdIsPresent;
		const schedules = repeatingSchedules(input.schedules);

		return transact(executor, async (tx) => {
			const [course] = await tx
				.insert(courses)
				.values({
					...(isValidUuid(input.id) ? { id: input.id } : {}),
					semesterId: semester.id,
					name,
					color: trimmed(input.color, '#86EFAC'),
					iconSvg: trimmed(input.iconSvg, 'book-open'),
					threshold: threshold(input.threshold, defaultThreshold),
					odIsPresent:
						typeof input.odIsPresent === 'boolean' ? input.odIsPresent : defaultOdIsPresent
				})
				.returning();
			await ScheduleWrites.insertRepeating(tx, course.id, schedules);
			return { course };
		});
	},

	async update(id: string, input: CourseInput, ctx: WriteContext): Promise<void> {
		const executor = executorFor(ctx);
		const owned = await requireOwnedCourse(ctx.userId, id, executor);
		const schedules = repeatingSchedules(input.schedules);

		// Pre-check every provided id before any write: an existing id owned by
		// another user must never become an upsert target.
		await ScheduleWrites.rejectForeignIds(
			executor,
			ctx.userId,
			schedules.flatMap((item) => (item.id ? [item.id] : []))
		);

		await transact(executor, async (tx) => {
			await tx
				.update(courses)
				.set({
					name: trimmed(input.name, owned.course.name),
					color: trimmed(input.color, owned.course.color),
					iconSvg: trimmed(input.iconSvg, owned.course.iconSvg ?? 'book-open'),
					threshold: threshold(input.threshold, Number(owned.course.threshold ?? 75)),
					odIsPresent:
						typeof input.odIsPresent === 'boolean'
							? input.odIsPresent
							: owned.course.odIsPresent
				})
				.where(and(eq(courses.id, owned.course.id), eq(courses.semesterId, owned.semester.id)));

			if (!Array.isArray(input.schedules)) return;
			const existing = await tx
				.select()
				.from(classSchedules)
				.where(
					and(
						eq(classSchedules.courseId, owned.course.id),
						eq(classSchedules.scheduleType, 'REPEATING'),
						isNull(classSchedules.deletedAt)
					)
				);
			const existingIds = new Set(existing.map((row) => row.id));
			const keptIds = new Set<string>();

			for (const item of schedules) {
				if (item.id && existingIds.has(item.id)) {
					keptIds.add(item.id);
					await ScheduleWrites.updateRepeating(tx, item.id, owned.course.id, item);
				} else if (item.id) {
					keptIds.add(item.id);
					await ScheduleWrites.upsertRepeating(tx, item.id, owned.course.id, item);
				} else {
					await ScheduleWrites.insertRepeating(tx, owned.course.id, [item]);
				}
			}

			await ScheduleWrites.softDelete(
				tx,
				existing.map((row) => row.id).filter((rowId) => !keptIds.has(rowId)),
				{ userId: ctx.userId, ownedCourseIds: new Set([owned.course.id]) }
			);
		});
	},

	async remove(id: string, ctx: WriteContext): Promise<void> {
		const executor = executorFor(ctx);
		const owned = await requireOwnedCourse(ctx.userId, id, executor);
		await transact(executor, async (tx) => {
			await tx
				.update(courses)
				.set({ deletedAt: new Date() })
				.where(and(eq(courses.id, owned.course.id), eq(courses.semesterId, owned.semester.id)));
			await ScheduleWrites.softDeleteForCourse(tx, owned.course.id);
			await AttendanceWrites.softDeleteForCourse(tx, owned.course.id);
		});
	},

	/** Per-domain primitives used by the Activities module. */
	async upsert(
		executor: Executor,
		target: RawCourseDTO,
		scope: CourseScope
	): Promise<void> {
		const values = {
			name: target.name,
			color: target.color,
			iconSvg: target.iconSvg ?? 'book-open',
			threshold: Number(target.threshold ?? 75).toFixed(2),
			odIsPresent: target.odIsPresent,
			deletedAt: null
		};
		await executor
			.insert(courses)
			.values({
				id: target.id,
				semesterId: target.semesterId,
				...values
			})
			.onConflictDoUpdate({
				target: courses.id,
				set: values,
				where: inArray(courses.semesterId, [...scope.ownedSemesterIds])
			});
	},

	async softDelete(
		executor: Executor,
		ids: string[],
		scope: CourseScope
	): Promise<void> {
		if (ids.length === 0 || scope.ownedSemesterIds.size === 0) return;
		await executor
			.update(courses)
			.set({ deletedAt: new Date() })
			.where(
				and(
					inArray(courses.id, ids),
					inArray(courses.semesterId, [...scope.ownedSemesterIds])
				)
			);
	},

	async rejectForeignIds(executor: Executor, userId: string, ids: string[]): Promise<void> {
		if (ids.length === 0) return;
		const foreign = (
			await executor
				.select({ id: courses.id })
				.from(courses)
				.innerJoin(semesters, eq(courses.semesterId, semesters.id))
				.where(and(inArray(courses.id, ids), ne(semesters.userId, userId)))
		)[0];
		if (foreign) throw forbidden(`Cannot write foreign Course: ${foreign.id}`);
	}
};
