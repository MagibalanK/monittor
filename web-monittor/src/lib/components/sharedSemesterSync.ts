import type { SemesterDTO } from '$lib/types';

export const SYNC_POLL_INTERVAL_MS = 15_000;
export const SYNC_FOCUS_COOLDOWN_MS = 5_000;

export interface SharedSemesterSyncOptions {
	getActiveSemester: () => SemesterDTO | null;
	isEnabled: () => boolean;
	getPendingSaveCount: () => number;
	fetchVersion: (semesterId: string) => Promise<number>;
	onVersionChanged: (semesterId: string, remoteVersion: number) => Promise<void>;
	onAccessLost: (semesterId: string) => Promise<void> | void;
	intervalMs?: number;
	focusCooldownMs?: number;
	isDocumentVisible?: () => boolean;
	isOnline?: () => boolean;
	now?: () => number;
}

export interface SharedSemesterSyncController {
	start: () => void;
	stop: () => void;
	checkNow: (options?: { respectCooldown?: boolean }) => Promise<void>;
	setKnownVersion: (semesterId: string, version: number | undefined) => void;
}

function isNotFoundError(err: unknown): boolean {
	return Boolean(err && typeof err === 'object' && 'status' in err && (err as { status?: unknown }).status === 404);
}

export function createSharedSemesterSync(
	options: SharedSemesterSyncOptions
): SharedSemesterSyncController {
	const {
		getActiveSemester,
		isEnabled,
		getPendingSaveCount,
		fetchVersion,
		onVersionChanged,
		onAccessLost,
		intervalMs = SYNC_POLL_INTERVAL_MS,
		focusCooldownMs = SYNC_FOCUS_COOLDOWN_MS,
		isDocumentVisible = () =>
			typeof document === 'undefined' ? true : document.visibilityState === 'visible',
		isOnline = () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false),
		now = () => Date.now()
	} = options;

	const knownVersions = new Map<string, number>();
	let inFlight = false;
	let lastCheckAt = 0;
	let timer: ReturnType<typeof setInterval> | null = null;
	let started = false;

	function setKnownVersion(semesterId: string, version: number | undefined) {
		if (typeof version === 'number' && Number.isFinite(version)) {
			knownVersions.set(semesterId, version);
		}
	}

	async function checkNow(callOptions?: { respectCooldown?: boolean }): Promise<void> {
		if (inFlight) return;
		if (!isEnabled()) return;
		if (!isDocumentVisible() || !isOnline()) return;
		if (getPendingSaveCount() > 0) return;

		const sem = getActiveSemester();
		if (!sem || !sem.isShared) return;

		if (callOptions?.respectCooldown && now() - lastCheckAt < focusCooldownMs) {
			return;
		}

		if (!knownVersions.has(sem.id) && typeof sem.syncVersion === 'number') {
			knownVersions.set(sem.id, sem.syncVersion);
		}

		const targetId = sem.id;
		lastCheckAt = now();
		inFlight = true;
		try {
			const remoteVersion = await fetchVersion(targetId);
			if (getActiveSemester()?.id !== targetId) return;

			const known = knownVersions.get(targetId);
			if (known === undefined) {
				knownVersions.set(targetId, remoteVersion);
				return;
			}
			if (remoteVersion === known) return;

			if (getPendingSaveCount() > 0) return;
			await onVersionChanged(targetId, remoteVersion);
			if (getActiveSemester()?.id === targetId && getPendingSaveCount() === 0) {
				knownVersions.set(targetId, remoteVersion);
			}
		} catch (err) {
			if (getActiveSemester()?.id !== targetId) return;
			if (isNotFoundError(err)) {
				knownVersions.delete(targetId);
				await onAccessLost(targetId);
			}
		} finally {
			inFlight = false;
		}
	}

	const handleVisibilityOrFocus = () => {
		if (isDocumentVisible()) {
			void checkNow({ respectCooldown: true });
		}
	};

	function start() {
		if (started) return;
		started = true;
		timer = setInterval(() => {
			void checkNow();
		}, intervalMs);
		if (typeof document !== 'undefined') {
			document.addEventListener('visibilitychange', handleVisibilityOrFocus);
		}
		if (typeof window !== 'undefined') {
			window.addEventListener('focus', handleVisibilityOrFocus);
			window.addEventListener('online', handleVisibilityOrFocus);
		}
	}

	function stop() {
		if (!started) return;
		started = false;
		if (timer !== null) {
			clearInterval(timer);
			timer = null;
		}
		if (typeof document !== 'undefined') {
			document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
		}
		if (typeof window !== 'undefined') {
			window.removeEventListener('focus', handleVisibilityOrFocus);
			window.removeEventListener('online', handleVisibilityOrFocus);
		}
	}

	return { start, stop, checkNow, setKnownVersion };
}
