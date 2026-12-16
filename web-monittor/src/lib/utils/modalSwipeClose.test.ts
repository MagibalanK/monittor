import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	canTouchStartSwipe,
	canTouchStartSwipeDirections,
	computeBackdropOpacityRatio,
	computeSwipeDismissDecision,
	isFullScreenRect,
	modalExitTransition,
	modalSwipeClose
} from './modalSwipeClose';

class FakeNode {
	parentElement: FakeElement | null = null;
	contains(other: unknown): boolean {
		return other === this;
	}
}

class FakeElement extends FakeNode {
	tagName = 'DIV';
	children: FakeElement[] = [];
	overflowY = 'visible';
	scrollHeight = 100;
	clientHeight = 100;
	scrollTop = 0;
	offsetWidth = 390;
	offsetHeight = 844;
	type = '';
	titleBar = false;
	noModalSwipe = false;
	dataset: Record<string, string> = {};
	style: Record<string, string> = {
		transition: '',
		transform: '',
		opacity: '',
		backgroundColor: '',
		overflow: '',
		pointerEvents: ''
	};
	private listeners = new Map<string, Set<(e: unknown) => void>>();

	constructor(props: Partial<FakeElement> = {}, children: FakeElement[] = []) {
		super();
		Object.assign(this, props);
		for (const child of children) {
			child.parentElement = this;
			this.children.push(child);
		}
	}

	override contains(other: unknown): boolean {
		if (other === this) return true;
		return this.children.some((child) => child.contains(other));
	}

	addEventListener(type: string, fn: (e: unknown) => void) {
		const set = this.listeners.get(type) ?? new Set();
		set.add(fn);
		this.listeners.set(type, set);
	}

	removeEventListener(type: string, fn: (e: unknown) => void) {
		this.listeners.get(type)?.delete(fn);
	}

	dispatch(type: string, event: Record<string, unknown>) {
		for (const fn of [...(this.listeners.get(type) ?? [])]) {
			fn(event);
		}
	}

	closest(selector: string): FakeElement | null {
		let cur: FakeElement | null = this;
		while (cur) {
			if (selector === '[data-modal-titlebar]' && cur.titleBar) {
				return cur;
			}
			if (selector.includes('[data-no-modal-swipe]')) {
				if (
					(cur.tagName === 'INPUT' && cur.type === 'range') ||
					cur.tagName === 'SELECT' ||
					cur.noModalSwipe
				) {
					return cur;
				}
			}
			cur = cur.parentElement;
		}
		return null;
	}

	querySelectorAll(selector: string): FakeElement[] {
		if (selector !== '*') return [];
		const out: FakeElement[] = [];
		const visit = (el: FakeElement) => {
			for (const child of el.children) {
				out.push(child);
				visit(child);
			}
		};
		visit(this);
		return out;
	}
}

function setupFakeEnvironment(
	options: {
		viewportWidth?: number;
		viewportHeight?: number;
		touchCapable?: boolean;
	} = {}
) {
	const vw = options.viewportWidth ?? 390;
	const vh = options.viewportHeight ?? 844;
	const touchCapable = options.touchCapable ?? true;

	const winObj: Record<string, unknown> = {
		innerWidth: vw,
		innerHeight: vh,
		matchMedia: () => ({ matches: false })
	};
	if (touchCapable) {
		winObj.ontouchstart = null;
	}

	vi.stubGlobal('Node', FakeNode);
	vi.stubGlobal('Element', FakeElement);
	vi.stubGlobal('window', winObj);
	vi.stubGlobal('navigator', { maxTouchPoints: touchCapable ? 5 : 0 });
	vi.stubGlobal('document', {
		documentElement: { clientWidth: vw, clientHeight: vh }
	});
	vi.stubGlobal('getComputedStyle', (el: FakeElement) => ({
		overflowY: el.overflowY,
		opacity: el.style.opacity || '1',
		transform: el.style.transform || 'none'
	}));
}

