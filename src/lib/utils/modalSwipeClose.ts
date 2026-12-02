import { detectTouchScreen } from '$lib/stores/inputMode';

export interface ModalSwipeCloseParams {
	onClose: () => void;
	enabled?: boolean;
	backdrop?: () => HTMLElement | null;
}

const DRAG_LOCK_PX = 10;
const CANCEL_UP_PX = 8;
const DISMISS_DISTANCE_PX = 140;
const MIN_DISMISS_DISTANCE_PX = 72;
const DISMISS_VIEWPORT_RATIO = 0.24;
const DISMISS_VELOCITY_PX_PER_MS = 0.45;
const MIN_FLICK_DISTANCE_PX = 40;
const ANIMATION_MS = 190;
const FULLSCREEN_TOLERANCE_PX = 4;

export function isFullScreenRect(
	rect: { width: number; height: number },
	viewport: { width: number; height: number }
): boolean {
	return (
		rect.width >= viewport.width - FULLSCREEN_TOLERANCE_PX &&
		rect.height >= viewport.height - FULLSCREEN_TOLERANCE_PX
	);
}

export function computeSwipeDismissDecision(params: {
	offsetY: number;
	velocityY: number;
	modalHeight: number;
}): boolean {
	const distanceThreshold = Math.min(
		DISMISS_DISTANCE_PX,
		Math.max(MIN_DISMISS_DISTANCE_PX, params.modalHeight * DISMISS_VIEWPORT_RATIO)
	);
	if (params.offsetY >= distanceThreshold) return true;
	return (
		params.velocityY >= DISMISS_VELOCITY_PX_PER_MS &&
		params.offsetY >= MIN_FLICK_DISTANCE_PX
	);
}

export function computeBackdropOpacityRatio(offsetY: number, modalHeight: number): number {
	return Math.max(0.15, 1 - offsetY / Math.max(200, modalHeight * 0.85));
}

export function canTouchStartSwipe(params: {
	isTouchCapable: boolean;
	enabled: boolean;
	fullScreen: boolean;
	startedInTitleBar: boolean;
	anyScrollableNotAtTop: boolean;
	blockedControl: boolean;
}): boolean {
	if (!params.isTouchCapable || !params.enabled || !params.fullScreen || params.blockedControl) {
		return false;
	}
	return params.startedInTitleBar || !params.anyScrollableNotAtTop;
}

function hasTouchCapability(): boolean {
	if (typeof window === 'undefined') return false;
	if (detectTouchScreen(window, navigator)) return true;
	return 'ontouchstart' in window || (navigator?.maxTouchPoints ?? 0) > 0;
}

