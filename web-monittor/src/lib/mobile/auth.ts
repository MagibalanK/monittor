import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { registerPlugin } from '@capacitor/core';
import { clearNativeAuthSession, syncNativeAuthSession } from './autoAttendance';
import { clearWebTimetableImageCache } from './timetableImageCache';
import {
	clearMobileSessionToken,
	getApiBaseUrl,
	isNativeAndroid,
	saveCachedMobileUser,
	setMobileSessionToken
} from './platform';
import type { AuthUser } from '$lib/types';

type GoogleAuthSignInResult =
	| { status: 'success'; idToken: string }
	| { status: 'cancelled' | 'unsupported' | 'no_credential' | 'fallback' };

interface GoogleAuthPluginInterface {
	signIn(options: { serverClientId: string; nonce: string }): Promise<GoogleAuthSignInResult>;
	signOut(): Promise<void>;
}

const GoogleAuth = registerPlugin<GoogleAuthPluginInterface>('GoogleAuth');

export class MobileAuthError extends Error {
	readonly code: string;

	constructor(code: string, message?: string) {
		super(message ?? code);
		this.name = 'MobileAuthError';
		this.code = code;
	}
}

export async function signInWithNativeGoogle(): Promise<'success' | 'cancelled' | 'fallback'> {
	if (!isNativeAndroid()) return 'fallback';
	const base = getApiBaseUrl();

	const challengeRes = await fetch(`${base}/auth/mobile/google`, {
		method: 'GET',
		cache: 'no-store'
	});
	if (!challengeRes.ok) {
		const errBody = (await challengeRes.json().catch(() => null)) as { error?: string } | null;
		throw new MobileAuthError(errBody?.error || 'google_token_failed');
	}

	const challenge = (await challengeRes.json()) as {
		clientId?: string;
		nonce?: string;
		nonceToken?: string;
	};
	if (!challenge.clientId || !challenge.nonce || !challenge.nonceToken) {
		throw new MobileAuthError('google_token_failed');
	}

	let result: GoogleAuthSignInResult;
	try {
		result = await GoogleAuth.signIn({
			serverClientId: challenge.clientId,
			nonce: challenge.nonce
		});
	} catch (err) {
		console.warn('Native Google Sign-In failed, falling back to browser OAuth:', err);
		return 'fallback';
	}
	if (result.status === 'cancelled') {
		return 'cancelled';
	}
	if (
		result.status === 'unsupported' ||
		result.status === 'no_credential' ||
		result.status === 'fallback'
	) {
		return 'fallback';
	}
	if (result.status !== 'success' || !result.idToken) {
		return 'fallback';
	}

	const verifyRes = await fetch(`${base}/auth/mobile/google`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({
			idToken: result.idToken,
			nonceToken: challenge.nonceToken
		})
	});
	if (!verifyRes.ok) {
		const errBody = (await verifyRes.json().catch(() => null)) as { error?: string } | null;
		throw new MobileAuthError(errBody?.error || 'google_token_failed');
	}

	const data = (await verifyRes.json()) as { token: string; user: AuthUser };
	setMobileSessionToken(data.token);
	saveCachedMobileUser(data.user);
	await syncNativeAuthSession();
	return 'success';
}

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
	saveCachedMobileUser(data.user);
	await syncNativeAuthSession();
	return data;
}

export async function logoutMobileSession(): Promise<void> {
	clearMobileSessionToken();
	await clearWebTimetableImageCache();
	if (isNativeAndroid()) {
		await GoogleAuth.signOut().catch(() => {});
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
