import type { RequestHandler } from './$types';
import { getDAuthOAuthConfig } from '$lib/server/auth';
import { handleOAuthCallback } from '$lib/server/oauthCallback';

interface DAuthOAuthCookie {
	state: string;
	nonce: string;
	mobile?: boolean;
}

function decodeJwtPayload(jwt: string | undefined): Record<string, unknown> | null {
	if (!jwt) return null;
	const parts = jwt.split('.');
	if (parts.length < 2) return null;
	try {
		return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as Record<
			string,
			unknown
		>;
	} catch {
		return null;
	}
}

export const GET: RequestHandler = ({ url, cookies }) =>
	handleOAuthCallback<DAuthOAuthCookie>({
		url,
		cookies,
		cookieName: 'monittor_oauth_dauth',
		cookiePath: '/auth/dauth',
		async exchange({ url: reqUrl, code }) {
			const config = getDAuthOAuthConfig(reqUrl.origin);
			if (!config.configured) {
				return { ok: false, errorCode: 'dauth_not_configured' };
			}

			const tokenRes = await fetch(config.tokenUrl, {
				method: 'POST',
				headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
				body: new URLSearchParams({
					client_id: config.clientId,
					client_secret: config.clientSecret,
					grant_type: 'authorization_code',
					code,
					redirect_uri: config.redirectUri
				})
			});

			if (!tokenRes.ok) {
				console.error('DAuth token exchange failed:', await tokenRes.text());
				return { ok: false, errorCode: 'dauth_token_failed' };
			}

			const tokenData = (await tokenRes.json()) as {
				access_token?: string;
				token?: string;
				id_token?: string;
			};

			const accessToken = tokenData.access_token || tokenData.token;
			if (!accessToken) {
				return { ok: false, errorCode: 'dauth_token_failed' };
			}

			let dauthProfile: Record<string, unknown> = {};
			const userRes = await fetch(config.userUrl, {
				method: 'POST',
				headers: {
					Authorization: `Bearer ${accessToken}`,
					'Content-Type': 'application/json'
				}
			});

			if (userRes.ok) {
				dauthProfile = (await userRes.json()) as Record<string, unknown>;
			} else {
				console.warn('DAuth /api/resources/user failed, checking id_token fallback:', userRes.status);
			}

			const idTokenClaims = decodeJwtPayload(tokenData.id_token) ?? {};
			const email = String(dauthProfile.email ?? idTokenClaims.email ?? '').trim();
			const rawId = dauthProfile.id ?? idTokenClaims.sub ?? email;
			const name = (dauthProfile.name ?? idTokenClaims.name ?? null) as string | null;
			const rollNumber = (
				dauthProfile.rollNo ??
				dauthProfile.rollNumber ??
				dauthProfile.roll_number ??
				dauthProfile.rollnumber ??
				(email.endsWith('@nitt.edu') ? email.split('@')[0] : null)
			) as string | null;
			const department = (dauthProfile.department ?? null) as string | null;

			if (!email || !rawId) {
				return { ok: false, errorCode: 'dauth_userinfo_failed' };
			}

			return {
				ok: true,
				profile: {
					provider: 'dauth',
					providerId: String(rawId),
					email,
					name,
					rollNumber: rollNumber ? String(rollNumber) : null,
					department: department ? String(department) : null
				}
			};
		}
	});
