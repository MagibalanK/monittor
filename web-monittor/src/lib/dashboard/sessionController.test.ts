import { describe, expect, it, vi } from 'vitest';
import type { MobileBootstrapPayload } from '$lib/mobile/platform';
import type { AuthUser, LocationsStateDTO } from '$lib/types';
import { createDashboardSessionController } from './sessionController';

function deferred<T>() {
	let resolve!: (value: T) => void;
	let reject!: (reason?: unknown) => void;
	const promise = new Promise<T>((res, rej) => {
		resolve = res;
		reject = rej;
	});
	return { promise, resolve, reject };
}

function makeUser(): AuthUser {
	return {
		id: 'u1',
		email: 'student@nitt.edu',
		name: 'Student',
		avatarUrl: null,
		rollNumber: null,
		department: null,
		isDauthUser: true,
		activeSemesterId: null,
		excludeWeekends: true,
		defaultThreshold: 75,
		defaultOdIsPresent: false,
		compactMode: true,
		launchOverviewView: 'donut',
		themeMode: 'system',
		darkPalette: 'graphite',
		todaySwipeAction: false,
		autoAttendanceEnabled: false,
		autoMarkAbsentOnMiss: true
	};
}

function makeBootstrap(user = makeUser()): MobileBootstrapPayload {
	return {
		user,
		isAdmin: false,
		initialTodayIso: '2026-12-20',
		initialWeekMondayIso: '2026-12-14',
		dashboard: {
			semesters: [],
			activeSemesterId: null,
			courses: [],
			rawCourses: [],
			records: [],
			sharedCancellations: [],
			notes: [],
			dayNotes: [],
			todayIso: '2026-12-20',
			weekMondayIso: '2026-12-14'
		} as unknown as MobileBootstrapPayload['dashboard']
	};
}

function setup(overrides: Partial<Parameters<typeof createDashboardSessionController>[0]> = {}) {
	let pending = 0;
	let commitVersion = 0;
	let modalOpen = false;
	let loaded = false;
	let ready = false;
	let loading = false;
	let error: string | null = null;

	const locationsDeferred = deferred<LocationsStateDTO>();
	const commitLocations = vi.fn();
	const onBootstrapUser = vi.fn();
	const onBootstrapUserOnly = vi.fn();
	const onBootstrapApplied = vi.fn();
	const onUnauthorized = vi.fn();
	const onBootstrapError = vi.fn();
	const persistPreferences = vi.fn();
	const scheduleNativeSync = vi.fn();
	const fetchLocations = vi.fn(() => locationsDeferred.promise);

	const controller = createDashboardSessionController({
		fetchLocations,
		persistPreferences,
		scheduleNativeSync,
		getPendingSaveCount: () => pending,
		getLocalCommitVersion: () => commitVersion,
		isAnyModalOpen: () => modalOpen,
		isLocationsLoaded: () => loaded,
		isDashboardReady: () => ready,
		isUnauthorizedError: (err) => err instanceof Error && err.message === '401',
		commitLocations,
		onLocationStatusChange: (patch) => {
			if (patch.loaded !== undefined) loaded = patch.loaded;
			if (patch.loading !== undefined) loading = patch.loading;
			if (patch.error !== undefined) error = patch.error;
		},
		onBootstrapUser,
		onBootstrapUserOnly,
		onBootstrapApplied,
		onUnauthorized,
		onBootstrapError,
		...overrides
	});

	return {
		controller,
		locationsDeferred,
		fetchLocations,
		commitLocations,
		onBootstrapUser,
		onBootstrapUserOnly,
		onBootstrapApplied,
		onUnauthorized,
		onBootstrapError,
		persistPreferences,
		scheduleNativeSync,
		setPending: (n: number) => (pending = n),
		bumpCommit: () => (commitVersion += 1),
		setModalOpen: (v: boolean) => (modalOpen = v),
		setLoaded: (v: boolean) => (loaded = v),
		setReady: (v: boolean) => (ready = v),
		getState: () => ({ loaded, loading, error })
	};
}

