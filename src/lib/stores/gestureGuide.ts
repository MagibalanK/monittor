import { get, writable, type Readable } from 'svelte/store';
import type { CalendarSlotItem } from '$lib/types';

export type GestureGuideKind = 'today' | 'timetable';

export interface GestureGuideState {
	kind: GestureGuideKind;
	slot: CalendarSlotItem;
	anchorEl: HTMLElement | null;
	isMultiCell: boolean;
}

export interface GuideTargetParams {
	kind: GestureGuideKind;
	slot: CalendarSlotItem;
	isMultiCell?: boolean;
}

export const GUIDE_STORAGE_KEYS: Record<GestureGuideKind, string> = {
	today: 'monittor.guide.todaySeen.v1',
	timetable: 'monittor.guide.timetableSeen.v1'
};

const OPEN_SETTLE_DELAY_MS = 220;
const VISIBILITY_RATIO_THRESHOLD = 0.25;

interface CandidateEntry {
	element: HTMLElement;
	slot: CalendarSlotItem;
	isMultiCell: boolean;
	visible: boolean;
}

const activeGuideStore = writable<GestureGuideState | null>(null);
const seenStore = writable<{ today: boolean; timetable: boolean }>({
	today: false,
	timetable: false
});

export const activeGestureGuide: Readable<GestureGuideState | null> = {
	subscribe: activeGuideStore.subscribe
};

export const seenGestureGuides: Readable<{ today: boolean; timetable: boolean }> = {
	subscribe: seenStore.subscribe
};

const candidates = new Map<GestureGuideKind, CandidateEntry>();
let touchEligible = false;
let modalBlocked = false;
let hydratedFromStorage = false;
let openTimer: ReturnType<typeof setTimeout> | null = null;
let pendingKind: GestureGuideKind | null = null;

function readSeenFlag(kind: GestureGuideKind): boolean {
	if (typeof window === 'undefined') return false;
	try {
		return window.localStorage.getItem(GUIDE_STORAGE_KEYS[kind]) === '1';
	} catch {
		return false;
	}
}

function writeSeenFlag(kind: GestureGuideKind, seen: boolean) {
	if (typeof window === 'undefined') return;
	try {
		if (seen) window.localStorage.setItem(GUIDE_STORAGE_KEYS[kind], '1');
		else window.localStorage.removeItem(GUIDE_STORAGE_KEYS[kind]);
	} catch {
		// ignore storage errors in restricted contexts
	}
}

function ensureHydrated() {
	if (hydratedFromStorage || typeof window === 'undefined') return;
	hydratedFromStorage = true;
	seenStore.set({
		today: readSeenFlag('today'),
		timetable: readSeenFlag('timetable')
	});
}

function cancelPendingOpen() {
	if (openTimer !== null) {
		clearTimeout(openTimer);
		openTimer = null;
	}
	pendingKind = null;
}

function markGuideSeen(kind: GestureGuideKind) {
	ensureHydrated();
	writeSeenFlag(kind, true);
	seenStore.update((prev) => ({ ...prev, [kind]: true }));
}

function pickReadyCandidate(): GestureGuideState | null {
	if (!touchEligible || modalBlocked || get(activeGuideStore) !== null) return null;
	ensureHydrated();
	const seen = get(seenStore);

	const order: GestureGuideKind[] = ['today', 'timetable'];
	for (const kind of order) {
		if (seen[kind]) continue;
		const entry = candidates.get(kind);
		if (!entry || !entry.visible) continue;
		if (typeof document !== 'undefined' && !entry.element.isConnected) continue;
		return {
			kind,
			slot: entry.slot,
			anchorEl: entry.element,
			isMultiCell: entry.isMultiCell
		};
	}

	return null;
}

function scheduleEvaluate() {
	if (!touchEligible) {
		cancelPendingOpen();
		if (get(activeGuideStore) !== null) {
			activeGuideStore.set(null);
		}
		return;
	}
	if (modalBlocked || get(activeGuideStore) !== null) {
		cancelPendingOpen();
		return;
	}

	const ready = pickReadyCandidate();
	if (!ready) {
		cancelPendingOpen();
		return;
	}

	if (openTimer !== null && pendingKind === ready.kind) {
		return;
	}

	cancelPendingOpen();
	pendingKind = ready.kind;
	openTimer = setTimeout(() => {
		openTimer = null;
		pendingKind = null;
		const rechecked = pickReadyCandidate();
		if (rechecked) {
			activeGuideStore.set(rechecked);
		}
	}, OPEN_SETTLE_DELAY_MS);
}

/** Updates whether the current browser/device uses a touch-primary screen. */
export function setTouchEligible(eligible: boolean) {
	if (touchEligible === eligible) return;
	touchEligible = eligible;
	scheduleEvaluate();
}

/** Updates whether a blocking modal overlay is currently open above the dashboard. */
export function setModalBlocked(blocked: boolean) {
	if (modalBlocked === blocked) return;
	modalBlocked = blocked;
	scheduleEvaluate();
}

