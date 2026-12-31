import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { clampThreshold, DEFAULT_PREFERENCES } from '$lib/preferences';
import { getDb } from '$lib/server/db';
import {
	classSchedules,
	courses,
	semesters,
	userCoursePreferences,
	type CourseRow
} from '$lib/server/db/schema';
import { DEFAULT_COURSE_COLOR } from '$lib/theme';
import type { RawCourseDTO } from '$lib/types';
import type { UndoableActivity } from '$lib/types/history';
import type { DayOfWeek } from '$lib/utils/calculations';
import { isValidUuid } from '$lib/utils/ids';
import { projectCourseOverrides } from '$lib/utils/sharedSemester';
import { logActivityCte, validateActivityId } from './activity';
import { forbidden, invalid, notFound } from './errors';
import { canEditCourseSql, requireAccessibleCourse } from './ownership';
import { repeatingScheduleRows, type RepeatingInput } from './schedule';
import { SemesterWrites } from './semester';
import {
	assertFoundAccess,
	assertFoundOwner,
	executeCte,
	executorFor,
	uuidArraySql,
	type Executor,
	type WriteContext
} from './shared';

const VALID_DAYS = new Set<DayOfWeek>(['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN']);
type CourseInsert = typeof courses.$inferInsert;
type WriteDefaults = NonNullable<WriteContext['defaults']>;

export interface CourseInput {
	id?: unknown;
	semesterId?: unknown;
	name?: unknown;
	description?: unknown;
	color?: unknown;
	iconSvg?: unknown;
	threshold?: unknown;
	odIsPresent?: unknown;
	schedules?: unknown;
}

const MAX_DESCRIPTION_LENGTH = 160;

export function normalizeCourseDescription(value: unknown): string | null {
	if (typeof value !== 'string') return null;
	const cleaned = value.trim().slice(0, MAX_DESCRIPTION_LENGTH).trim();
	return cleaned || null;
}

export interface CourseScope {
	userId: string;
	ownedSemesterIds: ReadonlySet<string>;
}

function trimmed(value: unknown, fallback: string): string {
	return typeof value === 'string' && value.trim() ? value.trim() : fallback;
}

function requireName(value: unknown): string {
	if (typeof value !== 'string' || !value.trim()) throw invalid('Course name is required.');
	return value.trim();
}

function threshold(value: unknown, fallback: number): string {
	return (
		typeof value === 'number' && Number.isFinite(value) ? clampThreshold(value) : fallback
	).toFixed(2);
}

function time(value: unknown): string | null {
	return typeof value === 'string' ? value : null;
}

function resolveDefaults(ctx: WriteContext): WriteDefaults {
	return {
		defaultThreshold: ctx.defaults?.defaultThreshold ?? DEFAULT_PREFERENCES.defaultThreshold,
		defaultOdIsPresent: ctx.defaults?.defaultOdIsPresent ?? DEFAULT_PREFERENCES.defaultOdIsPresent
	};
}

/** Shared row body for single and batched Course creation; ids are supplied by the caller. */
function courseValues(
	input: CourseInput,
	semesterId: string,
	name: string,
	defaults: WriteDefaults
): CourseInsert {
	return {
		semesterId,
		name,
		description: normalizeCourseDescription(input.description),
		color: trimmed(input.color, DEFAULT_COURSE_COLOR),
		iconSvg: trimmed(input.iconSvg, 'book-open'),
		threshold: threshold(input.threshold, defaults.defaultThreshold),
		odIsPresent:
			typeof input.odIsPresent === 'boolean' ? input.odIsPresent : defaults.defaultOdIsPresent
	};
}

/** Unknown weekdays are silently filtered; invalid row shapes are ignored. */
function repeatingSchedules(value: unknown): RepeatingInput[] {
	if (!Array.isArray(value)) return [];
	const result: RepeatingInput[] = [];
	for (const raw of value) {
		if (!raw || typeof raw !== 'object') continue;
		const item = raw as Record<string, unknown>;
		if (typeof item.day !== 'string' || !VALID_DAYS.has(item.day as DayOfWeek)) continue;
		result.push({
			...(isValidUuid(item.id) ? { id: item.id } : {}),
			day: item.day as DayOfWeek,
			startTime: time(item.startTime),
			endTime: time(item.endTime)
		});
	}
	return result;
}

