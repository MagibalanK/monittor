import { get } from 'svelte/store';
import { beforeEach, describe, expect, it } from 'vitest';
import { resolvedTheme, userPreferences } from '$lib/stores/preferences';
import { resetSaveError, saveStatus } from '$lib/stores/saveStatus';
import { createClientPreferencesAdapter, type MatchMediaLike } from './client';
import { DEFAULT_PREFERENCES, STORAGE_KEYS } from './index';

function fakeMatchMedia(initialMatches = false): MatchMediaLike & {
	setMatches: (next: boolean) => void;
} {
	const listeners = new Set<(e: { matches: boolean }) => void>();
	const media: MatchMediaLike & { setMatches: (next: boolean) => void } = {
		matches: initialMatches,
		addEventListener(_type, listener) {
			listeners.add(listener);
		},
		removeEventListener(_type, listener) {
			listeners.delete(listener);
		},
		setMatches(next: boolean) {
			media.matches = next;
			for (const listener of listeners) {
				listener({ matches: next });
			}
		}
	};
	return media;
}

function fakeStorage(initial: Record<string, string> = {}) {
	const data = new Map(Object.entries(initial));
	return {
		data,
		getItem: (key: string) => data.get(key) ?? null,
		setItem: (key: string, value: string) => void data.set(key, value),
		removeItem: (key: string) => void data.delete(key)
	};
}

function fakeDom() {
	const toggles: [string, boolean][] = [];
	const style = { colorScheme: '' };
	return {
		toggles,
		style,
		documentElement: {
			classList: {
				toggle: (name: string, force: boolean) => void toggles.push([name, force])
			},
			style
		}
	};
}

