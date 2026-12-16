import { get } from 'svelte/store';
import { systemPrefersDark, userPreferences } from '$lib/stores/preferences';
import { enqueueDbSave } from '$lib/stores/saveStatus';
import { DARK_THEME_CHROME_COLORS, THEME_CHROME_COLORS } from '$lib/theme';
import type { DarkPaletteId, ThemeMode } from '$lib/types';
import {
	DEFAULT_PREFERENCES,
	STORAGE_KEYS,
	fromUserRow,
	type PreferencePatch,
	type PreferencesSource,
	type UserPreferences
} from './index';

export type ResolvedTheme = 'light' | 'dark';

export const THEME_COLORS: Record<ResolvedTheme, string> = THEME_CHROME_COLORS;
export const DARK_THEME_COLORS: Record<DarkPaletteId, string> = DARK_THEME_CHROME_COLORS;

export interface StorageLike {
	getItem(key: string): string | null;
	setItem(key: string, value: string): void;
	removeItem(key: string): void;
}

export interface DocumentElementLike {
	classList: { toggle(name: string, force: boolean): unknown };
	style: { colorScheme: string };
}

export interface MatchMediaLike {
	matches: boolean;
	addEventListener?(type: 'change', listener: (e: { matches: boolean }) => void): void;
	removeEventListener?(type: 'change', listener: (e: { matches: boolean }) => void): void;
}

export interface ClientPreferencesOptions {
	storage?: StorageLike | null;
	documentElement?: DocumentElementLike | null;
	matchMedia?: MatchMediaLike | null;
	enqueueSave?: (task: () => Promise<unknown>) => void;
	onThemeResolved?: (resolved: ResolvedTheme, darkPalette: DarkPaletteId) => void;
}

export interface ClientPreferencesAdapter {
	hydrate(source: PreferencesSource | null): UserPreferences;
	reset(): UserPreferences;
	update(patch: PreferencePatch, persist?: () => Promise<unknown>): UserPreferences;
}

export function resolveThemeMode(mode: ThemeMode, systemDark: boolean): ResolvedTheme {
	if (mode === 'dark') return 'dark';
	if (mode === 'light') return 'light';
	return systemDark ? 'dark' : 'light';
}

function defaultStorage(): StorageLike | null {
	if (typeof window === 'undefined') return null;
	try {
		return window.localStorage;
	} catch {
		return null;
	}
}

function defaultDocumentElement(): DocumentElementLike | null {
	if (typeof document === 'undefined') return null;
	return document.documentElement as DocumentElementLike;
}

function defaultMatchMedia(): MatchMediaLike | null {
	if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return null;
	try {
		return window.matchMedia('(prefers-color-scheme: dark)');
	} catch {
		return null;
	}
}

function updateThemeColorMeta(resolved: ResolvedTheme, darkPalette: DarkPaletteId) {
	if (typeof document === 'undefined') return;
	const color =
		resolved === 'dark' ? (DARK_THEME_COLORS[darkPalette] ?? THEME_COLORS.dark) : THEME_COLORS.light;
	document.querySelector('meta[name="theme-color"]')?.setAttribute('content', color);
}

function applyToDom(
	prefs: UserPreferences,
	dom: DocumentElementLike | null,
	systemDark: boolean,
	onThemeResolved?: (resolved: ResolvedTheme, darkPalette: DarkPaletteId) => void
) {
	const resolved = resolveThemeMode(prefs.themeMode, systemDark);
	onThemeResolved?.(resolved, prefs.darkPalette);
	if (!dom) return;
	const isDark = resolved === 'dark';
	dom.classList.toggle('dark', isDark);
	dom.classList.toggle('dark-midnight', isDark && prefs.darkPalette === 'midnight');
	dom.classList.toggle('dark-obsidian', isDark && prefs.darkPalette === 'obsidian');
	dom.style.colorScheme = resolved;
}

