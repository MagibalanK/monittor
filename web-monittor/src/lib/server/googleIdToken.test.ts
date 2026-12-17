import { generateKeyPairSync, sign, type JsonWebKeyInput } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
	clearGoogleJwksCache,
	GoogleIdTokenError,
	verifyGoogleIdToken
} from './googleIdToken';

const keyA = generateKeyPairSync('rsa', { modulusLength: 2048 });
const keyB = generateKeyPairSync('rsa', { modulusLength: 2048 });

const jwkA: JsonWebKeyInput['key'] & { kid: string; alg: string; use: string } = {
	...keyA.publicKey.export({ format: 'jwk' }),
	kid: 'kid-a',
	alg: 'RS256',
	use: 'sig'
};
const jwkB: JsonWebKeyInput['key'] & { kid: string; alg: string; use: string } = {
	...keyB.publicKey.export({ format: 'jwk' }),
	kid: 'kid-b',
	alg: 'RS256',
	use: 'sig'
};

function signJwt(
	header: Record<string, unknown>,
	payload: Record<string, unknown>,
	privateKey = keyA.privateKey
): string {
	const headerB64 = Buffer.from(JSON.stringify(header)).toString('base64url');
	const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
	const signature = sign('RSA-SHA256', Buffer.from(`${headerB64}.${payloadB64}`), privateKey);
	return `${headerB64}.${payloadB64}.${signature.toString('base64url')}`;
}

function makeJwksResponse(keys: unknown[], cacheControl = 'public, max-age=3600') {
	return new Response(JSON.stringify({ keys }), {
		status: 200,
		headers: {
			'Content-Type': 'application/json',
			'Cache-Control': cacheControl
		}
	});
}

const NOW = 1_800_000_000;
const CLIENT_ID = 'test-client.apps.googleusercontent.com';
const NONCE = 'nonce-123456';

function validClaims(overrides: Record<string, unknown> = {}) {
	return {
		iss: 'https://accounts.google.com',
		aud: CLIENT_ID,
		sub: 'google-sub-42',
		email: 'student@gmail.com',
		email_verified: true,
		name: 'Student Name',
		picture: 'https://example.com/avatar.png',
		nonce: NONCE,
		iat: NOW - 10,
		exp: NOW + 3600,
		...overrides
	};
}

describe('verifyGoogleIdToken', () => {
	beforeEach(() => {
		clearGoogleJwksCache();
	});

	it('verifies a valid RS256 Google ID token and caches JWKS', async () => {
		const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(makeJwksResponse([jwkA]));
		const token = signJwt({ alg: 'RS256', kid: 'kid-a', typ: 'JWT' }, validClaims());

		const profile = await verifyGoogleIdToken(token, {
			expectedClientId: CLIENT_ID,
			expectedNonce: NONCE,
			nowSeconds: NOW,
			fetchImpl
		});

		expect(profile).toEqual({
			sub: 'google-sub-42',
			email: 'student@gmail.com',
			name: 'Student Name',
			picture: 'https://example.com/avatar.png'
		});

		const profile2 = await verifyGoogleIdToken(token, {
			expectedClientId: CLIENT_ID,
			expectedNonce: NONCE,
			nowSeconds: NOW,
			fetchImpl
		});
		expect(profile2.sub).toBe('google-sub-42');
		expect(fetchImpl).toHaveBeenCalledTimes(1);
	});

	it('accepts accounts.google.com issuer without scheme', async () => {
		const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(makeJwksResponse([jwkA]));
		const token = signJwt(
			{ alg: 'RS256', kid: 'kid-a' },
			validClaims({ iss: 'accounts.google.com' })
		);

		const profile = await verifyGoogleIdToken(token, {
			expectedClientId: CLIENT_ID,
			expectedNonce: NONCE,
			nowSeconds: NOW,
			fetchImpl
		});
		expect(profile.email).toBe('student@gmail.com');
	});

	it('refreshes JWKS once on unknown kid to support key rotation', async () => {
		const fetchImpl = vi
			.fn<typeof fetch>()
			.mockResolvedValueOnce(makeJwksResponse([jwkA]))
			.mockResolvedValueOnce(makeJwksResponse([jwkB]));

		// Prime cache with kid-a
		const tokenA = signJwt({ alg: 'RS256', kid: 'kid-a' }, validClaims());
		await verifyGoogleIdToken(tokenA, {
			expectedClientId: CLIENT_ID,
			expectedNonce: NONCE,
			nowSeconds: NOW,
			fetchImpl
		});

		// Verify token signed with newly rotated kid-b
		const tokenB = signJwt({ alg: 'RS256', kid: 'kid-b' }, validClaims(), keyB.privateKey);
		const profile = await verifyGoogleIdToken(tokenB, {
			expectedClientId: CLIENT_ID,
			expectedNonce: NONCE,
			nowSeconds: NOW,
			fetchImpl
		});

		expect(profile.sub).toBe('google-sub-42');
		expect(fetchImpl).toHaveBeenCalledTimes(2);
	});

	it.each([
		['wrong audience', { aud: 'other-client.apps.googleusercontent.com' }],
		['wrong issuer', { iss: 'https://evil.example.com' }],
		['wrong nonce', { nonce: 'wrong-nonce' }],
		['missing nonce', { nonce: undefined }],
		['expired token', { exp: NOW - 120 }],
		['future nbf', { nbf: NOW + 120 }],
		['future iat', { iat: NOW + 120 }]
	])('rejects %s', async (_label, overrides) => {
		const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(makeJwksResponse([jwkA]));
		const token = signJwt({ alg: 'RS256', kid: 'kid-a' }, validClaims(overrides));

		await expect(
			verifyGoogleIdToken(token, {
				expectedClientId: CLIENT_ID,
				expectedNonce: NONCE,
				nowSeconds: NOW,
				fetchImpl
			})
		).rejects.toMatchObject({ name: 'GoogleIdTokenError', code: 'invalid_token' });
	});

	it('rejects unverified email with unverified_email code', async () => {
		const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(makeJwksResponse([jwkA]));
		const token = signJwt(
			{ alg: 'RS256', kid: 'kid-a' },
			validClaims({ email_verified: false })
		);

		await expect(
			verifyGoogleIdToken(token, {
				expectedClientId: CLIENT_ID,
				expectedNonce: NONCE,
				nowSeconds: NOW,
				fetchImpl
			})
		).rejects.toMatchObject({ name: 'GoogleIdTokenError', code: 'unverified_email' });
	});

	it('rejects tampered signature and non-RS256 alg', async () => {
		const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(makeJwksResponse([jwkA]));
		const good = signJwt({ alg: 'RS256', kid: 'kid-a' }, validClaims());
		const [h, , s] = good.split('.');
		const tamperedPayload = Buffer.from(JSON.stringify(validClaims({ sub: 'evil' }))).toString(
			'base64url'
		);

		await expect(
			verifyGoogleIdToken(`${h}.${tamperedPayload}.${s}`, {
				expectedClientId: CLIENT_ID,
				expectedNonce: NONCE,
				nowSeconds: NOW,
				fetchImpl
			})
		).rejects.toBeInstanceOf(GoogleIdTokenError);

		const hsToken = signJwt({ alg: 'HS256', kid: 'kid-a' }, validClaims());
		await expect(
			verifyGoogleIdToken(hsToken, {
				expectedClientId: CLIENT_ID,
				expectedNonce: NONCE,
				nowSeconds: NOW,
				fetchImpl
			})
		).rejects.toMatchObject({ code: 'invalid_token' });
	});
});