/** The import Activity is untrusted JSON until it passes this check. */
function validateImportActivity(
	activity: UndoableActivity,
	semesterId: string,
	courseIds: readonly string[]
): void {
	if (!activity || activity.type !== 'COURSES_IMPORT') {
		throw invalid('Import Activity must be a COURSES_IMPORT.');
	}
	if (!isValidUuid(activity.id)) throw invalid('Import Activity must have a valid UUID id.');
	if (!isValidUuid(activity.semesterId) || activity.semesterId !== semesterId) {
		throw invalid('Import Activity semesterId must match the imported Semester.');
	}
	if (!Array.isArray(activity.courses)) {
		throw invalid('Import Activity must include Courses.');
	}
	const imported = new Set(courseIds);
	const recorded = new Set<string>();
	for (const course of activity.courses) {
		if (!course || !isValidUuid(course.id) || !imported.has(course.id)) {
			throw invalid('Import Activity Course ids must match the imported Courses.');
		}
		recorded.add(course.id);
	}
	if (recorded.size !== imported.size) {
		throw invalid('Import Activity Course ids must match the imported Courses.');
	}
}

interface RawCourseJson {
	id: string;
	semester_id: string;
	name: string;
	description: string | null;
	color: string;
	icon_svg: string | null;
	threshold: string;
	od_is_present: boolean;
	deleted_at: string | null;
	created_at: string;
}

function toCourseRow(raw: RawCourseJson): CourseRow {
	return {
		id: raw.id,
		semesterId: raw.semester_id,
		name: raw.name,
		description: raw.description ?? null,
		color: raw.color,
		iconSvg: raw.icon_svg,
		threshold: raw.threshold,
		odIsPresent: raw.od_is_present,
		deletedAt: raw.deleted_at ? new Date(raw.deleted_at) : null,
		createdAt: new Date(raw.created_at)
	};
}

function defaultLocationCtes(
	userId: string,
	courseTable: 'ins_course' | 'ins_courses',
	presetKey: string | null
) {
	const tableSql = courseTable === 'ins_course' ? sql`ins_course` : sql`ins_courses`;
	return sql`
		default_loc AS (
			SELECT
				${presetKey}::text AS preset_key,
				CASE
					WHEN ${presetKey}::text IS NULL THEN (
						SELECT z.id
						FROM user_location_zones z
						WHERE z.user_id = ${userId}::uuid AND z.deleted_at IS NULL
						ORDER BY z.created_at ASC, z.name ASC
						LIMIT 1
					)
					ELSE NULL::uuid
				END AS zone_id
		),
		ins_default_location AS (
			INSERT INTO course_location_zones (user_id, course_id, preset_key, zone_id)
			SELECT ${userId}::uuid, c.id, d.preset_key, d.zone_id
			FROM ${tableSql} c
			CROSS JOIN default_loc d
			WHERE d.preset_key IS NOT NULL OR d.zone_id IS NOT NULL
			ON CONFLICT DO NOTHING
			RETURNING id
		),
	`;
}

