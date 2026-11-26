import { and, eq, inArray, isNull, ne } from 'drizzle-orm';
import {
	attendanceRecords,
	classSchedules,
	courses,
	semesters
} from '$lib/server/db/schema';
import { forbidden, notFound } from './errors';
import type { Executor } from './shared';

/** Ownership is derived through the parent chain, never from a caller-supplied flag. */
export async function requireOwnedSemester(userId: string, id: string, executor: Executor) {
	const rows = await executor
		.select()
		.from(semesters)
		.where(and(eq(semesters.id, id), isNull(semesters.deletedAt)));
	const row = rows[0];
	if (!row) throw notFound('Semester not found');
	if (row.userId !== userId) throw forbidden('Semester not found');
	return row;
}

export async function requireOwnedCourse(userId: string, id: string, executor: Executor) {
	const rows = await executor
		.select({ course: courses, semester: semesters })
		.from(courses)
		.innerJoin(semesters, eq(courses.semesterId, semesters.id))
		.where(
			and(eq(courses.id, id), isNull(courses.deletedAt), isNull(semesters.deletedAt))
		);
	const row = rows[0];
	if (!row) throw notFound('Course not found');
	if (row.semester.userId !== userId) throw forbidden('Course not found');
	return row;
}

export async function requireOwnedSchedule(userId: string, id: string, executor: Executor) {
	const rows = await executor
		.select({ schedule: classSchedules, course: courses, semester: semesters })
		.from(classSchedules)
		.innerJoin(courses, eq(classSchedules.courseId, courses.id))
		.innerJoin(semesters, eq(courses.semesterId, semesters.id))
		.where(
			and(
				eq(classSchedules.id, id),
				isNull(classSchedules.deletedAt),
				isNull(courses.deletedAt),
				isNull(semesters.deletedAt)
			)
		);
	const row = rows[0];
	if (!row) throw notFound('Schedule slot not found');
	if (row.semester.userId !== userId) throw forbidden('Schedule slot not found');
	return row;
}

/** The record ownership pre-check keyed by (schedule, date), not by a caller id. */
export async function requireOwnedRecordTargets(
	userId: string,
	targets: { scheduleId: string; date: string }[],
	executor: Executor
) {
	if (targets.length === 0) return;
	const keys = new Set(targets.map((target) => `${target.scheduleId}|${target.date}`));
	const rows = await executor
		.select({ scheduleId: attendanceRecords.scheduleId, date: attendanceRecords.date })
		.from(attendanceRecords)
		.innerJoin(courses, eq(attendanceRecords.courseId, courses.id))
		.innerJoin(semesters, eq(courses.semesterId, semesters.id))
		.where(
			and(
				ne(semesters.userId, userId),
				inArray(
					attendanceRecords.scheduleId,
					[...new Set(targets.map((target) => target.scheduleId))]
				)
			)
		);
	const foreign = rows.find((row) => keys.has(`${row.scheduleId}|${row.date}`));
	if (foreign) {
		throw forbidden(`Cannot write foreign Attendance: ${foreign.scheduleId}|${foreign.date}`);
	}
}
