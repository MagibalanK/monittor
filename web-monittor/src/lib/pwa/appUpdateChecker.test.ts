import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	APP_UPDATE_FOCUS_COOLDOWN_MS,
	APP_UPDATE_INTERVAL_MS,
	createAppUpdateChecker
} from './appUpdateChecker';

afterEach(() => {
	vi.useRealTimers();
});

describe('createAppUpdateChecker', () => {
	it('checks immediately on start and every 5 minutes, stopping once an update is found', async () => {
		vi.useFakeTimers();
		let calls = 0;
		const onUpdateAvailable = vi.fn();

		const checker = createAppUpdateChecker({
			checkForUpdate: async () => {
				calls += 1;
				return calls === 3;
			},
			onUpdateAvailable,
			isDocumentVisible: () => true,
			isOnline: () => true
		});

		checker.start();
		await vi.advanceTimersByTimeAsync(0);
		expect(calls).toBe(1);
		expect(onUpdateAvailable).not.toHaveBeenCalled();

		await vi.advanceTimersByTimeAsync(APP_UPDATE_INTERVAL_MS);
		expect(calls).toBe(2);
		expect(onUpdateAvailable).not.toHaveBeenCalled();

		await vi.advanceTimersByTimeAsync(APP_UPDATE_INTERVAL_MS);
		expect(calls).toBe(3);
		expect(onUpdateAvailable).toHaveBeenCalledTimes(1);

		await vi.advanceTimersByTimeAsync(APP_UPDATE_INTERVAL_MS * 2);
		expect(calls).toBe(3);

		checker.stop();
	});

	it('skips checks while hidden, offline, or in flight and respects focus cooldown', async () => {
		vi.useFakeTimers();
		let visible = false;
		let online = true;
		let clock = 10_000;
		const checkForUpdate = vi.fn(async () => false);
		const onUpdateAvailable = vi.fn();

		const checker = createAppUpdateChecker({
			checkForUpdate,
			onUpdateAvailable,
			isDocumentVisible: () => visible,
			isOnline: () => online,
			now: () => clock
		});

		await checker.checkNow();
		expect(checkForUpdate).toHaveBeenCalledTimes(0);

		visible = true;
		online = false;
		await checker.checkNow();
		expect(checkForUpdate).toHaveBeenCalledTimes(0);

		online = true;
		await checker.checkNow({ respectCooldown: true });
		expect(checkForUpdate).toHaveBeenCalledTimes(1);

		clock += APP_UPDATE_FOCUS_COOLDOWN_MS - 1;
		await checker.checkNow({ respectCooldown: true });
		expect(checkForUpdate).toHaveBeenCalledTimes(1);

		clock += 1;
		await checker.checkNow({ respectCooldown: true });
		expect(checkForUpdate).toHaveBeenCalledTimes(2);
	});

	it('swallows check failures and retries on the next interval', async () => {
		vi.useFakeTimers();
		let attempt = 0;
		const onUpdateAvailable = vi.fn();

		const checker = createAppUpdateChecker({
			checkForUpdate: async () => {
				attempt += 1;
				if (attempt === 1) throw new Error('network error');
				return true;
			},
			onUpdateAvailable,
			isDocumentVisible: () => true,
			isOnline: () => true
		});

		checker.start();
		await vi.advanceTimersByTimeAsync(0);
		expect(attempt).toBe(1);
		expect(onUpdateAvailable).not.toHaveBeenCalled();

		await vi.advanceTimersByTimeAsync(APP_UPDATE_INTERVAL_MS);
		expect(attempt).toBe(2);
		expect(onUpdateAvailable).toHaveBeenCalledTimes(1);

		checker.stop();
	});
});
