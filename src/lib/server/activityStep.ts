import { sql, type SQL } from 'drizzle-orm';
import { Activities } from '$lib/activities';
import { getDb } from '$lib/server/db';
import type {
	AttendanceRecordDTO,
	ClassNoteDTO,
	DayNoteDTO,
	RawCourseDTO,
	ScheduleSlotDTO,
	SemesterDTO
} from '$lib/types';
import type { ActivityDirection, UndoableActivity } from '$lib/types/history';
import { isValidUuid } from '$lib/utils/ids';
import { forbidden } from './writes/errors';
import { executeCte, uuidArraySql, type Executor } from './writes/shared';

export interface StepPlan {
	semesters: { upserts: SemesterDTO[]; softDeletes: string[] };
	courses: { upserts: RawCourseDTO[]; softDeletes: string[] };
	schedules: { upserts: ScheduleSlotDTO[]; softDeletes: string[] };
	records: {
		upserts: AttendanceRecordDTO[];
		softDeletes: { scheduleId: string; date: string }[];
	};
	notes?: {
		upserts: ClassNoteDTO[];
		softDeletes: { scheduleId: string; date: string }[];
	};
	dayNotes?: {
		upserts: DayNoteDTO[];
		softDeletes: { semesterId: string; date: string }[];
	};
	/** Undefined means the active Semester must not be written. */
	activeSemesterId: string | null | undefined;
}

export interface IdScope {
	semesterIds: Set<string>;
	courseIds: Set<string>;
	scheduleIds: Set<string>;
}

function recordKey(entry: { scheduleId: string; date: string }): string {
	return `${entry.scheduleId}|${entry.date}`;
}

function dayNoteKey(entry: { semesterId: string; date: string }): string {
	return `${entry.semesterId}|${entry.date}`;
}

const sameSemester = (a: SemesterDTO, b: SemesterDTO) =>
	a.name === b.name && a.startDate === b.startDate && a.endDate === b.endDate;

const sameCourse = (a: RawCourseDTO, b: RawCourseDTO) =>
	a.semesterId === b.semesterId &&
	a.name === b.name &&
	a.color === b.color &&
	a.iconSvg === b.iconSvg &&
	Number(a.threshold) === Number(b.threshold) &&
	a.odIsPresent === b.odIsPresent;

const sameSchedule = (a: ScheduleSlotDTO, b: ScheduleSlotDTO) =>
	a.courseId === b.courseId &&
	a.scheduleType === b.scheduleType &&
	a.day === b.day &&
	a.specificDate === b.specificDate &&
	a.startTime === b.startTime &&
	a.endTime === b.endTime;

const sameRecord = (a: AttendanceRecordDTO, b: AttendanceRecordDTO) =>
	a.courseId === b.courseId && a.status === b.status && a.updatedAt === b.updatedAt;

const sameNote = (a: ClassNoteDTO, b: ClassNoteDTO) =>
	a.courseId === b.courseId && a.note === b.note && a.updatedAt === b.updatedAt;

const sameDayNote = (a: DayNoteDTO, b: DayNoteDTO) =>
	a.note === b.note && a.updatedAt === b.updatedAt;

/**
 * Validation and the union semantics stay in the canonical module. Running it
 * against an empty state is pure: it asserts every payload id and direction,
 * then the plan below writes only the rows this single Activity touches.
 */
function validate(activity: UndoableActivity, direction: ActivityDirection, userId: string): void {
	Activities.apply(
		{ semesters: [], activeSemesterId: null, courses: [], records: [], notes: [], dayNotes: [] },
		activity,
		direction,
		userId
	);
}

