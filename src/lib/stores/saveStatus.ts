import { writable } from 'svelte/store';

export type SaveIndicatorStatus = 'saved' | 'saving' | 'error';

export interface SaveStatusState {
	status: SaveIndicatorStatus;
	pendingCount: number;
	errorMessage: string | null;
}

const initialState: SaveStatusState = {
	status: 'saved',
	pendingCount: 0,
	errorMessage: null
};

export const saveStatus = writable<SaveStatusState>(initialState);

let pendingCount = 0;
let persistedError: string | null = null;
let queueTail: Promise<void> = Promise.resolve();

function emitState() {
	if (persistedError) {
		saveStatus.set({
			status: 'error',
			pendingCount,
			errorMessage: persistedError
		});
		return;
	}

	saveStatus.set({
		status: pendingCount > 0 ? 'saving' : 'saved',
		pendingCount,
		errorMessage: null
	});
}

/**
 * Enqueues a database persistence task in strict FIFO order without blocking UI interaction.
 * Immediately marks global save state as "Saving.." and transitions to "Saved" when the queue drains.
 * Once a DB error occurs, error state persists until page refresh or explicit reset.
 */
export function enqueueDbSave(task: () => Promise<unknown>): void {
	pendingCount += 1;
	emitState();

	queueTail = queueTail.then(async () => {
		try {
			await task();
		} catch (err) {
			if (!persistedError) {
				persistedError =
					err instanceof Error ? err.message : 'Unable to save changes to the database.';
			}
		} finally {
			pendingCount = Math.max(0, pendingCount - 1);
			emitState();
		}
	});
}

export function resetSaveError() {
	persistedError = null;
	emitState();
}
