export const TAB_SWIPE_LOCK_PX = 10;
export const TAB_SWIPE_CANCEL_VERTICAL_PX = 10;
export const TAB_SWIPE_AXIS_RATIO = 1.25;
export const TAB_SWIPE_MAX_EDGE_PX = 72;
export const TAB_SWIPE_FLICK_VELOCITY = 0.35;
export const TAB_SWIPE_FLICK_MIN_PX = 24;

/** Rubber-bands drags past the first or last tab while tracking 1:1 between tabs. */
export function applyTabEdgeResistance(dx: number, atStart: boolean, atEnd: boolean): number {
	if ((dx > 0 && atStart) || (dx < 0 && atEnd)) {
		const damped = dx * 0.28;
		return Math.max(-TAB_SWIPE_MAX_EDGE_PX, Math.min(TAB_SWIPE_MAX_EDGE_PX, damped));
	}
	return dx;
}

/**
 * Resolves whether releasing a horizontal tab drag moves to the previous tab (`-1`),
 * next tab (`1`), or snaps back (`0`).
 */
export function resolveTabSwipeStep(params: {
	dx: number;
	velocityX: number;
	containerWidth: number;
	activeIndex: number;
	tabCount: number;
}): -1 | 0 | 1 {
	const { dx, velocityX, containerWidth, activeIndex, tabCount } = params;
	if (tabCount <= 1 || dx === 0) return 0;

	const absDx = Math.abs(dx);
	const distanceThreshold = Math.min(120, Math.max(56, containerWidth * 0.22));
	const byDistance = absDx >= distanceThreshold;
	const byFlick =
		Math.abs(velocityX) >= TAB_SWIPE_FLICK_VELOCITY &&
		absDx >= TAB_SWIPE_FLICK_MIN_PX &&
		Math.sign(velocityX) === Math.sign(dx);

	if (!byDistance && !byFlick) return 0;

	const step = dx < 0 ? 1 : -1;
	const nextIndex = activeIndex + step;
	if (nextIndex < 0 || nextIndex >= tabCount) return 0;
	return step;
}

const INTERACTIVE_SKIP_SELECTOR =
	'input, textarea, select, [contenteditable="true"], [data-no-tab-swipe], [data-no-modal-swipe], [data-bottom-nav]';

function hasScrollableAncestorForDirection(target: Element, dx: number): boolean {
	let el: HTMLElement | null = target instanceof HTMLElement ? target : target.parentElement;
	while (el && el !== document.body && el !== document.documentElement) {
		const overflowX = window.getComputedStyle(el).overflowX;
		if (overflowX === 'auto' || overflowX === 'scroll') {
			const maxScroll = el.scrollWidth - el.clientWidth;
			if (maxScroll > 2) {
				// Dragging right scrolls left (`dx > 0`); dragging left scrolls right (`dx < 0`).
				if (dx > 0 && el.scrollLeft > 2) return true;
				if (dx < 0 && el.scrollLeft < maxScroll - 2) return true;
			}
		}
		el = el.parentElement;
	}
	return false;
}

/** Returns true when a touch starting on `target` should not hijack horizontal tab navigation. */
export function isExcludedTabSwipeTarget(target: EventTarget | null): boolean {
	if (typeof document !== 'undefined' && document.querySelector('[role="dialog"][aria-modal="true"]')) {
		return true;
	}
	if (!(target instanceof Element)) return false;
	return Boolean(target.closest(INTERACTIVE_SKIP_SELECTOR));
}

export interface TabSwipeParams {
	enabled: boolean;
	getActiveIndex: () => number;
	getTabCount: () => number;
	onDragStart?: () => void;
	onDragMove: (offsetX: number) => void;
	onDragEnd: (step: -1 | 0 | 1) => void;
}

/**
 * Svelte action enabling finger-following horizontal swipe gestures between tabs.
 * Yields to vertical scrolling, nested horizontal scrollers, form controls, maps,
 * open dialogs, and `[data-no-tab-swipe]` regions (such as the timetable week grid).
 */
