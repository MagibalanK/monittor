import { sql } from 'drizzle-orm';
import type {
	AttendanceRecordDTO,
	ClassNoteDTO,
	DashboardPayload,
	DayNoteDTO,
	RawCourseDTO,
	ScheduleSlotDTO,
	SemesterDTO,
	SharedCancellationDTO
} from '$lib/types';
import type { AttendanceStatus } from '$lib/utils/calculations';
import { resolveDefaultWeekAnchorIso } from '$lib/utils/dashboardEngine';
import { getTodayIso, getWeekStartMonday, isValidIsoDate } from '$lib/utils/dates';
import { isValidUuid } from '$lib/utils/ids';
import { projectCourseOverrides } from '$lib/utils/sharedSemester';
import { hasSemesterAccessSql } from './writes/ownership';
import { SemesterWrites } from './writes/semester';
import { executeCte } from './writes/shared';
import { getDb } from './db';
import { maybePurgeExpiredSoftDeletes } from './maintenance';

export { isValidUuid } from '$lib/utils/ids';

/**
 * Fetches an accessible Semester's Courses, Schedules, Attendance, Shared Cancellations,
 * and Class/Day Notes in one DB round trip for both SSR load and `/api/dashboard` switching.
 */
export async function getOwnedSemesterRawState(
	userId: string,
	semesterId: string
): Promise<{
	rawCourses: RawCourseDTO[];
	records: AttendanceRecordDTO[];
	sharedCancellations: SharedCancellationDTO[];
	notes: ClassNoteDTO[];
	dayNotes: DayNoteDTO[];
	syncVersion?: number;
	semester?: Partial<SemesterDTO>;
} | null> {
	if (!isValidUuid(semesterId)) return null;
	const db = getDb();
	const [row] = await executeCte<{
		found: boolean;
		name?: string;
		start_date?: string;
		end_date?: string;
		share_code?: string | null;
		share_code_locked?: boolean;
		sync_version?: number;
		timetable_image_version?: string | null;
		member_count?: number;
		is_shared: boolean;
		is_owner: boolean;
		is_admin: boolean;
		allowed_course_ids: string[];
		courses: {
			id: string;
			semester_id: string;
			name: string;
			description?: string | null;
			color: string;
			icon_svg: string | null;
			threshold: string | number | null;
			od_is_present: boolean;
			hidden: boolean | null;
			custom_name: string | null;
			custom_color: string | null;
			custom_icon_svg: string | null;
			custom_threshold: string | number | null;
			custom_od_is_present: boolean | null;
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
			cleared_override: boolean;
			updated_at: string;
		}[];
		shared_cancellations: {
			course_id: string;
			schedule_id: string;
			date: string;
			updated_at: string;
		}[];
		notes: {
			course_id: string;
			schedule_id: string;
			date: string;
			note: string;
			updated_at: string;
		}[];
		day_notes: {
			semester_id: string;
			date: string;
			note: string;
			updated_at: string;
		}[];
	}>(
		db,
		sql`
			WITH sem AS (
				SELECT id, user_id, name, start_date, end_date, is_shared, share_code, share_code_locked, sync_version
				FROM semesters
				WHERE id = ${semesterId}::uuid
					AND ${hasSemesterAccessSql(sql`semesters.user_id`, sql`semesters.id`, userId)}
					AND deleted_at IS NULL
				LIMIT 1
			),
			mem AS (
				SELECT role
				FROM semester_members
				WHERE semester_id = ${semesterId}::uuid
					AND user_id = ${userId}::uuid
				LIMIT 1
			),
			admin_courses AS (
				SELECT course_id
				FROM semester_admin_courses
				WHERE semester_id = ${semesterId}::uuid
					AND user_id = ${userId}::uuid
			),
			c AS (
				SELECT
					courses.id,
					courses.semester_id,
					courses.name,
					courses.description,
					courses.color,
					courses.icon_svg,
					courses.threshold,
					courses.od_is_present,
					courses.created_at,
					ucp.hidden,
					ucp.custom_name,
					ucp.custom_color,
					ucp.custom_icon_svg,
					ucp.custom_threshold,
					ucp.custom_od_is_present
				FROM courses
				LEFT JOIN user_course_preferences ucp
					ON ucp.course_id = courses.id
					AND ucp.user_id = ${userId}::uuid
				WHERE courses.semester_id IN (SELECT id FROM sem) AND courses.deleted_at IS NULL
				ORDER BY courses.created_at ASC, courses.name ASC
			),
			s AS (
				SELECT id, course_id, schedule_type, day, specific_date, start_time, end_time
				FROM class_schedules
				WHERE course_id IN (SELECT id FROM c) AND deleted_at IS NULL
				ORDER BY start_time ASC, id ASC
			),
			r AS (
				SELECT course_id, schedule_id, date, status, cleared_override, updated_at, created_at
				FROM attendance_records
				WHERE user_id = ${userId}::uuid
					AND course_id IN (SELECT id FROM c)
					AND deleted_at IS NULL
				ORDER BY date ASC, created_at ASC
			),
			sc AS (
				SELECT course_id, schedule_id, date, updated_at, created_at
				FROM shared_cancellations
				WHERE semester_id IN (SELECT id FROM sem WHERE is_shared = true)
					AND course_id IN (SELECT id FROM c)
					AND deleted_at IS NULL
				ORDER BY date ASC, created_at ASC
			),
			n AS (
				SELECT course_id, schedule_id, date, note, updated_at, created_at
				FROM class_notes
				WHERE user_id = ${userId}::uuid
					AND course_id IN (SELECT id FROM c)
					AND deleted_at IS NULL
				ORDER BY date ASC, created_at ASC
			),
			dn AS (
				SELECT semester_id, date, note, updated_at, created_at
				FROM day_notes
				WHERE user_id = ${userId}::uuid
					AND semester_id IN (SELECT id FROM sem)
					AND deleted_at IS NULL
				ORDER BY date ASC, created_at ASC
			)
			SELECT
				EXISTS(SELECT 1 FROM sem) AS found,
				(SELECT name FROM sem) AS name,
				(SELECT start_date FROM sem) AS start_date,
				(SELECT end_date FROM sem) AS end_date,
				(SELECT share_code FROM sem) AS share_code,
				COALESCE((SELECT share_code_locked FROM sem), false) AS share_code_locked,
				(SELECT sync_version FROM sem) AS sync_version,
				(SELECT version FROM semester_timetable_images WHERE semester_id IN (SELECT id FROM sem) LIMIT 1) AS timetable_image_version,
				COALESCE((SELECT 1 + count(*)::int FROM semester_members WHERE semester_id IN (SELECT id FROM sem)), 1) AS member_count,
				COALESCE((SELECT is_shared FROM sem), false) AS is_shared,
				COALESCE((SELECT user_id = ${userId}::uuid FROM sem), false) AS is_owner,
				COALESCE((SELECT role = 'ADMIN' FROM mem), false) AS is_admin,
				COALESCE((SELECT json_agg(course_id) FROM admin_courses), '[]'::json) AS allowed_course_ids,
				COALESCE((SELECT json_agg(row_to_json(c) ORDER BY c.created_at ASC, c.name ASC) FROM c), '[]'::json) AS courses,
				COALESCE((SELECT json_agg(row_to_json(s) ORDER BY s.start_time ASC, s.id ASC) FROM s), '[]'::json) AS schedules,
				COALESCE((SELECT json_agg(row_to_json(r) ORDER BY r.date ASC, r.created_at ASC) FROM r), '[]'::json) AS records,
				COALESCE((SELECT json_agg(row_to_json(sc) ORDER BY sc.date ASC, sc.created_at ASC) FROM sc), '[]'::json) AS shared_cancellations,
				COALESCE((SELECT json_agg(row_to_json(n) ORDER BY n.date ASC, n.created_at ASC) FROM n), '[]'::json) AS notes,
				COALESCE((SELECT json_agg(row_to_json(dn) ORDER BY dn.date ASC, dn.created_at ASC) FROM dn), '[]'::json) AS day_notes
		`
	);

	if (!row?.found) return null;

	const allowedSet = new Set(row.allowed_course_ids ?? []);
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

	const rawCourses: RawCourseDTO[] = (row.courses ?? []).map((c) => {
		const projected = projectCourseOverrides(
			{
				name: c.name,
				color: c.color,
				iconSvg: c.icon_svg,
				threshold: c.threshold,
				odIsPresent: c.od_is_present
			},
			{
				hidden: c.hidden,
				customName: c.custom_name,
				customColor: c.custom_color,
				customIconSvg: c.custom_icon_svg,
				customThreshold: c.custom_threshold,
				customOdIsPresent: c.custom_od_is_present
			}
		);
		const canEditShared = Boolean(
			row.is_owner || (row.is_shared && row.is_admin && allowedSet.has(c.id))
		);
		return {
			id: c.id,
			semesterId: c.semester_id,
			name: projected.name,
			description: c.description ?? null,
			color: projected.color,
			iconSvg: projected.iconSvg,
			threshold: projected.threshold,
			odIsPresent: projected.odIsPresent,
			hidden: projected.hidden,
			canEditShared,
			isCustomized: projected.isCustomized,
			...(row.is_shared
				? {
						sharedName: projected.sharedName,
						sharedColor: projected.sharedColor,
						sharedIconSvg: projected.sharedIconSvg,
						sharedThreshold: projected.sharedThreshold,
						sharedOdIsPresent: projected.sharedOdIsPresent
					}
				: {}),
			schedules: schedulesByCourse.get(c.id) ?? []
		};
	});

	const records: AttendanceRecordDTO[] = (row.records ?? []).map((r) => ({
		courseId: r.course_id,
		scheduleId: r.schedule_id,
		date: r.date,
		status: r.status,
		...(r.cleared_override ? { clearedOverride: true } : {}),
		updatedAt: new Date(r.updated_at).toISOString()
	}));

	const sharedCancelList: SharedCancellationDTO[] = (row.shared_cancellations ?? []).map((sc) => ({
		courseId: sc.course_id,
		scheduleId: sc.schedule_id,
		date: sc.date,
		updatedAt: new Date(sc.updated_at).toISOString()
	}));

	const notes: ClassNoteDTO[] = (row.notes ?? []).map((n) => ({
		courseId: n.course_id,
		scheduleId: n.schedule_id,
		date: n.date,
		note: n.note,
		updatedAt: new Date(n.updated_at).toISOString()
	}));

	const dayNotesList: DayNoteDTO[] = (row.day_notes ?? []).map((n) => ({
		semesterId: n.semester_id,
		date: n.date,
		note: n.note,
		updatedAt: new Date(n.updated_at).toISOString()
	}));

	return {
		rawCourses,
		records,
		sharedCancellations: sharedCancelList,
		notes,
		dayNotes: dayNotesList,
		...(typeof row.sync_version === 'number' ? { syncVersion: row.sync_version } : {}),
		...(row.name !== undefined
			? {
					semester: {
						name: row.name,
						startDate: row.start_date,
						endDate: row.end_date,
						isShared: Boolean(row.is_shared),
						isOwner: Boolean(row.is_owner),
						isAdmin: Boolean(row.is_admin),
						shareCode: row.share_code ?? null,
						shareCodeLocked: Boolean(row.share_code_locked),
						...(typeof row.member_count === 'number'
							? { memberCount: row.member_count }
							: {}),
						allowedCourseIds: row.is_admin ? [...allowedSet] : undefined,
						...(typeof row.sync_version === 'number'
							? { syncVersion: row.sync_version }
							: {}),
						...(row.timetable_image_version !== undefined
							? { timetableImageVersion: row.timetable_image_version }
							: {})
					}
				}
			: {})
	};
}

