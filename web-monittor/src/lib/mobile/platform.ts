import { Capacitor } from '@capacitor/core';

const MOBILE_TOKEN_KEY = 'monittor.mobile.sessionToken.v1';
const MOBILE_API_BASE_KEY = 'monittor.mobile.apiBaseUrl.v1';
export const MOBILE_BOOTSTRAP_CACHE_KEY = 'monittor.mobile.lastBootstrap.v1';
const DEFAULT_MOBILE_API_BASE = 'https://monittor.vercel.app';

export function isNativeAndroid(): boolean {
	if (typeof window === 'undefined') return false;
	try {
		return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
	} catch {
		return false;
	}
}

export function getApiBaseUrl(): string {
	if (!isNativeAndroid()) return '';
	if (typeof window !== 'undefined') {
		try {
			const override = window.localStorage.getItem(MOBILE_API_BASE_KEY)?.trim();
			if (override) return override.replace(/\/$/, '');
		} catch {
			// ignore storage access errors
		}
	}
	const envUrl = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim();
	return (envUrl || DEFAULT_MOBILE_API_BASE).replace(/\/$/, '');
}

export function setCustomApiBaseUrl(url: string | null) {
	if (typeof window === 'undefined') return;
	try {
		if (!url || !url.trim()) {
			window.localStorage.removeItem(MOBILE_API_BASE_KEY);
		} else {
			window.localStorage.setItem(MOBILE_API_BASE_KEY, url.trim().replace(/\/$/, ''));
		}
	} catch {
		// ignore
	}
}

export function resolveApiUrl(path: string): string {
	if (!path.startsWith('/')) return path;
	const base = getApiBaseUrl();
	return base ? `${base}${path}` : path;
}

export function getMobileSessionToken(): string | null {
	if (typeof window === 'undefined') return null;
	try {
		return window.localStorage.getItem(MOBILE_TOKEN_KEY);
	} catch {
		return null;
	}
}

export function setMobileSessionToken(token: string) {
	if (typeof window === 'undefined') return;
	try {
		window.localStorage.setItem(MOBILE_TOKEN_KEY, token);
	} catch {
		// ignore
	}
}

export function clearMobileSessionToken() {
	if (typeof window === 'undefined') return;
	try {
		window.localStorage.removeItem(MOBILE_TOKEN_KEY);
	} catch {
		// ignore
	}
}