function isVerticallyScrollableElement(el: Element): boolean {
	const style = getComputedStyle(el);
	const overflowY = style.overflowY;
	return (overflowY === 'auto' || overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 1;
}

function isModalBodyAtTop(modalCard: HTMLElement, target: EventTarget | null, backdropEl: HTMLElement | null): boolean {
	let cur: Element | null = target instanceof Element ? target : target instanceof Node ? target.parentElement : null;

	while (cur) {
		if (isVerticallyScrollableElement(cur) && cur.scrollTop > 1) {
			return false;
		}
		if (cur === modalCard || cur === backdropEl) break;
		cur = cur.parentElement;
	}

	if (backdropEl && isVerticallyScrollableElement(backdropEl) && backdropEl.scrollTop > 1) {
		return false;
	}

	// Also check primary scrollable containers inside flex-column modals (e.g. Preferences/Notes)
	// so swiping down from non-scrolling sub-toolbars doesn't dismiss while the list is scrolled down.
	const descendants = modalCard.querySelectorAll('*');
	for (const el of descendants) {
		if (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.tagName === 'INPUT') {
			continue;
		}
		if (isVerticallyScrollableElement(el) && el.scrollTop > 1) {
			return false;
		}
	}

	return true;
}

/**
 * Enables pull-down-to-close on touchscreens when a modal renders full screen.
 * Triggers either from the modal's `[data-modal-titlebar]` header anywhere in scroll
 * position, or from anywhere on the modal when scrolled to the very top.
 */
export function modalSwipeClose(node: HTMLElement, initialParams: ModalSwipeCloseParams) {
	let params = initialParams;
	let tracking = false;
	let dragging = false;
	let startedInTitleBar = false;
	let startX = 0;
	let startY = 0;
	let lastY = 0;
	let lastTime = 0;
	let velocityY = 0;
	let offsetY = 0;
	let modalHeight = 0;
	let animatingClose = false;
	let activeTimer: ReturnType<typeof setTimeout> | null = null;

	function getBackdrop(): HTMLElement | null {
		return params.backdrop?.() ?? node.parentElement;
	}

	function clearTimer() {
		if (activeTimer !== null) {
			clearTimeout(activeTimer);
			activeTimer = null;
		}
	}

	function clearInlineStyles() {
		node.style.transition = '';
		node.style.transform = '';
		node.style.opacity = '';
		const backdrop = getBackdrop();
		if (backdrop) {
			delete backdrop.dataset.swipeClosing;
			backdrop.style.transition = '';
			backdrop.style.backgroundColor = '';
			backdrop.style.opacity = '';
		}
	}

	function resetGesture() {
		tracking = false;
		dragging = false;
		startedInTitleBar = false;
		velocityY = 0;
		offsetY = 0;
	}

	function snapBack() {
		clearTimer();
		const backdrop = getBackdrop();
		if (backdrop) {
			delete backdrop.dataset.swipeClosing;
			backdrop.style.transition = `background-color ${ANIMATION_MS}ms ease-out`;
			backdrop.style.backgroundColor = '';
		}
		node.style.transition = `transform ${ANIMATION_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`;
		node.style.transform = 'translate3d(0, 0, 0)';
		resetGesture();
		activeTimer = setTimeout(() => {
			activeTimer = null;
			clearInlineStyles();
		}, ANIMATION_MS);
	}

	function slideOutAndClose() {
		clearTimer();
		animatingClose = true;
		tracking = false;
		dragging = false;
		const travelY = Math.max(window.innerHeight, modalHeight) + 24;
		const backdrop = getBackdrop();
		if (backdrop) {
			backdrop.style.transition = `background-color ${ANIMATION_MS}ms ease-out`;
			backdrop.style.backgroundColor = 'rgba(17, 24, 39, 0)';
		}
		node.style.transition = `transform ${ANIMATION_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`;
		node.style.transform = `translate3d(0, ${travelY}px, 0)`;
		activeTimer = setTimeout(() => {
			activeTimer = null;
			if (backdrop) {
				delete backdrop.dataset.swipeClosing;
				backdrop.style.opacity = '0';
			}
			node.style.opacity = '0';
			params.onClose();
		}, ANIMATION_MS);
	}

	function handleTouchStart(e: TouchEvent) {
		if (animatingClose || e.touches.length !== 1) return;
		const backdrop = getBackdrop();
		const touch = e.touches[0];
		const targetEl =
			e.target instanceof Element
				? e.target
				: e.target instanceof Node
					? e.target.parentElement
					: null;
		const inTitleBar = Boolean(targetEl?.closest('[data-modal-titlebar]'));
		const blockedControl = Boolean(
			targetEl?.closest('input[type="range"], select, [data-no-modal-swipe]')
		);
		const vw = window.innerWidth || document.documentElement.clientWidth;
		const vh = window.innerHeight || document.documentElement.clientHeight;
		const fullScreen = isFullScreenRect(
			{ width: node.offsetWidth, height: node.offsetHeight },
			{ width: vw, height: vh }
		);
		const atTop = inTitleBar ? true : isModalBodyAtTop(node, e.target, backdrop);

		if (
			!canTouchStartSwipe({
				isTouchCapable: hasTouchCapability(),
				enabled: params.enabled !== false,
				fullScreen,
				startedInTitleBar: inTitleBar,
				anyScrollableNotAtTop: !atTop,
				blockedControl
			})
		) {
			resetGesture();
			return;
		}

		clearTimer();
		if (offsetY === 0) {
			node.style.transition = '';
			if (backdrop) backdrop.style.transition = '';
		}
		tracking = true;
		dragging = false;
		startedInTitleBar = inTitleBar;
		startX = touch.clientX;
		startY = touch.clientY;
		lastY = touch.clientY;
		lastTime = performance.now();
		velocityY = 0;
		offsetY = 0;
		modalHeight = node.offsetHeight || vh;
	}

	function handleTouchMove(e: TouchEvent) {
		if (!tracking || animatingClose || e.touches.length !== 1) return;
		const touch = e.touches[0];
		const dx = touch.clientX - startX;
		const dy = touch.clientY - startY;
		const backdrop = getBackdrop();

		if (!dragging) {
			// Disarm if scrolling content down (finger moving up) or swiping sideways
			if (dy < -CANCEL_UP_PX || (Math.abs(dx) > DRAG_LOCK_PX && Math.abs(dx) > Math.abs(dy))) {
				resetGesture();
				return;
			}
			// If body started scrolling mid-gesture before lock, disarm
			if (!startedInTitleBar && !isModalBodyAtTop(node, e.target, backdrop)) {
				resetGesture();
				return;
			}
			if (dy <= DRAG_LOCK_PX) {
				return;
			}
			dragging = true;
			startY = touch.clientY - DRAG_LOCK_PX;
			if (backdrop) {
				backdrop.dataset.swipeClosing = 'true';
				backdrop.style.transition = 'none';
			}
			node.style.transition = 'none';
		}

		if (e.cancelable) {
			e.preventDefault();
		}

		const now = performance.now();
		const dt = now - lastTime;
		if (dt > 0) {
			velocityY = (touch.clientY - lastY) / dt;
		}
		lastY = touch.clientY;
		lastTime = now;

		offsetY = Math.max(0, touch.clientY - startY);
		node.style.transform = `translate3d(0, ${offsetY}px, 0)`;
		if (backdrop) {
			const ratio = computeBackdropOpacityRatio(offsetY, modalHeight);
			backdrop.style.backgroundColor = `rgba(17, 24, 39, ${(0.45 * ratio).toFixed(3)})`;
		}
	}

	function handleTouchEnd(e: TouchEvent) {
		if (!tracking || animatingClose) return;
		if (!dragging) {
			resetGesture();
			return;
		}
		if (e.touches.length > 0) return;

		if (computeSwipeDismissDecision({ offsetY, velocityY, modalHeight })) {
			slideOutAndClose();
		} else {
			snapBack();
		}
	}

	function handleTouchCancel() {
		if (!tracking || animatingClose) return;
		if (dragging) {
			snapBack();
		} else {
			resetGesture();
		}
	}

	node.addEventListener('touchstart', handleTouchStart, { passive: true });
	node.addEventListener('touchmove', handleTouchMove, { passive: false });
	node.addEventListener('touchend', handleTouchEnd, { passive: true });
	node.addEventListener('touchcancel', handleTouchCancel, { passive: true });

	return {
		update(nextParams: ModalSwipeCloseParams) {
			params = nextParams;
			if (params.enabled === false && (tracking || dragging) && !animatingClose) {
				clearTimer();
				clearInlineStyles();
				resetGesture();
			}
		},
		destroy() {
			clearTimer();
			clearInlineStyles();
			node.removeEventListener('touchstart', handleTouchStart);
			node.removeEventListener('touchmove', handleTouchMove);
			node.removeEventListener('touchend', handleTouchEnd);
			node.removeEventListener('touchcancel', handleTouchCancel);
		}
	};
}
