import { and, eq, inArray, isNotNull, lt } from 'drizzle-orm';
import { getDb } from './db';
import { attendanceRecords, classNotes, classSchedules, courses, dayNotes, semesters } from './db/schema';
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
				.delete(classNotes)
				.where(
					and(
						inArray(classNotes.courseId, courseIds),
						isNotNull(classNotes.deletedAt),
						lt(classNotes.deletedAt, dayStart)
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
			.delete(dayNotes)
			.where(
				and(
					inArray(dayNotes.semesterId, semIds),
					isNotNull(dayNotes.deletedAt),
					lt(dayNotes.deletedAt, dayStart)
				)
			);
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
