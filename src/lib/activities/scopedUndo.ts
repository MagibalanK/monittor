import { capturePushedActivityId } from '$lib/stores/history';
import type { UndoableActivity } from '$lib/types/history';
import { canUndoActivityInStack } from './key';

/**
 * Filters temporary local action IDs to those still live and non-conflicting
 * in the global undo stack (and active semester when provided).
 */
export function resolveActiveScopedUndoIds(
	trackedIds: readonly string[],
	undoStack: readonly UndoableActivity[],
	semesterId?: string | null
): string[] {
	if (trackedIds.length === 0 || undoStack.length === 0) return [];
	const byId = new Map(undoStack.map((entry) => [entry.id, entry]));
	const active: string[] = [];

	for (const id of trackedIds) {
		const entry = byId.get(id);
		if (!entry) continue;
		if (semesterId && 'semesterId' in entry && entry.semesterId !== semesterId) continue;
		if (!canUndoActivityInStack(id, undoStack)) continue;
		active.push(id);
	}

	return active;
}

/** Runs `work` and appends any newly pushed global Activity id to the local stack. */
export function recordScopedPush(trackedIds: string[], work: () => void): string[] {
	const pushedId = capturePushedActivityId(work);
	if (!pushedId) return trackedIds;
	return [...trackedIds, pushedId];
}

/** Pops and undoes the latest active local Activity via `onUndoActivity`. */
export function undoLatestScopedActivity(
	trackedIds: string[],
	activeIds: readonly string[],
	onUndoActivity?: (activityId: string) => boolean | void
): string[] {
	const targetId = activeIds.at(-1);
	if (!targetId || !onUndoActivity) return trackedIds;
	const result = onUndoActivity(targetId);
	if (result === false) return trackedIds;
	return trackedIds.filter((id) => id !== targetId);
}
