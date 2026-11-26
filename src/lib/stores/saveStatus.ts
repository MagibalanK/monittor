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

/** Below the postgres pool max of 10, so a burst of saves cannot exhaust it. */
export const MAX_CONCURRENT_SAVES = 6;

interface SaveJob {
	task: () => Promise<unknown>;
	/** Resources exclusively written by this job (blocks readers and writers). */
	writeKeys: string[];
	/** Parent resources this job requires to exist (allows concurrent readers, blocks writers). */
	readKeys: string[];
	/** A whole-state operation: it waits for all active saves and runs alone. */
	exclusive: boolean;
}

let pendingCount = 0;
let persistedError: string | null = null;
let activeSaves = 0;
let exclusiveActive = false;
const queue: SaveJob[] = [];
const activeWriteKeys = new Set<string>();
const activeReadCounts = new Map<string, number>();

function acquireReadKey(key: string) {
	activeReadCounts.set(key, (activeReadCounts.get(key) ?? 0) + 1);
}

function releaseReadKey(key: string) {
	const next = (activeReadCounts.get(key) ?? 0) - 1;
	if (next <= 0) activeReadCounts.delete(key);
	else activeReadCounts.set(key, next);
}

function normaliseKeys(keys: string | string[] | undefined): string[] {
	if (keys === undefined) return [];
	const values = typeof keys === 'string' ? [keys] : keys;
	return [...new Set(values)];
}

function emitState() {
	if (persistedError !== null) {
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
 * Starts the earliest eligible enqueued job, up to MAX_CONCURRENT_SAVES.
 * A job is eligible only when every one of its keys is free. Blocked jobs are
 * skipped rather than head-of-line blocking later eligible jobs, so a pending
 * write to one resource cannot starve an unrelated save. An exclusive job
 * waits for all active saves to drain and, while it runs, no other job starts.
 */
function startReadyJobs() {
	while (activeSaves < MAX_CONCURRENT_SAVES && queue.length > 0) {
		if (exclusiveActive) return;

		const blockedWriteKeys = new Set(activeWriteKeys);
		const blockedReadKeys = new Set(activeReadCounts.keys());
		let index = -1;

		for (let i = 0; i < queue.length; i += 1) {
			const job = queue[i];
			if (job.exclusive) {
				// It cannot start yet, and jobs behind it must not keep arriving
				// and postponing it indefinitely.
				if (activeSaves > 0) return;
				index = i;
				break;
			}
			const writeBlocked = job.writeKeys.some(
				(key) => blockedWriteKeys.has(key) || blockedReadKeys.has(key)
			);
			const readBlocked = job.readKeys.some((key) => blockedWriteKeys.has(key));
			if (!writeBlocked && !readBlocked) {
				index = i;
				break;
			}
			// Keep FIFO order per conflicting key while letting unrelated jobs proceed.
			for (const key of job.writeKeys) blockedWriteKeys.add(key);
			for (const key of job.readKeys) blockedReadKeys.add(key);
		}
		if (index === -1) return;

		const [job] = queue.splice(index, 1);
		if (job.exclusive) {
			exclusiveActive = true;
		} else {
			for (const key of job.writeKeys) activeWriteKeys.add(key);
			for (const key of job.readKeys) acquireReadKey(key);
		}
		activeSaves += 1;
		void runSave(job);
	}
}

async function runSave(job: SaveJob) {
	try {
		await job.task();
	} catch (err) {
		if (persistedError === null) {
			persistedError =
				err instanceof Error ? err.message : 'Unable to save changes to the database.';
		}
	} finally {
		activeSaves = Math.max(0, activeSaves - 1);
		if (job.exclusive) {
			exclusiveActive = false;
		} else {
			for (const key of job.writeKeys) activeWriteKeys.delete(key);
			for (const key of job.readKeys) releaseReadKey(key);
		}
		pendingCount = Math.max(0, pendingCount - 1);
		emitState();
		startReadyJobs();
	}
}

/**
 * Enqueues a database persistence task without blocking UI interaction.
 * Immediately marks global save state as "Saving.." and transitions to "Saved"
 * when every task drains. Write keys require exclusive access to a resource,
 * while read keys allow concurrent saves sharing a parent resource while
 * serialising against parent writes. Pass `exclusive: true` for whole-state
 * operations such as "Undo today". Once a DB error occurs, error state persists
 * until page refresh or explicit reset.
 */
export function enqueueDbSave(
	task: () => Promise<unknown>,
	keys?: string | string[],
	exclusive = false,
	readKeys?: string | string[]
): void {
	pendingCount += 1;
	emitState();

	const writeKeys = normaliseKeys(keys);
	const writeSet = new Set(writeKeys);
	const normalizedReadKeys = normaliseKeys(readKeys).filter((key) => !writeSet.has(key));
	queue.push({ task, writeKeys, readKeys: normalizedReadKeys, exclusive });
	startReadyJobs();
}

export function resetSaveError() {
	persistedError = null;
	emitState();
}
