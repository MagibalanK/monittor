import { env } from '$env/dynamic/private';
import { env as publicEnv } from '$env/dynamic/public';
import type { Cookies } from '@sveltejs/kit';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { fromUserRow } from '$lib/preferences';
import { getDb } from './db';
import { sessions, users, type UserRow } from './db/schema';

export const SESSION_COOKIE_NAME = 'monittor_session';
const SESSION_DURATION_MS = 1000 * 60 * 60 * 24 * 30; // 30 days
const SESSION_REFRESH_THRESHOLD_MS = 1000 * 60 * 60 * 24 * 15; // 15 days

function getSessionSecret(): string {
	return env.SESSION_SECRET?.trim() || 'monittor-dev-fallback-secret-replace-in-env';
}

export function generateRandomToken(byteLength = 32): string {
	return randomBytes(byteLength).toString('base64url');
}

export function sha256Hex(value: string): string {
	return createHash('sha256').update(value).digest('hex');
}

export function sha256Base64Url(value: string): string {
	return createHash('sha256').update(value).digest('base64url');
}

export function signPayload(payload: object): string {
	const data = Buffer.from(JSON.stringify(payload)).toString('base64url');
	const sig = createHmac('sha256', getSessionSecret()).update(data).digest('base64url');
	return `${data}.${sig}`;
}

export function verifySignedPayload<T>(token: string | undefined): T | null {
	if (!token) return null;
	const parts = token.split('.');
	if (parts.length !== 2) return null;
	const [data, sig] = parts;
	const expected = createHmac('sha256', getSessionSecret()).update(data).digest('base64url');
	const sigBuf = Buffer.from(sig);
	const expectedBuf = Buffer.from(expected);
	if (sigBuf.length !== expectedBuf.length || !timingSafeEqual(sigBuf, expectedBuf)) {
		return null;
	}
	try {
		return JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as T;
	} catch {
		return null;
	}
}

export function toAuthUser(row: UserRow): App.Locals['user'] {
	return {
		id: row.id,
		email: row.email,
		name: row.name,
		avatarUrl: row.avatarUrl,
		rollNumber: row.rollNumber,
		department: row.department,
		...fromUserRow(row),
		activeSemesterId: row.activeSemesterId
	};
}

export async function createSession(userId: string): Promise<string> {
	const db = getDb();
	const rawToken = generateRandomToken(32);
	const tokenHash = sha256Hex(rawToken);
	const expiresAt = new Date(Date.now() + SESSION_DURATION_MS);

	await db.insert(sessions).values({
		id: tokenHash,
		userId,
		expiresAt
	});

	return rawToken;
}

export function setSessionCookie(cookies: Cookies, rawToken: string, isSecure: boolean) {
	cookies.set(SESSION_COOKIE_NAME, rawToken, {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		secure: isSecure,
		maxAge: Math.floor(SESSION_DURATION_MS / 1000)
	});
}

export function clearSessionCookie(cookies: Cookies) {
	cookies.delete(SESSION_COOKIE_NAME, { path: '/' });
}

export async function validateSessionToken(rawToken: string): Promise<App.Locals['user']> {
	const db = getDb();
	const tokenHash = sha256Hex(rawToken);

	const rows = await db
		.select({
			session: sessions,
			user: users
		})
		.from(sessions)
		.innerJoin(users, eq(sessions.userId, users.id))
		.where(eq(sessions.id, tokenHash))
		.limit(1);

	const found = rows[0];
	if (!found) return null;

	const now = Date.now();
	if (found.session.expiresAt.getTime() <= now) {
		await db.delete(sessions).where(eq(sessions.id, tokenHash));
		return null;
	}

	// Sliding window refresh if less than 15 days remain
	if (found.session.expiresAt.getTime() - now < SESSION_REFRESH_THRESHOLD_MS) {
		await db
			.update(sessions)
			.set({ expiresAt: new Date(now + SESSION_DURATION_MS) })
			.where(eq(sessions.id, tokenHash));
	}

	return toAuthUser(found.user);
}

export async function invalidateSessionToken(rawToken: string): Promise<void> {
	const db = getDb();
	const tokenHash = sha256Hex(rawToken);
	await db.delete(sessions).where(eq(sessions.id, tokenHash));
}

export interface OAuthProfileInput {
	provider: 'google' | 'dauth';
	providerId: string;
	email: string;
	name?: string | null;
	avatarUrl?: string | null;
	rollNumber?: string | null;
	department?: string | null;
}

export async function upsertOAuthUser(profile: OAuthProfileInput): Promise<UserRow> {
	const db = getDb();
	const normalizedEmail = profile.email.trim().toLowerCase();

	const byProvider =
		profile.provider === 'google'
			? await db.select().from(users).where(eq(users.googleId, profile.providerId)).limit(1)
			: await db.select().from(users).where(eq(users.dauthId, profile.providerId)).limit(1);

	let existing = byProvider[0];

	if (!existing) {
		const byEmail = await db
			.select()
			.from(users)
			.where(eq(users.email, normalizedEmail))
			.limit(1);
		existing = byEmail[0];
	}

	if (existing) {
		const [updated] = await db
			.update(users)
			.set({
				googleId: profile.provider === 'google' ? profile.providerId : existing.googleId,
				dauthId: profile.provider === 'dauth' ? profile.providerId : existing.dauthId,
				name: profile.name || existing.name,
				avatarUrl: profile.avatarUrl || existing.avatarUrl,
				rollNumber: profile.rollNumber || existing.rollNumber,
				department: profile.department || existing.department
			})
			.where(eq(users.id, existing.id))
			.returning();
		return updated;
	}

	const [created] = await db
		.insert(users)
		.values({
			email: normalizedEmail,
			name: profile.name ?? null,
			avatarUrl: profile.avatarUrl ?? null,
			rollNumber: profile.rollNumber ?? null,
			department: profile.department ?? null,
			googleId: profile.provider === 'google' ? profile.providerId : null,
			dauthId: profile.provider === 'dauth' ? profile.providerId : null,
			defaultOdIsPresent: false,
			compactMode: true,
			launchOverviewView: 'donut',
			themeMode: 'light',
			backgroundStyle: 'gradient'
		})
		.returning();

	return created;
}

export function getPublicOrigin(requestOrigin: string): string {
	return (publicEnv.PUBLIC_BASE_URL?.trim() || requestOrigin).replace(/\/$/, '');
}

export function getGoogleOAuthConfig(requestOrigin: string) {
	const clientId = env.GOOGLE_CLIENT_ID?.trim() || '';
	const clientSecret = env.GOOGLE_CLIENT_SECRET?.trim() || '';
	const baseUrl = getPublicOrigin(requestOrigin);

	return {
		configured: Boolean(clientId && clientSecret),
		clientId,
		clientSecret,
		redirectUri: `${baseUrl}/auth/google/callback`
	};
}

export function getDAuthOAuthConfig(requestOrigin: string) {
	const clientId = env.DAUTH_CLIENT_ID?.trim() || '';
	const clientSecret = env.DAUTH_CLIENT_SECRET?.trim() || '';
	const dauthBase = (env.DAUTH_BASE_URL?.trim() || 'https://auth.delta.nitt.edu').replace(/\/$/, '');
	const baseUrl = getPublicOrigin(requestOrigin);

	return {
		configured: Boolean(clientId && clientSecret),
		clientId,
		clientSecret,
		redirectUri: `${baseUrl}/auth/dauth/callback`,
		authorizeUrl: `${dauthBase}/authorize`,
		tokenUrl: `${dauthBase}/api/oauth/token`,
		userUrl: `${dauthBase}/api/resources/user`
	};
}
