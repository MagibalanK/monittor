import { MASCOT_VIEWBOX, buildMascotSvgMarkup } from '$lib/branding/monittorBrand';
import { DARK_THEME, LIGHT_THEME } from '$lib/theme';

const BYPASSED_PATH_PREFIXES = ['/auth', '/api'] as const;
const BYPASSED_EXACT_PATHS = new Set(['/_app/version.json']);

export const OFFLINE_HTML_HEADERS = {
	'Content-Type': 'text/html; charset=utf-8',
	'Cache-Control': 'no-store'
} as const;

/**
 * Returns true when the service worker must not intercept or cache the request:
 * non-GET methods, cross-origin requests, and auth/API endpoints.
 */
export function shouldBypassRequest(
	request: { method: string; url: string },
	origin: string
): boolean {
	if (request.method.toUpperCase() !== 'GET') return true;

	let parsed: URL;
	try {
		parsed = new URL(request.url, origin);
	} catch {
		return true;
	}

	if (parsed.origin !== origin) return true;

	if (BYPASSED_EXACT_PATHS.has(parsed.pathname)) return true;

	return BYPASSED_PATH_PREFIXES.some(
		(prefix) => parsed.pathname === prefix || parsed.pathname.startsWith(`${prefix}/`)
	);
}

/**
 * Filters SvelteKit build + static asset paths down to valid precache entries.
 */
export function filterPrecacheAssets(assets: readonly string[]): string[] {
	return assets.filter((asset) => {
		if (!asset) return false;
		if (asset.endsWith('.map') || asset.endsWith('.DS_Store')) return false;
		return true;
	});
}

/**
 * Returns true for manifest assets that should use network-first rather than
 * cache-first so PWA metadata and icon updates reach browsers promptly.
 */
export function isNetworkFirstAsset(pathname: string): boolean {
	return pathname.endsWith('.webmanifest');
}

/**
 * Lightweight standalone offline page matching Monittor's Neo-Brutalist paper theme.
 */
export function buildOfflineHtml(): string {
	const mascotSvg = buildMascotSvgMarkup({
		viewBox: MASCOT_VIEWBOX,
		width: 48,
		height: 48,
		themeMode: 'adaptive'
	});

	return `<!doctype html>
<html lang="en">
<head>
	<meta charset="utf-8" />
	<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
	<meta name="theme-color" content="${LIGHT_THEME.canvas.themeColor}" media="(prefers-color-scheme: light)" />
	<meta name="theme-color" content="${DARK_THEME.canvas.themeColor}" media="(prefers-color-scheme: dark)" />
	<link rel="icon" href="/monittor-favicon.svg" type="image/svg+xml" />
	<title>Offline • Monittor</title>
	<style>
		:root {
			color-scheme: light dark;
			--bg: ${LIGHT_THEME.canvas.bg};
			--card: ${LIGHT_THEME.surface.card};
			--ink: ${LIGHT_THEME.ink.strong};
			--muted: ${LIGHT_THEME.ink.subtle};
			--border: ${LIGHT_THEME.border.card};
			--mint: ${LIGHT_THEME.present.fill};
			--mint-hover: ${LIGHT_THEME.present.hover};
		}
		@media (prefers-color-scheme: dark) {
			:root {
				--bg: ${DARK_THEME.canvas.bg};
				--card: ${DARK_THEME.surface.card};
				--ink: ${DARK_THEME.ink.primary};
				--muted: ${DARK_THEME.ink.muted};
				--border: ${DARK_THEME.border.card};
				--mint: ${DARK_THEME.present.fill};
				--mint-hover: ${DARK_THEME.present.hover};
			}
		}
		* { box-sizing: border-box; }
		body {
			margin: 0;
			min-height: 100dvh;
			display: grid;
			place-items: center;
			padding: max(1rem, env(safe-area-inset-top)) max(1rem, env(safe-area-inset-right)) max(1rem, env(safe-area-inset-bottom)) max(1rem, env(safe-area-inset-left));
			background: var(--bg);
			color: var(--ink);
			font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
		}
		.card {
			width: 100%;
			max-width: 24rem;
			background: var(--card);
			border: 1.5px solid var(--border);
			border-radius: 1rem;
			padding: 1.75rem;
			text-align: center;
		}
		.mascot {
			width: 3rem;
			height: 3rem;
			margin: 0 auto 1rem;
			display: grid;
			place-items: center;
		}
		h1 {
			margin: 0 0 0.5rem;
			font-size: 1.25rem;
			font-weight: 800;
			letter-spacing: -0.02em;
		}
		p {
			margin: 0 0 1.25rem;
			font-size: 0.875rem;
			line-height: 1.5;
			color: var(--muted);
		}
		button {
			width: 100%;
			padding: 0.75rem 1rem;
			border-radius: 0.75rem;
			border: 1.5px solid var(--border);
			background: var(--mint);
			color: var(--ink);
			font: inherit;
			font-size: 0.875rem;
			font-weight: 800;
			cursor: pointer;
		}
		button:hover { background: var(--mint-hover); }
	</style>
</head>
<body>
	<main class="card">
		<div class="mascot" aria-hidden="true">${mascotSvg}</div>
		<h1>You're offline</h1>
		<p>Check your connection and try again.</p>
		<button type="button" onclick="window.location.reload()">Try again</button>
	</main>
</body>
</html>`;
}
