import { describe, expect, it } from 'vitest';
import {
	getAndroidOnboardingKey,
	hasCompletedAndroidOnboarding,
	markAndroidOnboardingCompleted
} from './onboarding';

function createMemoryStorage() {
	const map = new Map<string, string>();
	return {
		getItem: (key: string) => map.get(key) ?? null,
		setItem: (key: string, value: string) => {
			map.set(key, value);
		}
	};
}

describe('android onboarding storage', () => {
	it('tracks completion per user id', () => {
		const storage = createMemoryStorage();
		expect(hasCompletedAndroidOnboarding('user-a', storage)).toBe(false);
		expect(hasCompletedAndroidOnboarding('user-b', storage)).toBe(false);

		markAndroidOnboardingCompleted('user-a', storage);
		expect(storage.getItem(getAndroidOnboardingKey('user-a'))).toBe('1');
		expect(hasCompletedAndroidOnboarding('user-a', storage)).toBe(true);
		expect(hasCompletedAndroidOnboarding('user-b', storage)).toBe(false);
	});

	it('treats missing storage or empty user id as completed so UI cannot get stuck', () => {
		const storage = createMemoryStorage();
		expect(hasCompletedAndroidOnboarding('', storage)).toBe(true);
		expect(hasCompletedAndroidOnboarding('user-a', null)).toBe(true);
	});
});
