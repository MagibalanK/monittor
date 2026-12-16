import { get } from 'svelte/store';
import { fetchMobileAutoAttendancePlanApi } from '$lib/api/client';
import {
	syncNativeAuthSession,
	syncNativeAutoAttendancePlan
} from '$lib/mobile/autoAttendance';
import { isNativeAndroid } from '$lib/mobile/platform';
import { saveStatus } from '$lib/stores/saveStatus';
import { getTodayIso } from '$lib/utils/dates';

let syncTimer: ReturnType<typeof setTimeout> | null = null;
let inflightSync: Promise<void> | null = null;

function waitForSavesIdle(timeoutMs = 5000): Promise<void> {
	if (get(saveStatus).pendingCount === 0) return Promise.resolve();
	return new Promise((resolve) => {
		let unsub: (() => void) | null = null;
		const timer = setTimeout(() => {
			unsub?.();
			resolve();
		}, timeoutMs);
		unsub = saveStatus.subscribe((state) => {
			if (state.pendingCount === 0) {
				clearTimeout(timer);
				unsub?.();
				resolve();
			}
		});
	});
}

export async function syncNativeAutoAttendanceNow(): Promise<void> {
	if (!isNativeAndroid()) return;
	if (inflightSync) return inflightSync;

	inflightSync = (async () => {
		try {
			await waitForSavesIdle();
			await syncNativeAuthSession();
			const plan = await fetchMobileAutoAttendancePlanApi(getTodayIso());
			await syncNativeAutoAttendancePlan(plan);
		} catch (err) {
			console.warn('Auto-attendance plan sync skipped:', err);
		} finally {
			inflightSync = null;
		}
	})();

	return inflightSync;
}

export function scheduleNativeAutoAttendanceSync(delayMs = 600): void {
	if (!isNativeAndroid()) return;
	if (syncTimer) clearTimeout(syncTimer);
	syncTimer = setTimeout(() => {
		syncTimer = null;
		void syncNativeAutoAttendanceNow();
	}, delayMs);
}