/** Manually launches the gesture guide for a given surface (e.g. from a help button). */
export function replayGestureGuide(
	kind: GestureGuideKind,
	slot: CalendarSlotItem,
	anchorEl: HTMLElement | null = null,
	isMultiCell = false
) {
	cancelPendingOpen();
	if (!touchEligible || modalBlocked) return;
	activeGuideStore.set({
		kind,
		slot,
		anchorEl,
		isMultiCell
	});
}

/** Dismisses the currently open guide and optionally records it as seen for this browser. */
export function dismissGestureGuide(markSeen = true) {
	cancelPendingOpen();
	const current = get(activeGuideStore);
	if (!current) return;
	if (markSeen) {
		markGuideSeen(current.kind);
	}
	activeGuideStore.set(null);
	scheduleEvaluate();
}

/** Clears persisted first-time guide state (e.g., on account deletion or in tests). */
export function resetGestureGuides() {
	cancelPendingOpen();
	activeGuideStore.set(null);
	hydratedFromStorage = true;
	writeSeenFlag('today', false);
	writeSeenFlag('timetable', false);
	seenStore.set({ today: false, timetable: false });
	scheduleEvaluate();
}

/** Internal/test helper: resets module state completely for isolated test suites. */
export function resetGestureGuideRuntimeForTest() {
	cancelPendingOpen();
	candidates.clear();
	touchEligible = false;
	modalBlocked = false;
	hydratedFromStorage = false;
	activeGuideStore.set(null);
	seenStore.set({ today: false, timetable: false });
}

export function registerGuideCandidate(
	kind: GestureGuideKind,
	element: HTMLElement,
	slot: CalendarSlotItem,
	isMultiCell = false,
	visible = false
) {
	candidates.set(kind, { element, slot, isMultiCell, visible });
	scheduleEvaluate();
}

export function setGuideCandidateVisibility(kind: GestureGuideKind, element: HTMLElement, visible: boolean) {
	const current = candidates.get(kind);
	if (!current || current.element !== element) return;
	if (current.visible === visible) return;
	current.visible = visible;
	scheduleEvaluate();
}

export function unregisterGuideCandidate(kind: GestureGuideKind, element: HTMLElement) {
	const current = candidates.get(kind);
	if (!current || current.element !== element) return;
	candidates.delete(kind);
	scheduleEvaluate();
}

/**
 * Svelte action placed on the first cell/card of a section so its first-time guide
 * triggers only once that element actually enters the user's screen.
 */
export function observeGuideTarget(node: HTMLElement, initialParams: GuideTargetParams | null) {
	let currentParams = initialParams;
	let observer: IntersectionObserver | null = null;

	function attach(params: GuideTargetParams | null) {
		if (observer) {
			observer.disconnect();
			observer = null;
		}
		if (!params) return;

		const hasObserver = typeof IntersectionObserver !== 'undefined';
		registerGuideCandidate(
			params.kind,
			node,
			params.slot,
			Boolean(params.isMultiCell),
			!hasObserver
		);

		if (hasObserver) {
			observer = new IntersectionObserver(
				(entries) => {
					for (const entry of entries) {
						if (entry.target !== node) continue;
						const visible =
							entry.isIntersecting &&
							entry.intersectionRatio >= VISIBILITY_RATIO_THRESHOLD;
						setGuideCandidateVisibility(params.kind, node, visible);
					}
				},
				{ threshold: [0, VISIBILITY_RATIO_THRESHOLD, 0.5] }
			);
			observer.observe(node);
		}
	}

	attach(currentParams);

	return {
		update(nextParams: GuideTargetParams | null) {
			const prevKind = currentParams?.kind;
			const nextKind = nextParams?.kind;
			if (prevKind && prevKind !== nextKind) {
				unregisterGuideCandidate(prevKind, node);
			}
			currentParams = nextParams;

			if (!nextParams) {
				if (prevKind) unregisterGuideCandidate(prevKind, node);
				if (observer) {
					observer.disconnect();
					observer = null;
				}
				return;
			}

			if (prevKind === nextParams.kind) {
				const existing = candidates.get(nextParams.kind);
				if (existing && existing.element === node) {
					const unchanged =
						existing.slot.scheduleId === nextParams.slot.scheduleId &&
						existing.slot.date === nextParams.slot.date &&
						existing.slot.courseName === nextParams.slot.courseName &&
						existing.isMultiCell === Boolean(nextParams.isMultiCell);
					if (unchanged) return;
					existing.slot = nextParams.slot;
					existing.isMultiCell = Boolean(nextParams.isMultiCell);
					scheduleEvaluate();
					return;
				}
			}

			attach(nextParams);
		},
		destroy() {
			if (observer) {
				observer.disconnect();
				observer = null;
			}
			if (currentParams) {
				unregisterGuideCandidate(currentParams.kind, node);
			}
		}
	};
}
