import { registerPlugin } from '@capacitor/core';
import type { AutoAttendancePlanDTO, DarkPaletteId, ThemeMode } from '$lib/types';
import type { ResolvedThemeMode } from '$lib/theme';
import { getApiBaseUrl, getMobileSessionToken, isNativeAndroid } from './platform';

export interface NativePermissionStatus {
	foregroundLocation: boolean;
	backgroundLocation: boolean;
	notifications: boolean;
	ignoringBatteryOptimizations: boolean;
	locationServicesEnabled: boolean;
}

export interface NativeLocationFix {
	latitude: number;
	longitude: number;
	accuracyMeters: number;
}

export interface NativeProbeLogEntry {
	id: number;
	timestampMs: number;
	scheduleId: string;
	courseName: string;
	zoneName: string | null;
	outcome: string;
	distanceMeters: number | null;
	accuracyMeters: number | null;
	note: string | null;
}

interface AutoAttendancePluginInterface {
	setAuthSession(options: { token: string; apiBaseUrl: string }): Promise<void>;
	clearAuthSession(): Promise<void>;
	syncPlan(options: { planJson: string }): Promise<{ scheduledCount: number }>;
	getPermissionStatus(): Promise<NativePermissionStatus>;
	requestForegroundLocation(): Promise<{ granted: boolean }>;
	requestBackgroundLocation(): Promise<{ granted: boolean }>;
	requestNotificationPermission(): Promise<{ granted: boolean }>;
	openAppSettings(): Promise<void>;
	openBatteryOptimizationSettings(): Promise<void>;
	getCurrentPositionOnce(): Promise<NativeLocationFix>;
	getLocalLogs(): Promise<{ logs: NativeProbeLogEntry[] }>;
	clearLocalLogs(): Promise<void>;
	setThemePreference(options: {
		themeMode: ThemeMode;
		resolvedTheme: ResolvedThemeMode;
		darkPalette: DarkPaletteId;
	}): Promise<void>;
	notifyAppReady(): Promise<void>;
	consumePendingNavTab(): Promise<{ tab?: string }>;
	syncTodayWidget(options: { snapshotJson: string }): Promise<void>;
	consumeWidgetDataDirty(): Promise<{ dirty?: boolean }>;
	setHapticsPreference(options: { enabled: boolean; durationMs: number }): Promise<void>;
	vibrate(options: { durationMs?: number }): Promise<void>;
	getCachedTimetableImage(options: {
		semesterId: string;
		version: string;
	}): Promise<{ found?: boolean; mimeType?: string; dataBase64?: string }>;
	saveCachedTimetableImage(options: {
		semesterId: string;
		version: string;
		mimeType: string;
		dataBase64: string;
	}): Promise<{ saved?: boolean }>;
	deleteCachedTimetableImage(options: { semesterId: string }): Promise<void>;
}

const AutoAttendance = registerPlugin<AutoAttendancePluginInterface>('AutoAttendance');

export async function syncNativeAuthSession(): Promise<void> {
	if (!isNativeAndroid()) return;
	const token = getMobileSessionToken();
	if (!token) return;
	try {
		await AutoAttendance.setAuthSession({
			token,
			apiBaseUrl: getApiBaseUrl()
		});
	} catch (err) {
		console.warn('AutoAttendance.setAuthSession failed:', err);
	}
}

export async function clearNativeAuthSession(): Promise<void> {
	if (!isNativeAndroid()) return;
	try {
		await AutoAttendance.clearAuthSession();
	} catch (err) {
		console.warn('AutoAttendance.clearAuthSession failed:', err);
	}
}

export async function syncNativeAutoAttendancePlan(plan: AutoAttendancePlanDTO): Promise<number> {
	if (!isNativeAndroid()) return 0;
	try {
		const res = await AutoAttendance.syncPlan({ planJson: JSON.stringify(plan) });
		return res.scheduledCount ?? 0;
	} catch (err) {
		console.warn('AutoAttendance.syncPlan failed:', err);
		return 0;
	}
}

export async function getNativePermissionStatus(): Promise<NativePermissionStatus | null> {
	if (!isNativeAndroid()) return null;
	try {
		return await AutoAttendance.getPermissionStatus();
	} catch (err) {
		console.warn('AutoAttendance.getPermissionStatus failed:', err);
		return null;
	}
}

export async function requestForegroundLocationPermission(): Promise<boolean> {
	if (!isNativeAndroid()) return false;
	const res = await AutoAttendance.requestForegroundLocation();
	return Boolean(res?.granted);
}

export async function requestBackgroundLocationPermission(): Promise<boolean> {
	if (!isNativeAndroid()) return false;
	const res = await AutoAttendance.requestBackgroundLocation();
	return Boolean(res?.granted);
}

export async function requestNotificationPermission(): Promise<boolean> {
	if (!isNativeAndroid()) return false;
	const res = await AutoAttendance.requestNotificationPermission();
	return Boolean(res?.granted);
}

