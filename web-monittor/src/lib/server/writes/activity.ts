import { sql, type SQL } from 'drizzle-orm';
import { error } from '@sveltejs/kit';
import type { UndoableActivity } from '$lib/types/history';
import { isValidUuid } from '$lib/utils/ids';
import { recordActivityLog } from '../activityLog';
import { invalid } from './errors';
import type { Executor, WriteContext } from './shared';

export type ActivityType = UndoableActivity['type'];

/** The only Activity types each write route may fold into its transaction. */
export const ATTENDANCE_ACTIVITY_TYPES: readonly ActivityType[] = [
	'ATTENDANCE',
	'DAY_BULK_ATTENDANCE',
	'HOLIDAYS',
	'RESCHEDULE',
	'COMP_ADD',
	'COMP_DELETE'
];
export const NOTE_ACTIVITY_TYPES: readonly ActivityType[] = ['CLASS_NOTE'];
export const DAY_NOTE_ACTIVITY_TYPES: readonly ActivityType[] = ['DAY_NOTE'];
export const COURSE_ACTIVITY_TYPES: readonly ActivityType[] = [
	'COURSE_CREATE',
	'COURSE_UPDATE',
	'COURSE_DELETE'
];
export const COURSES_IMPORT_ACTIVITY_TYPES: readonly ActivityType[] = ['COURSES_IMPORT'];
export const SCHEDULE_ACTIVITY_TYPES: readonly ActivityType[] = ['COMP_ADD', 'COMP_DELETE'];
export const SEMESTER_ACTIVITY_TYPES: readonly ActivityType[] = [
	'SEMESTER_CREATE',
	'SEMESTER_UPDATE',
	'SEMESTER_ACTIVATE',
	'SEMESTER_DELETE'
];
export const LOCATION_ACTIVITY_TYPES: readonly ActivityType[] = [
	'LOCATION_ZONE_CREATE',
	'LOCATION_ZONE_UPDATE',
	'LOCATION_ZONE_DELETE',
	'COURSE_LOCATION_ZONES_UPDATE'
];

/**
 * An untrusted Activity from a write body is accepted only when its type matches
 * the route. Called before any domain read or write so a mismatch is a typed 400.
 */
export function parseActivity(
	activity: unknown,
	allowed: readonly ActivityType[]
): UndoableActivity | undefined {
	if (activity === undefined || activity === null) return undefined;
	if (typeof activity !== 'object') throw error(400, 'Activity must be an object.');
	const type = (activity as { type?: unknown }).type;
	if (typeof type !== 'string' || !allowed.includes(type as ActivityType)) {
		throw error(400, `Activity type must be one of: ${allowed.join(', ')}.`);
	}
	if (!isValidUuid((activity as { id?: unknown }).id)) {
		throw error(400, 'Activity must have a valid UUID id.');
	}
	return activity as UndoableActivity;
}

/**
 * Fold the Activity log into the caller's existing transaction: no savepoint is
 * opened and the conflict update stays scoped to the owner in recordActivityLog.
 */
export async function logActivity(
	ctx: WriteContext,
	tx: Executor,
	activity: UndoableActivity | undefined = ctx.activity
): Promise<void> {
	if (!activity) return;
	if (!isValidUuid(activity.id)) throw invalid('Activity must have a valid UUID id.');
	await recordActivityLog(ctx.userId, activity, undefined, tx);
}

/** Validates an optional forward Activity synchronously before issuing a CTE write. */
export function validateActivityId(activity: UndoableActivity | undefined): void {
	if (activity && !isValidUuid(activity.id)) {
		throw invalid('Activity must have a valid UUID id.');
	}
}

/**
 * Emits a CTE body that persists the forward Activity once when `sourceCte`
 * produces at least one row, keeping conflict updates scoped to `ctx.userId`.
 */
export function logActivityCte(
	ctx: WriteContext,
	sourceCte: string,
	activity: UndoableActivity | undefined = ctx.activity,
	payloadExpr?: SQL
): SQL {
	if (!activity) return sql`SELECT NULL::uuid AS id WHERE false`;
	validateActivityId(activity);
	const semesterId =
		'semesterId' in activity && isValidUuid(activity.semesterId) ? activity.semesterId : null;
	const payload = payloadExpr ?? sql`${JSON.stringify(activity)}::jsonb`;

	return sql`
		INSERT INTO activity_logs (id, user_id, action_type, semester_id, payload, undone)
		SELECT
			${activity.id}::uuid,
			${ctx.userId}::uuid,
			${activity.type},
			${semesterId}::uuid,
			${payload},
			false
		FROM (SELECT 1 FROM ${sql.raw(sourceCte)} LIMIT 1) AS _activity_guard
		ON CONFLICT (id) DO UPDATE
			SET payload = EXCLUDED.payload,
				undone = false
			WHERE activity_logs.user_id = ${ctx.userId}::uuid
		RETURNING id
	`;
}
