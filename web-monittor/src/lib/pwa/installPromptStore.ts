import { get, writable, type Readable } from 'svelte/store';
import { reportClientSurfaceApi } from '$lib/api/client';
import { isNativeAndroid } from '$lib/mobile/platform';
import {
	PWA_STORAGE_KEYS,
	detectClientSurface,
	formatLocalDayIso,
	getManualInstallHint,
	shouldReportClientSurface,
	shouldShowDailyInstallReminder,
	type ClientSurface,
	type ClientSurfacePayload,
	type ReportedSurfaceSnapshot
} from './clientSurface';

interface BeforeInstallPromptEvent extends Event {
	prompt(): Promise<void>;
	userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

interface RelatedAppEntry {
	platform?: string;
	url?: string;
	id?: string;
}

type NavigatorWithPwa = Navigator & {
	standalone?: boolean;
	getInstalledRelatedApps?: () => Promise<RelatedAppEntry[]>;
};

export interface PwaInstallBannerState {
	surface: ClientSurface;
	installed: boolean;
	canPromptInstall: boolean;
	bannerVisible: boolean;
	installing: boolean;
	manualHint: string | null;
}

const initialState: PwaInstallBannerState = {
	surface: 'browser',
	installed: false,
	canPromptInstall: false,
	bannerVisible: false,
	installing: false,
	manualHint: null
};

const stateStore = writable<PwaInstallBannerState>(initialState);

export const pwaInstallState: Readable<PwaInstallBannerState> = {
	subscribe: stateStore.subscribe
};

let initialized = false;
let dashboardSyncActive = false;
let deferredPrompt: BeforeInstallPromptEvent | null = null;

function readStorage(storage: 'local' | 'session', key: string): string | null {
	if (typeof window === 'undefined') return null;
	try {
		const store = storage === 'local' ? window.localStorage : window.sessionStorage;
		return store.getItem(key);
	} catch {
		return null;
	}
}

function writeStorage(storage: 'local' | 'session', key: string, value: string | null) {
	if (typeof window === 'undefined') return;
	try {
		const store = storage === 'local' ? window.localStorage : window.sessionStorage;
		if (value === null) store.removeItem(key);
		else store.setItem(key, value);
	} catch {
		// Ignore restricted storage errors
	}
}

function readReportedSnapshot(): ReportedSurfaceSnapshot | null {
	const raw = readStorage('session', PWA_STORAGE_KEYS.reportedSurfaceSession);
	if (!raw) return null;
	try {
		const parsed = JSON.parse(raw) as Partial<ReportedSurfaceSnapshot>;
		if (
			(parsed.surface === 'browser' ||
				parsed.surface === 'standalone' ||
				parsed.surface === 'android') &&
			typeof parsed.installed === 'boolean' &&
			typeof parsed.at === 'number'
		) {
			return parsed as ReportedSurfaceSnapshot;
		}
		return null;
	} catch {
		return null;
	}
}

async function sendSurfaceTelemetry(payload: ClientSurfacePayload, force = false) {
	const nowMs = Date.now();
	const prev = readReportedSnapshot();
	if (!force && !shouldReportClientSurface(prev, payload, nowMs)) return;

	try {
		await reportClientSurfaceApi(payload);
		writeStorage(
			'session',
			PWA_STORAGE_KEYS.reportedSurfaceSession,
			JSON.stringify({ ...payload, at: nowMs } satisfies ReportedSurfaceSnapshot)
		);
	} catch {
		// Ignore transient offline/network telemetry failures silently
	}
}

async function resolveInstalledStatus(surface: ClientSurface): Promise<boolean> {
	if (surface === 'standalone') return true;

	const nav = typeof navigator !== 'undefined' ? (navigator as NavigatorWithPwa) : undefined;
	if (nav?.getInstalledRelatedApps) {
		try {
			const apps = await nav.getInstalledRelatedApps();
			if (Array.isArray(apps) && apps.length > 0) {
				writeStorage('local', PWA_STORAGE_KEYS.installedOnDevice, '1');
				return true;
			}
		} catch {
			// Ignore unsupported contexts
		}
	}

	return readStorage('local', PWA_STORAGE_KEYS.installedOnDevice) === '1';
}

function evaluateDailyReminder() {
	if (!dashboardSyncActive) return;
	const current = get(stateStore);
	const todayDay = formatLocalDayIso();
	const lastShownDay = readStorage('local', PWA_STORAGE_KEYS.lastInstallReminderDay);

	if (
		shouldShowDailyInstallReminder({
			surface: current.surface,
			installed: current.installed,
			lastShownDay,
			todayDay
		})
	) {
		writeStorage('local', PWA_STORAGE_KEYS.lastInstallReminderDay, todayDay);
		stateStore.update((s) => ({ ...s, bannerVisible: true }));
	}
}

/**
 * Attaches global PWA lifecycle listeners once so early browser events are never missed.
 */
export function initPwaListeners() {
	if (initialized || typeof window === 'undefined') return;
	initialized = true;

	const surface = detectClientSurface(window);
	stateStore.update((s) => ({
		...s,
		surface,
		installed: surface === 'standalone' || s.installed
	}));

	window.addEventListener('beforeinstallprompt', (event) => {
		event.preventDefault();
		deferredPrompt = event as BeforeInstallPromptEvent;
		writeStorage('local', PWA_STORAGE_KEYS.installedOnDevice, null);
		stateStore.update((s) => ({
			...s,
			installed: s.surface === 'standalone',
			canPromptInstall: true,
			manualHint: null
		}));
		evaluateDailyReminder();
	});

	window.addEventListener('appinstalled', () => {
		deferredPrompt = null;
		writeStorage('local', PWA_STORAGE_KEYS.installedOnDevice, '1');
		const nextSurface = detectClientSurface(window);
		stateStore.update((s) => ({
			...s,
			surface: nextSurface,
			installed: true,
			canPromptInstall: false,
			bannerVisible: false,
			installing: false,
			manualHint: null
		}));
		void sendSurfaceTelemetry({ surface: nextSurface, installed: true }, true);
	});

	try {
		const standaloneMq = window.matchMedia('(display-mode: standalone)');
		standaloneMq.addEventListener?.('change', () => {
			const nextSurface = detectClientSurface(window);
			const nextInstalled = nextSurface === 'standalone' || get(stateStore).installed;
			if (nextSurface === 'standalone') {
				writeStorage('local', PWA_STORAGE_KEYS.installedOnDevice, '1');
			}
			stateStore.update((s) => ({
				...s,
				surface: nextSurface,
				installed: nextInstalled,
				bannerVisible: nextSurface === 'standalone' ? false : s.bannerVisible
			}));
			void sendSurfaceTelemetry({ surface: nextSurface, installed: nextInstalled }, true);
		});
	} catch {
		// Ignore unsupported matchMedia listeners
	}
}

/**
 * Syncs client surface telemetry with the server and shows today's browser install reminder if due.
 */
export async function syncDashboardPwaState() {
	if (typeof window === 'undefined') return;
	if (isNativeAndroid()) {
		stateStore.set({
			surface: 'android',
			installed: true,
			canPromptInstall: false,
			bannerVisible: false,
			installing: false,
			manualHint: null
		});
		void sendSurfaceTelemetry({ surface: 'android', installed: true });
		return;
	}
	initPwaListeners();
	dashboardSyncActive = true;

	const surface = detectClientSurface(window);
	const installed = await resolveInstalledStatus(surface);

	stateStore.update((s) => ({
		...s,
		surface,
		installed: installed || s.installed,
		bannerVisible: surface === 'standalone' || installed ? false : s.bannerVisible
	}));

	void sendSurfaceTelemetry({ surface, installed });
	evaluateDailyReminder();
}

export async function triggerPwaInstall() {
	if (typeof window === 'undefined') return;
	const current = get(stateStore);
	if (current.installing) return;

	if (deferredPrompt) {
		stateStore.update((s) => ({ ...s, installing: true, manualHint: null }));
		const promptEvent = deferredPrompt;
		deferredPrompt = null;
		try {
			await promptEvent.prompt();
			const choice = await promptEvent.userChoice;
			if (choice.outcome === 'accepted') {
				writeStorage('local', PWA_STORAGE_KEYS.installedOnDevice, '1');
				stateStore.update((s) => ({
					...s,
					installed: true,
					canPromptInstall: false,
					bannerVisible: false,
					installing: false
				}));
				void sendSurfaceTelemetry({ surface: current.surface, installed: true }, true);
				return;
			}
		} catch {
			// Fall back to manual hint if prompt throws
		}

		stateStore.update((s) => ({
			...s,
			canPromptInstall: false,
			installing: false
		}));
		return;
	}

	const hint = getManualInstallHint(navigator.userAgent, navigator.maxTouchPoints ?? 0);
	stateStore.update((s) => ({
		...s,
		manualHint: hint
	}));
}

export function dismissPwaInstallBanner() {
	writeStorage('local', PWA_STORAGE_KEYS.lastInstallReminderDay, formatLocalDayIso());
	stateStore.update((s) => ({
		...s,
		bannerVisible: false,
		manualHint: null
	}));
}
