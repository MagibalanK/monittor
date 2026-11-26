import { get, writable } from 'svelte/store';
import type { UndoableActivity } from '$lib/types/history';

export interface HistoryState {
	undoStack: UndoableActivity[];
	redoStack: UndoableActivity[];
}

const SESSION_ID_KEY = 'monittor.historySessionId';
const MAX_SESSION_ENTRIES = 120;

export const activityHistory = writable<HistoryState>({
	undoStack: [],
	redoStack: []
});

let currentUserId: string | null = null;
let currentSessionId: string | null = null;

function getOrCreateSessionId(): string {
	if (typeof window === 'undefined') return 'ssr';
	try {
		const existing = window.sessionStorage.getItem(SESSION_ID_KEY);
		if (existing) return existing;
		const fresh = crypto.randomUUID();
		window.sessionStorage.setItem(SESSION_ID_KEY, fresh);
		return fresh;
	} catch {
		return 'default';
	}
}

function getStorageKey(): string | null {
	if (!currentUserId || !currentSessionId) return null;
	return `monittor.history.${currentUserId}.${currentSessionId}`;
}

function persistHistoryState(state: HistoryState) {
	if (typeof window === 'undefined') return;
	const key = getStorageKey();
	if (!key) return;
	try {
		window.localStorage.setItem(key, JSON.stringify(state));
	} catch {
		// ignore quota errors
	}
}

export function initHistorySession(userId: string) {
	if (typeof window === 'undefined') return;
	currentUserId = userId;
	currentSessionId = getOrCreateSessionId();
	const key = getStorageKey();
	if (!key) return;

	try {
		// Remove stale sessions from other sessionIds for this user
		const prefix = `monittor.history.${userId}.`;
		for (let i = window.localStorage.length - 1; i >= 0; i--) {
			const k = window.localStorage.key(i);
			if (k && k.startsWith(prefix) && k !== key) {
				window.localStorage.removeItem(k);
			}
		}

		const raw = window.localStorage.getItem(key);
		if (!raw) {
			activityHistory.set({ undoStack: [], redoStack: [] });
			return;
		}
		const parsed = JSON.parse(raw) as HistoryState;
		activityHistory.set({
			undoStack: Array.isArray(parsed.undoStack) ? parsed.undoStack : [],
			redoStack: Array.isArray(parsed.redoStack) ? parsed.redoStack : []
		});
	} catch {
		activityHistory.set({ undoStack: [], redoStack: [] });
	}
}

export function pushActivity(entry: UndoableActivity) {
	const cur = get(activityHistory);
	const next: HistoryState = {
		undoStack: [...cur.undoStack.slice(-(MAX_SESSION_ENTRIES - 1)), entry],
		redoStack: []
	};
	activityHistory.set(next);
	persistHistoryState(next);
}

/** Replaces an Activity on either stack after a server response resolves its active id. */
export function replaceRememberedActivity(activity: UndoableActivity): void {
	const cur = get(activityHistory);
	const replace = (entries: UndoableActivity[]) =>
		entries.map((entry) => (entry.id === activity.id ? activity : entry));
	const next: HistoryState = {
		undoStack: replace(cur.undoStack),
		redoStack: replace(cur.redoStack)
	};
	activityHistory.set(next);
	persistHistoryState(next);
}

export function popUndo(): UndoableActivity | null {
	const cur = get(activityHistory);
	if (cur.undoStack.length === 0) return null;
	const target = cur.undoStack[cur.undoStack.length - 1];
	const next: HistoryState = {
		undoStack: cur.undoStack.slice(0, -1),
		redoStack: [...cur.redoStack, target]
	};
	activityHistory.set(next);
	persistHistoryState(next);
	return target;
}

export function popRedo(): UndoableActivity | null {
	const cur = get(activityHistory);
	if (cur.redoStack.length === 0) return null;
	const target = cur.redoStack[cur.redoStack.length - 1];
	const next: HistoryState = {
		undoStack: [...cur.undoStack, target],
		redoStack: cur.redoStack.slice(0, -1)
	};
	activityHistory.set(next);
	persistHistoryState(next);
	return target;
}

export function clearSessionHistory() {
	const next: HistoryState = { undoStack: [], redoStack: [] };
	activityHistory.set(next);
	persistHistoryState(next);
}

/** Puts a previously taken Activity back into its stack (used when a server step fails). */
export function restoreHistoryState(state: HistoryState) {
	activityHistory.set(state);
	persistHistoryState(state);
}

export function clearAllHistoryStorage() {
	activityHistory.set({ undoStack: [], redoStack: [] });
	if (typeof window === 'undefined') return;
	try {
		for (let i = window.localStorage.length - 1; i >= 0; i--) {
			const k = window.localStorage.key(i);
			if (k && k.startsWith('monittor.history.')) {
				window.localStorage.removeItem(k);
			}
		}
		window.sessionStorage.removeItem(SESSION_ID_KEY);
	} catch {
		// ignore storage errors
	}
}

export function getLocalDayStartIso(): string {
	const d = new Date();
	d.setHours(0, 0, 0, 0);
	return d.toISOString();
}
