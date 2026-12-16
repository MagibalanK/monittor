import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { clearNativeAuthSession, syncNativeAuthSession } from './autoAttendance';
import {
	MOBILE_BOOTSTRAP_CACHE_KEY,
	clearMobileSessionToken,
	getApiBaseUrl,
	isNativeAndroid,
	setMobileSessionToken
} from './platform';
import type { AuthUser } from '$lib/types';

export async function startMobileOAuth(provider: 'google' | 'dauth'): Promise<void> {
	if (!isNativeAndroid()) return;
	const base = getApiBaseUrl();
	const url = `${base}/auth/${provider}?mobile=1`;
	await Browser.open({ url, presentationStyle: 'popover' });
}

export async function exchangeMobileAuthTicket(
	ticket: string
): Promise<{ token: string; user: AuthUser }> {
	const base = getApiBaseUrl();
	const res = await fetch(`${base}/auth/mobile/exchange`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ ticket })
	});
	if (!res.ok) {
		let message = 'Could not complete sign-in.';
		try {
			const data = (await res.json()) as { message?: string };
			if (data?.message) message = data.message;
		} catch {
			// keep fallback
		}
		throw new Error(message);
	}
	const data = (await res.json()) as { token: string; user: AuthUser };
	setMobileSessionToken(data.token);
	await syncNativeAuthSession();
	return data;
}

export async function logoutMobileSession(): Promise<void> {
	clearMobileSessionToken();
	if (typeof window !== 'undefined') {
		try {
			window.localStorage.removeItem(MOBILE_BOOTSTRAP_CACHE_KEY);
		} catch {
			// ignore
		}
	}
	await clearNativeAuthSession();
}

export function listenMobileAuthCallback(handlers: {
	onSuccess: () => void | Promise<void>;
	onError: (errorCode: string) => void;
}): () => void {
	if (!isNativeAndroid()) return () => {};
	let removed = false;
	const handlePromise = App.addListener('appUrlOpen', async (event) => {
		if (removed) return;
		if (!event.url || !event.url.startsWith('monittor://auth/callback')) return;

		await Browser.close().catch(() => {});

		try {
			const parsed = new URL(event.url);
			const errorCode = parsed.searchParams.get('error');
			if (errorCode) {
				handlers.onError(errorCode);
				return;
			}
			const ticket = parsed.searchParams.get('ticket');
			if (!ticket) {
				handlers.onError('invalid_oauth_state');
				return;
			}
			await exchangeMobileAuthTicket(ticket);
			await handlers.onSuccess();
		} catch {
			handlers.onError('mobile_exchange_failed');
		}
	});

	return () => {
		removed = true;
		void handlePromise.then((handle) => handle.remove());
	};
}
