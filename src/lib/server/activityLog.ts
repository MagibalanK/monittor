import { eq } from 'drizzle-orm';
import type { UndoableActivity } from '$lib/types/history';
import { isValidUuid } from '$lib/utils/ids';
import { getDb } from './db';
import { activityLogs } from './db/schema';
import type { Executor } from './writes/shared';

/**
 * Persist the forward record of an Activity. An explicit executor lets a write
 * module fold this insert into its own transaction; otherwise the default DB
 * handle is used. The conflict target id is client-supplied, so the update is
 * always scoped to the owner.
 */
export async function recordActivityLog(
	userId: string,
	activity: UndoableActivity,
	_dayStart?: Date,
	executor: Executor = getDb()
) {
	const semesterId =
		'semesterId' in activity && isValidUuid(activity.semesterId) ? activity.semesterId : null;

	await executor
		.insert(activityLogs)
		.values({
			id: isValidUuid(activity.id) ? activity.id : undefined,
			userId,
			actionType: activity.type,
			semesterId,
			payload: activity as unknown as Record<string, unknown>,
			undone: false
		})
		.onConflictDoUpdate({
			target: activityLogs.id,
			set: {
				payload: activity as unknown as Record<string, unknown>,
				undone: false
			},
			where: eq(activityLogs.userId, userId)
		});
}
