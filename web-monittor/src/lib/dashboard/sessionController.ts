import type { MobileBootstrapPayload } from '$lib/mobile/platform';
import type { PreferencePatch } from '$lib/preferences';
import type { AuthUser, LocationsStateDTO, LocationZoneDTO } from '$lib/types';

export interface LocationStatusPatch {
	presets?: LocationZoneDTO[];
	loaded?: boolean;
	loading?: boolean;
	error?: string | null;
}

export interface DashboardSessionOptions {
	fetchLocations: () => Promise<LocationsStateDTO>;
	persistPreferences: (patch: PreferencePatch) => void;
	scheduleNativeSync: () => void;
	getPendingSaveCount: () => number;
	getLocalCommitVersion: () => number;
	isAnyModalOpen: () => boolean;
	isLocationsLoaded: () => boolean;
	isDashboardReady: () => boolean;
	isUnauthorizedError: (err: unknown) => boolean;
	commitLocations: (customZones: LocationZoneDTO[], courseZoneMap: Record<string, string[]>) => void;
	onLocationStatusChange: (patch: LocationStatusPatch) => void;
	onBootstrapUser: (user: AuthUser, isAdmin: boolean) => void;
	onBootstrapUserOnly: (user: AuthUser) => void;
	onBootstrapApplied: (
		bootstrap: MobileBootstrapPayload,
		options: { skipLocationReload: boolean }
	) => void;
	onUnauthorized: () => Promise<void> | void;
	onBootstrapError: (message: string) => void;
}

/**
 * Deep controller for Dashboard session races: lazy Location Zone hydration,
 * mobile bootstrap reconciliation against unsaved/modal-open local state,
 * monotonic request sequencing, and Preference-driven native sync triggers.
 */
export function createDashboardSessionController(options: DashboardSessionOptions) {
	let locationsFetchPromise: Promise<void> | null = null;
	let bootstrapRequestSeq = 0;

	function ensureLocationsLoaded(force = false): Promise<void> {
		if (locationsFetchPromise) return locationsFetchPromise;
		if (options.isLocationsLoaded() && !force) return Promise.resolve();
		if (options.getPendingSaveCount() > 0) return Promise.resolve();

		if (!options.isLocationsLoaded()) {
			options.onLocationStatusChange({ loading: true });
		}
		options.onLocationStatusChange({ error: null });

		const request = (async () => {
			try {
				const state = await options.fetchLocations();
				options.onLocationStatusChange({ presets: state.presets });
				if (options.getPendingSaveCount() === 0) {
					options.commitLocations(state.customZones, state.courseZoneMap);
					options.onLocationStatusChange({ loaded: true });
				}
			} catch (err) {
				if (!options.isLocationsLoaded()) {
					options.onLocationStatusChange({
						error: err instanceof Error ? err.message : 'Could not load locations.'
					});
				}
			} finally {
				options.onLocationStatusChange({ loading: false });
				locationsFetchPromise = null;
			}
		})();

		locationsFetchPromise = request;
		return request;
	}

	function beginBootstrap(): { seq: number; startCommitVersion: number; cancel: () => void } {
		const seq = ++bootstrapRequestSeq;
		const startCommitVersion = options.getLocalCommitVersion();
		return {
			seq,
			startCommitVersion,
			cancel() {
				if (seq === bootstrapRequestSeq) {
					bootstrapRequestSeq += 1;
				}
			}
		};
	}

	async function consumeMobileBootstrap(params: {
		promise: Promise<MobileBootstrapPayload>;
		seq: number;
		hadCachedSnapshot: boolean;
		startCommitVersion: number;
	}): Promise<void> {
		const { promise, seq, hadCachedSnapshot, startCommitVersion } = params;
		try {
			const bootstrap = await promise;
			if (seq !== bootstrapRequestSeq) return;
			options.onBootstrapUser(bootstrap.user, bootstrap.isAdmin);

			const hasUnsavedOrNewerLocalState =
				hadCachedSnapshot &&
				(options.getLocalCommitVersion() !== startCommitVersion ||
					options.getPendingSaveCount() > 0 ||
					options.isAnyModalOpen());

			if (hasUnsavedOrNewerLocalState) {
				options.onBootstrapUserOnly(bootstrap.user);
				return;
			}

			options.onBootstrapApplied(bootstrap, {
				skipLocationReload: hadCachedSnapshot && options.isLocationsLoaded()
			});
		} catch (err) {
			if (seq !== bootstrapRequestSeq) return;
			if (options.isUnauthorizedError(err)) {
				await options.onUnauthorized();
				return;
			}
			if (!hadCachedSnapshot && !options.isDashboardReady()) {
				options.onBootstrapError(
					err instanceof Error ? err.message : 'An error has occurred. Please try again'
				);
			}
		}
	}

	function persistPreferences(patch: PreferencePatch): void {
		options.persistPreferences(patch);
		if (
			'autoAttendanceEnabled' in patch ||
			'autoMarkAbsentOnMiss' in patch ||
			'excludeWeekends' in patch
		) {
			options.scheduleNativeSync();
		}
	}

	return {
		ensureLocationsLoaded,
		beginBootstrap,
		consumeMobileBootstrap,
		persistPreferences
	};
}
