import { json, error } from '@sveltejs/kit';
import { eq, inArray } from 'drizzle-orm';
import type { RequestHandler } from './$types';
import { clearSessionCookie, evictUserSessionCache } from '$lib/server/auth';
import { getDb } from '$lib/server/db';
import {
	activityLogs,
	attendanceRecords,
	classSchedules,
	courses,
	semesters,
	sessions,
	users
} from '$lib/server/db/schema';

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

		const userSemesters = await tx
			.select({ id: semesters.id })
			.from(semesters)
			.where(eq(semesters.userId, userId));
		const semesterIds = userSemesters.map((s) => s.id);

		if (semesterIds.length > 0) {
			const userCourses = await tx
				.select({ id: courses.id })
				.from(courses)
				.where(inArray(courses.semesterId, semesterIds));
			const courseIds = userCourses.map((c) => c.id);

			if (courseIds.length > 0) {
				await tx.delete(attendanceRecords).where(inArray(attendanceRecords.courseId, courseIds));
				await tx.delete(classSchedules).where(inArray(classSchedules.courseId, courseIds));
				await tx.delete(courses).where(inArray(courses.id, courseIds));
			}

			await tx.delete(semesters).where(inArray(semesters.id, semesterIds));
		}

		await tx.delete(activityLogs).where(eq(activityLogs.userId, userId));
		await tx.delete(sessions).where(eq(sessions.userId, userId));
		await tx.delete(users).where(eq(users.id, userId));
	});

	evictUserSessionCache(userId);
	clearSessionCookie(cookies);
	return json({ ok: true });
};