export async function openNativeAppSettings(): Promise<void> {
	if (!isNativeAndroid()) return;
	await AutoAttendance.openAppSettings();
}

export async function openBatteryOptimizationSettings(): Promise<void> {
	if (!isNativeAndroid()) return;
	await AutoAttendance.openBatteryOptimizationSettings();
}

export async function getCurrentPositionOnce(): Promise<NativeLocationFix> {
	if (!isNativeAndroid()) {
		if (typeof navigator !== 'undefined' && navigator.geolocation) {
			return new Promise((resolve, reject) => {
				navigator.geolocation.getCurrentPosition(
					(pos) =>
						resolve({
							latitude: pos.coords.latitude,
							longitude: pos.coords.longitude,
							accuracyMeters: pos.coords.accuracy
						}),
					(err) => {
						const raw = err.message || '';
						const blocked =
							raw.includes('ERR_BLOCKED_BY_CLIENT') ||
							raw.includes('Network location provider');
						reject(
							new Error(
								blocked
									? 'Browser location lookup is blocked on this browser. Tap on the map to pick coordinates, or use GPS inside the Android app.'
									: raw || 'Could not read device location.'
							)
						);
					},
					{ enableHighAccuracy: true, timeout: 12000, maximumAge: 10000 }
				);
			});
		}
		throw new Error('Location capture is unavailable in this browser.');
	}
	return AutoAttendance.getCurrentPositionOnce();
}

export async function getLocalProbeLogs(): Promise<NativeProbeLogEntry[]> {
	if (!isNativeAndroid()) return [];
	try {
		const res = await AutoAttendance.getLocalLogs();
		return res.logs ?? [];
	} catch {
		return [];
	}
}

export async function clearLocalProbeLogs(): Promise<void> {
	if (!isNativeAndroid()) return;
	await AutoAttendance.clearLocalLogs();
}

export async function syncNativeTheme(options: {
	themeMode: ThemeMode;
	resolvedTheme: ResolvedThemeMode;
	darkPalette: DarkPaletteId;
}): Promise<void> {
	if (!isNativeAndroid()) return;
	try {
		await AutoAttendance.setThemePreference(options);
	} catch {
		// Ignore if native theme bridge is unavailable
	}
}

export async function notifyNativeAppReady(): Promise<void> {
	if (!isNativeAndroid()) return;
	try {
		await AutoAttendance.notifyAppReady();
	} catch {
		// Ignore if native splash bridge is unavailable
	}
}

export async function consumePendingNativeNavTab(): Promise<string | null> {
	if (!isNativeAndroid()) return null;
	try {
		const res = await AutoAttendance.consumePendingNavTab();
		return res?.tab ?? null;
	} catch {
		return null;
	}
}

export async function syncNativeTodayWidget(snapshotJson: string): Promise<void> {
	if (!isNativeAndroid()) return;
	try {
		await AutoAttendance.syncTodayWidget({ snapshotJson });
	} catch (err) {
		console.warn('AutoAttendance.syncTodayWidget failed:', err);
	}
}

export async function consumeNativeWidgetDataDirty(): Promise<boolean> {
	if (!isNativeAndroid()) return false;
	try {
		const res = await AutoAttendance.consumeWidgetDataDirty();
		return Boolean(res?.dirty);
	} catch {
		return false;
	}
}

export async function syncNativeHapticsPreference(options: {
	enabled: boolean;
	durationMs: number;
}): Promise<void> {
	if (!isNativeAndroid()) return;
	try {
		await AutoAttendance.setHapticsPreference(options);
	} catch {
		// Ignore if native haptics bridge is unavailable
	}
}

export async function triggerNativeHaptic(durationMs: number): Promise<void> {
	if (!isNativeAndroid()) return;
	try {
		await AutoAttendance.vibrate({ durationMs });
	} catch {
		// Ignore if native haptics bridge is unavailable
	}
}

export async function getCachedNativeTimetableImage(
	semesterId: string,
	version: string
): Promise<{ mimeType: string; dataBase64: string } | null> {
	if (!isNativeAndroid()) return null;
	try {
		const res = await AutoAttendance.getCachedTimetableImage({ semesterId, version });
		if (res?.found && res.dataBase64 && res.mimeType) {
			return { mimeType: res.mimeType, dataBase64: res.dataBase64 };
		}
		return null;
	} catch {
		return null;
	}
}

export async function saveCachedNativeTimetableImage(options: {
	semesterId: string;
	version: string;
	mimeType: string;
	dataBase64: string;
}): Promise<boolean> {
	if (!isNativeAndroid()) return false;
	try {
		const res = await AutoAttendance.saveCachedTimetableImage(options);
		return Boolean(res?.saved);
	} catch {
		return false;
	}
}

export async function deleteCachedNativeTimetableImage(semesterId: string): Promise<void> {
	if (!isNativeAndroid()) return;
	try {
		await AutoAttendance.deleteCachedTimetableImage({ semesterId });
	} catch {
		// Ignore if native cache bridge is unavailable
	}
}
