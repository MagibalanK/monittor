import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
	BRAND_COLORS,
	DARK_THEME,
	DARK_THEME_BLUE,
	DARK_THEME_OLED,
	LIGHT_THEME
} from './theme';

const appRoot = path.resolve(process.cwd(), '../app-monittor');
const themeSplashPath = path.join(
	appRoot,
	'android/app/src/main/java/com/monittor/app/ThemeSplashPrefs.kt'
);
const colorsXmlPath = path.join(appRoot, 'android/app/src/main/res/values/colors.xml');

const hasAndroidRepo = existsSync(themeSplashPath) && existsSync(colorsXmlPath);

function normalizeHex(raw: string): string {
	return raw.trim().replace(/^#/, '').toUpperCase();
}

describe.skipIf(!hasAndroidRepo)('Android theme token parity', () => {
	const expectedTokens = {
		lightCanvas: normalizeHex(LIGHT_THEME.canvas.bg),
		graphiteCanvas: normalizeHex(DARK_THEME.canvas.bg),
		graphiteChrome: normalizeHex(DARK_THEME.canvas.themeColor),
		midnightCanvas: normalizeHex(DARK_THEME_BLUE.canvas.bg),
		obsidianCanvas: normalizeHex(DARK_THEME_OLED.canvas.bg),
		brandLight: normalizeHex(BRAND_COLORS.light),
		brandDark: normalizeHex(BRAND_COLORS.dark)
	};

	it('keeps ThemeSplashPrefs.kt hex constants aligned with theme.ts', () => {
		const kt = readFileSync(themeSplashPath, 'utf8');
		const readKtHex = (name: string) => {
			const match = kt.match(new RegExp(`const val ${name} = 0xFF([0-9A-Fa-f]{6})\\.toInt\\(\\)`));
			return match?.[1]?.toUpperCase();
		};

		expect(readKtHex('COLOR_LIGHT_CANVAS')).toBe(expectedTokens.lightCanvas);
		expect(readKtHex('COLOR_GRAPHITE_CANVAS')).toBe(expectedTokens.graphiteCanvas);
		expect(readKtHex('COLOR_GRAPHITE_CHROME')).toBe(expectedTokens.graphiteChrome);
		expect(readKtHex('COLOR_MIDNIGHT_CANVAS')).toBe(expectedTokens.midnightCanvas);
		expect(readKtHex('COLOR_OBSIDIAN_CANVAS')).toBe(expectedTokens.obsidianCanvas);
		expect(readKtHex('COLOR_BRAND_LIGHT')).toBe(expectedTokens.brandLight);
		expect(readKtHex('COLOR_BRAND_DARK')).toBe(expectedTokens.brandDark);
	});

	it('keeps Android values/colors.xml aligned with theme.ts', () => {
		const xml = readFileSync(colorsXmlPath, 'utf8');
		const readXmlHex = (name: string) => {
			const match = xml.match(
				new RegExp(`<color name="${name}">#([0-9A-Fa-f]{6})</color>`)
			);
			return match?.[1]?.toUpperCase();
		};

		expect(readXmlHex('splash_bg_light')).toBe(expectedTokens.lightCanvas);
		expect(readXmlHex('splash_bg_graphite')).toBe(expectedTokens.graphiteCanvas);
		expect(readXmlHex('chrome_bg_graphite')).toBe(expectedTokens.graphiteChrome);
		expect(readXmlHex('splash_bg_midnight')).toBe(expectedTokens.midnightCanvas);
		expect(readXmlHex('splash_bg_obsidian')).toBe(expectedTokens.obsidianCanvas);
		expect(readXmlHex('brand_light')).toBe(expectedTokens.brandLight);
		expect(readXmlHex('brand_dark')).toBe(expectedTokens.brandDark);
	});
});
