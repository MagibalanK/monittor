import { redirect, type Cookies } from '@sveltejs/kit';
import {
	buildMobileCallbackResponse,
	createMobileAuthTicket,
	createSession,
	setSessionCookie,
	upsertOAuthUser,
	verifySignedPayload
} from '$lib/server/auth';
import { isDatabaseConfigured } from '$lib/server/db';

export interface BaseOAuthCookie {
	state: string;
	mobile?: boolean;
}

export type OAuthProfileInput = Parameters<typeof upsertOAuthUser>[0];

export type OAuthExchangeOutcome =
	| { ok: true; profile: OAuthProfileInput }
	| { ok: false; errorCode: string };

function failAuth(isMobile: boolean, errorCode: string): never | Response {
	if (isMobile) {
		return buildMobileCallbackResponse({ error: errorCode });
	}
	throw redirect(302, `/login?error=${encodeURIComponent(errorCode)}`);
}

/** Shared OAuth callback flow across web cookies and mobile Chrome Custom Tab tickets. */
export async function handleOAuthCallback<TCookie extends BaseOAuthCookie>(options: {
	url: URL;
	cookies: Cookies;
	cookieName: string;
	cookiePath: string;
	exchange: (params: {
		url: URL;
		code: string;
		parsedCookie: TCookie;
	}) => Promise<OAuthExchangeOutcome>;
}): Promise<Response> {
	const rawStateCookie = options.cookies.get(options.cookieName);
	options.cookies.delete(options.cookieName, { path: options.cookiePath });
	const parsedCookie = verifySignedPayload<TCookie>(rawStateCookie);
	const isMobile = Boolean(parsedCookie?.mobile);

	if (!isDatabaseConfigured()) {
		return failAuth(isMobile, 'db_not_configured');
	}

	const errorParam = options.url.searchParams.get('error');
	if (errorParam) {
		return failAuth(isMobile, errorParam);
	}

	const code = options.url.searchParams.get('code');
	const state = options.url.searchParams.get('state');
	if (!code || !state || !parsedCookie || parsedCookie.state !== state) {
		return failAuth(isMobile, 'invalid_oauth_state');
	}

	const exchanged = await options.exchange({ url: options.url, code, parsedCookie });
	if (!exchanged.ok) {
		return failAuth(isMobile, exchanged.errorCode);
	}

	const user = await upsertOAuthUser(exchanged.profile);
	const sessionToken = await createSession(user.id);
	if (isMobile) {
		return buildMobileCallbackResponse({ ticket: createMobileAuthTicket(sessionToken) });
	}
	setSessionCookie(options.cookies, sessionToken, options.url.protocol === 'https:');
	throw redirect(302, '/');
}
