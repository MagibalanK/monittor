import { and, eq, inArray, isNotNull, lt } from 'drizzle-orm';
import { getDb } from './db';
import {
	attendanceRecords,
	classNotes,
	classSchedules,
	courses,
	dayNotes,
	semesters,
	sharedCancellations
} from './db/schema';
import { getTodayIso } from '$lib/utils/dates';

/**
 * Purges soft-deleted rows whose deletion timestamp is before the start of the given day (EOD retention).
 */
export async function purgeExpiredSoftDeletes(userId: string, dayStart: Date) {
	const db = getDb();

	const userSemesters = await db
		.select({ id: semesters.id })
		.from(semesters)
		.where(eq(semesters.userId, userId));

	await db
		.delete(attendanceRecords)
		.where(
			and(
				eq(attendanceRecords.userId, userId),
				isNotNull(attendanceRecords.deletedAt),
				lt(attendanceRecords.deletedAt, dayStart)
			)
		);
	await db
		.delete(classNotes)
		.where(
			and(
				eq(classNotes.userId, userId),
				isNotNull(classNotes.deletedAt),
				lt(classNotes.deletedAt, dayStart)
			)
		);
	await db
		.delete(dayNotes)
		.where(
			and(
				eq(dayNotes.userId, userId),
				isNotNull(dayNotes.deletedAt),
				lt(dayNotes.deletedAt, dayStart)
			)
		);

	if (userSemesters.length > 0) {
		const semIds = userSemesters.map((s) => s.id);
		const userCourses = await db
			.select({ id: courses.id })
			.from(courses)
			.where(inArray(courses.semesterId, semIds));

		await db
			.delete(sharedCancellations)
			.where(
				and(
					inArray(sharedCancellations.semesterId, semIds),
					isNotNull(sharedCancellations.deletedAt),
					lt(sharedCancellations.deletedAt, dayStart)
				)
			);

		if (userCourses.length > 0) {
			const courseIds = userCourses.map((c) => c.id);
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

/** Last app-local day (YYYY-MM-DD in Asia/Kolkata) cleanup ran for each user. */
const MAX_TRACKED_PURGE_USERS = 2000;
const lastPurgeDayByUser = new Map<string, string>();

/**
 * Page-load maintenance entry point: at most one cleanup run per user per local day.
 * Uses the same Asia/Kolkata "today" as the loaders so rows still inside the user's
 * current day are never purged. The claim is made before the awaits so overlapping
 * page loads cannot both purge.
 */
export async function maybePurgeExpiredSoftDeletes(userId: string): Promise<void> {
	const localDay = getTodayIso();
	if (lastPurgeDayByUser.get(userId) === localDay) return;
	if (lastPurgeDayByUser.size >= MAX_TRACKED_PURGE_USERS && !lastPurgeDayByUser.has(userId)) {
		lastPurgeDayByUser.clear();
	}
	lastPurgeDayByUser.set(userId, localDay);
	await purgeExpiredSoftDeletes(userId, new Date(`${localDay}T00:00:00+05:30`));
}
