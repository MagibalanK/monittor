import { get } from 'svelte/store';
import { userPreferences } from '$lib/stores/preferences';
import { enqueueDbSave } from '$lib/stores/saveStatus';
import {
	DEFAULT_PREFERENCES,
	STORAGE_KEYS,
	fromUserRow,
	type PreferencePatch,
	type PreferencesSource,
	type UserPreferences
} from './index';

export interface StorageLike {
	getItem(key: string): string | null;
	setItem(key: string, value: string): void;
	removeItem(key: string): void;
}

export interface DocumentElementLike {
	classList: { toggle(name: string, force: boolean): unknown };
	style: { colorScheme: string };
}

export interface ClientPreferencesOptions {
	storage?: StorageLike | null;
	documentElement?: DocumentElementLike | null;
	enqueueSave?: (task: () => Promise<unknown>) => void;
}

export interface ClientPreferencesAdapter {
	hydrate(source: PreferencesSource | null): UserPreferences;
	reset(): UserPreferences;
	update(patch: PreferencePatch, persist?: () => Promise<unknown>): UserPreferences;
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

function applyToDom(prefs: UserPreferences, dom: DocumentElementLike | null) {
	if (!dom) return;
	dom.classList.toggle('dark', prefs.themeMode === 'dark');
	dom.style.colorScheme = prefs.themeMode;
	dom.classList.toggle('plain-bg', prefs.backgroundStyle === 'plain');
}

function readFromStorage(storage: StorageLike | null): UserPreferences {
	if (!storage) return fromUserRow(null);
	try {
		return fromUserRow({
			themeMode: storage.getItem(STORAGE_KEYS.themeMode),
			backgroundStyle: storage.getItem(STORAGE_KEYS.backgroundStyle),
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
		storage.setItem(STORAGE_KEYS.backgroundStyle, prefs.backgroundStyle);
		storage.setItem(STORAGE_KEYS.launchOverviewView, prefs.launchOverviewView);
	} catch {
		// ignore storage write failures
	}
}

function clearStorage(storage: StorageLike | null) {
	if (!storage) return;
	try {
		storage.removeItem(STORAGE_KEYS.themeMode);
		storage.removeItem(STORAGE_KEYS.backgroundStyle);
		storage.removeItem(STORAGE_KEYS.launchOverviewView);
	} catch {
		// ignore storage failures
	}
}

/**
 * The client adapter at the Preferences seam: it translates a normalized
 * Preferences value into store state, DOM classes and localStorage writes.
 */
export function createClientPreferencesAdapter({
	storage,
	documentElement,
	enqueueSave = enqueueDbSave
}: ClientPreferencesOptions = {}): ClientPreferencesAdapter {
	const resolveStorage = () => storage === undefined ? defaultStorage() : storage;
	const resolveDom = () => documentElement === undefined ? defaultDocumentElement() : documentElement;

	return {
		hydrate(source) {
			const prefs = source ? fromUserRow(source) : readFromStorage(resolveStorage());
			userPreferences.set(prefs);
			applyToDom(prefs, resolveDom());
			if (source) writeToStorage(prefs, resolveStorage());
			return prefs;
		},

		reset() {
			const prefs = { ...DEFAULT_PREFERENCES };
			userPreferences.set(prefs);
			applyToDom(prefs, resolveDom());
			clearStorage(resolveStorage());
			return prefs;
		},

		update(patch, persist) {
			const before = get(userPreferences);
			const next = { ...before, ...patch };
			userPreferences.set(next);
			applyToDom(next, resolveDom());
			writeToStorage(next, resolveStorage());

			if (persist) {
				enqueueSave(async () => {
					try {
						await persist();
					} catch (err) {
						userPreferences.set(before);
						applyToDom(before, resolveDom());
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
