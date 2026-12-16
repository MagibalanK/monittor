import { json, error } from '@sveltejs/kit';
import { eq, inArray } from 'drizzle-orm';
import type { RequestHandler } from './$types';
import { clearSessionCookie, evictUserSessionCache } from '$lib/server/auth';
import { getDb } from '$lib/server/db';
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
	sessions,
	userCoursePreferences,
	userLocationZones,
	users
} from '$lib/server/db/schema';
import { transferSemesterOwnership } from '$lib/server/semesters/sharing';

const REQUIRED_CONFIRMATION = 'Confirm delete account';

export const DELETE: RequestHandler = async ({ locals, request, cookies }) => {
	if (!locals.user) throw error(401, 'Unauthorized');

	const body = (await request.json().catch(() => ({}))) as { confirmation?: string };
	if (body.confirmation?.trim() !== REQUIRED_CONFIRMATION) {
		throw error(400, `Please type "${REQUIRED_CONFIRMATION}" to confirm account deletion.`);
	}

	const db = getDb();
	const userId = locals.user.id;

	await db.transaction(async (tx) => {
		await tx.update(users).set({ activeSemesterId: null }).where(eq(users.id, userId));

		await tx.delete(attendanceRecords).where(eq(attendanceRecords.userId, userId));
		await tx.delete(classNotes).where(eq(classNotes.userId, userId));
		await tx.delete(dayNotes).where(eq(dayNotes.userId, userId));
		await tx.delete(courseLocationZones).where(eq(courseLocationZones.userId, userId));
		await tx.delete(userLocationZones).where(eq(userLocationZones.userId, userId));
		await tx.delete(userCoursePreferences).where(eq(userCoursePreferences.userId, userId));
		await tx.delete(semesterAdminCourses).where(eq(semesterAdminCourses.userId, userId));
		await tx.delete(semesterMembers).where(eq(semesterMembers.userId, userId));

		const userSemesters = await tx
			.select({ id: semesters.id, isShared: semesters.isShared })
			.from(semesters)
			.where(eq(semesters.userId, userId));

		const deletableSemesterIds: string[] = [];

		for (const sem of userSemesters) {
			if (!sem.isShared) {
				deletableSemesterIds.push(sem.id);
				continue;
			}
			const successorId = await transferSemesterOwnership(tx, sem.id, userId, {
				mode: 'admin-then-member'
			});
			if (!successorId) {
				deletableSemesterIds.push(sem.id);
			}
		}

		if (deletableSemesterIds.length > 0) {
			const userCourses = await tx
				.select({ id: courses.id })
				.from(courses)
				.where(inArray(courses.semesterId, deletableSemesterIds));
			const courseIds = userCourses.map((c) => c.id);

			if (courseIds.length > 0) {
				await tx.delete(attendanceRecords).where(inArray(attendanceRecords.courseId, courseIds));
				await tx.delete(classNotes).where(inArray(classNotes.courseId, courseIds));
				await tx.delete(classSchedules).where(inArray(classSchedules.courseId, courseIds));
				await tx.delete(courses).where(inArray(courses.id, courseIds));
			}

			await tx.delete(dayNotes).where(inArray(dayNotes.semesterId, deletableSemesterIds));
			await tx.delete(semesters).where(inArray(semesters.id, deletableSemesterIds));
		}

		await tx.delete(activityLogs).where(eq(activityLogs.userId, userId));
		await tx.delete(sessions).where(eq(sessions.userId, userId));
		await tx.delete(users).where(eq(users.id, userId));
	});

	evictUserSessionCache(userId);
	clearSessionCookie(cookies);
	return json({ ok: true });
};
