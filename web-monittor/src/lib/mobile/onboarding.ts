export const ANDROID_ONBOARDING_STORAGE_PREFIX = 'monittor:android-onboarding-done:v1:';

export function getAndroidOnboardingKey(userId: string): string {
	return `${ANDROID_ONBOARDING_STORAGE_PREFIX}${userId}`;
}

export function hasCompletedAndroidOnboarding(
	userId: string,
	storage: Pick<Storage, 'getItem'> | null | undefined = typeof window !== 'undefined'
		? window.localStorage
		: null
): boolean {
	if (!userId || !storage) return true;
	try {
		return storage.getItem(getAndroidOnboardingKey(userId)) === '1';
	} catch {
		return true;
	}
}

export function markAndroidOnboardingCompleted(
	userId: string,
	storage: Pick<Storage, 'setItem'> | null | undefined = typeof window !== 'undefined'
		? window.localStorage
		: null
): void {
	if (!userId || !storage) return;
	try {
		storage.setItem(getAndroidOnboardingKey(userId), '1');
	} catch {
		// Ignore storage quota/privacy failures
	}
}