function dispatchTouchStart(card: FakeElement, target: FakeElement, clientX: number, clientY: number) {
	card.dispatch('touchstart', {
		touches: [{ clientX, clientY }],
		target
	});
}

function dispatchTouchMove(card: FakeElement, target: FakeElement, clientX: number, clientY: number) {
	const preventDefault = vi.fn();
	card.dispatch('touchmove', {
		touches: [{ clientX, clientY }],
		target,
		cancelable: true,
		preventDefault
	});
	return preventDefault;
}

function dispatchTouchEnd(card: FakeElement) {
	card.dispatch('touchend', { touches: [] });
}

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe('modalSwipeClose pure helpers', () => {
	it('detects full-screen modal dimensions within tolerance', () => {
		expect(isFullScreenRect({ width: 390, height: 844 }, { width: 390, height: 844 })).toBe(true);
		expect(isFullScreenRect({ width: 386, height: 840 }, { width: 390, height: 844 })).toBe(true);
		expect(isFullScreenRect({ width: 360, height: 700 }, { width: 390, height: 844 })).toBe(false);
		expect(isFullScreenRect({ width: 420, height: 600 }, { width: 1024, height: 768 })).toBe(false);
	});

	it('evaluates dismiss threshold by distance or flick velocity', () => {
		// Distance threshold capped at 140px for tall viewports
		expect(computeSwipeDismissDecision({ offsetY: 140, velocityY: 0.1, modalHeight: 800 })).toBe(true);
		expect(computeSwipeDismissDecision({ offsetY: 130, velocityY: 0.1, modalHeight: 800 })).toBe(false);

		// Compact viewports scale down via min 72 / 24% rule
		expect(computeSwipeDismissDecision({ offsetY: 72, velocityY: 0.05, modalHeight: 280 })).toBe(true);

		// Fast downward flick with >= 40px displacement dismisses
		expect(computeSwipeDismissDecision({ offsetY: 45, velocityY: 0.6, modalHeight: 800 })).toBe(true);
		// Fast flick under 40px does not accidentally dismiss on micro-jostle
		expect(computeSwipeDismissDecision({ offsetY: 25, velocityY: 0.9, modalHeight: 800 })).toBe(false);

		// Symmetric upward swipe thresholds (negative offsetY & velocityY)
		expect(computeSwipeDismissDecision({ offsetY: -140, velocityY: -0.1, modalHeight: 800 })).toBe(true);
		expect(computeSwipeDismissDecision({ offsetY: -130, velocityY: -0.1, modalHeight: 800 })).toBe(false);
		expect(
			computeSwipeDismissDecision({ offsetY: -45, velocityY: -0.6, modalHeight: 800, direction: 'up' })
		).toBe(true);
		expect(
			computeSwipeDismissDecision({ offsetY: -25, velocityY: -0.9, modalHeight: 800, direction: 'up' })
		).toBe(false);
	});

	it('computes bounded backdrop opacity ratio', () => {
		expect(computeBackdropOpacityRatio(0, 800)).toBe(1);
		expect(computeBackdropOpacityRatio(340, 800)).toBeCloseTo(0.5, 5);
		expect(computeBackdropOpacityRatio(-340, 800)).toBeCloseTo(0.5, 5);
		expect(computeBackdropOpacityRatio(1000, 800)).toBe(0.15);
	});

	it('gates swipe start conditions accurately', () => {
		const base = {
			isTouchCapable: true,
			enabled: true,
			fullScreen: true,
			startedInTitleBar: false,
			anyScrollableNotAtTop: false,
			blockedControl: false
		};

		expect(canTouchStartSwipe(base)).toBe(true);
		expect(canTouchStartSwipe({ ...base, anyScrollableNotAtTop: true })).toBe(false);
		expect(
			canTouchStartSwipe({ ...base, startedInTitleBar: true, anyScrollableNotAtTop: true })
		).toBe(true);
		expect(canTouchStartSwipe({ ...base, fullScreen: false, startedInTitleBar: true })).toBe(false);
		expect(canTouchStartSwipe({ ...base, enabled: false, startedInTitleBar: true })).toBe(false);
		expect(canTouchStartSwipe({ ...base, isTouchCapable: false, startedInTitleBar: true })).toBe(false);
		expect(canTouchStartSwipe({ ...base, blockedControl: true, startedInTitleBar: true })).toBe(false);

		expect(
			canTouchStartSwipeDirections({
				isTouchCapable: true,
				enabled: true,
				fullScreen: true,
				startedInTitleBar: false,
				atTop: true,
				atBottom: false,
				blockedControl: false
			})
		).toEqual({ allowDown: true, allowUp: false });

		expect(
			canTouchStartSwipeDirections({
				isTouchCapable: true,
				enabled: true,
				fullScreen: true,
				startedInTitleBar: false,
				atTop: false,
				atBottom: true,
				blockedControl: false
			})
		).toEqual({ allowDown: false, allowUp: true });

		expect(
			canTouchStartSwipeDirections({
				isTouchCapable: true,
				enabled: true,
				fullScreen: true,
				startedInTitleBar: true,
				atTop: false,
				atBottom: true,
				blockedControl: false
			})
		).toEqual({ allowDown: true, allowUp: true });

		expect(
			canTouchStartSwipeDirections({
				isTouchCapable: true,
				enabled: true,
				fullScreen: true,
				startedInTitleBar: false,
				atTop: true,
				atBottom: true,
				blockedControl: false
			})
		).toEqual({ allowDown: true, allowUp: true });
	});
});

