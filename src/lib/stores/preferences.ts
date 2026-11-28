import { derived, writable } from 'svelte/store';
import { DEFAULT_PREFERENCES, type UserPreferences } from '$lib/preferences';

export { DEFAULT_PREFERENCES } from '$lib/preferences';
export type { BackgroundStyle, OverviewViewMode, ThemeMode } from '$lib/types';
export type { UserPreferences } from '$lib/preferences';

export const userPreferences = writable<UserPreferences>({ ...DEFAULT_PREFERENCES });
export const systemPrefersDark = writable<boolean>(false);

/** Views of the one Preferences source of truth; components keep their subscriptions. */
export const themeMode = derived(userPreferences, ($prefs) => $prefs.themeMode);
export const resolvedTheme = derived(
	[userPreferences, systemPrefersDark],
	([$prefs, $systemDark]): 'light' | 'dark' =>
		$prefs.themeMode === 'system' ? ($systemDark ? 'dark' : 'light') : $prefs.themeMode
);
export const backgroundStyle = derived(userPreferences, ($prefs) => $prefs.backgroundStyle);