export function tabSwipe(node: HTMLElement, initialParams: TabSwipeParams) {
	let params = initialParams;
	let tracking = false;
	let locked = false;
	let startX = 0;
	let startY = 0;
	let lastX = 0;
	let lastTime = 0;
	let velocityX = 0;
	let startTarget: Element | null = null;
	let suppressClickUntil = 0;

	function reset() {
		tracking = false;
		locked = false;
		startTarget = null;
		velocityX = 0;
	}

	function handleTouchStart(event: TouchEvent) {
		if (!params.enabled || event.touches.length !== 1) return;
		if (isExcludedTabSwipeTarget(event.target)) return;
		const touch = event.touches[0];
		tracking = true;
		locked = false;
		startX = touch.clientX;
		startY = touch.clientY;
		lastX = touch.clientX;
		lastTime = performance.now();
		velocityX = 0;
		startTarget = event.target instanceof Element ? event.target : null;
	}

	function handleTouchMove(event: TouchEvent) {
		if (!tracking || !params.enabled) return;
		if (event.touches.length !== 1) {
			if (locked) params.onDragEnd(0);
			reset();
			return;
		}
		const touch = event.touches[0];
		const dx = touch.clientX - startX;
		const dy = touch.clientY - startY;
		const now = performance.now();
		const dt = now - lastTime;
		if (dt > 0) {
			const instantVelocity = (touch.clientX - lastX) / dt;
			velocityX = velocityX * 0.35 + instantVelocity * 0.65;
			lastX = touch.clientX;
			lastTime = now;
		}

		if (!locked) {
			if (Math.abs(dy) >= TAB_SWIPE_CANCEL_VERTICAL_PX && Math.abs(dy) >= Math.abs(dx)) {
				reset();
				return;
			}
			if (Math.abs(dx) < TAB_SWIPE_LOCK_PX) {
				return;
			}
			if (Math.abs(dx) < Math.abs(dy) * TAB_SWIPE_AXIS_RATIO) {
				reset();
				return;
			}
			if (startTarget && hasScrollableAncestorForDirection(startTarget, dx)) {
				reset();
				return;
			}
			locked = true;
			params.onDragStart?.();
		}

		if (event.cancelable) {
			event.preventDefault();
		}
		const activeIndex = params.getActiveIndex();
		const tabCount = params.getTabCount();
		const offsetX = applyTabEdgeResistance(dx, activeIndex <= 0, activeIndex >= tabCount - 1);
		params.onDragMove(offsetX);
	}

	function handleTouchEnd() {
		if (!tracking) return;
		if (locked) {
			const dx = lastX - startX;
			const step = resolveTabSwipeStep({
				dx,
				velocityX,
				containerWidth: node.clientWidth || window.innerWidth || 360,
				activeIndex: params.getActiveIndex(),
				tabCount: params.getTabCount()
			});
			suppressClickUntil = performance.now() + 250;
			params.onDragEnd(step);
		}
		reset();
	}

	function handleTouchCancel() {
		if (locked) {
			params.onDragEnd(0);
		}
		reset();
	}

	function handleClickCapture(event: MouseEvent) {
		if (performance.now() < suppressClickUntil) {
			event.preventDefault();
			event.stopPropagation();
		}
	}

	node.addEventListener('touchstart', handleTouchStart, { passive: true });
	node.addEventListener('touchmove', handleTouchMove, { passive: false });
	node.addEventListener('touchend', handleTouchEnd, { passive: true });
	node.addEventListener('touchcancel', handleTouchCancel, { passive: true });
	node.addEventListener('click', handleClickCapture, true);

	return {
		update(nextParams: TabSwipeParams) {
			params = nextParams;
			if (!params.enabled && locked) {
				params.onDragEnd(0);
				reset();
			}
		},
		destroy() {
			node.removeEventListener('touchstart', handleTouchStart);
			node.removeEventListener('touchmove', handleTouchMove);
			node.removeEventListener('touchend', handleTouchEnd);
			node.removeEventListener('touchcancel', handleTouchCancel);
			node.removeEventListener('click', handleClickCapture, true);
		}
	};
}