describe('modalSwipeClose Svelte action', () => {
	it('slides out, lightens backdrop, and closes when swiped down past threshold from title bar even while content is scrolled', () => {
		vi.useFakeTimers();
		setupFakeEnvironment({ viewportWidth: 390, viewportHeight: 844, touchCapable: true });

		const titleBarText = new FakeElement({ tagName: 'H2' });
		const titleBar = new FakeElement({ titleBar: true }, [titleBarText]);
		const scrolledBody = new FakeElement({
			overflowY: 'auto',
			scrollHeight: 1200,
			clientHeight: 600,
			scrollTop: 240
		});
		const card = new FakeElement({ offsetWidth: 390, offsetHeight: 844 }, [titleBar, scrolledBody]);
		const backdrop = new FakeElement({}, [card]);

		const onClose = vi.fn();
		const action = modalSwipeClose(card as unknown as HTMLElement, { onClose });

		dispatchTouchStart(card, titleBarText, 120, 40);
		// Cross 10px drag lock
		const p1 = dispatchTouchMove(card, titleBarText, 120, 52);
		expect(p1).toHaveBeenCalledTimes(1);
		expect(backdrop.dataset.swipeClosing).toBe('true');

		vi.advanceTimersByTime(100);
		dispatchTouchMove(card, titleBarText, 120, 220);
		expect(card.style.transform).toContain('translate3d(0, 178px, 0)');
		expect(backdrop.style.backgroundColor).toContain('rgba(17, 24, 39,');

		dispatchTouchEnd(card);
		expect(onClose).not.toHaveBeenCalled();

		vi.advanceTimersByTime(190);
		expect(onClose).toHaveBeenCalledTimes(1);
		expect(backdrop.dataset.swipeClosing).toBeUndefined();

		action.destroy();
	});

	it('snaps back without closing when released slowly below threshold', () => {
		vi.useFakeTimers();
		setupFakeEnvironment({ viewportWidth: 390, viewportHeight: 844, touchCapable: true });

		const titleBar = new FakeElement({ titleBar: true });
		const card = new FakeElement({ offsetWidth: 390, offsetHeight: 844 }, [titleBar]);
		const backdrop = new FakeElement({}, [card]);

		const onClose = vi.fn();
		const action = modalSwipeClose(card as unknown as HTMLElement, { onClose });

		dispatchTouchStart(card, titleBar, 100, 50);
		dispatchTouchMove(card, titleBar, 100, 65);
		vi.advanceTimersByTime(400);
		dispatchTouchMove(card, titleBar, 100, 95);
		dispatchTouchEnd(card);

		expect(onClose).not.toHaveBeenCalled();
		expect(card.style.transform).toBe('translate3d(0, 0, 0)');
		expect(backdrop.dataset.swipeClosing).toBeUndefined();

		vi.advanceTimersByTime(190);
		expect(card.style.transform).toBe('');

		action.destroy();
	});

	it('ignores body swipes when scrolled down, but allows them when scrolled to the top', () => {
		vi.useFakeTimers();
		setupFakeEnvironment({ viewportWidth: 390, viewportHeight: 844, touchCapable: true });

		const row = new FakeElement();
		const scroller = new FakeElement(
			{
				overflowY: 'auto',
				scrollHeight: 1200,
				clientHeight: 700,
				scrollTop: 90
			},
			[row]
		);
		const card = new FakeElement({ offsetWidth: 390, offsetHeight: 844 }, [scroller]);
		new FakeElement({}, [card]);

		const onClose = vi.fn();
		const action = modalSwipeClose(card as unknown as HTMLElement, { onClose });

		// Scrolled down: swipe down must NOT close
		dispatchTouchStart(card, row, 120, 200);
		const pScrolled = dispatchTouchMove(card, row, 120, 420);
		dispatchTouchEnd(card);
		expect(pScrolled).not.toHaveBeenCalled();
		expect(card.style.transform).toBe('');
		vi.advanceTimersByTime(250);
		expect(onClose).not.toHaveBeenCalled();

		// At top (scrollTop = 0): swipe down closes
		scroller.scrollTop = 0;
		dispatchTouchStart(card, row, 120, 200);
		dispatchTouchMove(card, row, 120, 220);
		dispatchTouchMove(card, row, 120, 420);
		dispatchTouchEnd(card);
		vi.advanceTimersByTime(190);
		expect(onClose).toHaveBeenCalledTimes(1);

		action.destroy();
	});

	it('disarms for the rest of a touch if user first scrolls opposite the armed edge', () => {
		vi.useFakeTimers();
		setupFakeEnvironment({ viewportWidth: 390, viewportHeight: 844, touchCapable: true });

		const body = new FakeElement();
		const scroller = new FakeElement(
			{
				overflowY: 'auto',
				scrollHeight: 1200,
				clientHeight: 700,
				scrollTop: 0
			},
			[body]
		);
		const card = new FakeElement({ offsetWidth: 390, offsetHeight: 844 }, [scroller]);
		new FakeElement({}, [card]);

		const onClose = vi.fn();
		const action = modalSwipeClose(card as unknown as HTMLElement, { onClose });

		// At top (not at bottom): moving finger up scrolls down, so pulling back down stays disarmed
		dispatchTouchStart(card, body, 120, 300);
		dispatchTouchMove(card, body, 120, 288);
		const preventDown = dispatchTouchMove(card, body, 120, 520);
		dispatchTouchEnd(card);
		vi.advanceTimersByTime(200);

		expect(preventDown).not.toHaveBeenCalled();
		expect(onClose).not.toHaveBeenCalled();

		// At bottom (not at top): moving finger down scrolls up, so pushing back up stays disarmed
		scroller.scrollTop = 500;
		dispatchTouchStart(card, body, 120, 300);
		dispatchTouchMove(card, body, 120, 312);
		const preventUp = dispatchTouchMove(card, body, 120, 100);
		dispatchTouchEnd(card);
		vi.advanceTimersByTime(200);

		expect(preventUp).not.toHaveBeenCalled();
		expect(onClose).not.toHaveBeenCalled();

		action.destroy();
	});

	it('slides up and closes when swiped up from the bottom edge of a full-screen modal', () => {
		vi.useFakeTimers();
		setupFakeEnvironment({ viewportWidth: 390, viewportHeight: 844, touchCapable: true });

		const row = new FakeElement();
		const scroller = new FakeElement(
			{
				overflowY: 'auto',
				scrollHeight: 1200,
				clientHeight: 700,
				scrollTop: 250
			},
			[row]
		);
		const card = new FakeElement({ offsetWidth: 390, offsetHeight: 844 }, [scroller]);
		const backdrop = new FakeElement({}, [card]);

		const onClose = vi.fn();
		const action = modalSwipeClose(card as unknown as HTMLElement, { onClose });

		// In middle (scrollTop = 250): swiping up scrolls normally, does not dismiss
		dispatchTouchStart(card, row, 120, 600);
		const pMiddle = dispatchTouchMove(card, row, 120, 350);
		dispatchTouchEnd(card);
		expect(pMiddle).not.toHaveBeenCalled();
		expect(card.style.transform).toBe('');

		// Fully scrolled to bottom (scrollTop + clientHeight === scrollHeight): swipe up dismisses
		scroller.scrollTop = 500;
		dispatchTouchStart(card, row, 120, 600);
		const pLock = dispatchTouchMove(card, row, 120, 588);
		expect(pLock).toHaveBeenCalledTimes(1);
		expect(backdrop.dataset.swipeClosing).toBe('true');

		vi.advanceTimersByTime(100);
		dispatchTouchMove(card, row, 120, 420);
		expect(card.style.transform).toBe('translate3d(0, -178px, 0)');
		expect(backdrop.style.backgroundColor).toContain('rgba(17, 24, 39,');

		dispatchTouchEnd(card);
		expect(card.style.transform).toBe('translate3d(0, -868px, 0)');
		expect(card.dataset.modalSwipedClosed).toBe('up');
		expect(onClose).not.toHaveBeenCalled();

		vi.advanceTimersByTime(190);
		expect(onClose).toHaveBeenCalledTimes(1);
		expect(backdrop.dataset.swipeClosing).toBeUndefined();

		action.destroy();
	});

	it('snaps back cleanly when swiped up below threshold on a non-scrolling full-screen modal', () => {
		vi.useFakeTimers();
		setupFakeEnvironment({ viewportWidth: 390, viewportHeight: 844, touchCapable: true });

		const body = new FakeElement();
		const card = new FakeElement({ offsetWidth: 390, offsetHeight: 844 }, [body]);
		const backdrop = new FakeElement({}, [card]);

		const onClose = vi.fn();
		const action = modalSwipeClose(card as unknown as HTMLElement, { onClose });

		dispatchTouchStart(card, body, 120, 500);
		dispatchTouchMove(card, body, 120, 485);
		vi.advanceTimersByTime(400);
		dispatchTouchMove(card, body, 120, 455);
		dispatchTouchEnd(card);

		expect(onClose).not.toHaveBeenCalled();
		expect(card.style.transform).toBe('translate3d(0, 0, 0)');
		expect(backdrop.dataset.swipeClosing).toBeUndefined();

		vi.advanceTimersByTime(190);
		expect(card.style.transform).toBe('');

		action.destroy();
	});

	it('does nothing on non-fullscreen modals, non-touch devices, blocked controls, or disabled state', () => {
		vi.useFakeTimers();
		const onClose = vi.fn();

		// 1. Centered non-fullscreen modal
		setupFakeEnvironment({ viewportWidth: 390, viewportHeight: 844, touchCapable: true });
		const titleBar1 = new FakeElement({ titleBar: true });
		const smallCard = new FakeElement({ offsetWidth: 350, offsetHeight: 420 }, [titleBar1]);
		new FakeElement({}, [smallCard]);
		const a1 = modalSwipeClose(smallCard as unknown as HTMLElement, { onClose });
		dispatchTouchStart(smallCard, titleBar1, 100, 50);
		dispatchTouchMove(smallCard, titleBar1, 100, 300);
		dispatchTouchEnd(smallCard);
		vi.advanceTimersByTime(200);
		expect(onClose).not.toHaveBeenCalled();
		a1.destroy();

		// 2. Non-touch environment
		setupFakeEnvironment({ viewportWidth: 390, viewportHeight: 844, touchCapable: false });
		const titleBar2 = new FakeElement({ titleBar: true });
		const desktopCard = new FakeElement({ offsetWidth: 390, offsetHeight: 844 }, [titleBar2]);
		new FakeElement({}, [desktopCard]);
		const a2 = modalSwipeClose(desktopCard as unknown as HTMLElement, { onClose });
		dispatchTouchStart(desktopCard, titleBar2, 100, 50);
		dispatchTouchMove(desktopCard, titleBar2, 100, 300);
		dispatchTouchEnd(desktopCard);
		vi.advanceTimersByTime(200);
		expect(onClose).not.toHaveBeenCalled();
		a2.destroy();

		// 3. Blocked control (e.g. range input) and enabled: false update
		setupFakeEnvironment({ viewportWidth: 390, viewportHeight: 844, touchCapable: true });
		const slider = new FakeElement({ tagName: 'INPUT', type: 'range' });
		const titleBar3 = new FakeElement({ titleBar: true });
		const card3 = new FakeElement({ offsetWidth: 390, offsetHeight: 844 }, [titleBar3, slider]);
		const backdrop3 = new FakeElement({}, [card3]);
		const a3 = modalSwipeClose(card3 as unknown as HTMLElement, { onClose, enabled: true });

		dispatchTouchStart(card3, slider, 100, 200);
		dispatchTouchMove(card3, slider, 100, 420);
		dispatchTouchEnd(card3);
		vi.advanceTimersByTime(200);
		expect(onClose).not.toHaveBeenCalled();

		// Child modal opens mid-drag -> update({ enabled: false }) cancels drag cleanly
		dispatchTouchStart(card3, titleBar3, 100, 50);
		dispatchTouchMove(card3, titleBar3, 100, 120);
		expect(backdrop3.dataset.swipeClosing).toBe('true');
		a3.update({ onClose, enabled: false });
		expect(backdrop3.dataset.swipeClosing).toBeUndefined();
		expect(card3.style.transform).toBe('');

		a3.destroy();
	});
});