export async function getDashboardData(
	user: NonNullable<App.Locals['user']>,
	requestedWeekIso?: string | null,
	requestedTodayIso?: string | null
): Promise<DashboardPayload> {
	void maybePurgeExpiredSoftDeletes(user.id).catch(() => {});
	const todayIso =
		requestedTodayIso && isValidIsoDate(requestedTodayIso) ? requestedTodayIso : getTodayIso();

	const { activeSemesterId, semesters: semesterDTOs } = await SemesterWrites.ensureActive(
		user.id,
		getDb()
	);
	const activeRow = semesterDTOs.find((s) => s.id === activeSemesterId) ?? null;

	const rawState = activeRow ? await getOwnedSemesterRawState(user.id, activeRow.id) : null;
	const {
		rawCourses,
		records,
		sharedCancellations: sharedCancelList,
		notes,
		dayNotes: dayNoteList
	} = rawState ?? {
		rawCourses: [],
		records: [],
		sharedCancellations: [],
		notes: [],
		dayNotes: []
	};

	const weekMondayIso =
		requestedWeekIso && isValidIsoDate(requestedWeekIso)
			? getWeekStartMonday(requestedWeekIso)
			: resolveDefaultWeekAnchorIso({
					activeSemester: activeRow,
					rawCourses,
					records,
					sharedCancellations: sharedCancelList,
					notes,
					dayNotes: dayNoteList,
					todayIso
				});

	return {
		todayIso,
		weekMondayIso,
		semesters: semesterDTOs,
		activeSemesterId: activeRow?.id ?? null,
		rawCourses,
		records,
		...(sharedCancelList.length > 0 || activeRow?.isShared
			? { sharedCancellations: sharedCancelList }
			: {}),
		notes,
		dayNotes: dayNoteList
	};
}
