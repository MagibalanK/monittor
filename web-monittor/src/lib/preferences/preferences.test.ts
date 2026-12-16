import { describe, expect, it } from 'vitest';
import {
	DARK_PALETTE_CHOICES,
	DEFAULT_PREFERENCES,
	OVERVIEW_VIEWS,
	THEME_MODES,
	clampThreshold,
	fromUserRow,
	normalizeEnum,
	parsePatch
} from './index';

describe('Preferences defaults and row conversion', () => {
	it('falls back to defaults when there is no user', () => {
		expect(DEFAULT_PREFERENCES.todaySwipeAction).toBe(false);
		expect(DEFAULT_PREFERENCES.darkPalette).toBe('graphite');
		expect(fromUserRow(null)).toEqual(DEFAULT_PREFERENCES);
	});

	it('normalizes unknown enums and clamps a stored threshold', () => {
		expect(
			fromUserRow({
				excludeWeekends: false,
				defaultThreshold: '103.25',
				defaultOdIsPresent: true,
				compactMode: false,
				launchOverviewView: 'mystery',
				themeMode: 'sepia',
				darkPalette: 'neon',
				todaySwipeAction: true,
				autoAttendanceEnabled: true,
				autoMarkAbsentOnMiss: false
			})
		).toEqual({
			excludeWeekends: false,
			defaultThreshold: 100,
			defaultOdIsPresent: true,
			compactMode: false,
			launchOverviewView: 'donut',
			themeMode: 'system',
			darkPalette: 'graphite',
			todaySwipeAction: true,
			autoAttendanceEnabled: true,
			autoMarkAbsentOnMiss: false
		});
	});

	it('keeps valid enums and numeric thresholds', () => {
		expect(
			fromUserRow({
				defaultThreshold: 42.5,
				launchOverviewView: 'detailed',
				themeMode: 'dark',
				darkPalette: 'obsidian'
			})
		).toEqual({
			...DEFAULT_PREFERENCES,
			defaultThreshold: 42.5,
			launchOverviewView: 'detailed',
			themeMode: 'dark',
			darkPalette: 'obsidian'
		});
		expect(fromUserRow({ themeMode: 'system' }).themeMode).toBe('system');
		expect(fromUserRow({ darkPalette: 'midnight' }).darkPalette).toBe('midnight');
	});

	it('uses the default threshold when a row value is not numeric', () => {
		expect(fromUserRow({ defaultThreshold: 'not-a-number' }).defaultThreshold).toBe(75);
	});
});

describe('Preferences threshold rule', () => {
	it.each([
		[-5, 1],
		[0, 1],
		[1, 1],
		[73.5, 73.5],
		[100, 100],
		[150, 100],
		[Infinity, 100]
	])('clamps %s to %s', (input, expected) => {
		expect(clampThreshold(input)).toBe(expected);
	});

	it('normalizes unknown enum values to defaults', () => {
		expect(normalizeEnum('dark', THEME_MODES, DEFAULT_PREFERENCES.themeMode)).toBe('dark');
		expect(normalizeEnum('system', THEME_MODES, DEFAULT_PREFERENCES.themeMode)).toBe('system');
		expect(normalizeEnum('sepia', THEME_MODES, DEFAULT_PREFERENCES.themeMode)).toBe('system');
		expect(
			normalizeEnum('obsidian', DARK_PALETTE_CHOICES, DEFAULT_PREFERENCES.darkPalette)
		).toBe('obsidian');
		expect(
			normalizeEnum('neon', DARK_PALETTE_CHOICES, DEFAULT_PREFERENCES.darkPalette)
		).toBe('graphite');
		expect(
			normalizeEnum('detailed', OVERVIEW_VIEWS, DEFAULT_PREFERENCES.launchOverviewView)
		).toBe('detailed');
	});
});

describe('Preferences patch validation', () => {
	it('accepts valid fields and clamps the threshold', () => {
		expect(
			parsePatch({
				excludeWeekends: false,
				defaultThreshold: 120,
				defaultOdIsPresent: true,
				compactMode: false,
				launchOverviewView: 'detailed',
				themeMode: 'dark',
				darkPalette: 'midnight',
				todaySwipeAction: true,
				autoAttendanceEnabled: true,
				autoMarkAbsentOnMiss: false
			})
		).toEqual({
			ok: true,
			patch: {
				excludeWeekends: false,
				defaultThreshold: 100,
				defaultOdIsPresent: true,
				compactMode: false,
				launchOverviewView: 'detailed',
				themeMode: 'dark',
				darkPalette: 'midnight',
				todaySwipeAction: true,
				autoAttendanceEnabled: true,
				autoMarkAbsentOnMiss: false
			}
		});
	});

	it('ignores invalid non-enum fields but keeps valid ones', () => {
		expect(
			parsePatch({
				excludeWeekends: 'yes',
				defaultThreshold: Number.NaN,
				compactMode: null,
				todaySwipeAction: 'yes',
				themeMode: 'dark'
			})
		).toEqual({ ok: true, patch: { themeMode: 'dark' } });
	});

	it.each([
		['launchOverviewView', 'grid'],
		['themeMode', 'sepia'],
		['darkPalette', 'neon']
	])('rejects an invalid provided %s', (field, value) => {
		const result = parsePatch({ [field]: value });
		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.message).toContain(field);
	});

	it('rejects a non-object payload and accepts an empty patch', () => {
		expect(parsePatch(null).ok).toBe(false);
		expect(parsePatch([]).ok).toBe(false);
		expect(parsePatch({})).toEqual({ ok: true, patch: {} });
	});
});