describe('modalExitTransition', () => {
	it('slides full-screen modals downward on regular close (buttons, Escape, backdrop click)', () => {
		setupFakeEnvironment({ viewportWidth: 390, viewportHeight: 844, touchCapable: false });

		const card = new FakeElement({ offsetWidth: 390, offsetHeight: 844 });
		const backdrop = new FakeElement({}, [card]);

		const config = modalExitTransition(card as unknown as HTMLElement);
		expect(config.duration).toBe(190);
		expect(backdrop.style.overflow).toBe('hidden');
		expect(backdrop.style.pointerEvents).toBe('none');
		expect(card.style.pointerEvents).toBe('none');
		expect(config.css?.(1, 0)).toContain('translate3d(0, 0px, 0)');
		expect(config.css?.(0, 1)).toContain('translate3d(0, 868px, 0)');
	});

	it('skips exit slide-down animation when modal was already dismissed via swipe', () => {
		setupFakeEnvironment({ viewportWidth: 390, viewportHeight: 844, touchCapable: true });

		const card = new FakeElement({
			offsetWidth: 390,
			offsetHeight: 844,
			dataset: { modalSwipedClosed: 'up' }
		});
		new FakeElement({}, [card]);

		const config = modalExitTransition(card as unknown as HTMLElement);
		expect(config.duration).toBe(0);
		expect(config.css?.(0, 1)).toBe('opacity: 0;');
	});

	it('falls back to scale exit transition when modal is not full-screen', () => {
		setupFakeEnvironment({ viewportWidth: 1024, viewportHeight: 768, touchCapable: false });

		const card = new FakeElement({ offsetWidth: 448, offsetHeight: 520 });
		new FakeElement({}, [card]);

		const config = modalExitTransition(card as unknown as HTMLElement, { duration: 180 });
		expect(config.duration).toBe(180);
		expect(config.css?.(1, 0)).toContain('scale(1)');
		expect(config.css?.(0, 1)).toContain('scale(0.94)');
		expect(config.css?.(0, 1)).toContain('opacity: 0');
	});
});
