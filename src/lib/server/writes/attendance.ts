import { and, eq, inArray } from 'drizzle-orm';
import { attendanceRecords, type ClassScheduleRow } from '$lib/server/db/schema';
import type { AttendanceRecordDTO } from '$lib/types';
import type { AttendanceStatus } from '$lib/utils/calculations';
import { isValidIsoDate } from '$lib/utils/dates';
import { isValidUuid } from '$lib/utils/ids';
import { invalid } from './errors';
import { requireOwnedRecordTargets, requireOwnedSchedule } from './ownership';
import { insertAdHoc } from './schedule';
import { executorFor, transact, type Executor, type WriteContext } from './shared';

const VALID_STATUSES = new Set<AttendanceStatus>(['ATTENDED', 'ABSENT', 'OD', 'CANCELLED']);

export interface AttendanceInput {
	scheduleId?: unknown;
	date?: unknown;
	status?: unknown;
}

export interface RescheduleInput {
	compScheduleId?: unknown;
	scheduleId?: unknown;
	sourceDate?: unknown;
	targetDate?: unknown;
	startTime?: unknown;
	endTime?: unknown;
}

export interface AttendanceScope {
	userId: string;
	ownedCourseIds: ReadonlySet<string>;
}

function requireScheduleId(value: unknown): string {
	if (typeof value !== 'string' || !value) throw invalid('A valid scheduleId is required.');
	return value;
}

function requireDate(value: unknown, label: string): string {
	if (typeof value !== 'string' || !isValidIsoDate(value)) {
		throw invalid(`${label} must be a calendar-valid YYYY-MM-DD date.`);
	}
	return value;
}

function requireTime(value: unknown): string | null {
	return typeof value === 'string' ? value : null;
}

export const AttendanceWrites = {
	async set(
		input: AttendanceInput,
		ctx: WriteContext
	): Promise<{ record: AttendanceRecordDTO }> {
		const executor = executorFor(ctx);
		const scheduleId = requireScheduleId(input.scheduleId);
		const date = requireDate(input.date, 'date');
		if (typeof input.status !== 'string' || !VALID_STATUSES.has(input.status as AttendanceStatus)) {
			throw invalid('A valid attendance status is required.');
		}

		const owned = await requireOwnedSchedule(ctx.userId, scheduleId, executor);
		await AttendanceWrites.upsert(
			executor,
			{
				courseId: owned.course.id,
				scheduleId: owned.schedule.id,
				date,
				status: input.status as AttendanceStatus
			},
			{ userId: ctx.userId, ownedCourseIds: new Set([owned.course.id]) }
		);
		return {
			record: {
				courseId: owned.course.id,
				scheduleId: owned.schedule.id,
				date,
				status: input.status as AttendanceStatus,
				updatedAt: new Date().toISOString()
			}
		};
	},

	async clear(input: AttendanceInput, ctx: WriteContext): Promise<void> {
		const executor = executorFor(ctx);
		const scheduleId = requireScheduleId(input.scheduleId);
		const date = requireDate(input.date, 'date');
		const owned = await requireOwnedSchedule(ctx.userId, scheduleId, executor);
		await AttendanceWrites.softDelete(
			executor,
			[{ scheduleId: owned.schedule.id, date }],
			{ userId: ctx.userId, ownedCourseIds: new Set([owned.course.id]) }
		);
	},

	async reschedule(
		input: RescheduleInput,
		ctx: WriteContext
	): Promise<{ cancelledRecord: AttendanceRecordDTO; compSchedule: ClassScheduleRow }> {
		const executor = executorFor(ctx);
		const scheduleId = requireScheduleId(input.scheduleId);
		const sourceDate = requireDate(input.sourceDate, 'sourceDate');
		const targetDate = requireDate(input.targetDate, 'targetDate');
		if (sourceDate === targetDate) {
			throw invalid('sourceDate and targetDate must differ.');
		}

		const owned = await requireOwnedSchedule(ctx.userId, scheduleId, executor);
		const { startDate, endDate } = owned.semester;
		if (targetDate < startDate || targetDate > endDate) {
			throw invalid('targetDate must be inside its Semester.');
		}

		return transact(executor, async (tx) => {
			await AttendanceWrites.upsert(
				tx,
				{
					courseId: owned.course.id,
					scheduleId: owned.schedule.id,
					date: sourceDate,
					status: 'CANCELLED'
				},
				{ userId: ctx.userId, ownedCourseIds: new Set([owned.course.id]) }
			);
			const cancelledRecord: AttendanceRecordDTO = {
				courseId: owned.course.id,
				scheduleId: owned.schedule.id,
				date: sourceDate,
				status: 'CANCELLED',
				updatedAt: new Date().toISOString()
			};
			const compSchedule = await insertAdHoc(tx, {
				...(isValidUuid(input.compScheduleId) ? { id: input.compScheduleId } : {}),
				courseId: owned.course.id,
				specificDate: targetDate,
				startTime: requireTime(input.startTime) ?? owned.schedule.startTime,
				endTime: requireTime(input.endTime) ?? owned.schedule.endTime
			});
			return { cancelledRecord, compSchedule };
		});
	},

	/** Per-domain primitives used by the Activities module. */
	async upsert(
		executor: Executor,
		target: {
			courseId: string;
			scheduleId: string;
			date: string;
			status: AttendanceStatus;
		},
		scope: AttendanceScope
	): Promise<void> {
		const now = new Date();
		await executor
			.insert(attendanceRecords)
			.values({
				courseId: target.courseId,
				scheduleId: target.scheduleId,
				date: target.date,
				status: target.status,
				deletedAt: null,
				updatedAt: now
			})
			.onConflictDoUpdate({
				target: [attendanceRecords.scheduleId, attendanceRecords.date],
				set: {
					courseId: target.courseId,
					status: target.status,
					deletedAt: null,
					updatedAt: now
				},
				where: inArray(attendanceRecords.courseId, [...scope.ownedCourseIds])
			});
	},

	async softDelete(
		executor: Executor,
		targets: { scheduleId: string; date: string }[],
		scope: AttendanceScope
	): Promise<void> {
		if (targets.length === 0 || scope.ownedCourseIds.size === 0) return;
		const now = new Date();
		for (const target of targets) {
			await executor
				.update(attendanceRecords)
				.set({ deletedAt: now, updatedAt: now })
				.where(
					and(
						inArray(attendanceRecords.courseId, [...scope.ownedCourseIds]),
						eq(attendanceRecords.scheduleId, target.scheduleId),
						eq(attendanceRecords.date, target.date)
					)
				);
		}
	},

	async softDeleteForCourse(executor: Executor, courseId: string): Promise<void> {
		const now = new Date();
		await executor
			.update(attendanceRecords)
			.set({ deletedAt: now, updatedAt: now })
			.where(eq(attendanceRecords.courseId, courseId));
	},

	async rejectForeignIds(
		executor: Executor,
		userId: string,
		targets: { scheduleId: string; date: string }[]
	): Promise<void> {
		await requireOwnedRecordTargets(userId, targets, executor);
	}
};
