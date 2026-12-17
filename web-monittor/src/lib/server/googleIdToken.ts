import { createPublicKey, timingSafeEqual, verify, type JsonWebKeyInput } from 'node:crypto';

const GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const VALID_GOOGLE_ISSUERS = new Set(['https://accounts.google.com', 'accounts.google.com']);
const CLOCK_SKEW_SECONDS = 60;
const DEFAULT_CACHE_TTL_MS = 60 * 60 * 1000;
const MAX_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

export type GoogleIdTokenErrorCode = 'invalid_token' | 'unverified_email' | 'jwks_unavailable';

export class GoogleIdTokenError extends Error {
	readonly code: GoogleIdTokenErrorCode;

	constructor(code: GoogleIdTokenErrorCode, message: string) {
		super(message);
		this.name = 'GoogleIdTokenError';
		this.code = code;
	}
}

export interface VerifiedGoogleProfile {
	sub: string;
	email: string;
	name: string | null;
	picture: string | null;
}

type GoogleJwk = JsonWebKeyInput['key'] & {
	kid?: string;
	alg?: string;
	use?: string;
	kty?: string;
	n?: string;
	e?: string;
};

interface JwksCacheEntry {
	keysByKid: Map<string, GoogleJwk>;
	expiresAt: number;
}

let jwksCache: JwksCacheEntry | null = null;

export function clearGoogleJwksCache(): void {
	jwksCache = null;
}

function parseMaxAgeMs(cacheControl: string | null): number {
	if (!cacheControl) return DEFAULT_CACHE_TTL_MS;
	const match = /max-age=(\d+)/i.exec(cacheControl);
	if (!match) return DEFAULT_CACHE_TTL_MS;
	const seconds = Number(match[1]);
	if (!Number.isFinite(seconds) || seconds <= 0) return DEFAULT_CACHE_TTL_MS;
	return Math.min(seconds * 1000, MAX_CACHE_TTL_MS);
}

async function fetchGoogleJwks(
	fetchImpl: typeof fetch,
	forceRefresh: boolean
): Promise<Map<string, GoogleJwk>> {
	const now = Date.now();
	if (!forceRefresh && jwksCache && jwksCache.expiresAt > now) {
		return jwksCache.keysByKid;
	}

	let res: Response;
	try {
		res = await fetchImpl(GOOGLE_JWKS_URL);
	} catch {
		throw new GoogleIdTokenError('jwks_unavailable', 'Could not reach Google signing keys.');
	}

	if (!res.ok) {
		throw new GoogleIdTokenError('jwks_unavailable', `Google JWKS returned HTTP ${res.status}.`);
	}

	let body: { keys?: unknown };
	try {
		body = (await res.json()) as { keys?: unknown };
	} catch {
		throw new GoogleIdTokenError('jwks_unavailable', 'Invalid Google JWKS JSON response.');
	}

	if (!Array.isArray(body.keys)) {
		throw new GoogleIdTokenError('jwks_unavailable', 'Google JWKS response missing keys.');
	}

	const keysByKid = new Map<string, GoogleJwk>();
	for (const item of body.keys) {
		if (!item || typeof item !== 'object') continue;
		const jwk = item as GoogleJwk;
		if (typeof jwk.kid === 'string' && jwk.kty === 'RSA' && jwk.n && jwk.e) {
			keysByKid.set(jwk.kid, jwk);
		}
	}

	if (keysByKid.size === 0) {
		throw new GoogleIdTokenError('jwks_unavailable', 'Google JWKS contained no RSA keys.');
	}

	const ttlMs = parseMaxAgeMs(res.headers.get('cache-control'));
	jwksCache = { keysByKid, expiresAt: now + ttlMs };
	return keysByKid;
}

function decodeBase64UrlJson(segment: string): Record<string, unknown> {
	try {
		const parsed = JSON.parse(Buffer.from(segment, 'base64url').toString('utf8'));
		if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
			throw new Error('Expected JSON object');
		}
		return parsed as Record<string, unknown>;
	} catch {
		throw new GoogleIdTokenError('invalid_token', 'Malformed Google ID token.');
	}
}

