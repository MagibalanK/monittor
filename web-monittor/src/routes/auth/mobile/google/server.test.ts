import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
	dbConfigured: true,
	configured: true,
	clientId: 'web-client.apps.googleusercontent.com',
	verifyGoogleIdToken: vi.fn(),
	upsertOAuthUser: vi.fn(),
	createSession: vi.fn()
}));

vi.mock('$lib/server/db', () => ({
	isDatabaseConfigured: () => state.dbConfigured
}));

vi.mock('$lib/server/auth', async () => {
	const actual = await vi.importActual<typeof import('$lib/server/auth')>('$lib/server/auth');
	return {
		...actual,
		getGoogleOAuthConfig: () => ({
			configured: state.configured,
			clientId: state.clientId,
			clientSecret: 'secret',
			redirectUri: 'https://monittor.vercel.app/auth/google/callback'
		}),
		upsertOAuthUser: state.upsertOAuthUser,
		createSession: state.createSession
	};
});

vi.mock('$lib/server/googleIdToken', async () => {
	const actual = await vi.importActual<typeof import('$lib/server/googleIdToken')>(
		'$lib/server/googleIdToken'
	);
	return {
		...actual,
		verifyGoogleIdToken: state.verifyGoogleIdToken
	};
});

vi.mock('$env/dynamic/private', () => ({
	env: { SESSION_SECRET: 'test-session-secret-0123456789' }
}));
vi.mock('$env/dynamic/public', () => ({ env: {} }));

import { createMobileGoogleNonce } from '$lib/server/auth';
import { GoogleIdTokenError } from '$lib/server/googleIdToken';
import { GET, POST } from './+server';

describe('/auth/mobile/google', () => {
	beforeEach(() => {
		state.dbConfigured = true;
		state.configured = true;
		state.verifyGoogleIdToken.mockReset();
		state.upsertOAuthUser.mockReset();
		state.createSession.mockReset();
	});

	it('GET returns clientId, nonce, and signed nonceToken', async () => {
		const res = await GET({ url: new URL('https://monittor.vercel.app/auth/mobile/google') } as never);
		expect(res.status).toBe(200);
		expect(res.headers.get('cache-control')).toBe('no-store');
		const body = (await res.json()) as { clientId: string; nonce: string; nonceToken: string };
		expect(body.clientId).toBe(state.clientId);
		expect(body.nonce.length).toBeGreaterThan(10);
		expect(body.nonceToken).toContain('.');
	});

	it('GET returns 503 when Google OAuth is unconfigured', async () => {
		state.configured = false;
		const res = await GET({ url: new URL('https://monittor.vercel.app/auth/mobile/google') } as never);
		expect(res.status).toBe(503);
		expect(await res.json()).toEqual({ error: 'google_not_configured' });
	});

	it('POST verifies idToken + nonce, creates session, and returns token and user', async () => {
		const nonceToken = createMobileGoogleNonce('nonce-abc');
		state.verifyGoogleIdToken.mockResolvedValue({
			sub: 'google-1',
			email: 'u@example.com',
			name: 'User',
			picture: 'https://example.com/p.png'
		});
		state.upsertOAuthUser.mockResolvedValue({
			id: 'user-1',
			email: 'u@example.com',
			name: 'User',
			avatarUrl: 'https://example.com/p.png',
			rollNumber: null,
			department: null,
			googleId: 'google-1',
			dauthId: null,
			excludeWeekends: true,
			defaultThreshold: '75.00',
			defaultOdIsPresent: false,
			compactMode: true,
			launchOverviewView: 'donut',
			themeMode: 'system',
			darkPalette: 'graphite',
			todaySwipeAction: false,
			autoAttendanceEnabled: false,
			autoMarkAbsentOnMiss: true,
			activeSemesterId: null
		});
		state.createSession.mockResolvedValue('sess-token-1');

		const res = await POST({
			url: new URL('https://monittor.vercel.app/auth/mobile/google'),
			request: new Request('https://monittor.vercel.app/auth/mobile/google', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ idToken: 'raw-id-token', nonceToken })
			})
		} as never);

		expect(res.status).toBe(200);
		expect(state.verifyGoogleIdToken).toHaveBeenCalledWith('raw-id-token', {
			expectedClientId: state.clientId,
			expectedNonce: 'nonce-abc'
		});
		const body = (await res.json()) as { token: string; user: { id: string; email: string } };
		expect(body.token).toBe('sess-token-1');
		expect(body.user.id).toBe('user-1');
		expect(body.user.email).toBe('u@example.com');
	});

	it('POST rejects bad nonceToken and unverified email', async () => {
		const badNonceRes = await POST({
			url: new URL('https://monittor.vercel.app/auth/mobile/google'),
			request: new Request('https://monittor.vercel.app/auth/mobile/google', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ idToken: 'tok', nonceToken: 'bad' })
			})
		} as never);
		expect(badNonceRes.status).toBe(400);
		expect(await badNonceRes.json()).toEqual({ error: 'invalid_oauth_state' });

		state.verifyGoogleIdToken.mockRejectedValue(
			new GoogleIdTokenError('unverified_email', 'not verified')
		);
		const unverifiedRes = await POST({
			url: new URL('https://monittor.vercel.app/auth/mobile/google'),
			request: new Request('https://monittor.vercel.app/auth/mobile/google', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					idToken: 'tok',
					nonceToken: createMobileGoogleNonce('nonce-xyz')
				})
			})
		} as never);
		expect(unverifiedRes.status).toBe(403);
		expect(await unverifiedRes.json()).toEqual({ error: 'google_unverified_email' });
	});
});
