import type { Cookies } from '@sveltejs/kit';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
	selectCalls: 0,
	rows: [] as unknown[],
	env: { SESSION_SECRET: 'test-session-secret-0123456789' } as Record<string, string | undefined>
}));

vi.mock('$lib/server/db', () => {
	const builder: any = {
		from: () => builder,
		innerJoin: () => builder,
		where: () => builder,
		limit: () => {
			state.selectCalls += 1;
			return Promise.resolve(state.rows);
		}
	};
	return {
		getDb: () => ({
			select: () => builder,
			delete: () => ({ where: () => Promise.resolve() }),
			update: () => ({ set: () => ({ where: () => Promise.resolve() }) })
		})
	};
});

vi.mock('$env/dynamic/private', () => ({ env: state.env }));
vi.mock('$env/dynamic/public', () => ({ env: {} }));

import {
	clearSessionCookie,
	consumeMobileAuthTicket,
	consumeMobileGoogleNonce,
	createMobileAuthTicket,
	createMobileGoogleNonce,
	evictSessionCache,
	evictUserSessionCache,
	extractBearerToken,
	invalidateSessionToken,
	resolveSession,
	SESSION_CACHE_COOKIE_NAME,
	updateCachedSessionUser
} from './auth';

function mockCookies(initial: Record<string, string> = {}) {
	const jar = new Map<string, string>(Object.entries(initial));
	return {
		jar,
		cookies: {
			get: (name: string) => jar.get(name),
			set: (name: string, value: string) => jar.set(name, value),
			delete: (name: string) => jar.delete(name)
		} as unknown as Cookies
	};
}

function seedUserRow(overrides: Record<string, unknown> = {}) {
	const future = new Date(Date.now() + 1000 * 60 * 60 * 24 * 25);
	state.rows = [
		{
			session: { id: 'hash', userId: 'user-1', expiresAt: future },
			user: {
				id: 'user-1',
				email: 'student@nitt.edu',
				name: 'Student',
				avatarUrl: null,
				rollNumber: null,
				department: null,
				excludeWeekends: true,
				defaultThreshold: '75.00',
				defaultOdIsPresent: false,
				compactMode: true,
				launchOverviewView: 'donut',
				themeMode: 'system',
				darkPalette: 'graphite',
				todaySwipeAction: false,
				activeSemesterId: null,
				...overrides
			}
		}
	];
}

