import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
	DARK_PALETTE_OPTIONS,
	DARK_PALETTE_SPECS,
	DARK_SEMANTIC_BASES,
	DARK_THEME,
	DARK_THEME_BLUE,
	DARK_THEME_OLED,
	DEFAULT_COURSE_COLOR,
	LIGHT_BASE_PALETTE,
	LIGHT_THEME,
	PASTEL_SWATCHES,
	THEME_CSS_BINDINGS,
	type ThemeDefinition,
	adjustHsl,
	buildDarkTheme,
	buildLightTheme,
	buildThemeCss,
	getThemePalette,
	getThemedCourseColor,
	hsl,
	hslToHex,
	hslToRgbTriplet,
	hslToRgba
} from './theme';

function collectSrcFiles(dir: string): string[] {
	const results: string[] = [];
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const fullPath = join(dir, entry.name);
		if (entry.isDirectory()) {
			results.push(...collectSrcFiles(fullPath));
		} else if (
			!entry.name.includes('.test.') &&
			/\.(svelte|ts|js|css|html)$/.test(entry.name)
		) {
			results.push(fullPath);
		}
	}
	return results.sort();
}

function collectKeyPaths(obj: Record<string, unknown>, prefix = ''): string[] {
	const paths: string[] = [];
	for (const key of Object.keys(obj).sort()) {
		const path = prefix ? `${prefix}.${key}` : key;
		const value = obj[key];
		if (value && typeof value === 'object' && !Array.isArray(value)) {
			paths.push(...collectKeyPaths(value as Record<string, unknown>, path));
		} else {
			paths.push(path);
		}
	}
	return paths;
}

function expectNeutralGray(value: string, label: string) {
	const hexMatch = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})(?:[0-9a-f]{2})?$/i.exec(value);
	if (hexMatch) {
		const [, r, g, b] = hexMatch;
		expect(r.toLowerCase(), `${label} (${value}) should be neutral gray (R === G)`).toBe(
			g.toLowerCase()
		);
		expect(g.toLowerCase(), `${label} (${value}) should be neutral gray (G === B)`).toBe(
			b.toLowerCase()
		);
		return;
	}
	const rgbMatch = /^(?:rgba?\(\s*)?(\d+),\s*(\d+),\s*(\d+)/i.exec(value);
	expect(rgbMatch, `${label} (${value}) must be a hex or rgb color`).not.toBeNull();
	const [, r, g, b] = rgbMatch!;
	expect(r, `${label} (${value}) should be neutral gray (R === G)`).toBe(g);
	expect(g, `${label} (${value}) should be neutral gray (G === B)`).toBe(b);
}

function collectNeutralEntries(theme: ThemeDefinition): Record<string, string> {
	const entries: Record<string, string> = {
		'canvas.bg': theme.canvas.bg,
		'canvas.themeColor': theme.canvas.themeColor,
		'od.subtle': theme.od.subtle,
		'od.subtleHover': theme.od.subtleHover,
		'od.highlight': theme.od.highlight,
		'charts.grid': theme.charts.grid,
		'charts.actualLine': theme.charts.actualLine,
		'charts.thresholdTick': theme.charts.thresholdTick,
		'charts.pointStroke': theme.charts.pointStroke,
		'charts.pointFallback': theme.charts.pointFallback,
		'guide.spotlightMask': theme.guide.spotlightMask,
		'guide.spotlightBorder': theme.guide.spotlightBorder,
		'guide.spotlightHalo': theme.guide.spotlightHalo,
		'guide.fingerBorder': theme.guide.fingerBorder,
		'guide.fingerShadow': theme.guide.fingerShadow,
		'guide.rippleBg': theme.guide.rippleBg
	};

	for (const section of [
		'surface',
		'ink',
		'border',
		'neutralChrome',
		'emptyIllustration'
	] as const) {
		for (const [key, val] of Object.entries(theme[section])) {
			if (typeof val === 'string') entries[`${section}.${key}`] = val;
		}
	}

	return entries;
}

