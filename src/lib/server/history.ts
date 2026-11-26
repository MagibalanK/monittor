import { and, desc, eq, gte, inArray, isNotNull, isNull, lt } from 'drizzle-orm';
import { createServerActivitiesAdapter } from '$lib/activities/server';
import { Activities } from '$lib/activities';
import type { ActivityDirection, UndoableActivity } from '$lib/types/history';
import { isValidUuid } from './attendance';
import { getDb } from './db';
import {
	activityLogs,
	attendanceRecords,
	classSchedules,
	courses,
	semesters
} from './db/schema';
import { SemesterWrites } from './writes/semester';

/**
 * Purges soft-deleted rows whose deletion timestamp is before the start of today (EOD retention).
 */
export async function purgeExpiredSoftDeletes(userId: string, dayStart: Date) {
	const db = getDb();

	const userSemesters = await db
		.select({ id: semesters.id })
		.from(semesters)
		.where(eq(semesters.userId, userId));

	if (userSemesters.length > 0) {
		const semIds = userSemesters.map((s) => s.id);
		const userCourses = await db
			.select({ id: courses.id })
			.from(courses)
			.where(inArray(courses.semesterId, semIds));

		if (userCourses.length > 0) {
			const courseIds = userCourses.map((c) => c.id);
			await db
				.delete(attendanceRecords)
				.where(
					and(
						inArray(attendanceRecords.courseId, courseIds),
						isNotNull(attendanceRecords.deletedAt),
						lt(attendanceRecords.deletedAt, dayStart)
					)
				);
			await db
				.delete(classSchedules)
				.where(
					and(
						inArray(classSchedules.courseId, courseIds),
						isNotNull(classSchedules.deletedAt),
						lt(classSchedules.deletedAt, dayStart)
					)
				);
			await db
				.delete(courses)
				.where(
					and(
						inArray(courses.semesterId, semIds),
						isNotNull(courses.deletedAt),
						lt(courses.deletedAt, dayStart)
					)
				);
		}

		await db
			.delete(semesters)
			.where(
				and(
					eq(semesters.userId, userId),
					isNotNull(semesters.deletedAt),
					lt(semesters.deletedAt, dayStart)
				)
			);
	}
}

export async function recordActivityLog(userId: string, activity: UndoableActivity, dayStart?: Date) {
	const db = getDb();
	if (dayStart) {
		await purgeExpiredSoftDeletes(userId, dayStart);
	}

	const semesterId =
		'semesterId' in activity && isValidUuid(activity.semesterId) ? activity.semesterId : null;

	await db
		.insert(activityLogs)
		.values({
			id: isValidUuid(activity.id) ? activity.id : undefined,
			userId,
			actionType: activity.type,
			semesterId,
			payload: activity as unknown as Record<string, unknown>,
			undone: false
		})
		.onConflictDoUpdate({
			target: activityLogs.id,
			set: {
				payload: activity as unknown as Record<string, unknown>,
				undone: false
			}
		});
}

export async function applyHistoryStep(
	userId: string,
	activity: UndoableActivity,
	direction: ActivityDirection
) {
	const db = getDb();
	await db.transaction(async (tx) => {
		const adapter = createServerActivitiesAdapter({ userId, executor: tx });
		const state = await adapter.load();
		await adapter.commit(Activities.apply(state, activity, direction, userId));

		if (isValidUuid(activity.id)) {
			await tx
				.update(activityLogs)
				.set({ undone: direction === 'undo' })
				.where(and(eq(activityLogs.id, activity.id), eq(activityLogs.userId, userId)));
		}
	});
}

export async function undoAllTodayChanges(userId: string, dayStart: Date) {
	const db = getDb();
	let activities: UndoableActivity[] = [];

	await db.transaction(async (tx) => {
		const logs = await tx
			.select()
			.from(activityLogs)
			.where(
				and(
					eq(activityLogs.userId, userId),
					eq(activityLogs.undone, false),
					gte(activityLogs.createdAt, dayStart)
				)
			)
			.orderBy(desc(activityLogs.createdAt));

		const adapter = createServerActivitiesAdapter({ userId, executor: tx });
		let state = await adapter.load();
		for (const row of logs) {
			state = Activities.apply(state, row.payload as unknown as UndoableActivity, 'undo', userId);
		}
		await adapter.commit(state);

		for (const row of logs) {
			await tx
				.update(activityLogs)
				.set({ undone: true })
				.where(eq(activityLogs.id, row.id));
		}
		activities = logs.map((row) => row.payload as unknown as UndoableActivity);
	});

	await purgeExpiredSoftDeletes(userId, dayStart);

	const { activeSemesterId } = await SemesterWrites.ensureActive(userId, db);
	return { activities, activeSemesterId };
}