describe('client Preferences hydration adapter', () => {
	beforeEach(() => {
		userPreferences.set({ ...DEFAULT_PREFERENCES });
		resetSaveError();
	});

	it('hydrates normalized user data into the store, DOM and localStorage', () => {
		const storage = fakeStorage({ [STORAGE_KEYS.themeMode]: 'sepia' });
		const dom = fakeDom();
		const adapter = createClientPreferencesAdapter({
			storage,
			documentElement: dom.documentElement
		});

		const prefs = adapter.hydrate({
			themeMode: 'dark',
			backgroundStyle: 'plain',
			launchOverviewView: 'detailed',
			defaultThreshold: '120'
		});

		expect(prefs).toEqual({
			...DEFAULT_PREFERENCES,
			defaultThreshold: 100,
			launchOverviewView: 'detailed',
			themeMode: 'dark',
			backgroundStyle: 'plain'
		});
		expect(get(userPreferences)).toEqual(prefs);
		expect(storage.data.get(STORAGE_KEYS.themeMode)).toBe('dark');
		expect(storage.data.get(STORAGE_KEYS.backgroundStyle)).toBe('plain');
		expect(storage.data.get(STORAGE_KEYS.launchOverviewView)).toBe('detailed');
		expect(dom.toggles).toEqual([
			['dark', true],
			['plain-bg', true]
		]);
		expect(dom.style.colorScheme).toBe('dark');
	});

	it('hydrates unauthenticated users from storage without writing to it', () => {
		const initial = {
			[STORAGE_KEYS.themeMode]: 'dark',
			[STORAGE_KEYS.backgroundStyle]: 'plain',
			[STORAGE_KEYS.launchOverviewView]: 'detailed'
		};
		const storage = fakeStorage(initial);
		const dom = fakeDom();
		const adapter = createClientPreferencesAdapter({
			storage,
			documentElement: dom.documentElement
		});

		const expected = {
			...DEFAULT_PREFERENCES,
			launchOverviewView: 'detailed',
			themeMode: 'dark',
			backgroundStyle: 'plain'
		};
		expect(adapter.hydrate(null)).toEqual(expected);
		expect(get(userPreferences)).toEqual(expected);
		expect([...storage.data].sort()).toEqual(Object.entries(initial).sort());
		expect(dom.toggles).toEqual([
			['dark', true],
			['plain-bg', true]
		]);
	});

	it('tolerates unknown enum values stored by an older client', () => {
		const storage = fakeStorage({
			[STORAGE_KEYS.themeMode]: 'sepia',
			[STORAGE_KEYS.backgroundStyle]: 'striped',
			[STORAGE_KEYS.launchOverviewView]: 'grid'
		});
		const adapter = createClientPreferencesAdapter({
			storage,
			documentElement: fakeDom().documentElement
		});

		expect(adapter.hydrate(null)).toEqual(DEFAULT_PREFERENCES);
	});

	it('reverts an optimistic edit and reports the failure when persistence fails', async () => {
		const storage = fakeStorage();
		const dom = fakeDom();
		const adapter = createClientPreferencesAdapter({
			storage,
			documentElement: dom.documentElement
		});
		const before = get(userPreferences);

		const next = adapter.update(
			{ themeMode: 'dark', defaultThreshold: 95 },
			async () => {
				throw new Error('Neon timeout');
			}
		);

		expect(next).toEqual({ ...before, themeMode: 'dark', defaultThreshold: 95 });
		expect(get(userPreferences)).toEqual(next);
		expect(storage.data.get(STORAGE_KEYS.themeMode)).toBe('dark');

		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(get(userPreferences)).toEqual(before);
		expect(storage.data.get(STORAGE_KEYS.themeMode)).toBe(DEFAULT_PREFERENCES.themeMode);
		expect(dom.toggles.slice(-2)).toEqual([
			['dark', false],
			['plain-bg', true]
		]);
		expect(get(saveStatus).status).toBe('error');
		expect(get(saveStatus).errorMessage).toBe('Neon timeout');
	});

	it('keeps an optimistic edit when persistence succeeds', async () => {
		const adapter = createClientPreferencesAdapter({
			storage: fakeStorage(),
			documentElement: fakeDom().documentElement
		});
		const before = get(userPreferences);

		adapter.update({ compactMode: false }, async () => undefined);
		await new Promise((resolve) => setTimeout(resolve, 20));

		expect(get(userPreferences)).toEqual({ ...before, compactMode: false });
		expect(get(saveStatus).status).toBe('saved');
	});

	it('resets the store, DOM and storage to defaults', () => {
		const storage = fakeStorage({
			[STORAGE_KEYS.themeMode]: 'dark',
			[STORAGE_KEYS.backgroundStyle]: 'gradient',
			[STORAGE_KEYS.launchOverviewView]: 'detailed'
		});
		const dom = fakeDom();
		const adapter = createClientPreferencesAdapter({
			storage,
			documentElement: dom.documentElement
		});
		adapter.hydrate(null);

		expect(adapter.reset()).toEqual(DEFAULT_PREFERENCES);
		expect(get(userPreferences)).toEqual(DEFAULT_PREFERENCES);
		expect(storage.data.size).toBe(0);
		expect(dom.toggles.at(-2)).toEqual(['dark', false]);
		expect(dom.toggles.at(-1)).toEqual(['plain-bg', true]);
	});

	it('resolves system theme from OS preference and reacts to OS theme changes', () => {
		const media = fakeMatchMedia(true);
		const dom = fakeDom();
		const adapter = createClientPreferencesAdapter({
			storage: fakeStorage(),
			documentElement: dom.documentElement,
			matchMedia: media
		});

		adapter.hydrate({ themeMode: 'system' });
		expect(get(resolvedTheme)).toBe('dark');
		expect(dom.toggles.at(-2)).toEqual(['dark', true]);
		expect(dom.style.colorScheme).toBe('dark');

		// OS switches to light -> DOM and resolvedTheme update automatically
		media.setMatches(false);
		expect(get(resolvedTheme)).toBe('light');
		expect(dom.toggles.at(-2)).toEqual(['dark', false]);
		expect(dom.style.colorScheme).toBe('light');

		// Explicit light/dark preference ignores OS changes
		adapter.update({ themeMode: 'dark' });
		media.setMatches(false);
		expect(get(resolvedTheme)).toBe('dark');
		expect(dom.style.colorScheme).toBe('dark');
	});

	it('notifies theme resolution on hydrate, update, reset, and OS theme change', () => {
		const media = fakeMatchMedia(false);
		const dom = fakeDom();
		const resolvedHistory: string[] = [];
		const adapter = createClientPreferencesAdapter({
			storage: fakeStorage(),
			documentElement: dom.documentElement,
			matchMedia: media,
			onThemeResolved: (theme) => resolvedHistory.push(theme)
		});

		adapter.hydrate({ themeMode: 'system' });
		media.setMatches(true);
		adapter.update({ themeMode: 'light' });
		adapter.reset();

		expect(resolvedHistory).toEqual(['light', 'dark', 'light', 'dark']);
	});
});
