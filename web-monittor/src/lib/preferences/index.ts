import { DARK_PALETTE_IDS, DEFAULT_DARK_PALETTE } from '$lib/theme';
import type { DarkPaletteId, OverviewViewMode, ThemeMode } from '$lib/types';

export type { DarkPaletteId, OverviewViewMode, ThemeMode } from '$lib/types';

/** The saved choices that make up a user's Preferences. */
export interface UserPreferences {
	excludeWeekends: boolean;
	defaultThreshold: number;
	defaultOdIsPresent: boolean;
	compactMode: boolean;
	launchOverviewView: OverviewViewMode;
	themeMode: ThemeMode;
	darkPalette: DarkPaletteId;
	todaySwipeAction: boolean;
	autoAttendanceEnabled: boolean;
	autoMarkAbsentOnMiss: boolean;
}

export const DEFAULT_PREFERENCES: UserPreferences = {
	excludeWeekends: true,
	defaultThreshold: 75,
	defaultOdIsPresent: false,
	compactMode: true,
	launchOverviewView: 'donut',
	themeMode: 'system',
	darkPalette: DEFAULT_DARK_PALETTE,
	todaySwipeAction: false,
	autoAttendanceEnabled: false,
	autoMarkAbsentOnMiss: true
};

export const THEME_MODES: readonly ThemeMode[] = ['system', 'light', 'dark'];
export const DARK_PALETTE_CHOICES: readonly DarkPaletteId[] = DARK_PALETTE_IDS;
export const OVERVIEW_VIEWS: readonly OverviewViewMode[] = ['donut', 'detailed'];

export const STORAGE_KEYS = {
	themeMode: 'monittor.theme',
	darkPalette: 'monittor.darkPalette',
	launchOverviewView: 'monittor.defaultOverviewView'
} as const;

export function clampThreshold(value: number): number {
	return Math.min(100, Math.max(1, value));
}

export function isEnumValue<T extends string>(value: unknown, allowed: readonly T[]): value is T {
	return typeof value === 'string' && (allowed as readonly string[]).includes(value);
}

export function normalizeEnum<T extends string>(
	value: unknown,
	allowed: readonly T[],
	fallback: T
): T {
	return isEnumValue(value, allowed) ? value : fallback;
}

/** Structural input shared by a database row and an already-normalized auth user. */
export interface PreferencesSource {
	excludeWeekends?: boolean | null;
	defaultThreshold?: number | string | null;
	defaultOdIsPresent?: boolean | null;
	compactMode?: boolean | null;
	launchOverviewView?: string | null;
	themeMode?: string | null;
	darkPalette?: string | null;
	todaySwipeAction?: boolean | null;
	autoAttendanceEnabled?: boolean | null;
	autoMarkAbsentOnMiss?: boolean | null;
}

/** Converts stored values into the DTO, tolerating unknown enums and bad thresholds. */
export function fromUserRow(row: PreferencesSource | null | undefined): UserPreferences {
	const threshold = Number(row?.defaultThreshold ?? DEFAULT_PREFERENCES.defaultThreshold);

	return {
		excludeWeekends: row?.excludeWeekends ?? DEFAULT_PREFERENCES.excludeWeekends,
		defaultThreshold: Number.isFinite(threshold)
			? clampThreshold(threshold)
			: DEFAULT_PREFERENCES.defaultThreshold,
		defaultOdIsPresent: row?.defaultOdIsPresent ?? DEFAULT_PREFERENCES.defaultOdIsPresent,
		compactMode: row?.compactMode ?? DEFAULT_PREFERENCES.compactMode,
		launchOverviewView: normalizeEnum(
			row?.launchOverviewView,
			OVERVIEW_VIEWS,
			DEFAULT_PREFERENCES.launchOverviewView
		),
		themeMode: normalizeEnum(row?.themeMode, THEME_MODES, DEFAULT_PREFERENCES.themeMode),
		darkPalette: normalizeEnum(
			row?.darkPalette,
			DARK_PALETTE_CHOICES,
			DEFAULT_PREFERENCES.darkPalette
		),
		todaySwipeAction: row?.todaySwipeAction ?? DEFAULT_PREFERENCES.todaySwipeAction,
		autoAttendanceEnabled:
			row?.autoAttendanceEnabled ?? DEFAULT_PREFERENCES.autoAttendanceEnabled,
		autoMarkAbsentOnMiss:
			row?.autoMarkAbsentOnMiss ?? DEFAULT_PREFERENCES.autoMarkAbsentOnMiss
	};
}

export type PreferencePatch = Partial<UserPreferences>;

export type ParsePatchResult =
	| { ok: true; patch: PreferencePatch }
	| { ok: false; message: string };

const BOOLEAN_KEYS = [
	'excludeWeekends',
	'defaultOdIsPresent',
	'compactMode',
	'todaySwipeAction',
	'autoAttendanceEnabled',
	'autoMarkAbsentOnMiss'
] as const;

function readEnum(
	body: Record<string, unknown>,
	key: 'launchOverviewView' | 'themeMode' | 'darkPalette',
	allowed: readonly string[],
	patch: PreferencePatch
): boolean {
	if (!(key in body) || body[key] === undefined) return true;
	if (!isEnumValue(body[key], allowed)) {
		return false;
	}
	Object.assign(patch, { [key]: body[key] });
	return true;
}

/**
 * Validates a write payload. Invalid provided enums are rejected; unusable
 * non-enum values are ignored. Accepted thresholds use the shared clamp rule.
 */
export function parsePatch(input: unknown): ParsePatchResult {
	if (typeof input !== 'object' || input === null || Array.isArray(input)) {
		return { ok: false, message: 'Invalid preferences payload.' };
	}

	const body = input as Record<string, unknown>;
	const patch: PreferencePatch = {};

	for (const key of BOOLEAN_KEYS) {
		if (typeof body[key] === 'boolean') {
			Object.assign(patch, { [key]: body[key] });
		}
	}

	if (typeof body.defaultThreshold === 'number' && Number.isFinite(body.defaultThreshold)) {
		patch.defaultThreshold = clampThreshold(body.defaultThreshold);
	}

	if (!readEnum(body, 'launchOverviewView', OVERVIEW_VIEWS, patch)) {
		return { ok: false, message: 'Invalid launchOverviewView.' };
	}
	if (!readEnum(body, 'themeMode', THEME_MODES, patch)) {
		return { ok: false, message: 'Invalid themeMode.' };
	}
	if (!readEnum(body, 'darkPalette', DARK_PALETTE_CHOICES, patch)) {
		return { ok: false, message: 'Invalid darkPalette.' };
	}

	return { ok: true, patch };
}