export function buildStepPlan(
	activity: UndoableActivity,
	direction: ActivityDirection,
	scope: IdScope
): StepPlan {
	const notesPlan: { upserts: ClassNoteDTO[]; softDeletes: { scheduleId: string; date: string }[] } = {
		upserts: [],
		softDeletes: []
	};
	const dayNotesPlan: {
		upserts: DayNoteDTO[];
		softDeletes: { semesterId: string; date: string }[];
	} = {
		upserts: [],
		softDeletes: []
	};
	const plan: StepPlan = {
		semesters: { upserts: [], softDeletes: [] },
		courses: { upserts: [], softDeletes: [] },
		schedules: { upserts: [], softDeletes: [] },
		records: { upserts: [], softDeletes: [] },
		notes: notesPlan,
		dayNotes: dayNotesPlan,
		activeSemesterId: undefined
	};
	const isUndo = direction === 'undo';

	const addSemester = (semester: SemesterDTO | null) => {
		if (semester) scope.semesterIds.add(semester.id);
	};
	const addCourse = (course: RawCourseDTO | null) => {
		if (!course) return;
		scope.semesterIds.add(course.semesterId);
		scope.courseIds.add(course.id);
		for (const slot of course.schedules) {
			scope.courseIds.add(slot.courseId);
			scope.scheduleIds.add(slot.id);
		}
	};
	const addDated = (entry: { courseId: string; scheduleId: string } | null) => {
		if (!entry) return;
		scope.courseIds.add(entry.courseId);
		scope.scheduleIds.add(entry.scheduleId);
	};

	const changeRecord = (from: AttendanceRecordDTO | null, to: AttendanceRecordDTO | null) => {
		addDated(from);
		addDated(to);
		const sameKey = from && to && recordKey(from) === recordKey(to);
		if (from && !sameKey) {
			plan.records.softDeletes.push({ scheduleId: from.scheduleId, date: from.date });
		}
		if (to && (!sameKey || !sameRecord(from!, to))) plan.records.upserts.push(to);
	};
	const changeNote = (from: ClassNoteDTO | null, to: ClassNoteDTO | null) => {
		addDated(from);
		addDated(to);
		const sameKey = from && to && recordKey(from) === recordKey(to);
		if (from && !sameKey) {
			notesPlan.softDeletes.push({ scheduleId: from.scheduleId, date: from.date });
		}
		if (to && (!sameKey || !sameNote(from!, to))) notesPlan.upserts.push(to);
	};
	const changeDayNote = (from: DayNoteDTO | null, to: DayNoteDTO | null) => {
		if (from) scope.semesterIds.add(from.semesterId);
		if (to) scope.semesterIds.add(to.semesterId);
		const sameKey = from && to && dayNoteKey(from) === dayNoteKey(to);
		if (from && !sameKey) {
			dayNotesPlan.softDeletes.push({ semesterId: from.semesterId, date: from.date });
		}
		if (to && (!sameKey || !sameDayNote(from!, to))) dayNotesPlan.upserts.push(to);
	};
	const changeSchedule = (from: ScheduleSlotDTO | null, to: ScheduleSlotDTO | null) => {
		if (to) {
			scope.courseIds.add(to.courseId);
			scope.scheduleIds.add(to.id);
		}
		if (from && (!to || from.id !== to.id)) plan.schedules.softDeletes.push(from.id);
		if (to && (!from || from.id !== to.id || !sameSchedule(from, to))) {
			plan.schedules.upserts.push(to);
		}
	};
	const changeSchedules = (from: ScheduleSlotDTO[], to: ScheduleSlotDTO[]) => {
		const before = new Map(from.map((slot) => [slot.id, slot]));
		const after = new Map(to.map((slot) => [slot.id, slot]));
		for (const [id, slot] of before) if (!after.has(id)) plan.schedules.softDeletes.push(id);
		for (const [id, slot] of after) {
			const old = before.get(id);
			if (!old || !sameSchedule(old, slot)) plan.schedules.upserts.push(slot);
		}
		for (const slot of [...from, ...to]) {
			scope.courseIds.add(slot.courseId);
			scope.scheduleIds.add(slot.id);
		}
	};
	const changeCourse = (from: RawCourseDTO | null, to: RawCourseDTO | null) => {
		addCourse(from);
		addCourse(to);
		if (from && (!to || from.id !== to.id)) plan.courses.softDeletes.push(from.id);
		if (to && (!from || from.id !== to.id || !sameCourse(from, to))) {
			plan.courses.upserts.push(to);
		}
		changeSchedules(from?.schedules ?? [], to?.schedules ?? []);
	};
	const changeSemester = (from: SemesterDTO | null, to: SemesterDTO | null) => {
		addSemester(from);
		addSemester(to);
		if (from && (!to || from.id !== to.id)) plan.semesters.softDeletes.push(from.id);
		if (to && (!from || from.id !== to.id || !sameSemester(from, to))) {
			plan.semesters.upserts.push(to);
		}
	};

	switch (activity.type) {
		case 'ATTENDANCE': {
			scope.semesterIds.add(activity.semesterId);
			scope.courseIds.add(activity.courseId);
			scope.scheduleIds.add(activity.scheduleId);
			changeRecord(isUndo ? activity.after : activity.before, isUndo ? activity.before : activity.after);
			break;
		}
		case 'DAY_BULK_ATTENDANCE': {
			scope.semesterIds.add(activity.semesterId);
			for (const change of activity.changes) {
				scope.courseIds.add(change.courseId);
				scope.scheduleIds.add(change.scheduleId);
				changeRecord(isUndo ? change.after : change.before, isUndo ? change.before : change.after);
			}
			break;
		}
		case 'CLASS_NOTE': {
			scope.semesterIds.add(activity.semesterId);
			scope.courseIds.add(activity.courseId);
			scope.scheduleIds.add(activity.scheduleId);
			changeNote(isUndo ? activity.after : activity.before, isUndo ? activity.before : activity.after);
			break;
		}
		case 'DAY_NOTE': {
			scope.semesterIds.add(activity.semesterId);
			changeDayNote(isUndo ? activity.after : activity.before, isUndo ? activity.before : activity.after);
			break;
		}
		case 'RESCHEDULE': {
			scope.semesterIds.add(activity.semesterId);
			changeRecord(
				isUndo ? activity.cancelledAfter : activity.cancelledBefore,
				isUndo ? activity.cancelledBefore : activity.cancelledAfter
			);
			changeSchedule(isUndo ? activity.compSchedule : null, isUndo ? null : activity.compSchedule);
			break;
		}
		case 'COMP_ADD':
		case 'COMP_DELETE': {
			scope.semesterIds.add(activity.semesterId);
			const shouldExist = activity.type === 'COMP_ADD' ? !isUndo : isUndo;
			changeSchedule(shouldExist ? null : activity.schedule, shouldExist ? activity.schedule : null);
			for (const entry of activity.records) {
				changeRecord(shouldExist ? null : entry, shouldExist ? entry : null);
			}
			for (const entry of activity.notes ?? []) {
				changeNote(shouldExist ? null : entry, shouldExist ? entry : null);
			}
			break;
		}
		case 'COURSE_CREATE':
		case 'COURSE_UPDATE':
		case 'COURSE_DELETE': {
			scope.semesterIds.add(activity.semesterId);
			const from = isUndo ? activity.afterCourse : activity.beforeCourse;
			const to = isUndo ? activity.beforeCourse : activity.afterCourse;
			changeCourse(from, to);
			for (const entry of activity.droppedRecords) {
				if (from && !to) changeRecord(entry, null);
				else if (!from && to) changeRecord(null, entry);
				else changeRecord(isUndo ? null : entry, isUndo ? entry : null);
			}
			for (const entry of activity.droppedNotes ?? []) {
				if (from && !to) changeNote(entry, null);
				else if (!from && to) changeNote(null, entry);
				else changeNote(isUndo ? null : entry, isUndo ? entry : null);
			}
			break;
		}
		case 'COURSES_IMPORT': {
			scope.semesterIds.add(activity.semesterId);
			for (const course of activity.courses) {
				changeCourse(isUndo ? course : null, isUndo ? null : course);
			}
			break;
		}
		case 'SEMESTER_CREATE':
		case 'SEMESTER_UPDATE':
		case 'SEMESTER_ACTIVATE':
		case 'SEMESTER_DELETE': {
			const from = isUndo ? activity.afterSemester : activity.beforeSemester;
			const to = isUndo ? activity.beforeSemester : activity.afterSemester;
			changeSemester(from, to);
			if (activity.prevActiveSemesterId !== activity.nextActiveSemesterId) {
				plan.activeSemesterId = (isUndo
					? activity.prevActiveSemesterId
					: activity.nextActiveSemesterId
				) ?? null;
				if (plan.activeSemesterId !== null) scope.semesterIds.add(plan.activeSemesterId);
			}
			break;
		}
	}
	return plan;
}

