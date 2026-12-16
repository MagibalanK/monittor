export type ClientSurface = 'browser' | 'standalone' | 'android';

export const CLIENT_SURFACES: readonly ClientSurface[] = ['browser', 'standalone', 'android'];
export const SURFACE_REPORT_INTERVAL_MS = 30 * 60 * 1000;

export const PWA_STORAGE_KEYS = {
	lastInstallReminderDay: 'monittor.pwa.installLastShownDay.v1',
	installedOnDevice: 'monittor.pwa.installedOnDevice.v1',
	reportedSurfaceSession: 'monittor.pwa.surfaceReported.v1'
} as const;

export interface ClientSurfacePayload {
	surface: ClientSurface;
	installed: boolean;
}

export type ParseClientSurfaceResult =
	| { ok: true; payload: ClientSurfacePayload }
	| { ok: false; message: string };

/**
 * Validates the telemetry payload submitted by the client on load or install.
 */
export function parseClientSurfacePayload(input: unknown): ParseClientSurfaceResult {
	if (typeof input !== 'object' || input === null || Array.isArray(input)) {
		return { ok: false, message: 'Invalid client surface payload.' };
	}

	const body = input as Record<string, unknown>;
	if (
		typeof body.surface !== 'string' ||
		!(CLIENT_SURFACES as readonly string[]).includes(body.surface)
	) {
		return { ok: false, message: 'Invalid client surface.' };
	}

	if (body.installed !== undefined && typeof body.installed !== 'boolean') {
		return { ok: false, message: 'Invalid installed flag.' };
	}

	const surface = body.surface as ClientSurface;
	return {
		ok: true,
		payload: {
			surface,
			installed: surface === 'standalone' || surface === 'android' || Boolean(body.installed)
		}
	};
}

export interface WindowSurfaceEnv {
	matchMedia?: ((query: string) => { matches: boolean }) | undefined;
	navigator?: (Partial<Navigator> & { standalone?: boolean }) | undefined;
}

/**
 * Returns `'standalone'` when running inside an installed PWA window, otherwise `'browser'`.
 */
export function detectClientSurface(env: WindowSurfaceEnv | undefined): ClientSurface {
	if (!env) return 'browser';

	const queries = [
		'(display-mode: standalone)',
		'(display-mode: fullscreen)',
		'(display-mode: minimal-ui)'
	];
	for (const query of queries) {
		try {
			if (env.matchMedia?.(query)?.matches) {
				return 'standalone';
			}
		} catch {
			// Ignore unsupported media queries
		}
	}

	if (env.navigator?.standalone === true) {
		return 'standalone';
	}

	return 'browser';
}

export interface ReportedSurfaceSnapshot {
	surface: ClientSurface;
	installed: boolean;
	at: number;
}

/**
 * Avoids redundant API writes during reloads while ensuring surface changes or
 * stale sessions still update the database.
 */
export function shouldReportClientSurface(
	previous: ReportedSurfaceSnapshot | null,
	next: ClientSurfacePayload,
	nowMs: number,
	intervalMs = SURFACE_REPORT_INTERVAL_MS
): boolean {
	if (!previous) return true;
	if (previous.surface !== next.surface || previous.installed !== next.installed) return true;
	return nowMs - previous.at >= intervalMs;
}

/**
 * Formats a Date into local calendar YYYY-MM-DD for once-per-day UI reminders.
 */
export function formatLocalDayIso(date: Date = new Date()): string {
	const year = date.getFullYear();
	const month = String(date.getMonth() + 1).padStart(2, '0');
	const day = String(date.getDate()).padStart(2, '0');
	return `${year}-${month}-${day}`;
}

export function shouldShowDailyInstallReminder(params: {
	surface: ClientSurface;
	installed: boolean;
	lastShownDay: string | null;
	todayDay: string;
}): boolean {
	if (params.surface !== 'browser' || params.installed) return false;
	return params.lastShownDay !== params.todayDay;
}

/**
 * Returns concise browser-specific install steps when the native prompt API isn't available.
 */
export function getManualInstallHint(userAgent: string, maxTouchPoints = 0): string {
	const ua = userAgent || '';
	const isIos = /iPad|iPhone|iPod/i.test(ua) || (/Macintosh/i.test(ua) && maxTouchPoints > 1);
	if (isIos) {
		return 'Tap Share in Safari, then choose "Add to Home Screen".';
	}

	const isAndroid = /Android/i.test(ua);
	if (isAndroid) {
		return 'Open your browser menu (⋮) and tap "Add to Home screen" or "Install app".';
	}

	const isSafari = /Safari/i.test(ua) && !/Chrome|Chromium|CriOS|Edg|OPR|Firefox/i.test(ua);
	if (isSafari) {
		return 'In Safari, open File or Share and choose "Add to Dock".';
	}

	if (/Firefox/i.test(ua)) {
		return 'Use your browser menu to bookmark or pin Monittor, or open in Chrome/Edge to install as a standalone app.';
	}

	return 'Click the Install icon in the address bar (or browser menu → "Install Monittor").';
}
