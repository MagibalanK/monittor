import { get } from 'svelte/store';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PWA_STORAGE_KEYS } from './clientSurface';

const reportClientSurfaceApi = vi.fn().mockResolvedValue(undefined);
let nativeAndroid = false;

vi.mock('$lib/api/client', () => ({
	reportClientSurfaceApi
}));

vi.mock('$lib/mobile/platform', () => ({
	isNativeAndroid: () => nativeAndroid
}));

function makeStorage(initial: Record<string, string> = {}) {
	const data = new Map(Object.entries(initial));
	return {
		getItem: (key: string) => data.get(key) ?? null,
		setItem: (key: string, value: string) => {
			data.set(key, value);
		},
		removeItem: (key: string) => {
			data.delete(key);
		}
	};
}

function setupBrowserEnv(opts?: {
	standalone?: boolean;
	local?: Record<string, string>;
	installedApps?: unknown[];
}) {
	const listeners = new Map<string, EventListener[]>();
	const localStorage = makeStorage(opts?.local);
	const sessionStorage = makeStorage();

	const mockWindow = {
		localStorage,
		sessionStorage,
		matchMedia: (query: string) => ({
			matches: Boolean(opts?.standalone && query === '(display-mode: standalone)'),
			addEventListener: vi.fn()
		}),
		addEventListener: (type: string, cb: EventListener) => {
			const list = listeners.get(type) ?? [];
			list.push(cb);
			listeners.set(type, list);
		}
	};

	const mockNavigator = {
		userAgent: 'Mozilla/5.0 Chrome/130.0',
		maxTouchPoints: 0,
		getInstalledRelatedApps: opts?.installedApps
			? vi.fn().mockResolvedValue(opts.installedApps)
			: undefined
	};

	vi.stubGlobal('window', mockWindow);
	vi.stubGlobal('navigator', mockNavigator);

	return {
		localStorage,
		dispatch: (type: string, event: Event) => {
			for (const cb of listeners.get(type) ?? []) {
				cb(event);
			}
		}
	};
}

describe('installPromptStore', () => {
	beforeEach(() => {
		vi.resetModules();
		reportClientSurfaceApi.mockClear();
		nativeAndroid = false;
	});

	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('shows banner on browser page load even if previously dismissed today or marked installed', async () => {
		const env = setupBrowserEnv({
			local: {
				[PWA_STORAGE_KEYS.lastInstallReminderDay]: '2026-12-21',
				[PWA_STORAGE_KEYS.installedOnDevice]: '1'
			},
			installedApps: [{ platform: 'webapp' }]
		});

		const { pwaInstallState, syncDashboardPwaState } = await import('./installPromptStore');
		await syncDashboardPwaState();

		expect(get(pwaInstallState).bannerVisible).toBe(true);
		expect(get(pwaInstallState).installed).toBe(true);
		expect(env.localStorage.getItem(PWA_STORAGE_KEYS.lastInstallReminderDay)).toBe('2026-12-21');
	});

	it('dismisses for the current page load without persisting a daily suppression flag, and shows again on next load', async () => {
		const env = setupBrowserEnv();
		const firstLoad = await import('./installPromptStore');
		await firstLoad.syncDashboardPwaState();
		expect(get(firstLoad.pwaInstallState).bannerVisible).toBe(true);

		firstLoad.dismissPwaInstallBanner();
		expect(get(firstLoad.pwaInstallState).bannerVisible).toBe(false);
		expect(env.localStorage.getItem(PWA_STORAGE_KEYS.lastInstallReminderDay)).toBeNull();

		// Late beforeinstallprompt should not reopen a dismissed banner in the same load.
		const promptEvent = Object.assign(new Event('beforeinstallprompt'), {
			preventDefault: vi.fn(),
			prompt: vi.fn().mockResolvedValue(undefined),
			userChoice: Promise.resolve({ outcome: 'dismissed' as const, platform: 'web' })
		});
		env.dispatch('beforeinstallprompt', promptEvent);
		expect(get(firstLoad.pwaInstallState).bannerVisible).toBe(false);
		expect(get(firstLoad.pwaInstallState).canPromptInstall).toBe(true);

		// Simulate a fresh page load.
		vi.resetModules();
		const secondLoad = await import('./installPromptStore');
		await secondLoad.syncDashboardPwaState();
		expect(get(secondLoad.pwaInstallState).bannerVisible).toBe(true);
	});

	it('hides banner in standalone PWA mode and native Android', async () => {
		setupBrowserEnv({ standalone: true });
		const standaloneMod = await import('./installPromptStore');
		await standaloneMod.syncDashboardPwaState();
		expect(get(standaloneMod.pwaInstallState).bannerVisible).toBe(false);

		vi.resetModules();
		setupBrowserEnv({ standalone: false });
		nativeAndroid = true;
		const androidMod = await import('./installPromptStore');
		await androidMod.syncDashboardPwaState();
		expect(get(androidMod.pwaInstallState).bannerVisible).toBe(false);
	});

	it('hides banner when appinstalled fires during the session', async () => {
		const env = setupBrowserEnv();
		const { pwaInstallState, syncDashboardPwaState } = await import('./installPromptStore');
		await syncDashboardPwaState();
		expect(get(pwaInstallState).bannerVisible).toBe(true);

		env.dispatch('appinstalled', new Event('appinstalled'));
		expect(get(pwaInstallState).bannerVisible).toBe(false);
		expect(get(pwaInstallState).installed).toBe(true);
	});
});
