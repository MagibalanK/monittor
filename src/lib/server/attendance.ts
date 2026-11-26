import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type {
	AttendanceRecordDTO,
	DashboardPayload,
	RawCourseDTO,
	ScheduleSlotDTO
} from '$lib/types';
import type { AttendanceStatus } from '$lib/utils/calculations';
import { getTodayIso, getWeekStartMonday, isValidIsoDate } from '$lib/utils/dates';
import { isValidUuid } from '$lib/utils/ids';
import { SemesterWrites } from './writes/semester';
import { executeCte } from './writes/shared';
import { getDb } from './db';
import { attendanceRecords, classSchedules, courses, semesters } from './db/schema';
import { maybePurgeExpiredSoftDeletes } from './maintenance';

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

/**
 * Fetches an owned Semester's Courses, Schedules, and Attendance in one DB
 * round trip for fast Semester switching via `/api/dashboard`.
 */
export async function getOwnedSemesterRawState(
	userId: string,
	semesterId: string
): Promise<{ rawCourses: RawCourseDTO[]; records: AttendanceRecordDTO[] } | null> {
	if (!isValidUuid(semesterId)) return null;
	const db = getDb();
	const [row] = await executeCte<{
		found: boolean;
		courses: {
			id: string;
			semester_id: string;
			name: string;
			color: string;
			icon_svg: string | null;
			threshold: string | number | null;
			od_is_present: boolean;
		}[];
		schedules: {
			id: string;
			course_id: string;
			schedule_type: ScheduleSlotDTO['scheduleType'];
			day: ScheduleSlotDTO['day'];
			specific_date: string | null;
			start_time: string | null;
			end_time: string | null;
		}[];
		records: {
			course_id: string;
			schedule_id: string;
			date: string;
			status: AttendanceStatus;
			updated_at: string;
		}[];
	}>(
		db,
		sql`
			WITH sem AS (
				SELECT id
				FROM semesters
				WHERE id = ${semesterId}::uuid
					AND user_id = ${userId}::uuid
					AND deleted_at IS NULL
				LIMIT 1
			),
			c AS (
				SELECT id, semester_id, name, color, icon_svg, threshold, od_is_present, created_at
				FROM courses
				WHERE semester_id IN (SELECT id FROM sem) AND deleted_at IS NULL
				ORDER BY created_at ASC, name ASC
			),
			s AS (
				SELECT id, course_id, schedule_type, day, specific_date, start_time, end_time
				FROM class_schedules
				WHERE course_id IN (SELECT id FROM c) AND deleted_at IS NULL
				ORDER BY start_time ASC, id ASC
			),
			r AS (
				SELECT course_id, schedule_id, date, status, updated_at, created_at
				FROM attendance_records
				WHERE course_id IN (SELECT id FROM c) AND deleted_at IS NULL
				ORDER BY date ASC, created_at ASC
			)
			SELECT
				EXISTS(SELECT 1 FROM sem) AS found,
				COALESCE((SELECT json_agg(row_to_json(c) ORDER BY c.created_at ASC, c.name ASC) FROM c), '[]'::json) AS courses,
				COALESCE((SELECT json_agg(row_to_json(s) ORDER BY s.start_time ASC, s.id ASC) FROM s), '[]'::json) AS schedules,
				COALESCE((SELECT json_agg(row_to_json(r) ORDER BY r.date ASC, r.created_at ASC) FROM r), '[]'::json) AS records
		`
	);

	if (!row?.found) return null;

	const schedulesByCourse = new Map<string, ScheduleSlotDTO[]>();
	for (const s of row.schedules ?? []) {
		const list = schedulesByCourse.get(s.course_id) ?? [];
		list.push({
			id: s.id,
			courseId: s.course_id,
			scheduleType: s.schedule_type,
			day: s.day,
			specificDate: s.specific_date,
			startTime: s.start_time,
			endTime: s.end_time
		});
		schedulesByCourse.set(s.course_id, list);
	}

	const rawCourses: RawCourseDTO[] = (row.courses ?? []).map((c) => ({
		id: c.id,
		semesterId: c.semester_id,
		name: c.name,
		color: c.color,
		iconSvg: c.icon_svg ?? 'book-open',
		threshold: Number(c.threshold ?? 75),
		odIsPresent: c.od_is_present,
		schedules: schedulesByCourse.get(c.id) ?? []
	}));

	const records: AttendanceRecordDTO[] = (row.records ?? []).map((r) => ({
		courseId: r.course_id,
		scheduleId: r.schedule_id,
		date: r.date,
		status: r.status,
		updatedAt: new Date(r.updated_at).toISOString()
	}));

	return { rawCourses, records };
}

export async function getDashboardData(
	user: NonNullable<App.Locals['user']>,
	requestedWeekIso?: string | null,
	requestedTodayIso?: string | null
): Promise<DashboardPayload> {
	void maybePurgeExpiredSoftDeletes(user.id).catch(() => {});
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