describe('theme palette & CSS custom-property single source of truth', () => {
	it('keeps identical key structures across LIGHT_THEME and all dark palettes', () => {
		const lightKeys = collectKeyPaths(LIGHT_THEME as unknown as Record<string, unknown>);
		for (const palette of [DARK_THEME, DARK_THEME_BLUE, DARK_THEME_OLED]) {
			expect(lightKeys).toEqual(
				collectKeyPaths(palette as unknown as Record<string, unknown>)
			);
		}
	});

	it('keeps DARK_THEME and DARK_THEME_OLED strictly neutral gray/black with true OLED black surfaces', () => {
		for (const [name, theme] of [
			['DARK_THEME', DARK_THEME],
			['DARK_THEME_OLED', DARK_THEME_OLED]
		] as const) {
			for (const [label, value] of Object.entries(collectNeutralEntries(theme))) {
				expectNeutralGray(value, `${name}.${label}`);
			}
		}

		expect(DARK_THEME_BLUE.canvas.bg).toBe('#13161f');
		expect(DARK_THEME.canvas.bg).not.toBe(DARK_THEME_BLUE.canvas.bg);
		expect(DARK_THEME.canvas.bg).not.toBe(DARK_THEME_OLED.canvas.bg);
		expect(DARK_THEME_OLED.canvas.bg).toBe('#000000');
		expect(DARK_THEME_OLED.canvas.themeColor).toBe('#000000');
		expect(DARK_THEME_OLED.surface.card).toBe('#000000');
		expect(DARK_THEME_OLED.surface.emptyCell).toBe('#000000');
		expect(DARK_PALETTE_OPTIONS.map((o) => o.id)).toEqual([
			'midnight',
			'graphite',
			'obsidian'
		]);
	});

	it('generates valid, symmetric CSS variables for :root and all html.dark variants', () => {
		const seenNames = new Set<string>();
		for (const [varName, readValue] of THEME_CSS_BINDINGS) {
			expect(seenNames.has(varName)).toBe(false);
			seenNames.add(varName);
			for (const theme of [LIGHT_THEME, DARK_THEME, DARK_THEME_BLUE, DARK_THEME_OLED]) {
				expect(readValue(theme)).not.toBe('');
			}
		}

		const css = buildThemeCss();
		expect(css).toContain(':root{color-scheme:light;');
		expect(css).toContain('html.dark{color-scheme:dark;');
		expect(css).toContain('html.dark.dark-midnight{color-scheme:dark;');
		expect(css).toContain('html.dark.dark-obsidian{color-scheme:dark;');
		expect(css).not.toContain('undefined');
		expect(css).not.toContain('NaN');
		expect(css).toContain(`--t-canvas-bg:${LIGHT_THEME.canvas.bg};`);
		expect(css).toContain(`--t-canvas-bg:${DARK_THEME.canvas.bg};`);
		expect(css).toContain(`--t-canvas-bg:${DARK_THEME_BLUE.canvas.bg};`);
		expect(css).toContain(`--t-canvas-bg:${DARK_THEME_OLED.canvas.bg};`);
	});

	it('resolves course swatches and theme palettes accurately for light and dark variants', () => {
		expect(getThemePalette(false)).toBe(LIGHT_THEME);
		expect(getThemePalette(true)).toBe(DARK_THEME);
		expect(getThemePalette(true, 'graphite')).toBe(DARK_THEME);
		expect(getThemePalette(true, 'midnight')).toBe(DARK_THEME_BLUE);
		expect(getThemePalette(true, 'obsidian')).toBe(DARK_THEME_OLED);
		expect(DEFAULT_COURSE_COLOR).toBe(PASTEL_SWATCHES[0].hex);

		for (const swatch of PASTEL_SWATCHES) {
			expect(getThemedCourseColor(swatch.hex, false)).toBe(swatch.hex);
			expect(getThemedCourseColor(swatch.hex.toLowerCase(), true)).toBe(swatch.darkHex);
		}
		expect(getThemedCourseColor('#123456', true)).toBe('#123456');
	});

	it('ensures every var(--t-*) referenced across src/ is registered in THEME_CSS_BINDINGS', () => {
		const definedVars = new Set<string>(THEME_CSS_BINDINGS.map(([name]) => name));
		const varRefRegex = /var\((--t-[a-z0-9-]+)\)/g;
		const srcFiles = collectSrcFiles(join(process.cwd(), 'src'));

		for (const filePath of srcFiles) {
			const content = readFileSync(filePath, 'utf8');
			for (const match of content.matchAll(varRefRegex)) {
				expect(
					definedVars.has(match[1]),
					`Missing CSS custom property ${match[1]} referenced in ${filePath}`
				).toBe(true);
			}
		}
	});

	it('keeps all app color literals centralized inside src/lib/theme.ts', () => {
		const srcDir = join(process.cwd(), 'src');
		const themeFile = join(srcDir, 'lib', 'theme.ts');
		const loginPageFile = join(srcDir, 'routes', 'login', '+page.svelte');
		const googleBrandHexes = new Set(['#4285F4', '#34A853', '#FBBC05', '#EA4335']);

		const hexRegex = /#[0-9a-fA-F]{3,8}\b/g;
		const rawTailwindColorRegex =
			/\b(?:bg|text|border|fill|stroke|ring|accent|decoration|outline|from|via|to)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white|black)(?:\/[0-9]+|-[0-9]+)?\b|(?:bg|text|border|fill|stroke|ring)-\[(?:#|rgba?\(|hsla?\(|oklch|lab|color)[^\]]*\]/gi;

		for (const filePath of collectSrcFiles(srcDir)) {
			if (filePath === themeFile) continue;

			let content = readFileSync(filePath, 'utf8');
			if (filePath.endsWith('courseImport.ts')) {
				content = content.replaceAll('&#160;', '');
			}

			const foundHexes = [...content.matchAll(hexRegex)].map((m) => m[0].toUpperCase());
			if (filePath === loginPageFile) {
				const nonGoogleHexes = foundHexes.filter((hex) => !googleBrandHexes.has(hex));
				expect(nonGoogleHexes, `Unexpected hex colors in ${filePath}`).toEqual([]);
			} else {
				expect(foundHexes, `Unexpected hex colors in ${filePath}`).toEqual([]);
			}

			const rawClasses = [...content.matchAll(rawTailwindColorRegex)].map((m) => m[0]);
			expect(rawClasses, `Unexpected raw Tailwind color utility in ${filePath}`).toEqual([]);
		}
	});

	it('derives HSL variants consistently and propagates single base-color changes across themes', () => {
		const midnightBase = hsl(225, 24, 9.8);
		expect(hslToHex(midnightBase)).toBe('#13161f');
		expect(hslToRgbTriplet(midnightBase)).toBe('19, 22, 31');
		expect(hslToRgba(midnightBase, 0.72)).toBe('rgba(19, 22, 31, 0.72)');

		const pureGray = adjustHsl(hsl(220, 0, 12), { ms: 1.5, dl: 8 });
		expect(pureGray.s).toBe(0);
		expect(hslToHex(pureGray)).toBe('#333333');

		const customMidnight = buildDarkTheme(
			{ ...DARK_PALETTE_SPECS.midnight, neutral: hsl(265, 30, 11) },
			{ ...DARK_SEMANTIC_BASES, info: hsl(180, 48, 30) }
		);
		expect(customMidnight.canvas.bg).not.toBe(DARK_THEME_BLUE.canvas.bg);
		expect(customMidnight.surface.card).not.toBe(DARK_THEME_BLUE.surface.card);
		expect(customMidnight.surface.subtleHover).not.toBe(DARK_THEME_BLUE.surface.subtleHover);
		expect(customMidnight.border.card).not.toBe(DARK_THEME_BLUE.border.card);
		expect(customMidnight.ink.primary).not.toBe(DARK_THEME_BLUE.ink.primary);
		expect(customMidnight.neutralChrome.btnBg).not.toBe(DARK_THEME_BLUE.neutralChrome.btnBg);
		expect(customMidnight.od.subtleHover).not.toBe(DARK_THEME_BLUE.od.subtleHover);
		expect(customMidnight.info.fill).not.toBe(DARK_THEME_BLUE.info.fill);
		expect(customMidnight.info.subtle).not.toBe(DARK_THEME_BLUE.info.subtle);
		expect(customMidnight.info.text).not.toBe(DARK_THEME_BLUE.info.text);

		const customLight = buildLightTheme({
			...LIGHT_BASE_PALETTE,
			present: hsl(172, 75, 70)
		});
		expect(customLight.present.fill).not.toBe(LIGHT_THEME.present.fill);
		expect(customLight.present.hover).not.toBe(LIGHT_THEME.present.hover);
		expect(customLight.present.soft).not.toBe(LIGHT_THEME.present.soft);
		expect(customLight.loadingBar.bar).not.toBe(LIGHT_THEME.loadingBar.bar);
		expect(customLight.charts.pointAttended).not.toBe(LIGHT_THEME.charts.pointAttended);
	});
});
