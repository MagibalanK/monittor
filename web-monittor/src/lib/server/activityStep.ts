import { sql, type SQL } from 'drizzle-orm';
import {
	planActivityStep,
	type ActivitiesPlan,
	type ActivityScope
} from '$lib/activities';
import { extractPresetKey, isPresetZoneId } from '$lib/locationPresets';
import { getDb } from '$lib/server/db';
import type { ActivityDirection, UndoableActivity } from '$lib/types/history';
import { isValidUuid } from '$lib/utils/ids';
import { forbidden } from './writes/errors';
import {
	canEditCourseSql,
	hasSemesterAccessSql,
	isLockedSharedCancelSql,
	overwritePersonalAttendanceSql,
	upsertSharedCancelSql
} from './writes/ownership';
import { executeCte, uuidArraySql, type Executor } from './writes/shared';

export type StepPlan = ActivitiesPlan;
export type IdScope = ActivityScope;

/** Thin shim around the canonical `planActivityStep` in `$lib/activities`. */
export function buildStepPlan(
	activity: UndoableActivity,
	direction: ActivityDirection,
	scope: IdScope
): StepPlan {
	return planActivityStep(activity, direction, undefined, scope).plan;
}

function buildForeignChecksSql(
	userId: string,
	plan: StepPlan,
	scope: IdScope,
	activityType?: UndoableActivity['type']
): SQL {
	const checks: SQL[] = [];
	const semIds = [...scope.semesterIds];
	const courseIds = [...scope.courseIds];
	const schedIds = [...scope.scheduleIds];
	const noteUpserts = plan.notes?.upserts ?? [];
	const noteSoftDeletes = plan.notes?.softDeletes ?? [];
	const dayNoteUpserts = plan.dayNotes?.upserts ?? [];
	const dayNoteSoftDeletes = plan.dayNotes?.softDeletes ?? [];
	const locUpserts = plan.locationZones?.upserts ?? [];
	const clzInserts = plan.courseLocationZones?.inserts ?? [];
	const clzDeletes = plan.courseLocationZones?.deletes ?? [];
	const sharedUpserts = plan.sharedCancellations?.upserts ?? [];
	const sharedSoftDeletes = plan.sharedCancellations?.softDeletes ?? [];
	const hasRecordOrNoteOps =
		plan.records.upserts.length > 0 ||
		plan.records.softDeletes.length > 0 ||
		noteUpserts.length > 0 ||
		noteSoftDeletes.length > 0;
	const hasSharedCourseEdit =
		plan.schedules.upserts.length > 0 ||
		plan.schedules.softDeletes.length > 0 ||
		sharedUpserts.length > 0 ||
		sharedSoftDeletes.length > 0 ||
		(activityType === 'COURSE_UPDATE' && plan.courses.upserts.length > 0);
	const requiresOwnedSemester =
		plan.semesters.upserts.length > 0 ||
		(activityType !== 'COURSE_UPDATE' &&
			(plan.courses.upserts.length > 0 || plan.courses.softDeletes.length > 0));

	if (requiresOwnedSemester && semIds.length > 0) {
		checks.push(sql`
			SELECT 'Semester'::text AS kind, id::text AS id
			FROM semesters
			WHERE id = ANY(${uuidArraySql(semIds)}) AND user_id <> ${userId}::uuid
		`);
	}
	if ((dayNoteUpserts.length > 0 || dayNoteSoftDeletes.length > 0) && semIds.length > 0) {
		checks.push(sql`
			SELECT 'Semester'::text AS kind, id::text AS id
			FROM semesters
			WHERE id = ANY(${uuidArraySql(semIds)})
				AND NOT ${hasSemesterAccessSql(sql`semesters.user_id`, sql`semesters.id`, userId)}
		`);
	}
	if ((hasSharedCourseEdit || hasRecordOrNoteOps) && courseIds.length > 0) {
		const accessCondition = hasSharedCourseEdit
			? sql`NOT ${canEditCourseSql(sql`s.user_id`, sql`s.is_shared`, sql`s.id`, sql`c.id`, userId)}`
			: sql`NOT ${hasSemesterAccessSql(sql`s.user_id`, sql`s.id`, userId)}`;
		checks.push(sql`
			SELECT 'Course'::text AS kind, c.id::text AS id
			FROM courses c
			INNER JOIN semesters s ON c.semester_id = s.id
			WHERE c.id = ANY(${uuidArraySql(courseIds)}) AND ${accessCondition}
		`);
	}
	if (
		(plan.schedules.upserts.length > 0 ||
			plan.schedules.softDeletes.length > 0 ||
			sharedUpserts.length > 0 ||
			sharedSoftDeletes.length > 0 ||
			hasRecordOrNoteOps) &&
		schedIds.length > 0
	) {
		const requiresEditor =
			plan.schedules.upserts.length > 0 ||
			plan.schedules.softDeletes.length > 0 ||
			sharedUpserts.length > 0 ||
			sharedSoftDeletes.length > 0;
		const accessCondition = requiresEditor
			? sql`NOT ${canEditCourseSql(sql`s.user_id`, sql`s.is_shared`, sql`s.id`, sql`c.id`, userId)}`
			: sql`NOT ${hasSemesterAccessSql(sql`s.user_id`, sql`s.id`, userId)}`;
		checks.push(sql`
			SELECT 'Schedule'::text AS kind, cs.id::text AS id
			FROM class_schedules cs
			INNER JOIN courses c ON cs.course_id = c.id
			INNER JOIN semesters s ON c.semester_id = s.id
			WHERE cs.id = ANY(${uuidArraySql(schedIds)}) AND ${accessCondition}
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
			WHERE ar.user_id = ${userId}::uuid
				AND NOT ${hasSemesterAccessSql(sql`s.user_id`, sql`s.id`, userId)}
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
			WHERE cn.user_id = ${userId}::uuid
				AND NOT ${hasSemesterAccessSql(sql`s.user_id`, sql`s.id`, userId)}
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
			WHERE dn.user_id = ${userId}::uuid
				AND NOT ${hasSemesterAccessSql(sql`s.user_id`, sql`s.id`, userId)}
		`);
	}

	const zoneIdsToCheck = [
		...new Set([
			...locUpserts.map((z) => z.id),
			...clzInserts.map((i) => i.targetId).filter((id) => !isPresetZoneId(id))
		])
	];
	if (zoneIdsToCheck.length > 0) {
		checks.push(sql`
			SELECT 'LocationZone'::text AS kind, ulz.id::text AS id
			FROM user_location_zones ulz
			WHERE ulz.id = ANY(${uuidArraySql(zoneIdsToCheck)})
				AND ulz.user_id <> ${userId}::uuid
		`);
	}

	const clzCourseIds = [
		...new Set([...clzInserts.map((i) => i.courseId), ...clzDeletes.map((d) => d.courseId)])
	];
	if (clzCourseIds.length > 0) {
		checks.push(sql`
			SELECT 'Course'::text AS kind, c.id::text AS id
			FROM courses c
			INNER JOIN semesters s ON c.semester_id = s.id
			WHERE c.id = ANY(${uuidArraySql(clzCourseIds)})
				AND NOT ${hasSemesterAccessSql(sql`s.user_id`, sql`s.id`, userId)}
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

	const locUpserts = plan.locationZones?.upserts ?? [];
	const locSoftDeletes = plan.locationZones?.softDeletes ?? [];
	const clzClearZoneIds = plan.courseLocationZones?.clearZoneIds ?? [];
	const clzDeletes = plan.courseLocationZones?.deletes ?? [];
	const clzInserts = plan.courseLocationZones?.inserts ?? [];
	const clzLockCourseIds = [
		...new Set([...clzDeletes.map((d) => d.courseId), ...clzInserts.map((i) => i.courseId)])
	].sort();
	const okSql =
		clzLockCourseIds.length > 0
			? sql`ok AS (SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM foreign_hit) AND (SELECT count(*) FROM (SELECT pg_advisory_xact_lock(hashtext(${userId}), hashtext(cid::text)) FROM unnest(${uuidArraySql(clzLockCourseIds)}) AS cid) AS _clz_locks) >= 0)`
			: sql`ok AS (SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM foreign_hit))`;

	const ctes: SQL[] = [
		sql`foreign_hit AS (${buildForeignChecksSql(userId, plan, scope, activity.type)})`,
		okSql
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
				description: c.description ?? null,
				color: c.color,
				icon_svg: c.iconSvg ?? 'book-open',
				threshold: Number(c.threshold ?? 75).toFixed(2),
				od_is_present: c.odIsPresent
			}))
		);
		ctes.push(sql`
			course_upserts AS (
				INSERT INTO courses (id, semester_id, name, description, color, icon_svg, threshold, od_is_present, deleted_at)
				SELECT r.id, r.semester_id, r.name, r.description, r.color, r.icon_svg, r.threshold, r.od_is_present, NULL
				FROM jsonb_to_recordset(${courseJson}::jsonb) AS r(
					id uuid, semester_id uuid, name text, description text, color text, icon_svg text, threshold numeric(5,2), od_is_present boolean
				)
				CROSS JOIN ok
				WHERE r.semester_id = ANY(${semScopeSql})
				ON CONFLICT (id) DO UPDATE
					SET name = EXCLUDED.name,
						description = EXCLUDED.description,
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
				status: r.status,
				cleared_override: Boolean(r.clearedOverride)
			}))
		);
		ctes.push(sql`
			rec_upserts AS (
				INSERT INTO attendance_records (user_id, course_id, schedule_id, date, status, cleared_override, deleted_at, updated_at)
				SELECT
					${userId}::uuid,
					r.course_id,
					r.schedule_id,
					r.date,
					r.status::attendance_status,
					r.cleared_override,
					NULL,
					${nowIso}::timestamptz
				FROM jsonb_to_recordset(${recJson}::jsonb) AS r(
					course_id uuid, schedule_id uuid, date date, status text, cleared_override boolean
				)
				CROSS JOIN ok
				WHERE r.course_id = ANY(${courseScopeSql})
					AND NOT EXISTS (
						SELECT 1 FROM courses c
						INNER JOIN semesters s ON c.semester_id = s.id
						WHERE c.id = r.course_id
							AND ${isLockedSharedCancelSql(
								sql`s.is_shared`,
								canEditCourseSql(sql`s.user_id`, sql`s.is_shared`, sql`s.id`, sql`c.id`, userId),
								sql`r.schedule_id`,
								sql`r.date`
							)}
					)
				ON CONFLICT (user_id, schedule_id, date) DO UPDATE
					SET course_id = EXCLUDED.course_id,
						status = EXCLUDED.status,
						cleared_override = EXCLUDED.cleared_override,
						deleted_at = NULL,
						updated_at = EXCLUDED.updated_at
					WHERE attendance_records.course_id = ANY(${courseScopeSql})
						AND attendance_records.user_id = ${userId}::uuid
				RETURNING schedule_id
			)
		`);
	}

	if (activity.type === 'COURSES_IMPORT' && direction === 'undo' && courseIds.length > 0) {
		ctes.push(sql`
			rec_import_deletes AS (
				UPDATE attendance_records
				SET deleted_at = ${nowIso}::timestamptz,
					cleared_override = false,
					updated_at = ${nowIso}::timestamptz
				FROM ok
				WHERE attendance_records.user_id = ${userId}::uuid
					AND attendance_records.course_id = ANY(${courseScopeSql})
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
					cleared_override = false,
					updated_at = ${nowIso}::timestamptz
				FROM jsonb_to_recordset(${recDelJson}::jsonb) AS t(schedule_id uuid, date date)
				CROSS JOIN ok
				WHERE attendance_records.user_id = ${userId}::uuid
					AND attendance_records.course_id = ANY(${courseScopeSql})
					AND attendance_records.schedule_id = t.schedule_id
					AND attendance_records.date = t.date
				RETURNING attendance_records.schedule_id
			)
		`);
	}

	const sharedCancelUpserts = plan.sharedCancellations?.upserts ?? [];
	const sharedCancelDeletes = plan.sharedCancellations?.softDeletes ?? [];
	if (sharedCancelUpserts.length > 0) {
		const scJson = JSON.stringify(
			sharedCancelUpserts.map((sc) => ({
				course_id: sc.courseId,
				schedule_id: sc.scheduleId,
				date: sc.date
			}))
		);
		ctes.push(sql`
			shared_cancel_upserts AS (${upsertSharedCancelSql({
				selectSql: sql`
					SELECT
						c.semester_id,
						r.course_id,
						r.schedule_id,
						r.date,
						NULL,
						${nowIso}::timestamptz
					FROM jsonb_to_recordset(${scJson}::jsonb) AS r(
						course_id uuid, schedule_id uuid, date date
					)
					INNER JOIN courses c ON c.id = r.course_id
					CROSS JOIN ok
					WHERE r.course_id = ANY(${courseScopeSql})
				`,
				courseScopeWhereSql: sql`shared_cancellations.course_id = ANY(${courseScopeSql})`,
				nowIso,
				returningSql: sql`schedule_id`
			})})
		`);
		ctes.push(sql`
			shared_cancel_overwrites AS (${overwritePersonalAttendanceSql({
				fromSql: sql`jsonb_to_recordset(${scJson}::jsonb) AS r(course_id uuid, schedule_id uuid, date date) CROSS JOIN ok`,
				scheduleIdExpr: sql`r.schedule_id`,
				dateExpr: sql`r.date`,
				nowIso,
				extraWhereSql: sql`AND attendance_records.course_id = ANY(${courseScopeSql})`,
				returningSql: sql`attendance_records.schedule_id`
			})})
		`);
	}
	if (sharedCancelDeletes.length > 0) {
		const scDelJson = JSON.stringify(
			sharedCancelDeletes.map((sc) => ({ schedule_id: sc.scheduleId, date: sc.date }))
		);
		ctes.push(sql`
			shared_cancel_deletes AS (
				UPDATE shared_cancellations
				SET deleted_at = ${nowIso}::timestamptz,
					updated_at = ${nowIso}::timestamptz
				FROM jsonb_to_recordset(${scDelJson}::jsonb) AS t(schedule_id uuid, date date)
				CROSS JOIN ok
				WHERE shared_cancellations.course_id = ANY(${courseScopeSql})
					AND shared_cancellations.schedule_id = t.schedule_id
					AND shared_cancellations.date = t.date
				RETURNING shared_cancellations.schedule_id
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
				INSERT INTO class_notes (user_id, course_id, schedule_id, date, note, deleted_at, updated_at)
				SELECT
					${userId}::uuid,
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
				ON CONFLICT (user_id, schedule_id, date) DO UPDATE
					SET course_id = EXCLUDED.course_id,
						note = EXCLUDED.note,
						deleted_at = NULL,
						updated_at = EXCLUDED.updated_at
					WHERE class_notes.course_id = ANY(${courseScopeSql})
						AND class_notes.user_id = ${userId}::uuid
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
				WHERE class_notes.user_id = ${userId}::uuid
					AND class_notes.course_id = ANY(${courseScopeSql})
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
				WHERE class_notes.user_id = ${userId}::uuid
					AND class_notes.course_id = ANY(${courseScopeSql})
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
				INSERT INTO day_notes (user_id, semester_id, date, note, deleted_at, updated_at)
				SELECT
					${userId}::uuid,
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
						WHERE s.id = r.semester_id
							AND ${hasSemesterAccessSql(sql`s.user_id`, sql`s.id`, userId)}
					)
				ON CONFLICT (user_id, semester_id, date) DO UPDATE
					SET note = EXCLUDED.note,
						deleted_at = NULL,
						updated_at = EXCLUDED.updated_at
					WHERE day_notes.semester_id = ANY(${semScopeSql})
						AND day_notes.user_id = ${userId}::uuid
						AND EXISTS (
							SELECT 1 FROM semesters s
							WHERE s.id = day_notes.semester_id
								AND ${hasSemesterAccessSql(sql`s.user_id`, sql`s.id`, userId)}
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
				WHERE day_notes.user_id = ${userId}::uuid
					AND day_notes.semester_id = ANY(${semScopeSql})
					AND day_notes.semester_id = t.semester_id
					AND day_notes.date = t.date
					AND EXISTS (
						SELECT 1 FROM semesters s
						WHERE s.id = day_notes.semester_id
							AND ${hasSemesterAccessSql(sql`s.user_id`, sql`s.id`, userId)}
					)
				RETURNING day_notes.semester_id
			)
		`);
	}

	if (locUpserts.length > 0) {
		const locJson = JSON.stringify(
			locUpserts.map((z) => ({
				id: z.id,
				name: z.name,
				latitude: z.latitude,
				longitude: z.longitude,
				radius_meters: z.radiusMeters,
				polygon: z.polygon ?? null
			}))
		);
		ctes.push(sql`
			loc_upserts AS (
				INSERT INTO user_location_zones (id, user_id, name, latitude, longitude, radius_meters, polygon, deleted_at, updated_at)
				SELECT
					r.id,
					${userId}::uuid,
					r.name,
					r.latitude,
					r.longitude,
					r.radius_meters,
					r.polygon,
					NULL,
					${nowIso}::timestamptz
				FROM jsonb_to_recordset(${locJson}::jsonb) AS r(
					id uuid, name text, latitude double precision, longitude double precision, radius_meters integer, polygon jsonb
				)
				CROSS JOIN ok
				ON CONFLICT (id) DO UPDATE
					SET name = EXCLUDED.name,
						latitude = EXCLUDED.latitude,
						longitude = EXCLUDED.longitude,
						radius_meters = EXCLUDED.radius_meters,
						polygon = EXCLUDED.polygon,
						deleted_at = NULL,
						updated_at = EXCLUDED.updated_at
					WHERE user_location_zones.user_id = ${userId}::uuid
				RETURNING id
			)
		`);
	}

	if (clzClearZoneIds.length > 0) {
		ctes.push(sql`
			loc_binding_clears AS (
				DELETE FROM course_location_zones
				USING ok
				WHERE course_location_zones.user_id = ${userId}::uuid
					AND course_location_zones.zone_id = ANY(${uuidArraySql(clzClearZoneIds)})
				RETURNING course_location_zones.course_id
			)
		`);
	}

	if (locSoftDeletes.length > 0) {
		ctes.push(sql`
			loc_deletes AS (
				UPDATE user_location_zones
				SET deleted_at = ${nowIso}::timestamptz,
					updated_at = ${nowIso}::timestamptz
				FROM ok
				WHERE user_location_zones.user_id = ${userId}::uuid
					AND user_location_zones.id = ANY(${uuidArraySql(locSoftDeletes)})
				RETURNING user_location_zones.id
			)
		`);
	}

	if (clzDeletes.length > 0) {
		const clzDelJson = JSON.stringify(
			clzDeletes.map((d) => ({
				course_id: d.courseId,
				preset_key: isPresetZoneId(d.targetId) ? extractPresetKey(d.targetId) : null,
				zone_id: isPresetZoneId(d.targetId) ? null : d.targetId
			}))
		);
		ctes.push(sql`
			course_loc_deletes AS (
				DELETE FROM course_location_zones
				USING jsonb_to_recordset(${clzDelJson}::jsonb) AS t(course_id uuid, preset_key text, zone_id uuid), ok
				WHERE course_location_zones.user_id = ${userId}::uuid
					AND course_location_zones.course_id = t.course_id
					AND (
						(t.preset_key IS NOT NULL AND course_location_zones.preset_key = t.preset_key)
						OR (t.zone_id IS NOT NULL AND course_location_zones.zone_id = t.zone_id)
					)
				RETURNING course_location_zones.course_id
			)
		`);
	}

	if (clzInserts.length > 0) {
		const clzInsJson = JSON.stringify(
			clzInserts.map((i) => ({
				course_id: i.courseId,
				preset_key: isPresetZoneId(i.targetId) ? extractPresetKey(i.targetId) : null,
				zone_id: isPresetZoneId(i.targetId) ? null : i.targetId
			}))
		);
		const zoneLiveCheck =
			locUpserts.length > 0
				? sql`(
						r.preset_key IS NOT NULL
						OR EXISTS (
							SELECT 1 FROM user_location_zones ulz
							WHERE ulz.id = r.zone_id AND ulz.user_id = ${userId}::uuid AND ulz.deleted_at IS NULL
						)
						OR EXISTS (SELECT 1 FROM loc_upserts lu WHERE lu.id = r.zone_id)
					)`
				: sql`(
						r.preset_key IS NOT NULL
						OR EXISTS (
							SELECT 1 FROM user_location_zones ulz
							WHERE ulz.id = r.zone_id AND ulz.user_id = ${userId}::uuid AND ulz.deleted_at IS NULL
						)
					)`;
		ctes.push(sql`
			course_loc_inserts AS (
				INSERT INTO course_location_zones (user_id, course_id, preset_key, zone_id)
				SELECT ${userId}::uuid, r.course_id, r.preset_key, r.zone_id
				FROM jsonb_to_recordset(${clzInsJson}::jsonb) AS r(
					course_id uuid, preset_key text, zone_id uuid
				)
				INNER JOIN courses c ON c.id = r.course_id
				INNER JOIN semesters s ON c.semester_id = s.id
				CROSS JOIN ok
				WHERE c.deleted_at IS NULL
					AND s.deleted_at IS NULL
					AND ${hasSemesterAccessSql(sql`s.user_id`, sql`s.id`, userId)}
					AND ${zoneLiveCheck}
				ON CONFLICT DO NOTHING
				RETURNING course_location_zones.course_id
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
	const { plan, scope } = planActivityStep(activity, direction, userId);
	const query = buildActivityStepSql(userId, activity, direction, plan, scope);
	const [row] = await executeCte<{ foreign_kind: string | null; foreign_id: string | null }>(
		executor,
		query
	);
	if (row?.foreign_kind) {
		throw forbidden(`Cannot write foreign ${row.foreign_kind}: ${row.foreign_id}`);
	}
}
