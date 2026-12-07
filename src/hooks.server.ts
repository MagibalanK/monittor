import type { Handle } from '@sveltejs/kit';
import { isDatabaseConfigured } from '$lib/server/db';
import {
	clearSessionCookie,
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

function injectThemeTokens(html: string): string {
	return html
		.replace('%monittor.theme.style%', HEAD_THEME_STYLE)
		.replaceAll('%monittor.theme.light%', LIGHT_THEME.canvas.themeColor)
		.replaceAll('%monittor.theme.dark%', DARK_THEME.canvas.themeColor)
		.replaceAll('%monittor.theme.dark.midnight%', DARK_THEME_BLUE.canvas.themeColor)
		.replaceAll('%monittor.theme.dark.obsidian%', DARK_THEME_OLED.canvas.themeColor);
}

export const handle: Handle = async ({ event, resolve }) => {
	const dbReady = isDatabaseConfigured();
	event.locals.dbConfigured = dbReady;
	event.locals.user = null;
	event.locals.sessionToken = null;

	const token = event.cookies.get(SESSION_COOKIE_NAME);
	if (dbReady && token) {
		try {
			const user = await resolveSession(event.cookies, token, {
				useCache: event.url.pathname.startsWith('/api/'),
				isSecure: event.url.protocol === 'https:'
			});
			if (user) {
				event.locals.user = user;
				event.locals.sessionToken = token;
			} else {
				clearSessionCookie(event.cookies);
			}
		} catch (err) {
			console.error('Session validation failed:', err);
		}
	}

	return resolve(event, {
		transformPageChunk: ({ html }) => injectThemeTokens(html)
	});
};
