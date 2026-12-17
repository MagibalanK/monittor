import { beforeEach, describe, expect, it, vi } from 'vitest';

const pluginMock = vi.hoisted(() => ({
	signIn: vi.fn(),
	signOut: vi.fn().mockResolvedValue(undefined)
}));

const platformMock = vi.hoisted(() => ({
	isNativeAndroid: vi.fn(() => true),
	getApiBaseUrl: vi.fn(() => 'https://monittor.vercel.app'),
	setMobileSessionToken: vi.fn(),
	saveCachedMobileUser: vi.fn(),
	clearMobileSessionToken: vi.fn()
}));

const autoAttendanceMock = vi.hoisted(() => ({
	syncNativeAuthSession: vi.fn().mockResolvedValue(undefined),
	clearNativeAuthSession: vi.fn().mockResolvedValue(undefined)
}));

vi.mock('@capacitor/app', () => ({
	App: { addListener: vi.fn() }
}));

vi.mock('@capacitor/browser', () => ({
	Browser: { open: vi.fn(), close: vi.fn() }
}));

vi.mock('@capacitor/core', () => ({
	registerPlugin: vi.fn(() => pluginMock)
}));

vi.mock('./platform', () => platformMock);
vi.mock('./autoAttendance', () => autoAttendanceMock);

import { MobileAuthError, signInWithNativeGoogle } from './auth';

describe('signInWithNativeGoogle', () => {
	const fetchMock = vi.fn();

	beforeEach(() => {
		vi.clearAllMocks();
		platformMock.isNativeAndroid.mockReturnValue(true);
		vi.stubGlobal('fetch', fetchMock);
	});

	it('falls back to browser OAuth when the native plugin returns fallback or throws', async () => {
		fetchMock.mockResolvedValue({
			ok: true,
			json: async () => ({ clientId: 'cid', nonce: 'n1', nonceToken: 'nt1' })
		});

		pluginMock.signIn.mockResolvedValueOnce({ status: 'fallback' });
		await expect(signInWithNativeGoogle()).resolves.toBe('fallback');

		pluginMock.signIn.mockRejectedValueOnce(new Error('Provider error'));
		await expect(signInWithNativeGoogle()).resolves.toBe('fallback');
	});

	it('returns cancelled when the credential picker is dismissed or cancelled', async () => {
		fetchMock.mockResolvedValue({
			ok: true,
			json: async () => ({ clientId: 'cid', nonce: 'n1', nonceToken: 'nt1' })
		});
		pluginMock.signIn.mockResolvedValueOnce({ status: 'cancelled' });

		await expect(signInWithNativeGoogle()).resolves.toBe('cancelled');
	});

	it('completes session setup when verified and preserves server errors', async () => {
		const user = { id: 'u1', email: 'test@example.com', name: 'Test' };
		fetchMock
			.mockResolvedValueOnce({
				ok: true,
				json: async () => ({ clientId: 'cid', nonce: 'n1', nonceToken: 'nt1' })
			})
			.mockResolvedValueOnce({
				ok: true,
				json: async () => ({ token: 'tok-123', user })
			});
		pluginMock.signIn.mockResolvedValueOnce({ status: 'success', idToken: 'id-tok' });

		await expect(signInWithNativeGoogle()).resolves.toBe('success');
		expect(platformMock.setMobileSessionToken).toHaveBeenCalledWith('tok-123');
		expect(platformMock.saveCachedMobileUser).toHaveBeenCalledWith(user);
		expect(autoAttendanceMock.syncNativeAuthSession).toHaveBeenCalledTimes(1);

		fetchMock
			.mockResolvedValueOnce({
				ok: true,
				json: async () => ({ clientId: 'cid', nonce: 'n2', nonceToken: 'nt2' })
			})
			.mockResolvedValueOnce({
				ok: false,
				json: async () => ({ error: 'google_unverified_email' })
			});
		pluginMock.signIn.mockResolvedValueOnce({ status: 'success', idToken: 'id-tok' });

		await expect(signInWithNativeGoogle()).rejects.toBeInstanceOf(MobileAuthError);
	});
});