function safeStringEqual(a: string, b: string): boolean {
	const bufA = Buffer.from(a);
	const bufB = Buffer.from(b);
	if (bufA.length !== bufB.length) return false;
	return timingSafeEqual(bufA, bufB);
}

/**
 * Cryptographically verifies a Google-issued OIDC ID token (RS256) against Google's
 * rotating public JWKS and checks issuer, audience, expiry, nonce, and verified email.
 */
export async function verifyGoogleIdToken(
	idToken: string,
	options: {
		expectedClientId: string;
		expectedNonce: string;
		nowSeconds?: number;
		fetchImpl?: typeof fetch;
	}
): Promise<VerifiedGoogleProfile> {
	const parts = idToken.split('.');
	if (parts.length !== 3 || parts.some((p) => !p)) {
		throw new GoogleIdTokenError('invalid_token', 'Malformed Google ID token.');
	}

	const [headerB64, payloadB64, signatureB64] = parts;
	const header = decodeBase64UrlJson(headerB64);
	if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
		throw new GoogleIdTokenError('invalid_token', 'Unsupported Google ID token header.');
	}

	const fetchImpl = options.fetchImpl ?? fetch;
	let keys = await fetchGoogleJwks(fetchImpl, false);
	let jwk = keys.get(header.kid);
	if (!jwk) {
		// Handle key rotation when a token uses a newly published kid.
		keys = await fetchGoogleJwks(fetchImpl, true);
		jwk = keys.get(header.kid);
	}
	if (!jwk) {
		throw new GoogleIdTokenError('invalid_token', 'Unknown Google signing key.');
	}

	let signatureValid = false;
	try {
		const publicKey = createPublicKey({ key: jwk, format: 'jwk' });
		const signingInput = Buffer.from(`${headerB64}.${payloadB64}`);
		const signature = Buffer.from(signatureB64, 'base64url');
		signatureValid = verify('RSA-SHA256', signingInput, publicKey, signature);
	} catch {
		throw new GoogleIdTokenError('invalid_token', 'Failed to verify Google ID token signature.');
	}
	if (!signatureValid) {
		throw new GoogleIdTokenError('invalid_token', 'Invalid Google ID token signature.');
	}

	const claims = decodeBase64UrlJson(payloadB64);
	const nowSec = options.nowSeconds ?? Math.floor(Date.now() / 1000);

	if (typeof claims.iss !== 'string' || !VALID_GOOGLE_ISSUERS.has(claims.iss)) {
		throw new GoogleIdTokenError('invalid_token', 'Invalid Google ID token issuer.');
	}
	if (claims.aud !== options.expectedClientId) {
		throw new GoogleIdTokenError('invalid_token', 'Invalid Google ID token audience.');
	}
	if (typeof claims.exp !== 'number' || claims.exp + CLOCK_SKEW_SECONDS <= nowSec) {
		throw new GoogleIdTokenError('invalid_token', 'Google ID token expired.');
	}
	if (claims.nbf !== undefined && (typeof claims.nbf !== 'number' || claims.nbf - CLOCK_SKEW_SECONDS > nowSec)) {
		throw new GoogleIdTokenError('invalid_token', 'Google ID token not yet valid.');
	}
	if (claims.iat !== undefined && (typeof claims.iat !== 'number' || claims.iat - CLOCK_SKEW_SECONDS > nowSec)) {
		throw new GoogleIdTokenError('invalid_token', 'Google ID token issued in the future.');
	}
	if (typeof claims.nonce !== 'string' || !safeStringEqual(claims.nonce, options.expectedNonce)) {
		throw new GoogleIdTokenError('invalid_token', 'Google ID token nonce mismatch.');
	}

	const sub = typeof claims.sub === 'string' ? claims.sub.trim() : '';
	const email = typeof claims.email === 'string' ? claims.email.trim() : '';
	if (!sub || !email) {
		throw new GoogleIdTokenError('invalid_token', 'Google ID token missing subject or email.');
	}
	if (claims.email_verified !== true) {
		throw new GoogleIdTokenError('unverified_email', 'Google email address is not verified.');
	}

	return {
		sub,
		email,
		name: typeof claims.name === 'string' && claims.name.trim() ? claims.name.trim() : null,
		picture: typeof claims.picture === 'string' && claims.picture.trim() ? claims.picture.trim() : null
	};
}