function buildForeignChecksSql(userId: string, plan: StepPlan, scope: IdScope): SQL {
	const checks: SQL[] = [];
	const semIds = [...scope.semesterIds];
	const courseIds = [...scope.courseIds];
	const schedIds = [...scope.scheduleIds];
	const noteUpserts = plan.notes?.upserts ?? [];
	const noteSoftDeletes = plan.notes?.softDeletes ?? [];
	const dayNoteUpserts = plan.dayNotes?.upserts ?? [];
	const dayNoteSoftDeletes = plan.dayNotes?.softDeletes ?? [];
	const hasRecordOrNoteOps =
		plan.records.upserts.length > 0 ||
		plan.records.softDeletes.length > 0 ||
		noteUpserts.length > 0 ||
		noteSoftDeletes.length > 0;

	if (
		(plan.semesters.upserts.length > 0 ||
			plan.courses.upserts.length > 0 ||
			dayNoteUpserts.length > 0 ||
			dayNoteSoftDeletes.length > 0) &&
		semIds.length > 0
	) {
		checks.push(sql`
			SELECT 'Semester'::text AS kind, id::text AS id
			FROM semesters
			WHERE id = ANY(${uuidArraySql(semIds)}) AND user_id <> ${userId}::uuid
		`);
	}
	if (
		(plan.courses.upserts.length > 0 ||
			plan.schedules.upserts.length > 0 ||
			plan.schedules.softDeletes.length > 0 ||
			hasRecordOrNoteOps) &&
		courseIds.length > 0
	) {
		checks.push(sql`
			SELECT 'Course'::text AS kind, c.id::text AS id
			FROM courses c
			INNER JOIN semesters s ON c.semester_id = s.id
			WHERE c.id = ANY(${uuidArraySql(courseIds)}) AND s.user_id <> ${userId}::uuid
		`);
	}
	if (
		(plan.schedules.upserts.length > 0 ||
			plan.schedules.softDeletes.length > 0 ||
			hasRecordOrNoteOps) &&
		schedIds.length > 0
	) {
		checks.push(sql`
			SELECT 'Schedule'::text AS kind, cs.id::text AS id
			FROM class_schedules cs
			INNER JOIN courses c ON cs.course_id = c.id
			INNER JOIN semesters s ON c.semester_id = s.id
			WHERE cs.id = ANY(${uuidArraySql(schedIds)}) AND s.user_id <> ${userId}::uuid
		`);
	}
	if (plan.records.upserts.length > 0) {
		const targetJson = JSON.stringify(
			plan.records.upserts.map((r) => ({ schedule_id: r.scheduleId, date: r.date }))
		);
		checks.push(sql`
			SELECT 'Attendance'::text AS kind, (ar.schedule_id::text || '|' || ar.date::text) AS id
			FROM attendance_records ar
			INNER JOIN courses c ON ar.course_id = c.id
			INNER JOIN semesters s ON c.semester_id = s.id
			INNER JOIN jsonb_to_recordset(${targetJson}::jsonb) AS t(schedule_id uuid, date date)
				ON ar.schedule_id = t.schedule_id AND ar.date = t.date
			WHERE s.user_id <> ${userId}::uuid
		`);
	}
	if (noteUpserts.length > 0) {
		const targetJson = JSON.stringify(
			noteUpserts.map((n) => ({ schedule_id: n.scheduleId, date: n.date }))
		);
		checks.push(sql`
			SELECT 'Note'::text AS kind, (cn.schedule_id::text || '|' || cn.date::text) AS id
			FROM class_notes cn
			INNER JOIN courses c ON cn.course_id = c.id
			INNER JOIN semesters s ON c.semester_id = s.id
			INNER JOIN jsonb_to_recordset(${targetJson}::jsonb) AS t(schedule_id uuid, date date)
				ON cn.schedule_id = t.schedule_id AND cn.date = t.date
			WHERE s.user_id <> ${userId}::uuid
		`);
	}
	if (dayNoteUpserts.length > 0) {
		const targetJson = JSON.stringify(
			dayNoteUpserts.map((n) => ({ semester_id: n.semesterId, date: n.date }))
		);
		checks.push(sql`
			SELECT 'DayNote'::text AS kind, (dn.semester_id::text || '|' || dn.date::text) AS id
			FROM day_notes dn
			INNER JOIN semesters s ON dn.semester_id = s.id
			INNER JOIN jsonb_to_recordset(${targetJson}::jsonb) AS t(semester_id uuid, date date)
				ON dn.semester_id = t.semester_id AND dn.date = t.date
			WHERE s.user_id <> ${userId}::uuid
		`);
	}

	if (checks.length === 0) return sql`SELECT NULL::text AS kind, NULL::text AS id WHERE false`;
	return sql`${sql.join(checks, sql` UNION ALL `)} LIMIT 1`;
}

