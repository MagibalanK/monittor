import { Capacitor } from '@capacitor/core';
import type { AuthUser, DashboardPayload } from '$lib/types';

export interface MobileBootstrapPayload {
	user: AuthUser;
	isAdmin: boolean;
	initialTodayIso: string;
	initialWeekMondayIso: string;
	dashboard: DashboardPayload;
}

const MOBILE_TOKEN_KEY = 'monittor.mobile.sessionToken.v1';
const MOBILE_API_BASE_KEY = 'monittor.mobile.apiBaseUrl.v1';
const MOBILE_USER_CACHE_KEY = 'monittor.mobile.lastUser.v1';
export const MOBILE_BOOTSTRAP_CACHE_KEY = 'monittor.mobile.lastBootstrap.v1';
const DEFAULT_MOBILE_API_BASE = 'https://monittor.vercel.app';

let inMemoryBootstrap: MobileBootstrapPayload | null = null;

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

export function saveCachedMobileUser(user: AuthUser) {
	if (typeof window === 'undefined') return;
	if (inMemoryBootstrap && inMemoryBootstrap.user.id === user.id) {
		inMemoryBootstrap = { ...inMemoryBootstrap, user };
	}
	try {
		window.localStorage.setItem(MOBILE_USER_CACHE_KEY, JSON.stringify(user));
	} catch {
		// ignore storage quota errors
	}
}

export function saveCachedMobileBootstrap(bootstrap: MobileBootstrapPayload) {
	if (typeof window === 'undefined') return;
	inMemoryBootstrap = bootstrap;
	saveCachedMobileUser(bootstrap.user);
	try {
		window.localStorage.setItem(MOBILE_BOOTSTRAP_CACHE_KEY, JSON.stringify(bootstrap));
	} catch {
		// ignore storage quota errors
	}
}

export function updateCachedMobileDashboard(dashboard: DashboardPayload) {
	if (typeof window === 'undefined' || !inMemoryBootstrap) return;
	inMemoryBootstrap = {
		...inMemoryBootstrap,
		initialTodayIso: dashboard.todayIso,
		initialWeekMondayIso: dashboard.weekMondayIso,
		dashboard
	};
}

export function patchCachedMobileSemesterMeta(
	semesterId: string,
	patch: Partial<DashboardPayload['semesters'][number]>
) {
	if (typeof window === 'undefined') return;
	const current = inMemoryBootstrap ?? readCachedMobileBootstrap();
	if (!current) return;
	const nextSemesters = current.dashboard.semesters.map((sem) =>
		sem.id === semesterId ? { ...sem, ...patch } : sem
	);
	const nextBootstrap: MobileBootstrapPayload = {
		...current,
		dashboard: {
			...current.dashboard,
			semesters: nextSemesters
		}
	};
	inMemoryBootstrap = nextBootstrap;
	try {
		window.localStorage.setItem(MOBILE_BOOTSTRAP_CACHE_KEY, JSON.stringify(nextBootstrap));
	} catch {
		// ignore storage quota errors
	}
}

export function readCachedMobileBootstrap(): MobileBootstrapPayload | null {
	if (typeof window === 'undefined') return null;
	if (inMemoryBootstrap?.user?.id && inMemoryBootstrap?.dashboard) {
		return inMemoryBootstrap;
	}
	try {
		const raw = window.localStorage.getItem(MOBILE_BOOTSTRAP_CACHE_KEY);
		if (!raw) return null;
		const parsed = JSON.parse(raw) as Partial<MobileBootstrapPayload>;
		if (parsed?.user?.id && parsed?.dashboard) {
			const hydrated: MobileBootstrapPayload = {
				user: parsed.user,
				isAdmin: Boolean(parsed.isAdmin),
				initialTodayIso: parsed.initialTodayIso ?? parsed.dashboard.todayIso,
				initialWeekMondayIso:
					parsed.initialWeekMondayIso ?? parsed.dashboard.weekMondayIso,
				dashboard: parsed.dashboard
			};
			inMemoryBootstrap = hydrated;
			return hydrated;
		}
	} catch {
		// ignore malformed cache
	}
	return null;
}

export function readCachedMobileUser(): AuthUser | null {
	if (typeof window === 'undefined') return null;
	try {
		const raw = window.localStorage.getItem(MOBILE_USER_CACHE_KEY);
		if (raw) {
			const parsed = JSON.parse(raw) as Partial<AuthUser>;
			if (parsed?.id && parsed?.email) {
				return parsed as AuthUser;
			}
		}
	} catch {
		// ignore malformed cache
	}
	return readCachedMobileBootstrap()?.user ?? null;
}

export function clearMobileSessionToken() {
	inMemoryBootstrap = null;
	if (typeof window === 'undefined') return;
	try {
		window.localStorage.removeItem(MOBILE_TOKEN_KEY);
		window.localStorage.removeItem(MOBILE_USER_CACHE_KEY);
		window.localStorage.removeItem(MOBILE_BOOTSTRAP_CACHE_KEY);
	} catch {
		// ignore
	}
}
