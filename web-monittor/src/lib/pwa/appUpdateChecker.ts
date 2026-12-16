export const APP_UPDATE_INTERVAL_MS = 5 * 60 * 1000;
export const APP_UPDATE_FOCUS_COOLDOWN_MS = 30 * 1000;
const SW_UPDATE_TIMEOUT_MS = 1_500;

export interface AppUpdateCheckerOptions {
	checkForUpdate: () => Promise<boolean>;
	onUpdateAvailable: () => void;
	intervalMs?: number;
	focusCooldownMs?: number;
	isDocumentVisible?: () => boolean;
	isOnline?: () => boolean;
	now?: () => number;
}

export interface AppUpdateCheckerController {
	start: () => void;
	stop: () => void;
	checkNow: (options?: { respectCooldown?: boolean }) => Promise<void>;
}

/**
 * Checks for a newer deployed build immediately on start, every 5 minutes while
 * visible and online, and when returning to the tab/window. Stops checking once
 * an update is detected.
 */
export function createAppUpdateChecker(
	options: AppUpdateCheckerOptions
): AppUpdateCheckerController {
	const {
		checkForUpdate,
		onUpdateAvailable,
		intervalMs = APP_UPDATE_INTERVAL_MS,
		focusCooldownMs = APP_UPDATE_FOCUS_COOLDOWN_MS,
		isDocumentVisible = () =>
			typeof document === 'undefined' ? true : document.visibilityState === 'visible',
		isOnline = () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false),
		now = () => Date.now()
	} = options;

	let started = false;
	let inFlight = false;
	let found = false;
	let lastCheckAt = 0;
	let timer: ReturnType<typeof setInterval> | null = null;

	function detachListeners() {
		if (timer !== null) {
			clearInterval(timer);
			timer = null;
		}
		if (typeof document !== 'undefined') {
			document.removeEventListener('visibilitychange', handleWake);
		}
		if (typeof window !== 'undefined') {
			window.removeEventListener('focus', handleWake);
			window.removeEventListener('online', handleWake);
		}
	}

	async function checkNow(callOptions?: { respectCooldown?: boolean }): Promise<void> {
		if (found || inFlight) return;
		if (!isDocumentVisible() || !isOnline()) return;

		if (callOptions?.respectCooldown && lastCheckAt > 0 && now() - lastCheckAt < focusCooldownMs) {
			return;
		}

		lastCheckAt = now();
		inFlight = true;
		try {
			const hasUpdate = await checkForUpdate();
			if (hasUpdate && !found) {
				found = true;
				detachListeners();
				onUpdateAvailable();
			}
		} catch {
			// Ignore transient network errors and retry on the next cycle.
		} finally {
			inFlight = false;
		}
	}

	const handleWake = () => {
		if (isDocumentVisible()) {
			void checkNow({ respectCooldown: true });
		}
	};

	function start() {
		if (started || found) return;
		started = true;
		timer = setInterval(() => {
			void checkNow();
		}, intervalMs);
		if (typeof document !== 'undefined') {
			document.addEventListener('visibilitychange', handleWake);
		}
		if (typeof window !== 'undefined') {
			window.addEventListener('focus', handleWake);
			window.addEventListener('online', handleWake);
		}
		void checkNow();
	}

	function stop() {
		if (!started) return;
		started = false;
		detachListeners();
	}

	return { start, stop, checkNow };
}

/**
 * Prompts the active service worker registration (if any) to check for updates
 * briefly, then reloads the page to load the newest deployment.
 */
export async function reloadForAppUpdate(): Promise<void> {
	if (typeof window === 'undefined') return;
	if ('serviceWorker' in navigator) {
		try {
			const updatePromise = navigator.serviceWorker
				.getRegistration()
				.then((reg) => reg?.update());
			const timeoutPromise = new Promise<void>((resolve) => {
				setTimeout(resolve, SW_UPDATE_TIMEOUT_MS);
			});
			await Promise.race([updatePromise, timeoutPromise]);
		} catch {
			// Reload anyway even if service worker update check fails.
		}
	}
	window.location.reload();
}