describe('createDashboardSessionController', () => {
	it('coalesces concurrent location fetches and skips committing if saves started in flight', async () => {
		const env = setup();
		const p1 = env.controller.ensureLocationsLoaded();
		const p2 = env.controller.ensureLocationsLoaded();
		expect(env.fetchLocations).toHaveBeenCalledTimes(1);
		expect(env.getState().loading).toBe(true);

		env.setPending(1);
		env.locationsDeferred.resolve({
			presets: [],
			customZones: [],
			courseZoneMap: {},
			autoAttendanceEnabled: false,
			autoMarkAbsentOnMiss: true
		});
		await Promise.all([p1, p2]);

		expect(env.commitLocations).not.toHaveBeenCalled();
		expect(env.getState().loaded).toBe(false);
		expect(env.getState().loading).toBe(false);
	});

	it('defers location fetch while saves are pending and commits when idle', async () => {
		const env = setup();
		env.setPending(2);
		await env.controller.ensureLocationsLoaded();
		expect(env.fetchLocations).not.toHaveBeenCalled();

		env.setPending(0);
		const run = env.controller.ensureLocationsLoaded();
		env.locationsDeferred.resolve({
			presets: [],
			customZones: [],
			courseZoneMap: {},
			autoAttendanceEnabled: false,
			autoMarkAbsentOnMiss: true
		});
		await run;

		expect(env.commitLocations).toHaveBeenCalledTimes(1);
		expect(env.getState().loaded).toBe(true);
	});

	it('preserves unsaved local state and open modals during bootstrap revalidation', async () => {
		const env = setup();
		env.setLoaded(true);
		const boot = makeBootstrap();
		const { seq, startCommitVersion } = env.controller.beginBootstrap();
		env.setModalOpen(true);

		await env.controller.consumeMobileBootstrap({
			promise: Promise.resolve(boot),
			seq,
			hadCachedSnapshot: true,
			startCommitVersion
		});

		expect(env.onBootstrapUser).toHaveBeenCalledWith(boot.user, false);
		expect(env.onBootstrapUserOnly).toHaveBeenCalledWith(boot.user);
		expect(env.onBootstrapApplied).not.toHaveBeenCalled();
	});

	it('applies bootstrap cleanly when no local edits or modals occurred and skips stale seq', async () => {
		const env = setup();
		env.setLoaded(true);
		const first = env.controller.beginBootstrap();
		const second = env.controller.beginBootstrap();
		const boot = makeBootstrap();

		await env.controller.consumeMobileBootstrap({
			promise: Promise.resolve(boot),
			seq: first.seq,
			hadCachedSnapshot: true,
			startCommitVersion: first.startCommitVersion
		});
		expect(env.onBootstrapApplied).not.toHaveBeenCalled();

		await env.controller.consumeMobileBootstrap({
			promise: Promise.resolve(boot),
			seq: second.seq,
			hadCachedSnapshot: true,
			startCommitVersion: second.startCommitVersion
		});
		expect(env.onBootstrapApplied).toHaveBeenCalledWith(boot, { skipLocationReload: true });
	});

	it('routes 401 errors to onUnauthorized and surfaces non-401 errors when uncached', async () => {
		const env = setup();
		const s1 = env.controller.beginBootstrap();
		await env.controller.consumeMobileBootstrap({
			promise: Promise.reject(new Error('401')),
			seq: s1.seq,
			hadCachedSnapshot: false,
			startCommitVersion: s1.startCommitVersion
		});
		expect(env.onUnauthorized).toHaveBeenCalledTimes(1);

		const s2 = env.controller.beginBootstrap();
		await env.controller.consumeMobileBootstrap({
			promise: Promise.reject(new Error('Network down')),
			seq: s2.seq,
			hadCachedSnapshot: false,
			startCommitVersion: s2.startCommitVersion
		});
		expect(env.onBootstrapError).toHaveBeenCalledWith('Network down');
	});

	it('triggers native auto-attendance sync only for sync-relevant preference changes', () => {
		const env = setup();
		env.controller.persistPreferences({ compactMode: false });
		expect(env.persistPreferences).toHaveBeenCalledWith({ compactMode: false });
		expect(env.scheduleNativeSync).not.toHaveBeenCalled();

		env.controller.persistPreferences({ excludeWeekends: false });
		env.controller.persistPreferences({ autoAttendanceEnabled: true });
		env.controller.persistPreferences({ autoMarkAbsentOnMiss: false });
		expect(env.scheduleNativeSync).toHaveBeenCalledTimes(3);
	});
});
