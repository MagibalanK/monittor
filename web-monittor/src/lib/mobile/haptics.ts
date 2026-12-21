import { get, writable } from 'svelte/store';
import { syncNativeHapticsPreference, triggerNativeHaptic } from './autoAttendance';
import { isNativeAndroid } from './platform';

export const DEFAULT_HAPTICS_ENABLED = true;
export const DEFAULT_HAPTIC_DURATION_MS = 30;
export const MIN_HAPTIC_DURATION_MS = 1;
export const MAX_HAPTIC_DURATION_MS = 100;

export const HAPTICS_STORAGE_KEYS = {
	enabled: 'monittor.hapticsEnabled',
	durationMs: 'monittor.hapticsDurationMs'
} as const;

export interface HapticsPreferences {
	enabled: boolean;
	durationMs: number;
}

export function clampHapticDurationMs(value: unknown): number {
	const num = Number(value);
	if (!Number.isFinite(num)) return DEFAULT_HAPTIC_DURATION_MS;
	return Math.min(MAX_HAPTIC_DURATION_MS, Math.max(MIN_HAPTIC_DURATION_MS, Math.round(num)));
}

function getStorage(): Storage | null {
	if (typeof window === 'undefined') return null;
	try {
		return window.localStorage;
	} catch {
		return null;
	}
}

export function readHapticsPreferences(
	storage: Pick<Storage, 'getItem'> | null = getStorage()
): HapticsPreferences {
	if (!storage) {
		return {
			enabled: DEFAULT_HAPTICS_ENABLED,
			durationMs: DEFAULT_HAPTIC_DURATION_MS
		};
	}
	try {
		const rawEnabled = storage.getItem(HAPTICS_STORAGE_KEYS.enabled);
		const rawDuration = storage.getItem(HAPTICS_STORAGE_KEYS.durationMs);
		return {
			enabled:
				rawEnabled === 'true'
					? true
					: rawEnabled === 'false'
						? false
						: DEFAULT_HAPTICS_ENABLED,
			durationMs:
				rawDuration === null
					? DEFAULT_HAPTIC_DURATION_MS
					: clampHapticDurationMs(rawDuration)
		};
	} catch {
		return {
			enabled: DEFAULT_HAPTICS_ENABLED,
			durationMs: DEFAULT_HAPTIC_DURATION_MS
		};
	}
}

function writeHapticsPreferences(
	prefs: HapticsPreferences,
	storage: Pick<Storage, 'setItem'> | null = getStorage()
): void {
	if (!storage) return;
	try {
		storage.setItem(HAPTICS_STORAGE_KEYS.enabled, String(prefs.enabled));
		storage.setItem(HAPTICS_STORAGE_KEYS.durationMs, String(prefs.durationMs));
	} catch {
		// ignore storage write failures
	}
}

export const hapticsPreferences = writable<HapticsPreferences>({
	enabled: DEFAULT_HAPTICS_ENABLED,
	durationMs: DEFAULT_HAPTIC_DURATION_MS
});

export function hydrateHapticsPreferences(): HapticsPreferences {
	const prefs = readHapticsPreferences();
	hapticsPreferences.set(prefs);
	void syncNativeHapticsPreference(prefs);
	return prefs;
}

export function updateHapticsPreferences(
	patch: Partial<HapticsPreferences>,
	storage: Pick<Storage, 'setItem'> | null = getStorage()
): HapticsPreferences {
	const current = get(hapticsPreferences);
	const next: HapticsPreferences = {
		enabled: typeof patch.enabled === 'boolean' ? patch.enabled : current.enabled,
		durationMs:
			patch.durationMs !== undefined
				? clampHapticDurationMs(patch.durationMs)
				: current.durationMs
	};
	hapticsPreferences.set(next);
	writeHapticsPreferences(next, storage);
	void syncNativeHapticsPreference(next);
	return next;
}

export function triggerHaptic(durationMs: number): void {
	const ms = clampHapticDurationMs(durationMs);
	if (isNativeAndroid()) {
		void triggerNativeHaptic(ms);
		return;
	}
	if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
		try {
			navigator.vibrate(ms);
		} catch {
			// ignore vibration failures on restricted browsers
		}
	}
}

export function triggerAttendanceHaptic(): void {
	const prefs = get(hapticsPreferences);
	if (!prefs.enabled) return;
	triggerHaptic(prefs.durationMs);
}