describe('session resolution cache', () => {
	beforeEach(() => {
		state.selectCalls = 0;
		state.env.SESSION_SECRET = 'test-session-secret-0123456789';
		evictSessionCache('token-a');
		evictSessionCache('token-b');
		seedUserRow();
	});

	it('queries Postgres on page loads and skips DB on subsequent API calls', async () => {
		const { cookies, jar } = mockCookies();

		const fromPage = await resolveSession(cookies, 'token-a', {
			useCache: false,
			isSecure: false
		});
		expect(fromPage?.id).toBe('user-1');
		expect(state.selectCalls).toBe(1);
		expect(jar.get(SESSION_CACHE_COOKIE_NAME)).toBeTruthy();

		const fromApi = await resolveSession(cookies, 'token-a', {
			useCache: true,
			isSecure: false
		});
		expect(fromApi?.id).toBe('user-1');
		expect(state.selectCalls).toBe(1);
	});

	it('reuses the signed cookie cache across cold memory and rejects mismatched tokens', async () => {
		const { cookies, jar } = mockCookies();
		await resolveSession(cookies, 'token-a', { useCache: false, isSecure: false });
		const signedCookie = jar.get(SESSION_CACHE_COOKIE_NAME)!;
		expect(state.selectCalls).toBe(1);

		// Simulate a cold serverless instance: memory evicted, only signed cookie remains
		evictSessionCache('token-a');
		const coldCookies = mockCookies({ [SESSION_CACHE_COOKIE_NAME]: signedCookie });
		const resolved = await resolveSession(coldCookies.cookies, 'token-a', {
			useCache: true,
			isSecure: false
		});
		expect(resolved?.id).toBe('user-1');
		expect(state.selectCalls).toBe(1);

		// Presenting token-a's cache cookie with token-b must fall back to Postgres
		const wrongTokenCookies = mockCookies({ [SESSION_CACHE_COOKIE_NAME]: signedCookie });
		await resolveSession(wrongTokenCookies.cookies, 'token-b', {
			useCache: true,
			isSecure: false
		});
		expect(state.selectCalls).toBe(2);
	});

	it('updates cached preferences in place and evicts on logout', async () => {
		const { cookies } = mockCookies();
		const initial = (await resolveSession(cookies, 'token-a', {
			useCache: false,
			isSecure: false
		}))!;
		expect(initial.themeMode).toBe('system');

		updateCachedSessionUser('token-a', cookies, false, {
			...initial,
			themeMode: 'dark',
			darkPalette: 'obsidian'
		});
		const afterPref = await resolveSession(cookies, 'token-a', {
			useCache: true,
			isSecure: false
		});
		expect(afterPref?.themeMode).toBe('dark');
		expect(afterPref?.darkPalette).toBe('obsidian');
		expect(state.selectCalls).toBe(1);

		await invalidateSessionToken('token-a');
		clearSessionCookie(cookies);
		await resolveSession(cookies, 'token-a', { useCache: true, isSecure: false });
		expect(state.selectCalls).toBe(2);
	});

	it('evicts all cached sessions for a user on account deletion', async () => {
		const a = mockCookies();
		const b = mockCookies();
		await resolveSession(a.cookies, 'token-a', { useCache: false, isSecure: false });
		await resolveSession(b.cookies, 'token-b', { useCache: false, isSecure: false });
		expect(state.selectCalls).toBe(2);

		evictUserSessionCache('user-1');
		a.cookies.delete(SESSION_CACHE_COOKIE_NAME, { path: '/' });
		b.cookies.delete(SESSION_CACHE_COOKIE_NAME, { path: '/' });

		await resolveSession(a.cookies, 'token-a', { useCache: true, isSecure: false });
		await resolveSession(b.cookies, 'token-b', { useCache: true, isSecure: false });
		expect(state.selectCalls).toBe(4);
	});

	it('does not issue or trust the cache cookie when SESSION_SECRET is unset', async () => {
		state.env.SESSION_SECRET = '';
		const { cookies, jar } = mockCookies();

		await resolveSession(cookies, 'token-a', { useCache: false, isSecure: false });
		expect(jar.get(SESSION_CACHE_COOKIE_NAME)).toBeUndefined();

		// Memory cache still accelerates requests in the same server process
		await resolveSession(cookies, 'token-a', { useCache: true, isSecure: false });
		expect(state.selectCalls).toBe(1);
	});

	it('extracts Bearer tokens, resolves Bearer sessions without cookie writes, and validates mobile auth tickets', async () => {
		expect(
			extractBearerToken(
				new Request('http://localhost/api/bootstrap', {
					headers: { Authorization: 'Bearer abc-123' }
				})
			)
		).toBe('abc-123');
		expect(extractBearerToken(new Request('http://localhost/api/bootstrap'))).toBeNull();

		const { cookies, jar } = mockCookies();
		const user = await resolveSession(cookies, 'token-a', {
			useCache: false,
			isSecure: true,
			isBearer: true
		});
		expect(user?.id).toBe('user-1');
		expect(jar.size).toBe(0);

		const ticket = createMobileAuthTicket('raw-session-token');
		expect(consumeMobileAuthTicket(ticket)).toBe('raw-session-token');
		expect(consumeMobileAuthTicket(`${ticket}tamper`)).toBeNull();

		const nonceToken = createMobileGoogleNonce('nonce-value');
		expect(consumeMobileGoogleNonce(nonceToken)).toBe('nonce-value');
		expect(consumeMobileGoogleNonce(ticket)).toBeNull();
		expect(consumeMobileGoogleNonce(`${nonceToken}tamper`)).toBeNull();
	});
});
