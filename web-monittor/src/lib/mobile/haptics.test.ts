import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { get } from 'svelte/store';
import {
	DEFAULT_HAPTICS_ENABLED,
	DEFAULT_HAPTIC_DURATION_MS,
	HAPTICS_STORAGE_KEYS,
	MAX_HAPTIC_DURATION_MS,
	MIN_HAPTIC_DURATION_MS,
	clampHapticDurationMs,
	hapticsPreferences,
	readHapticsPreferences,
	triggerAttendanceHaptic,
	updateHapticsPreferences
} from './haptics';

function createMemoryStorage(initial: Record<string, string> = {}) {
	const map = new Map(Object.entries(initial));
	return {
		getItem: (key: string) => map.get(key) ?? null,
		setItem: (key: string, value: string) => {
			map.set(key, value);
		}
	};
}

describe('haptics preferences & triggers', () => {
	const originalNavigator = globalThis.navigator;

	beforeEach(() => {
		hapticsPreferences.set({
			enabled: DEFAULT_HAPTICS_ENABLED,
			durationMs: DEFAULT_HAPTIC_DURATION_MS
		});
	});

	afterEach(() => {
		Object.defineProperty(globalThis, 'navigator', {
			value: originalNavigator,
			configurable: true
		});
	});

	it('clamps vibration durations to 1–100 ms with safe fallback', () => {
		expect(clampHapticDurationMs(-5)).toBe(MIN_HAPTIC_DURATION_MS);
		expect(clampHapticDurationMs(0)).toBe(MIN_HAPTIC_DURATION_MS);
		expect(clampHapticDurationMs(51.4)).toBe(51);
		expect(clampHapticDurationMs(100)).toBe(100);
		expect(clampHapticDurationMs(250)).toBe(MAX_HAPTIC_DURATION_MS);
		expect(clampHapticDurationMs('bad')).toBe(DEFAULT_HAPTIC_DURATION_MS);
	});

	it('reads defaults and stored values safely from storage', () => {
		expect(readHapticsPreferences(null)).toEqual({
			enabled: DEFAULT_HAPTICS_ENABLED,
			durationMs: DEFAULT_HAPTIC_DURATION_MS
		});

		const storage = createMemoryStorage({
			[HAPTICS_STORAGE_KEYS.enabled]: 'false',
			[HAPTICS_STORAGE_KEYS.durationMs]: '64'
		});
		expect(readHapticsPreferences(storage)).toEqual({
			enabled: false,
			durationMs: 64
		});
	});

	it('persists clamped updates and gates attendance haptics on enabled', () => {
		const vibrate = vi.fn(() => true);
		Object.defineProperty(globalThis, 'navigator', {
			value: { vibrate },
			configurable: true
		});

		const storage = createMemoryStorage();
		updateHapticsPreferences({ durationMs: 55 }, storage);
		expect(get(hapticsPreferences)).toEqual({ enabled: true, durationMs: 55 });
		expect(storage.getItem(HAPTICS_STORAGE_KEYS.durationMs)).toBe('55');

		triggerAttendanceHaptic();
		expect(vibrate).toHaveBeenCalledWith(55);

		vibrate.mockClear();
		updateHapticsPreferences({ enabled: false }, storage);
		expect(storage.getItem(HAPTICS_STORAGE_KEYS.enabled)).toBe('false');

		triggerAttendanceHaptic();
		expect(vibrate).not.toHaveBeenCalled();
	});
});
