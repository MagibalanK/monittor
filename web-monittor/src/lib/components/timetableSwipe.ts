export const SWIPE_LOCK_PX = 10;
export const SWIPE_CANCEL_VERTICAL_PX = 8;
export const SCROLL_EDGE_TOLERANCE_PX = 2;
export const MAX_SWIPE_OFFSET_PX = 96;

const SWIPE_OUT_MS = 125;
const SWIPE_IN_MS = 190;
const SNAP_BACK_MS = 180;

export interface TimetableSwipeParams {
	enabled: boolean;
	canStart?: () => boolean;
	scrollEl?: () => HTMLElement | null;
	slideEl?: () => HTMLElement | null;
	onNavigateWeek: (offset: -1 | 1) => void;
	onDragStart?: () => void;
	onSwipeCommit?: () => void;
	onSuppressClick?: () => void;
}

function prefersReducedMotion(): boolean {
	if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
	return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Allows horizontal week-swipe only when there is no horizontal scroll overflow,
 * or the scroll container is already resting on the boundary in the drag direction.
 */
export function canStartHorizontalSwipeAtEdge(params: {
	dx: number;
	scrollLeft: number;
	scrollWidth: number;
	clientWidth: number;
}): boolean {
	const { dx, scrollLeft, scrollWidth, clientWidth } = params;
	if (dx === 0) return false;
	const maxScroll = Math.max(0, scrollWidth - clientWidth);
	if (maxScroll <= SCROLL_EDGE_TOLERANCE_PX) return true;
	if (dx > 0) return scrollLeft <= SCROLL_EDGE_TOLERANCE_PX;
	return scrollLeft >= maxScroll - SCROLL_EDGE_TOLERANCE_PX;
}

/**
 * Applies gentle damping and bounds horizontal drag feedback on the timetable grid.
 */
export function clampTimetableDragOffset(dx: number, containerWidth: number): number {
	const maxOffset = Math.min(
		MAX_SWIPE_OFFSET_PX,
		Math.max(56, containerWidth * 0.32)
	);
	const damped = dx * 0.65;
	return Math.max(-maxOffset, Math.min(maxOffset, damped));
}

/**
 * Decides whether a completed horizontal swipe navigates weeks (`-1` previous, `1` next, `0` snap back).
 * Dragging right (`offsetX > 0`) pulls in the previous week (`-1`); dragging left (`offsetX < 0`) advances (`+1`).
 */
export function resolveWeekSwipeOffset(params: {
	offsetX: number;
	velocityX: number;
	containerWidth: number;
}): -1 | 0 | 1 {
	const { offsetX, velocityX, containerWidth } = params;
	const absOffset = Math.abs(offsetX);
	const distanceThreshold = Math.min(80, Math.max(44, containerWidth * 0.18));
	const triggeredByDistance = absOffset >= distanceThreshold;
	const triggeredByFlick =
		Math.abs(velocityX) >= 0.4 &&
		absOffset >= 24 &&
		Math.sign(velocityX) === Math.sign(offsetX);

	if (!triggeredByDistance && !triggeredByFlick) return 0;
	return offsetX > 0 ? -1 : 1;
}

/**
 * Computes subtle fade (`0.55..1`) while dragging the timetable horizontally.
 */
export function computeDragOpacity(offsetX: number, containerWidth: number): number {
	const range = Math.max(120, containerWidth * 0.45);
	return Math.max(0.55, 1 - (Math.abs(offsetX) / range) * 0.45);
}

/**
 * Slides newly rendered week content smoothly in from left (`direction < 0`) or right (`direction > 0`).
 */
export function animateWeekSlideIn(
	node: HTMLElement | null,
	direction: -1 | 1,
	distancePx = 56
): () => void {
	if (!node || prefersReducedMotion()) return () => {};
	const startX = direction > 0 ? distancePx : -distancePx;
	let rafId: number | null = null;
	let timer: ReturnType<typeof setTimeout> | null = null;

	node.style.transition = 'none';
	node.style.transform = `translate3d(${startX}px, 0, 0)`;
	node.style.opacity = '0';
	void node.offsetWidth;

	const startEnter = () => {
		node.style.transition = `transform ${SWIPE_IN_MS}ms cubic-bezier(0.22, 1, 0.36, 1), opacity ${SWIPE_IN_MS}ms ease-out`;
		node.style.transform = 'translate3d(0, 0, 0)';
		node.style.opacity = '1';
		timer = setTimeout(() => {
			timer = null;
			node.style.transition = '';
			node.style.transform = '';
			node.style.opacity = '';
		}, SWIPE_IN_MS + 10);
	};

	if (typeof requestAnimationFrame === 'function') {
		rafId = requestAnimationFrame(() => {
			rafId = null;
			startEnter();
		});
	} else {
		startEnter();
	}

	return () => {
		if (rafId !== null && typeof cancelAnimationFrame === 'function') {
			cancelAnimationFrame(rafId);
		}
		if (timer !== null) clearTimeout(timer);
		node.style.transition = '';
		node.style.transform = '';
		node.style.opacity = '';
	};
}

/**
 * Svelte action attaching horizontal touch swipe-to-change-week gestures and smooth slide feedback.
 */
export function timetableSwipe(node: HTMLElement, initialParams: TimetableSwipeParams) {
	let params = initialParams;
	let tracking = false;
	let dragLocked = false;
	let animatingOut = false;
	let startX = 0;
	let startY = 0;
	let anchorX = 0;
	let lastX = 0;
	let lastTime = 0;
	let offsetX = 0;
	let velocityX = 0;
	let activeTimer: ReturnType<typeof setTimeout> | null = null;

	function clearTimer() {
		if (activeTimer !== null) {
			clearTimeout(activeTimer);
			activeTimer = null;
		}
	}

	function getSlideTarget(): HTMLElement {
		return params.slideEl?.() ?? node;
	}

	function getScrollContainer(): HTMLElement {
		return params.scrollEl?.() ?? node;
	}

	function clearInlineStyles() {
		const target = getSlideTarget();
		target.style.transition = '';
		target.style.transform = '';
		target.style.opacity = '';
	}

	function resetState() {
		tracking = false;
		dragLocked = false;
		offsetX = 0;
		velocityX = 0;
	}

	function snapBack() {
		clearTimer();
		resetState();
		if (prefersReducedMotion()) {
			clearInlineStyles();
			return;
		}
		const target = getSlideTarget();
		target.style.transition = `transform ${SNAP_BACK_MS}ms cubic-bezier(0.22, 1, 0.36, 1), opacity ${SNAP_BACK_MS}ms ease-out`;
		target.style.transform = 'translate3d(0, 0, 0)';
		target.style.opacity = '1';
		activeTimer = setTimeout(() => {
			activeTimer = null;
			clearInlineStyles();
		}, SNAP_BACK_MS + 10);
	}

	function commitSwipe(direction: -1 | 1) {
		clearTimer();
		resetState();
		params.onSuppressClick?.();
		params.onSwipeCommit?.();

		const target = getSlideTarget();
		const scrollContainer = getScrollContainer();
		if (prefersReducedMotion()) {
			clearInlineStyles();
			scrollContainer.scrollLeft = 0;
			params.onNavigateWeek(direction);
			return;
		}

		animatingOut = true;
		const refWidth = node.clientWidth || scrollContainer.clientWidth || 360;
		const exitTravel = Math.min(110, Math.max(72, refWidth * 0.25));
		const exitX = direction > 0 ? -exitTravel : exitTravel;
		target.style.transition = `transform ${SWIPE_OUT_MS}ms cubic-bezier(0.4, 0, 1, 1), opacity ${SWIPE_OUT_MS}ms ease-in`;
		target.style.transform = `translate3d(${exitX}px, 0, 0)`;
		target.style.opacity = '0';

		activeTimer = setTimeout(() => {
			activeTimer = null;
			animatingOut = false;
			scrollContainer.scrollLeft = 0;
			params.onNavigateWeek(direction);
		}, SWIPE_OUT_MS);
	}

	function handleTouchStart(e: TouchEvent) {
		if (!params.enabled || animatingOut || e.touches.length !== 1) return;
		if (params.canStart && !params.canStart()) return;
		params.onDragStart?.();
		const touch = e.touches[0];
		tracking = true;
		dragLocked = false;
		startX = touch.clientX;
		startY = touch.clientY;
		anchorX = touch.clientX;
		lastX = touch.clientX;
		lastTime = performance.now();
		offsetX = 0;
		velocityX = 0;
	}

	function handleTouchMove(e: TouchEvent) {
		if (!tracking || animatingOut || e.touches.length !== 1) return;
		const touch = e.touches[0];
		const rawDx = touch.clientX - startX;
		const rawDy = touch.clientY - startY;
		const scrollContainer = getScrollContainer();
		const target = getSlideTarget();

		if (!dragLocked) {
			if (Math.abs(rawDy) >= SWIPE_CANCEL_VERTICAL_PX && Math.abs(rawDy) >= Math.abs(rawDx)) {
				resetState();
				return;
			}
			if (Math.abs(rawDx) < SWIPE_LOCK_PX || Math.abs(rawDx) <= Math.abs(rawDy)) {
				return;
			}
			if (
				!canStartHorizontalSwipeAtEdge({
					dx: rawDx,
					scrollLeft: scrollContainer.scrollLeft,
					scrollWidth: scrollContainer.scrollWidth,
					clientWidth: scrollContainer.clientWidth
				})
			) {
				resetState();
				return;
			}
			dragLocked = true;
			anchorX = touch.clientX - (rawDx > 0 ? SWIPE_LOCK_PX : -SWIPE_LOCK_PX);
			target.style.transition = 'none';
			params.onSuppressClick?.();
		}

		if (e.cancelable) {
			e.preventDefault();
		}

		const now = performance.now();
		const dt = now - lastTime;
		if (dt > 0) {
			velocityX = (touch.clientX - lastX) / dt;
		}
		lastX = touch.clientX;
		lastTime = now;

		const containerWidth = node.clientWidth || scrollContainer.clientWidth || 360;
		offsetX = clampTimetableDragOffset(touch.clientX - anchorX, containerWidth);
		target.style.transform = `translate3d(${offsetX}px, 0, 0)`;
		target.style.opacity = String(computeDragOpacity(offsetX, containerWidth));
	}

	function handleTouchEnd(e: TouchEvent) {
		if (!tracking || animatingOut) return;
		if (!dragLocked) {
			resetState();
			return;
		}
		if (e.touches.length > 0) return;

		params.onSuppressClick?.();
		const direction = resolveWeekSwipeOffset({
			offsetX,
			velocityX,
			containerWidth: node.clientWidth || 360
		});
		if (direction !== 0) {
			commitSwipe(direction);
		} else {
			snapBack();
		}
	}

	function handleTouchCancel() {
		if (!tracking || animatingOut) return;
		if (dragLocked) {
			snapBack();
		} else {
			resetState();
		}
	}

	node.addEventListener('touchstart', handleTouchStart, { passive: true });
	node.addEventListener('touchmove', handleTouchMove, { passive: false });
	node.addEventListener('touchend', handleTouchEnd, { passive: true });
	node.addEventListener('touchcancel', handleTouchCancel, { passive: true });

	return {
		update(nextParams: TimetableSwipeParams) {
			params = nextParams;
			if (!params.enabled && tracking && !animatingOut) {
				clearTimer();
				clearInlineStyles();
				resetState();
			}
		},
		destroy() {
			clearTimer();
			if (!animatingOut) {
				clearInlineStyles();
			}
			node.removeEventListener('touchstart', handleTouchStart);
			node.removeEventListener('touchmove', handleTouchMove);
			node.removeEventListener('touchend', handleTouchEnd);
			node.removeEventListener('touchcancel', handleTouchCancel);
		}
	};
}
