import { describe, expect, it } from 'vitest';
import {
	buildOfflineHtml,
	filterPrecacheAssets,
	isNetworkFirstAsset,
	shouldBypassRequest
} from './serviceWorkerRouting';

const ORIGIN = 'https://monittor.app';

import { MASCOT_PATH } from '$lib/branding/monittorBrand';

describe('serviceWorkerRouting', () => {
	it('bypasses non-GET requests', () => {
		expect(shouldBypassRequest({ method: 'POST', url: `${ORIGIN}/` }, ORIGIN)).toBe(true);
		expect(shouldBypassRequest({ method: 'PUT', url: `${ORIGIN}/manifest.webmanifest` }, ORIGIN)).toBe(true);
		expect(shouldBypassRequest({ method: 'DELETE', url: `${ORIGIN}/api/attendance` }, ORIGIN)).toBe(true);
	});

	it('bypasses cross-origin requests', () => {
		expect(
			shouldBypassRequest({ method: 'GET', url: 'https://fonts.googleapis.com/css2' }, ORIGIN)
		).toBe(true);
		expect(
			shouldBypassRequest({ method: 'GET', url: 'https://accounts.google.com/o/oauth2/v2/auth' }, ORIGIN)
		).toBe(true);
	});

	it('never intercepts /auth/*, /api/*, or /_app/version.json', () => {
		expect(shouldBypassRequest({ method: 'GET', url: `${ORIGIN}/auth/google` }, ORIGIN)).toBe(true);
		expect(shouldBypassRequest({ method: 'GET', url: `${ORIGIN}/auth/dauth` }, ORIGIN)).toBe(true);
		expect(shouldBypassRequest({ method: 'GET', url: `${ORIGIN}/auth` }, ORIGIN)).toBe(true);
		expect(shouldBypassRequest({ method: 'GET', url: `${ORIGIN}/api/dashboard` }, ORIGIN)).toBe(true);
		expect(shouldBypassRequest({ method: 'GET', url: `${ORIGIN}/api` }, ORIGIN)).toBe(true);
		expect(shouldBypassRequest({ method: 'GET', url: `${ORIGIN}/_app/version.json` }, ORIGIN)).toBe(true);
	});

	it('allows same-origin GET requests for pages and static assets', () => {
		expect(shouldBypassRequest({ method: 'GET', url: `${ORIGIN}/` }, ORIGIN)).toBe(false);
		expect(shouldBypassRequest({ method: 'GET', url: `${ORIGIN}/login` }, ORIGIN)).toBe(false);
		expect(shouldBypassRequest({ method: 'GET', url: `${ORIGIN}/manifest.webmanifest` }, ORIGIN)).toBe(false);
		expect(shouldBypassRequest({ method: 'GET', url: `${ORIGIN}/icons/icon-192.png` }, ORIGIN)).toBe(false);
	});

	it('filters source maps and OS junk from precache assets', () => {
		expect(
			filterPrecacheAssets([
				'/_app/immutable/entry/app.js',
				'/_app/immutable/entry/app.js.map',
				'/icons/icon-192.png',
				'/.DS_Store',
				''
			])
		).toEqual(['/_app/immutable/entry/app.js', '/icons/icon-192.png']);
	});

	it('marks webmanifest assets as network-first', () => {
		expect(isNetworkFirstAsset('/app.webmanifest')).toBe(true);
		expect(isNetworkFirstAsset('/manifest.webmanifest')).toBe(true);
		expect(isNetworkFirstAsset('/icons/monittor-192.png')).toBe(false);
	});

	it('renders a themed offline HTML fallback with adaptive mascot branding', () => {
		const html = buildOfflineHtml();
		expect(html).toContain('Monittor');
		expect(html).toContain("You're offline");
		expect(html).toContain('viewport-fit=cover');
		expect(html).toContain('window.location.reload()');
		expect(html).toContain(MASCOT_PATH);
		expect(html).toContain('#25d366');
		expect(html).toContain('#1daa64');
	});
});