export const CourseWrites = {
	async create(input: CourseInput, ctx: WriteContext): Promise<{ course: CourseRow }> {
		const executor = executorFor(ctx);
		const name = requireName(input.name);
		validateActivityId(ctx.activity);
		const defaults = resolveDefaults(ctx);
		const values = courseValues(input, '', name, defaults);
		const schedules = repeatingSchedules(input.schedules);
		const courseId = isValidUuid(input.id) ? input.id : null;

		let semesterId: string | undefined =
			typeof input.semesterId === 'string' && input.semesterId ? input.semesterId : undefined;
		if (!semesterId) {
			const { activeSemesterId } = await SemesterWrites.ensureActive(ctx.userId, executor);
			if (!activeSemesterId) throw invalid('No active semester found.');
			semesterId = activeSemesterId;
		}
		if (!isValidUuid(semesterId)) throw notFound('Semester not found');

		const schedJson = JSON.stringify(
			schedules.map((slot) => ({
				id: slot.id ?? null,
				day: slot.day,
				start_time: slot.startTime,
				end_time: slot.endTime
			}))
		);

		const [row] = await executeCte<{ owner_id: string | null; course: RawCourseJson | null }>(
			executor,
			sql`
				WITH sem AS (
					SELECT id, user_id AS owner_id
					FROM semesters
					WHERE id = ${semesterId}::uuid AND deleted_at IS NULL
					LIMIT 1
				),
				auth AS (
					SELECT id AS semester_id FROM sem WHERE owner_id = ${ctx.userId}::uuid
				),
				ins_course AS (
					INSERT INTO courses (id, semester_id, name, description, color, icon_svg, threshold, od_is_present)
					SELECT
						COALESCE(${courseId}::uuid, gen_random_uuid()),
						semester_id,
						${values.name},
						${values.description},
						${values.color},
						${values.iconSvg},
						${values.threshold}::numeric(5,2),
						${values.odIsPresent}
					FROM auth
					RETURNING id, semester_id, name, description, color, icon_svg, threshold, od_is_present, deleted_at, created_at
				),
				ins_schedules AS (
					${schedules.length > 0
						? sql`
							INSERT INTO class_schedules (id, course_id, schedule_type, day, specific_date, start_time, end_time)
							SELECT
								COALESCE(r.id, gen_random_uuid()),
								c.id,
								'REPEATING'::schedule_type,
								r.day::day_of_week,
								NULL,
								NULLIF(r.start_time, '')::time,
								NULLIF(r.end_time, '')::time
							FROM jsonb_to_recordset(${schedJson}::jsonb) AS r(id uuid, day text, start_time text, end_time text)
							CROSS JOIN ins_course c
							RETURNING id
						`
						: sql`SELECT NULL::uuid AS id WHERE false`}
				),
				${defaultLocationCtes(
					ctx.userId,
					'ins_course',
					ctx.defaults?.defaultLocationPresetKey ?? null
				)}
				logged AS (${logActivityCte(ctx, 'ins_course')})
				SELECT
					(SELECT owner_id FROM sem) AS owner_id,
					(SELECT row_to_json(ins_course.*) FROM ins_course) AS course
			`
		);

		assertFoundOwner(row?.owner_id, ctx.userId, 'Semester');
		return { course: toCourseRow(row!.course!) };
	},

	/**
	 * Batched import: validate every Course first, then check Semester ownership and
	 * write all Courses, Schedules, and the Activity log in one atomic SQL CTE statement.
	 */
	async createMany(
		inputs: readonly CourseInput[],
		ctx: WriteContext,
		activity?: UndoableActivity
	): Promise<{ courses: { id: string }[] }> {
		if (inputs.length === 0) throw invalid('At least one Course is required.');
		const defaults = resolveDefaults(ctx);
		let semesterId: string | undefined;
		const courseRows: CourseInsert[] = [];
		const scheduleRows: ReturnType<typeof repeatingScheduleRows> = [];

		for (const [index, input] of inputs.entries()) {
			if (!isValidUuid(input.id)) {
				throw invalid(`Course ${index + 1} must have a valid UUID id.`);
			}
			const inputSemesterId = input.semesterId;
			if (typeof inputSemesterId !== 'string' || !inputSemesterId) {
				throw invalid(`Course ${index + 1} must have a semesterId.`);
			}
			if (semesterId === undefined) semesterId = inputSemesterId;
			else if (inputSemesterId !== semesterId) {
				throw invalid('All imported Courses must belong to the same Semester.');
			}
			const name = requireName(input.name);
			const schedules = repeatingSchedules(input.schedules).map((slot, slotIndex) => {
				if (!isValidUuid(slot.id)) {
					throw invalid(`Schedule ${slotIndex + 1} of Course ${index + 1} must have a valid UUID id.`);
				}
				return { ...slot, id: slot.id };
			});
			courseRows.push({ id: input.id, ...courseValues(input, semesterId, name, defaults) });
			scheduleRows.push(...repeatingScheduleRows(input.id, schedules));
		}
		const targetSemesterId = semesterId;
		if (typeof targetSemesterId !== 'string') throw invalid('A semesterId is required.');
		if (activity) {
			validateImportActivity(activity, targetSemesterId, courseRows.map((row) => row.id as string));
		}
		if (!isValidUuid(targetSemesterId)) throw notFound('Semester not found');

		const coursesJson = JSON.stringify(
			courseRows.map((row) => ({
				id: row.id,
				name: row.name,
				description: row.description ?? null,
				color: row.color,
				icon_svg: row.iconSvg,
				threshold: row.threshold,
				od_is_present: row.odIsPresent
			}))
		);
		const schedJson = JSON.stringify(
			scheduleRows.map((row) => ({
				id: row.id,
				course_id: row.courseId,
				day: row.day,
				start_time: row.startTime,
				end_time: row.endTime
			}))
		);

		const [row] = await executeCte<{ owner_id: string | null; ids: string[] | null }>(
			executorFor(ctx),
			sql`
				WITH sem AS (
					SELECT id, user_id AS owner_id
					FROM semesters
					WHERE id = ${targetSemesterId}::uuid AND deleted_at IS NULL
					LIMIT 1
				),
				auth AS (
					SELECT id AS semester_id FROM sem WHERE owner_id = ${ctx.userId}::uuid
				),
				ins_courses AS (
					INSERT INTO courses (id, semester_id, name, description, color, icon_svg, threshold, od_is_present)
					SELECT r.id, auth.semester_id, r.name, r.description, r.color, r.icon_svg, r.threshold, r.od_is_present
					FROM jsonb_to_recordset(${coursesJson}::jsonb) AS r(
						id uuid, name text, description text, color text, icon_svg text, threshold numeric(5,2), od_is_present boolean
					)
					CROSS JOIN auth
					RETURNING id
				),
				ins_schedules AS (
					${scheduleRows.length > 0
						? sql`
							INSERT INTO class_schedules (id, course_id, schedule_type, day, specific_date, start_time, end_time)
							SELECT r.id, r.course_id, 'REPEATING'::schedule_type, r.day::day_of_week, NULL, NULLIF(r.start_time, '')::time, NULLIF(r.end_time, '')::time
							FROM jsonb_to_recordset(${schedJson}::jsonb) AS r(
								id uuid, course_id uuid, day text, start_time text, end_time text
							)
							WHERE r.course_id IN (SELECT id FROM ins_courses)
							RETURNING id
						`
						: sql`SELECT NULL::uuid AS id WHERE false`}
				),
				${defaultLocationCtes(
					ctx.userId,
					'ins_courses',
					ctx.defaults?.defaultLocationPresetKey ?? null
				)}
				logged AS (${logActivityCte(ctx, 'auth', activity)})
				SELECT
					(SELECT owner_id FROM sem) AS owner_id,
					COALESCE((SELECT json_agg(id) FROM ins_courses), '[]'::json) AS ids
			`
		);

		assertFoundOwner(row?.owner_id, ctx.userId, 'Semester');
		return { courses: (row?.ids ?? []).map((id) => ({ id })) };
	},

	async update(id: string, input: CourseInput, ctx: WriteContext): Promise<void> {
		if (!isValidUuid(id)) throw notFound('Course not found');
		validateActivityId(ctx.activity);
		const executor = executorFor(ctx);
		const hasSchedules = Array.isArray(input.schedules);
		const schedules = repeatingSchedules(input.schedules);
		const providedSchedIds = schedules.flatMap((item) => (item.id ? [item.id] : []));
		const normalizedSchedules = schedules.map((item) => ({
			id: item.id ?? crypto.randomUUID(),
			day: item.day,
			start_time: item.startTime,
			end_time: item.endTime
		}));
		const keptSchedIds = normalizedSchedules.map((item) => item.id);
		const schedJson = JSON.stringify(normalizedSchedules);

		const namePatch = typeof input.name === 'string' && input.name.trim() ? input.name.trim() : null;
		const hasDescriptionPatch = input.description !== undefined;
		const descriptionPatch = normalizeCourseDescription(input.description);
		const colorPatch =
			typeof input.color === 'string' && input.color.trim() ? input.color.trim() : null;
		const iconPatch =
			typeof input.iconSvg === 'string' && input.iconSvg.trim() ? input.iconSvg.trim() : null;
		const thresholdPatch =
			typeof input.threshold === 'number' && Number.isFinite(input.threshold)
				? clampThreshold(input.threshold).toFixed(2)
				: null;
		const odIsPresentPatch = typeof input.odIsPresent === 'boolean' ? input.odIsPresent : null;
		const nowIso = new Date().toISOString();

		const [row] = await executeCte<{
			owner_id: string | null;
			can_edit?: boolean | null;
			foreign_sched_id: string | null;
		}>(
			executor,
			sql`
				WITH target AS (
					SELECT c.id AS course_id, s.id AS semester_id, s.user_id AS owner_id,
						${canEditCourseSql(sql`s.user_id`, sql`s.is_shared`, sql`s.id`, sql`c.id`, ctx.userId)} AS can_edit
					FROM courses c
					INNER JOIN semesters s ON c.semester_id = s.id
					WHERE c.id = ${id}::uuid
						AND c.deleted_at IS NULL
						AND s.deleted_at IS NULL
					LIMIT 1
				),
				foreign_sched AS (
					${providedSchedIds.length > 0
						? sql`
							SELECT cs.id
							FROM class_schedules cs
							INNER JOIN courses c ON cs.course_id = c.id
							INNER JOIN semesters s ON c.semester_id = s.id
							WHERE cs.id = ANY(${uuidArraySql(providedSchedIds)})
								AND NOT ${canEditCourseSql(sql`s.user_id`, sql`s.is_shared`, sql`s.id`, sql`c.id`, ctx.userId)}
							LIMIT 1
						`
						: sql`SELECT NULL::uuid AS id WHERE false`}
				),
				authorized AS (
					SELECT course_id, semester_id
					FROM target
					WHERE (owner_id = ${ctx.userId}::uuid OR can_edit)
						AND NOT EXISTS (SELECT 1 FROM foreign_sched)
				),
				upd_course AS (
					UPDATE courses
					SET name = COALESCE(${namePatch}, courses.name),
						description = CASE WHEN ${hasDescriptionPatch} THEN ${descriptionPatch} ELSE courses.description END,
						color = COALESCE(${colorPatch}, courses.color),
						icon_svg = COALESCE(${iconPatch}, courses.icon_svg),
						threshold = COALESCE(${thresholdPatch}::numeric(5,2), courses.threshold),
						od_is_present = COALESCE(${odIsPresentPatch}::boolean, courses.od_is_present)
					FROM authorized
					WHERE courses.id = authorized.course_id
						AND courses.semester_id = authorized.semester_id
					RETURNING courses.id
				),
				clear_personal_overrides AS (
					UPDATE user_course_preferences
					SET custom_name = NULL,
						custom_color = NULL,
						custom_icon_svg = NULL,
						custom_threshold = NULL,
						custom_od_is_present = NULL,
						updated_at = ${nowIso}::timestamptz
					FROM authorized
					WHERE user_course_preferences.user_id = ${ctx.userId}::uuid
						AND user_course_preferences.course_id = authorized.course_id
				),
				upsert_sched AS (
					${hasSchedules && normalizedSchedules.length > 0
						? sql`
							INSERT INTO class_schedules (id, course_id, schedule_type, day, specific_date, start_time, end_time, deleted_at)
							SELECT
								r.id,
								a.course_id,
								'REPEATING'::schedule_type,
								r.day::day_of_week,
								NULL,
								NULLIF(r.start_time, '')::time,
								NULLIF(r.end_time, '')::time,
								NULL
							FROM jsonb_to_recordset(${schedJson}::jsonb) AS r(id uuid, day text, start_time text, end_time text)
							CROSS JOIN authorized a
							ON CONFLICT (id) DO UPDATE
								SET day = EXCLUDED.day,
									start_time = EXCLUDED.start_time,
									end_time = EXCLUDED.end_time,
									deleted_at = NULL
								WHERE class_schedules.course_id IN (SELECT course_id FROM authorized)
							RETURNING id
						`
						: sql`SELECT NULL::uuid AS id WHERE false`}
				),
				del_sched AS (
					${hasSchedules
						? sql`
							UPDATE class_schedules
							SET deleted_at = ${nowIso}::timestamptz
							FROM authorized
							WHERE class_schedules.course_id = authorized.course_id
								AND class_schedules.schedule_type = 'REPEATING'
								AND class_schedules.deleted_at IS NULL
								AND NOT (class_schedules.id = ANY(${uuidArraySql(keptSchedIds)}))
							RETURNING class_schedules.id
						`
						: sql`SELECT NULL::uuid AS id WHERE false`}
				),
				logged AS (${logActivityCte(ctx, 'authorized')})
				SELECT
					(SELECT owner_id FROM target) AS owner_id,
					(SELECT can_edit FROM target) AS can_edit,
					(SELECT id FROM foreign_sched) AS foreign_sched_id
			`
		);

		assertFoundAccess(row?.owner_id, Boolean(row?.can_edit), 'Course');
		if (row?.foreign_sched_id) {
			throw forbidden(`Cannot write foreign Schedule: ${row.foreign_sched_id}`);
		}
	},

	async remove(id: string, ctx: WriteContext): Promise<void> {
		if (!isValidUuid(id)) throw notFound('Course not found');
		validateActivityId(ctx.activity);
		const executor = executorFor(ctx);
		const nowIso = new Date().toISOString();

		const [row] = await executeCte<{ owner_id: string | null }>(
			executor,
			sql`
				WITH target AS (
					SELECT c.id AS course_id, s.id AS semester_id, s.user_id AS owner_id
					FROM courses c
					INNER JOIN semesters s ON c.semester_id = s.id
					WHERE c.id = ${id}::uuid
						AND c.deleted_at IS NULL
						AND s.deleted_at IS NULL
					LIMIT 1
				),
				authorized AS (
					SELECT course_id, semester_id FROM target WHERE owner_id = ${ctx.userId}::uuid
				),
				del_course AS (
					UPDATE courses
					SET deleted_at = ${nowIso}::timestamptz
					FROM authorized
					WHERE courses.id = authorized.course_id
						AND courses.semester_id = authorized.semester_id
					RETURNING courses.id
				),
				del_schedules AS (
					UPDATE class_schedules
					SET deleted_at = ${nowIso}::timestamptz
					FROM authorized
					WHERE class_schedules.course_id = authorized.course_id
				),
				del_records AS (
					UPDATE attendance_records
					SET deleted_at = ${nowIso}::timestamptz,
						updated_at = ${nowIso}::timestamptz
					FROM authorized
					WHERE attendance_records.course_id = authorized.course_id
				),
				logged AS (${logActivityCte(ctx, 'authorized')})
				SELECT (SELECT owner_id FROM target) AS owner_id
			`
		);

		assertFoundOwner(row?.owner_id, ctx.userId, 'Course');
	},

	/** Per-domain primitives used by the Activities module. */
	async upsert(
		executor: Executor,
		target: RawCourseDTO,
		scope: CourseScope
	): Promise<void> {
		const values = {
			name: target.name,
			description: normalizeCourseDescription(target.description),
			color: target.color,
			iconSvg: target.iconSvg ?? 'book-open',
			threshold: Number(target.threshold ?? 75).toFixed(2),
			odIsPresent: target.odIsPresent,
			deletedAt: null
		};
		await executor
			.insert(courses)
			.values({
				id: target.id,
				semesterId: target.semesterId,
				...values
			})
			.onConflictDoUpdate({
				target: courses.id,
				set: values,
				where: inArray(courses.semesterId, [...scope.ownedSemesterIds])
			});
	},

	async softDelete(
		executor: Executor,
		ids: string[],
		scope: CourseScope
	): Promise<void> {
		if (ids.length === 0 || scope.ownedSemesterIds.size === 0) return;
		await executor
			.update(courses)
			.set({ deletedAt: new Date() })
			.where(
				and(
					inArray(courses.id, ids),
					inArray(courses.semesterId, [...scope.ownedSemesterIds])
				)
			);
	},

	async rejectForeignIds(executor: Executor, userId: string, ids: string[]): Promise<void> {
		if (ids.length === 0) return;
		const foreign = (
			await executor
				.select({ id: courses.id })
				.from(courses)
				.innerJoin(semesters, eq(courses.semesterId, semesters.id))
				.where(
					and(
						inArray(courses.id, ids),
						sql`NOT ${canEditCourseSql(semesters.userId, semesters.isShared, semesters.id, courses.id, userId)}`
					)
				)
		)[0];
		if (foreign) throw forbidden(`Cannot write foreign Course: ${foreign.id}`);
	},

	async updateUserPreferences(
		courseId: string,
		userId: string,
		input: {
			hidden?: unknown;
			name?: unknown;
			color?: unknown;
			iconSvg?: unknown;
			threshold?: unknown;
			odIsPresent?: unknown;
			resetCustomizations?: unknown;
		},
		executor: Executor = getDb()
	): Promise<{ course: RawCourseDTO }> {
		if (!isValidUuid(courseId)) throw notFound('Course not found');

		const { course, isOwner, isAdmin } = await requireAccessibleCourse(userId, courseId, executor);
		const row = { course };

		const [existingPref] = await executor
			.select()
			.from(userCoursePreferences)
			.where(
				and(
					eq(userCoursePreferences.userId, userId),
					eq(userCoursePreferences.courseId, courseId)
				)
			)
			.limit(1);

		const hidden =
			typeof input.hidden === 'boolean' ? input.hidden : (existingPref?.hidden ?? false);
		const reset = input.resetCustomizations === true;

		let customName = reset ? null : (existingPref?.customName ?? null);
		if (!reset && input.name !== undefined) {
			if (input.name === null || input.name === '') {
				customName = null;
			} else if (typeof input.name === 'string' && input.name.trim()) {
				customName = input.name.trim().slice(0, 60);
			} else {
				throw invalid('Course name must be a non-empty string.');
			}
		}

		let customColor = reset ? null : (existingPref?.customColor ?? null);
		if (!reset && input.color !== undefined) {
			customColor =
				typeof input.color === 'string' && input.color.trim() ? input.color.trim() : null;
		}

		let customIconSvg = reset ? null : (existingPref?.customIconSvg ?? null);
		if (!reset && input.iconSvg !== undefined) {
			customIconSvg =
				typeof input.iconSvg === 'string' && input.iconSvg.trim()
					? input.iconSvg.trim()
					: null;
		}

		let customThreshold = reset ? null : (existingPref?.customThreshold ?? null);
		if (!reset && input.threshold !== undefined) {
			if (input.threshold === null) {
				customThreshold = null;
			} else if (typeof input.threshold === 'number' && Number.isFinite(input.threshold)) {
				customThreshold = clampThreshold(input.threshold).toFixed(2);
			} else {
				throw invalid('Threshold must be a valid number.');
			}
		}

		let customOdIsPresent = reset ? null : (existingPref?.customOdIsPresent ?? null);
		if (!reset && input.odIsPresent !== undefined) {
			if (input.odIsPresent === null) {
				customOdIsPresent = null;
			} else if (typeof input.odIsPresent === 'boolean') {
				customOdIsPresent = input.odIsPresent;
			} else {
				throw invalid('odIsPresent must be a boolean.');
			}
		}

		const now = new Date();
		await executor
			.insert(userCoursePreferences)
			.values({
				userId,
				courseId,
				hidden,
				customName,
				customColor,
				customIconSvg,
				customThreshold,
				customOdIsPresent,
				updatedAt: now
			})
			.onConflictDoUpdate({
				target: [userCoursePreferences.userId, userCoursePreferences.courseId],
				set: {
					hidden,
					customName,
					customColor,
					customIconSvg,
					customThreshold,
					customOdIsPresent,
					updatedAt: now
				}
			});

		const schedRows = await executor
			.select()
			.from(classSchedules)
			.where(and(eq(classSchedules.courseId, courseId), isNull(classSchedules.deletedAt)))
			.orderBy(asc(classSchedules.startTime), asc(classSchedules.id));

		const projected = projectCourseOverrides(row.course, {
			hidden,
			customName,
			customColor,
			customIconSvg,
			customThreshold,
			customOdIsPresent
		});

		return {
			course: {
				id: row.course.id,
				semesterId: row.course.semesterId,
				description: row.course.description ?? null,
				...projected,
				canEditShared: isOwner || isAdmin,
				schedules: schedRows.map((s) => ({
					id: s.id,
					courseId: s.courseId,
					scheduleType: s.scheduleType,
					day: s.day,
					specificDate: s.specificDate,
					startTime: s.startTime,
					endTime: s.endTime
				}))
			}
		};
	}
};
