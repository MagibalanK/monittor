import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
	BRAND_GREEN_DARK,
	BRAND_GREEN_LIGHT,
	FAVICON_VIEWBOX,
	FULL_LOGO_EYES,
	FULL_LOGO_PATHS,
	FULL_LOGO_VIEWBOX,
	MASCOT_EYES,
	MASCOT_PATH,
	MASCOT_VIEWBOX,
	buildMascotSvgMarkup
} from './monittorBrand';

function readStatic(name: string): string {
	return readFileSync(resolve(process.cwd(), 'static', name), 'utf8');
}

describe('monittorBrand', () => {
	it('matches static mascot and full-logo SVG geometry and theme colors', () => {
		const mascotLight = readStatic('monittorMascot-light.svg');
		const mascotDark = readStatic('monittorMascot-dark.svg');
		const logoLight = readStatic('monittorLogo-light.svg');
		const logoDark = readStatic('monittorLogo-dark.svg');

		expect(mascotLight).toContain(BRAND_GREEN_LIGHT);
		expect(mascotDark).toContain(BRAND_GREEN_DARK);
		expect(logoLight).toContain(BRAND_GREEN_LIGHT);
		expect(logoDark).toContain(BRAND_GREEN_DARK);

		expect(mascotLight).toContain(`viewBox="${MASCOT_VIEWBOX}"`);
		expect(mascotLight).toContain(MASCOT_PATH);
		for (const eye of MASCOT_EYES) {
			expect(mascotLight).toContain(`cx="${eye.cx}" cy="${eye.cy}" r="${eye.r}"`);
		}

		expect(logoLight).toContain(`viewBox="${FULL_LOGO_VIEWBOX}"`);
		for (const segment of FULL_LOGO_PATHS) {
			expect(logoLight).toContain(segment);
		}
		for (const eye of FULL_LOGO_EYES) {
			expect(logoLight).toContain(`cx="${eye.cx}" cy="${eye.cy}" r="${eye.r}"`);
		}
	});

	it('keeps static/favicon.svg synchronized with the mascot and theme media rules', () => {
		for (const name of ['favicon.svg', 'monittor-favicon.svg']) {
			const faviconSvg = readStatic(name);
			expect(faviconSvg).toContain(FAVICON_VIEWBOX);
			expect(faviconSvg).toContain(MASCOT_PATH);
			expect(faviconSvg).toContain(BRAND_GREEN_LIGHT);
			expect(faviconSvg).toContain(BRAND_GREEN_DARK);
			expect(faviconSvg).toContain('prefers-color-scheme:dark');
		}
	});

	it('keeps webmanifests pointing to versioned mascot icon paths that exist on disk', () => {
		const appManifest = readStatic('app.webmanifest');
		const legacyManifest = readStatic('manifest.webmanifest');
		expect(appManifest).toBe(legacyManifest);

		const parsed = JSON.parse(appManifest) as { icons: Array<{ src: string }> };
		expect(parsed.icons.map((i) => i.src)).toEqual([
			'/icons/monittor-192.png',
			'/icons/monittor-512.png',
			'/icons/monittor-maskable-512.png'
		]);
		for (const icon of parsed.icons) {
			const filePath = resolve(process.cwd(), 'static', icon.src.replace(/^\//, ''));
			expect(readFileSync(filePath).byteLength).toBeGreaterThan(0);
		}
	});

	it('builds adaptive and fixed-theme mascot SVG markup cleanly', () => {
		const adaptive = buildMascotSvgMarkup({ viewBox: FAVICON_VIEWBOX, themeMode: 'adaptive' });
		expect(adaptive).toContain(BRAND_GREEN_LIGHT);
		expect(adaptive).toContain(BRAND_GREEN_DARK);
		expect(adaptive).toContain('prefers-color-scheme:dark');

		const darkOnly = buildMascotSvgMarkup({ themeMode: 'dark' });
		expect(darkOnly).toContain(BRAND_GREEN_DARK);
		expect(darkOnly).not.toContain(BRAND_GREEN_LIGHT);
	});
});
