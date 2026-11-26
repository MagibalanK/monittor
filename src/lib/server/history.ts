import { and, desc, eq, gte, inArray } from 'drizzle-orm';
import { Activities } from '$lib/activities';
import { createServerActivitiesAdapter } from '$lib/activities/server';
import { applyActivityStep } from './activityStep';
import type { ActivityDirection, UndoableActivity } from '$lib/types/history';
import { getDb } from './db';
import { activityLogs } from './db/schema';
import { purgeExpiredSoftDeletes } from './maintenance';
import { SemesterWrites } from './writes/semester';

export { recordActivityLog } from './activityLog';

export async function applyHistoryStep(
	userId: string,
	activity: UndoableActivity,
	direction: ActivityDirection
) {
	await applyActivityStep(userId, activity, direction);
}

export async function undoAllTodayChanges(userId: string, dayStart: Date) {
	const db = getDb();
	let activities: UndoableActivity[] = [];
	let activeSemesterId: string | null = null;

	await db.transaction(async (tx) => {
		const logs = await tx
			.select()
			.from(activityLogs)
			.where(
				and(
					eq(activityLogs.userId, userId),
					eq(activityLogs.undone, false),
					gte(activityLogs.createdAt, dayStart)
				)
			)
			.orderBy(desc(activityLogs.createdAt));

		if (logs.length > 0) {
			const adapter = createServerActivitiesAdapter({ userId, executor: tx });
			let state = await adapter.load();
			for (const row of logs) {
				state = Activities.apply(state, row.payload as unknown as UndoableActivity, 'undo', userId);
			}
			await adapter.commit(state);

			await tx
				.update(activityLogs)
				.set({ undone: true })
				.where(
					and(
						eq(activityLogs.userId, userId),
						inArray(
							activityLogs.id,
							logs.map((row) => row.id)
						)
					)
				);
			activities = logs.map((row) => row.payload as unknown as UndoableActivity);
		}

		({ activeSemesterId } = await SemesterWrites.ensureActive(userId, tx));
	});

	await purgeExpiredSoftDeletes(userId, dayStart);

	return { activities, activeSemesterId };
}