function readFromStorage(storage: StorageLike | null): UserPreferences {
	if (!storage) return fromUserRow(null);
	try {
		return fromUserRow({
			themeMode: storage.getItem(STORAGE_KEYS.themeMode),
			darkPalette: storage.getItem(STORAGE_KEYS.darkPalette),
			launchOverviewView: storage.getItem(STORAGE_KEYS.launchOverviewView)
		});
	} catch {
		return fromUserRow(null);
	}
}

function writeToStorage(prefs: UserPreferences, storage: StorageLike | null) {
	if (!storage) return;
	try {
		storage.setItem(STORAGE_KEYS.themeMode, prefs.themeMode);
		storage.setItem(STORAGE_KEYS.darkPalette, prefs.darkPalette);
		storage.setItem(STORAGE_KEYS.launchOverviewView, prefs.launchOverviewView);
	} catch {
		// ignore storage write failures
	}
}

function clearStorage(storage: StorageLike | null) {
	if (!storage) return;
	try {
		storage.removeItem(STORAGE_KEYS.themeMode);
		storage.removeItem(STORAGE_KEYS.darkPalette);
		storage.removeItem(STORAGE_KEYS.launchOverviewView);
	} catch {
		// ignore storage failures
	}
}

/**
 * The client adapter at the Preferences seam: it translates a normalized
 * Preferences value into store state, DOM classes, OS theme listener and localStorage writes.
 */
export function createClientPreferencesAdapter({
	storage,
	documentElement,
	matchMedia,
	enqueueSave = enqueueDbSave,
	onThemeResolved = documentElement === undefined ? updateThemeColorMeta : undefined
}: ClientPreferencesOptions = {}): ClientPreferencesAdapter {
	const resolveStorage = () => (storage === undefined ? defaultStorage() : storage);
	const resolveDom = () =>
		documentElement === undefined ? defaultDocumentElement() : documentElement;
	const resolveMedia = () => (matchMedia === undefined ? defaultMatchMedia() : matchMedia);

	let listenedMedia: MatchMediaLike | null = null;
	const onMediaChange = (e: { matches: boolean }) => {
		const isDark = Boolean(e.matches);
		systemPrefersDark.set(isDark);
		const current = get(userPreferences);
		if (current.themeMode === 'system') {
			applyToDom(current, resolveDom(), isDark, onThemeResolved);
		}
	};

	function syncMedia(): boolean {
		const media = resolveMedia();
		if (media !== listenedMedia) {
			listenedMedia?.removeEventListener?.('change', onMediaChange);
			media?.addEventListener?.('change', onMediaChange);
			listenedMedia = media;
		}
		const isDark = Boolean(media?.matches);
		systemPrefersDark.set(isDark);
		return isDark;
	}

	return {
		hydrate(source) {
			const systemDark = syncMedia();
			const prefs = source ? fromUserRow(source) : readFromStorage(resolveStorage());
			userPreferences.set(prefs);
			applyToDom(prefs, resolveDom(), systemDark, onThemeResolved);
			if (source) writeToStorage(prefs, resolveStorage());
			return prefs;
		},

		reset() {
			const systemDark = syncMedia();
			const prefs = { ...DEFAULT_PREFERENCES };
			userPreferences.set(prefs);
			applyToDom(prefs, resolveDom(), systemDark, onThemeResolved);
			clearStorage(resolveStorage());
			return prefs;
		},

		update(patch, persist) {
			const systemDark = syncMedia();
			const before = get(userPreferences);
			const next = { ...before, ...patch };
			userPreferences.set(next);
			applyToDom(next, resolveDom(), systemDark, onThemeResolved);
			writeToStorage(next, resolveStorage());

			if (persist) {
				enqueueSave(async () => {
					try {
						await persist();
					} catch (err) {
						const latestSystemDark = Boolean(resolveMedia()?.matches);
						systemPrefersDark.set(latestSystemDark);
						userPreferences.set(before);
						applyToDom(before, resolveDom(), latestSystemDark, onThemeResolved);
						writeToStorage(before, resolveStorage());
						throw err;
					}
				});
			}

			return next;
		}
	};
}

export const clientPreferences = createClientPreferencesAdapter();
