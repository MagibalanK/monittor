import { get } from 'svelte/store';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CalendarSlotItem } from '$lib/types';
import {
	GUIDE_STORAGE_KEYS,
	activeGestureGuide,
	dismissGestureGuide,
	registerGuideCandidate,
	replayGestureGuide,
	resetGestureGuideRuntimeForTest,
	resetGestureGuides,
	seenGestureGuides,
	setGuideCandidateVisibility,
	setModalBlocked,
	setTouchEligible,
	unregisterGuideCandidate
} from './gestureGuide';

function createMemoryStorage() {
	const data = new Map<string, string>();
	return {
		getItem: (key: string) => data.get(key) ?? null,
		setItem: (key: string, value: string) => {
			data.set(key, value);
		},
		removeItem: (key: string) => {
			data.delete(key);
		},
		clear: () => {
			data.clear();
		}
	};
}

function makeElement(connected = true) {
	return { isConnected: connected } as unknown as HTMLElement;
}

function makeSlot(id: string, name = 'Algorithms'): CalendarSlotItem {
	return {
		courseId: '44444444-4444-4444-8444-444444444444',
		courseName: name,
		courseColor: '#86EFAC',
		courseIcon: 'book-open',
		scheduleId: id,
		scheduleType: 'REPEATING',
		date: '2026-11-26',
		startTime: '09:00',
		endTime: '10:00',
		status: 'NO_DATA',
		recordUpdatedAt: null
	};
}

describe('gestureGuide coordinator', () => {
	let storage: ReturnType<typeof createMemoryStorage>;

	beforeEach(() => {
		vi.useFakeTimers();
		storage = createMemoryStorage();
		vi.stubGlobal('window', { localStorage: storage });
		vi.stubGlobal('document', {});
		resetGestureGuideRuntimeForTest();
	});

	afterEach(() => {
		resetGestureGuideRuntimeForTest();
		vi.unstubAllGlobals();
		vi.useRealTimers();
	});

	it('waits for touch eligibility, unblocked modals, and visible first cell before launching', () => {
		const todayEl = makeElement(true);
		const todaySlot = makeSlot('66666666-6666-4666-8666-666666666661');

		setModalBlocked(true);
		setTouchEligible(true);
		registerGuideCandidate('today', todayEl, todaySlot, false, true);

		vi.advanceTimersByTime(500);
		expect(get(activeGestureGuide)).toBeNull();

		// User closes setup/import modal -> first card becomes visible on dashboard
		setModalBlocked(false);
		vi.advanceTimersByTime(250);
		expect(get(activeGestureGuide)).toEqual({
			kind: 'today',
			slot: todaySlot,
			anchorEl: todayEl,
			isMultiCell: false
		});
	});

	it('does not launch on non-touch screens even when cells are visible', () => {
		const todayEl = makeElement(true);
		registerGuideCandidate('today', todayEl, makeSlot('s1'), false, true);
		setTouchEligible(false);

		vi.advanceTimersByTime(500);
		expect(get(activeGestureGuide)).toBeNull();
	});

	it("prioritizes Today's Class first and triggers Time Table once its cell is on screen", () => {
		const todayEl = makeElement(true);
		const tableEl = makeElement(true);
		const todaySlot = makeSlot('s-today', 'Math');
		const tableSlot = makeSlot('s-table', 'Physics');

		setTouchEligible(true);
		registerGuideCandidate('timetable', tableEl, tableSlot, false, false);
		registerGuideCandidate('today', todayEl, todaySlot, false, true);

		vi.advanceTimersByTime(250);
		expect(get(activeGestureGuide)?.kind).toBe('today');

		// Dismiss Today's guide while Time Table cell is still scrolled below the fold
		dismissGestureGuide(true);
		vi.advanceTimersByTime(500);
		expect(get(activeGestureGuide)).toBeNull();
		expect(storage.getItem(GUIDE_STORAGE_KEYS.today)).toBe('1');
		expect(storage.getItem(GUIDE_STORAGE_KEYS.timetable)).toBeNull();

		// User scrolls down and Time Table cell enters viewport
		setGuideCandidateVisibility('timetable', tableEl, true);
		vi.advanceTimersByTime(250);
		expect(get(activeGestureGuide)).toEqual({
			kind: 'timetable',
			slot: tableSlot,
			anchorEl: tableEl,
			isMultiCell: false
		});

		dismissGestureGuide(true);
		vi.advanceTimersByTime(500);
		expect(get(activeGestureGuide)).toBeNull();
		expect(get(seenGestureGuides)).toEqual({ today: true, timetable: true });
	});

	it('launches Time Table first if Today has no scheduled classes yet, then Today later', () => {
		const tableEl = makeElement(true);
		const tableSlot = makeSlot('s-table', 'Chemistry');

		setTouchEligible(true);
		registerGuideCandidate('timetable', tableEl, tableSlot, true, true);
		vi.advanceTimersByTime(250);

		expect(get(activeGestureGuide)).toEqual({
			kind: 'timetable',
			slot: tableSlot,
			anchorEl: tableEl,
			isMultiCell: true
		});

		dismissGestureGuide(true);

		// Next day: user gets their first Today card
		const todayEl = makeElement(true);
		const todaySlot = makeSlot('s-today', 'Chemistry');
		registerGuideCandidate('today', todayEl, todaySlot, false, true);
		vi.advanceTimersByTime(250);
		expect(get(activeGestureGuide)?.kind).toBe('today');
	});

	it('never auto-opens after already seen unless manually replayed or reset', () => {
		storage.setItem(GUIDE_STORAGE_KEYS.today, '1');
		storage.setItem(GUIDE_STORAGE_KEYS.timetable, '1');

		const todayEl = makeElement(true);
		const todaySlot = makeSlot('s1');
		setTouchEligible(true);
		registerGuideCandidate('today', todayEl, todaySlot, false, true);

		vi.advanceTimersByTime(500);
		expect(get(activeGestureGuide)).toBeNull();

		// Manual replay still opens on demand
		replayGestureGuide('today', todaySlot, todayEl);
		expect(get(activeGestureGuide)?.kind).toBe('today');

		dismissGestureGuide(true);
		expect(get(activeGestureGuide)).toBeNull();

		// Reset restores auto-trigger eligibility
		resetGestureGuides();
		vi.advanceTimersByTime(250);
		expect(get(activeGestureGuide)?.kind).toBe('today');

		unregisterGuideCandidate('today', todayEl);
		setTouchEligible(false);
		expect(get(activeGestureGuide)).toBeNull();
	});
});
