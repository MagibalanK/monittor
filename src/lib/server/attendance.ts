import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import type {
	AttendanceRecordDTO,
	DashboardPayload,
	RawCourseDTO
} from '$lib/types';
import type { AttendanceStatus } from '$lib/utils/calculations';
import { getTodayIso, getWeekStartMonday, isValidIsoDate } from '$lib/utils/dates';
import { SemesterWrites } from './writes/semester';
import { getDb } from './db';
import { attendanceRecords, classSchedules, courses, semesters } from './db/schema';

export { isValidUuid } from '$lib/utils/ids';

export async function getOwnedSemester(userId: string, semesterId: string) {
	const db = getDb();
	const rows = await db
		.select()
		.from(semesters)
		.where(and(eq(semesters.id, semesterId), eq(semesters.userId, userId), isNull(semesters.deletedAt)))
		.limit(1);
	return rows[0] ?? null;
}

export async function getOwnedCourse(userId: string, courseId: string) {
	const db = getDb();
	const rows = await db
		.select({
			course: courses,
			semester: semesters
		})
		.from(courses)
		.innerJoin(semesters, eq(courses.semesterId, semesters.id))
		.where(
			and(
				eq(courses.id, courseId),
				eq(semesters.userId, userId),
				isNull(courses.deletedAt),
				isNull(semesters.deletedAt)
			)
		)
		.limit(1);
	return rows[0] ?? null;
}

export async function getOwnedSchedule(userId: string, scheduleId: string) {
	const db = getDb();
	const rows = await db
		.select({
			schedule: classSchedules,
			course: courses,
			semester: semesters
		})
		.from(classSchedules)
		.innerJoin(courses, eq(classSchedules.courseId, courses.id))
		.innerJoin(semesters, eq(courses.semesterId, semesters.id))
		.where(
			and(
				eq(classSchedules.id, scheduleId),
				eq(semesters.userId, userId),
				isNull(classSchedules.deletedAt),
				isNull(courses.deletedAt),
				isNull(semesters.deletedAt)
			)
		)
		.limit(1);
	return rows[0] ?? null;
}

export async function getSemesterRawState(
	semesterId: string
): Promise<{ rawCourses: RawCourseDTO[]; records: AttendanceRecordDTO[] }> {
	const db = getDb();

	const courseRows = await db
		.select()
		.from(courses)
		.where(and(eq(courses.semesterId, semesterId), isNull(courses.deletedAt)))
		.orderBy(asc(courses.createdAt), asc(courses.name));

	if (courseRows.length === 0) {
		return { rawCourses: [], records: [] };
	}

	const courseIds = courseRows.map((c) => c.id);

	const [scheduleRows, recordRows] = await Promise.all([
		db
			.select()
			.from(classSchedules)
			.where(and(inArray(classSchedules.courseId, courseIds), isNull(classSchedules.deletedAt)))
			.orderBy(asc(classSchedules.startTime), asc(classSchedules.id)),
		db
			.select()
			.from(attendanceRecords)
			.where(and(inArray(attendanceRecords.courseId, courseIds), isNull(attendanceRecords.deletedAt)))
			.orderBy(asc(attendanceRecords.date), asc(attendanceRecords.createdAt))
	]);

	const schedulesByCourse = new Map<string, typeof scheduleRows>();
	for (const s of scheduleRows) {
		const list = schedulesByCourse.get(s.courseId) ?? [];
		list.push(s);
		schedulesByCourse.set(s.courseId, list);
	}

	const rawCourses: RawCourseDTO[] = courseRows.map((c) => ({
		id: c.id,
		semesterId: c.semesterId,
		name: c.name,
		color: c.color,
		iconSvg: c.iconSvg ?? 'book-open',
		threshold: Number(c.threshold ?? 75),
		odIsPresent: c.odIsPresent,
		schedules: (schedulesByCourse.get(c.id) ?? []).map((s) => ({
			id: s.id,
			courseId: s.courseId,
			scheduleType: s.scheduleType,
			day: s.day,
			specificDate: s.specificDate,
			startTime: s.startTime,
			endTime: s.endTime
		}))
	}));

	const records: AttendanceRecordDTO[] = recordRows.map((r) => ({
		courseId: r.courseId,
		scheduleId: r.scheduleId,
		date: r.date,
		status: r.status as AttendanceStatus,
		updatedAt: r.updatedAt.toISOString()
	}));

	return { rawCourses, records };
}

export async function getDashboardData(
	user: NonNullable<App.Locals['user']>,
	requestedWeekIso?: string | null,
	requestedTodayIso?: string | null
): Promise<DashboardPayload> {
	const db = getDb();
	const todayIso =
		requestedTodayIso && isValidIsoDate(requestedTodayIso) ? requestedTodayIso : getTodayIso();
	const weekAnchorIso =
		requestedWeekIso && isValidIsoDate(requestedWeekIso) ? requestedWeekIso : todayIso;

	const { activeSemesterId, semesters: semesterDTOs } = await SemesterWrites.ensureActive(
		user.id,
		db
	);
	const activeRow = semesterDTOs.find((s) => s.id === activeSemesterId) ?? null;

	const { rawCourses, records } = activeRow
		? await getSemesterRawState(activeRow.id)
		: { rawCourses: [], records: [] };

	return {
		todayIso,
		weekMondayIso: getWeekStartMonday(weekAnchorIso),
		semesters: semesterDTOs,
		activeSemesterId: activeRow?.id ?? null,
		rawCourses,
		records
	};
}