/**
 * Compiles a validated StepPlan into a single atomic writable-CTE statement so
 * undo/redo runs in one Postgres round trip instead of multiple sequential checks and writes.
 */
export function buildActivityStepSql(
	userId: string,
	activity: UndoableActivity,
	direction: ActivityDirection,
	plan: StepPlan,
	scope: IdScope
): SQL {
	const nowIso = new Date().toISOString();
	const semIds = [...scope.semesterIds];
	const courseIds = [...scope.courseIds];
	const semScopeSql = uuidArraySql(semIds);
	const courseScopeSql = uuidArraySql(courseIds);

	const ctes: SQL[] = [
		sql`foreign_hit AS (${buildForeignChecksSql(userId, plan, scope)})`,
		sql`ok AS (SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM foreign_hit))`
	];

	if (plan.semesters.upserts.length > 0) {
		const semJson = JSON.stringify(
			plan.semesters.upserts.map((s) => ({
				id: s.id,
				name: s.name,
				start_date: s.startDate,
				end_date: s.endDate
			}))
		);
		ctes.push(sql`
			sem_upserts AS (
				INSERT INTO semesters (id, user_id, name, start_date, end_date, deleted_at)
				SELECT r.id, ${userId}::uuid, r.name, r.start_date, r.end_date, NULL
				FROM jsonb_to_recordset(${semJson}::jsonb) AS r(
					id uuid, name text, start_date date, end_date date
				)
				CROSS JOIN ok
				ON CONFLICT (id) DO UPDATE
					SET name = EXCLUDED.name,
						start_date = EXCLUDED.start_date,
						end_date = EXCLUDED.end_date,
						deleted_at = NULL
					WHERE semesters.user_id = ${userId}::uuid
				RETURNING id
			)
		`);
	}

	if (plan.semesters.softDeletes.length > 0) {
		ctes.push(sql`
			sem_deletes AS (
				UPDATE semesters
				SET deleted_at = ${nowIso}::timestamptz
				FROM ok
				WHERE semesters.user_id = ${userId}::uuid
					AND semesters.id = ANY(${uuidArraySql(plan.semesters.softDeletes)})
				RETURNING semesters.id
			)
		`);
	}

	if (plan.courses.upserts.length > 0) {
		const courseJson = JSON.stringify(
			plan.courses.upserts.map((c) => ({
				id: c.id,
				semester_id: c.semesterId,
				name: c.name,
				color: c.color,
				icon_svg: c.iconSvg ?? 'book-open',
				threshold: Number(c.threshold ?? 75).toFixed(2),
				od_is_present: c.odIsPresent
			}))
		);
		ctes.push(sql`
			course_upserts AS (
				INSERT INTO courses (id, semester_id, name, color, icon_svg, threshold, od_is_present, deleted_at)
				SELECT r.id, r.semester_id, r.name, r.color, r.icon_svg, r.threshold, r.od_is_present, NULL
				FROM jsonb_to_recordset(${courseJson}::jsonb) AS r(
					id uuid, semester_id uuid, name text, color text, icon_svg text, threshold numeric(5,2), od_is_present boolean
				)
				CROSS JOIN ok
				WHERE r.semester_id = ANY(${semScopeSql})
				ON CONFLICT (id) DO UPDATE
					SET name = EXCLUDED.name,
						color = EXCLUDED.color,
						icon_svg = EXCLUDED.icon_svg,
						threshold = EXCLUDED.threshold,
						od_is_present = EXCLUDED.od_is_present,
						deleted_at = NULL
					WHERE courses.semester_id = ANY(${semScopeSql})
				RETURNING id
			)
		`);
	}

	if (plan.courses.softDeletes.length > 0) {
		ctes.push(sql`
			course_deletes AS (
				UPDATE courses
				SET deleted_at = ${nowIso}::timestamptz
				FROM ok
				WHERE courses.id = ANY(${uuidArraySql(plan.courses.softDeletes)})
					AND courses.semester_id = ANY(${semScopeSql})
				RETURNING courses.id
			)
		`);
	}

	if (plan.schedules.upserts.length > 0) {
		const schedJson = JSON.stringify(
			plan.schedules.upserts.map((s) => ({
				id: s.id,
				course_id: s.courseId,
				schedule_type: s.scheduleType,
				day: s.day,
				specific_date: s.specificDate,
				start_time: s.startTime,
				end_time: s.endTime
			}))
		);
		ctes.push(sql`
			sched_upserts AS (
				INSERT INTO class_schedules (id, course_id, schedule_type, day, specific_date, start_time, end_time, deleted_at)
				SELECT
					r.id,
					r.course_id,
					r.schedule_type::schedule_type,
					NULLIF(r.day, '')::day_of_week,
					NULLIF(r.specific_date, '')::date,
					NULLIF(r.start_time, '')::time,
					NULLIF(r.end_time, '')::time,
					NULL
				FROM jsonb_to_recordset(${schedJson}::jsonb) AS r(
					id uuid, course_id uuid, schedule_type text, day text, specific_date text, start_time text, end_time text
				)
				CROSS JOIN ok
				WHERE r.course_id = ANY(${courseScopeSql})
				ON CONFLICT (id) DO UPDATE
					SET schedule_type = EXCLUDED.schedule_type,
						day = EXCLUDED.day,
						specific_date = EXCLUDED.specific_date,
						start_time = EXCLUDED.start_time,
						end_time = EXCLUDED.end_time,
						deleted_at = NULL
					WHERE class_schedules.course_id = ANY(${courseScopeSql})
				RETURNING id
			)
		`);
	}

	if (plan.schedules.softDeletes.length > 0) {
		ctes.push(sql`
			sched_deletes AS (
				UPDATE class_schedules
				SET deleted_at = ${nowIso}::timestamptz
				FROM ok
				WHERE class_schedules.id = ANY(${uuidArraySql(plan.schedules.softDeletes)})
					AND class_schedules.course_id = ANY(${courseScopeSql})
				RETURNING class_schedules.id
			)
		`);
	}

	if (plan.records.upserts.length > 0) {
		const recJson = JSON.stringify(
			plan.records.upserts.map((r) => ({
				course_id: r.courseId,
				schedule_id: r.scheduleId,
				date: r.date,
				status: r.status
			}))
		);
		ctes.push(sql`
			rec_upserts AS (
				INSERT INTO attendance_records (course_id, schedule_id, date, status, deleted_at, updated_at)
				SELECT
					r.course_id,
					r.schedule_id,
					r.date,
					r.status::attendance_status,
					NULL,
					${nowIso}::timestamptz
				FROM jsonb_to_recordset(${recJson}::jsonb) AS r(
					course_id uuid, schedule_id uuid, date date, status text
				)
				CROSS JOIN ok
				WHERE r.course_id = ANY(${courseScopeSql})
				ON CONFLICT (schedule_id, date) DO UPDATE
					SET course_id = EXCLUDED.course_id,
						status = EXCLUDED.status,
						deleted_at = NULL,
						updated_at = EXCLUDED.updated_at
					WHERE attendance_records.course_id = ANY(${courseScopeSql})
				RETURNING schedule_id
			)
		`);
	}

	if (activity.type === 'COURSES_IMPORT' && direction === 'undo' && courseIds.length > 0) {
		ctes.push(sql`
			rec_import_deletes AS (
				UPDATE attendance_records
				SET deleted_at = ${nowIso}::timestamptz,
					updated_at = ${nowIso}::timestamptz
				FROM ok
				WHERE attendance_records.course_id = ANY(${courseScopeSql})
					AND attendance_records.deleted_at IS NULL
				RETURNING attendance_records.schedule_id
			)
		`);
	} else if (plan.records.softDeletes.length > 0) {
		const recDelJson = JSON.stringify(
			plan.records.softDeletes.map((r) => ({ schedule_id: r.scheduleId, date: r.date }))
		);
		ctes.push(sql`
			rec_deletes AS (
				UPDATE attendance_records
				SET deleted_at = ${nowIso}::timestamptz,
					updated_at = ${nowIso}::timestamptz
				FROM jsonb_to_recordset(${recDelJson}::jsonb) AS t(schedule_id uuid, date date)
				CROSS JOIN ok
				WHERE attendance_records.course_id = ANY(${courseScopeSql})
					AND attendance_records.schedule_id = t.schedule_id
					AND attendance_records.date = t.date
				RETURNING attendance_records.schedule_id
			)
		`);
	}

	const noteUpserts = plan.notes?.upserts ?? [];
	const noteSoftDeletes = plan.notes?.softDeletes ?? [];
	if (noteUpserts.length > 0) {
		const noteJson = JSON.stringify(
			noteUpserts.map((n) => ({
				course_id: n.courseId,
				schedule_id: n.scheduleId,
				date: n.date,
				note: n.note
			}))
		);
		ctes.push(sql`
			note_upserts AS (
				INSERT INTO class_notes (course_id, schedule_id, date, note, deleted_at, updated_at)
				SELECT
					r.course_id,
					r.schedule_id,
					r.date,
					r.note,
					NULL,
					${nowIso}::timestamptz
				FROM jsonb_to_recordset(${noteJson}::jsonb) AS r(
					course_id uuid, schedule_id uuid, date date, note text
				)
				CROSS JOIN ok
				WHERE r.course_id = ANY(${courseScopeSql})
				ON CONFLICT (schedule_id, date) DO UPDATE
					SET course_id = EXCLUDED.course_id,
						note = EXCLUDED.note,
						deleted_at = NULL,
						updated_at = EXCLUDED.updated_at
					WHERE class_notes.course_id = ANY(${courseScopeSql})
				RETURNING schedule_id
			)
		`);
	}

	if (activity.type === 'COURSES_IMPORT' && direction === 'undo' && courseIds.length > 0) {
		ctes.push(sql`
			note_import_deletes AS (
				UPDATE class_notes
				SET deleted_at = ${nowIso}::timestamptz,
					updated_at = ${nowIso}::timestamptz
				FROM ok
				WHERE class_notes.course_id = ANY(${courseScopeSql})
					AND class_notes.deleted_at IS NULL
				RETURNING class_notes.schedule_id
			)
		`);
	} else if (noteSoftDeletes.length > 0) {
		const noteDelJson = JSON.stringify(
			noteSoftDeletes.map((n) => ({ schedule_id: n.scheduleId, date: n.date }))
		);
		ctes.push(sql`
			note_deletes AS (
				UPDATE class_notes
				SET deleted_at = ${nowIso}::timestamptz,
					updated_at = ${nowIso}::timestamptz
				FROM jsonb_to_recordset(${noteDelJson}::jsonb) AS t(schedule_id uuid, date date)
				CROSS JOIN ok
				WHERE class_notes.course_id = ANY(${courseScopeSql})
					AND class_notes.schedule_id = t.schedule_id
					AND class_notes.date = t.date
				RETURNING class_notes.schedule_id
			)
		`);
	}

	const dayNoteUpserts = plan.dayNotes?.upserts ?? [];
	const dayNoteSoftDeletes = plan.dayNotes?.softDeletes ?? [];
	if (dayNoteUpserts.length > 0) {
		const dayNoteJson = JSON.stringify(
			dayNoteUpserts.map((n) => ({
				semester_id: n.semesterId,
				date: n.date,
				note: n.note
			}))
		);
		ctes.push(sql`
			day_note_upserts AS (
				INSERT INTO day_notes (semester_id, date, note, deleted_at, updated_at)
				SELECT
					r.semester_id,
					r.date,
					r.note,
					NULL,
					${nowIso}::timestamptz
				FROM jsonb_to_recordset(${dayNoteJson}::jsonb) AS r(
					semester_id uuid, date date, note text
				)
				CROSS JOIN ok
				WHERE r.semester_id = ANY(${semScopeSql})
					AND EXISTS (
						SELECT 1 FROM semesters s
						WHERE s.id = r.semester_id AND s.user_id = ${userId}::uuid
					)
				ON CONFLICT (semester_id, date) DO UPDATE
					SET note = EXCLUDED.note,
						deleted_at = NULL,
						updated_at = EXCLUDED.updated_at
					WHERE day_notes.semester_id = ANY(${semScopeSql})
						AND EXISTS (
							SELECT 1 FROM semesters s
							WHERE s.id = day_notes.semester_id AND s.user_id = ${userId}::uuid
						)
				RETURNING semester_id
			)
		`);
	}

	if (dayNoteSoftDeletes.length > 0) {
		const dayNoteDelJson = JSON.stringify(
			dayNoteSoftDeletes.map((n) => ({ semester_id: n.semesterId, date: n.date }))
		);
		ctes.push(sql`
			day_note_deletes AS (
				UPDATE day_notes
				SET deleted_at = ${nowIso}::timestamptz,
					updated_at = ${nowIso}::timestamptz
				FROM jsonb_to_recordset(${dayNoteDelJson}::jsonb) AS t(semester_id uuid, date date)
				CROSS JOIN ok
				WHERE day_notes.semester_id = ANY(${semScopeSql})
					AND day_notes.semester_id = t.semester_id
					AND day_notes.date = t.date
					AND EXISTS (
						SELECT 1 FROM semesters s
						WHERE s.id = day_notes.semester_id AND s.user_id = ${userId}::uuid
					)
				RETURNING day_notes.semester_id
			)
		`);
	}

	if (plan.activeSemesterId !== undefined) {
		ctes.push(sql`
			set_active AS (
				UPDATE users
				SET active_semester_id = ${plan.activeSemesterId}::uuid
				FROM ok
				WHERE users.id = ${userId}::uuid
				RETURNING users.id
			)
		`);
	}

	if (isValidUuid(activity.id)) {
		ctes.push(sql`
			mark_log AS (
				UPDATE activity_logs
				SET undone = ${direction === 'undo'}
				FROM ok
				WHERE activity_logs.id = ${activity.id}::uuid
					AND activity_logs.user_id = ${userId}::uuid
				RETURNING activity_logs.id
			)
		`);
	}

	return sql`
		WITH ${sql.join(ctes, sql`, `)}
		SELECT
			(SELECT kind FROM foreign_hit) AS foreign_kind,
			(SELECT id FROM foreign_hit) AS foreign_id
	`;
}

/**
 * Applies one Activity from its own payload in one atomic SQL CTE statement
 * shared with the `undone` flag update. No user state is loaded or diffed.
 */
export async function applyActivityStep(
	userId: string,
	activity: UndoableActivity,
	direction: ActivityDirection,
	executor: Executor = getDb()
): Promise<void> {
	validate(activity, direction, userId);
	const scope: IdScope = {
		semesterIds: new Set<string>(),
		courseIds: new Set<string>(),
		scheduleIds: new Set<string>()
	};
	const plan = buildStepPlan(activity, direction, scope);
	const query = buildActivityStepSql(userId, activity, direction, plan, scope);
	const [row] = await executeCte<{ foreign_kind: string | null; foreign_id: string | null }>(
		executor,
		query
	);
	if (row?.foreign_kind) {
		throw forbidden(`Cannot write foreign ${row.foreign_kind}: ${row.foreign_id}`);
	}
}
