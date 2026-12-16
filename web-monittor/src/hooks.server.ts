import type { Handle } from '@sveltejs/kit';
import { isDatabaseConfigured } from '$lib/server/db';
import {
	clearSessionCookie,
	extractBearerToken,
	resolveSession,
	SESSION_COOKIE_NAME
} from '$lib/server/auth';
import {
	DARK_THEME,
	DARK_THEME_BLUE,
	DARK_THEME_OLED,
	LIGHT_THEME,
	buildThemeCss
} from '$lib/theme';

const HEAD_THEME_STYLE = `<style id="monittor-theme">${buildThemeCss()}</style>`;

const TRUSTED_MOBILE_ORIGINS = new Set([
	'https://localhost',
	'http://localhost',
	'capacitor://localhost',
	'http://localhost:5173',
	'http://10.0.2.2:5173'
]);

function resolveAllowedCorsOrigin(request: Request, urlOrigin: string): string | null {
	const origin = request.headers.get('origin');
	if (!origin) return null;
	if (origin === urlOrigin || TRUSTED_MOBILE_ORIGINS.has(origin)) {
		return origin;
	}
	return null;
}

function applyCorsHeaders(headers: Headers, allowedOrigin: string | null) {
	if (!allowedOrigin) return;
	headers.set('Access-Control-Allow-Origin', allowedOrigin);
	headers.set('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
	headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
	headers.set('Access-Control-Max-Age', '86400');
	headers.append('Vary', 'Origin');
}

function injectThemeTokens(html: string): string {
	return html
		.replace('%monittor.theme.style%', HEAD_THEME_STYLE)
		.replaceAll('%monittor.theme.light%', LIGHT_THEME.canvas.themeColor)
		.replaceAll('%monittor.theme.dark%', DARK_THEME.canvas.themeColor)
		.replaceAll('%monittor.theme.dark.midnight%', DARK_THEME_BLUE.canvas.themeColor)
		.replaceAll('%monittor.theme.dark.obsidian%', DARK_THEME_OLED.canvas.themeColor);
}

export const handle: Handle = async ({ event, resolve }) => {
	const allowedCorsOrigin = resolveAllowedCorsOrigin(event.request, event.url.origin);
	const isApiOrAuthRoute =
		event.url.pathname.startsWith('/api/') || event.url.pathname.startsWith('/auth/');

	if (event.request.method === 'OPTIONS' && isApiOrAuthRoute && allowedCorsOrigin) {
		const headers = new Headers();
		applyCorsHeaders(headers, allowedCorsOrigin);
		return new Response(null, { status: 204, headers });
	}

	const dbReady = isDatabaseConfigured();
	event.locals.dbConfigured = dbReady;
	event.locals.user = null;
	event.locals.sessionToken = null;

	const bearerToken = extractBearerToken(event.request);
	const cookieToken = event.cookies.get(SESSION_COOKIE_NAME);
	const token = bearerToken ?? cookieToken;
	const isBearer = Boolean(bearerToken);

	if (dbReady && token) {
		try {
			const user = await resolveSession(event.cookies, token, {
				useCache: event.url.pathname.startsWith('/api/'),
				isSecure: event.url.protocol === 'https:',
				isBearer
			});
			if (user) {
				event.locals.user = user;
				event.locals.sessionToken = token;
			} else if (!isBearer) {
				clearSessionCookie(event.cookies);
			}
		} catch (err) {
			console.error('Session validation failed:', err);
		}
	}

	const response = await resolve(event, {
		transformPageChunk: ({ html }) => injectThemeTokens(html)
	});

	if (isApiOrAuthRoute && allowedCorsOrigin) {
		const cloned = new Response(response.body, {
			status: response.status,
			statusText: response.statusText,
			headers: new Headers(response.headers)
		});
		applyCorsHeaders(cloned.headers, allowedCorsOrigin);
		return cloned;
	}

	return response;
};
