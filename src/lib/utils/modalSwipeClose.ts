import { cubicOut } from 'svelte/easing';
import { scale, type TransitionConfig } from 'svelte/transition';
import { detectTouchScreen } from '$lib/stores/inputMode';
import { type DarkPaletteId, LIGHT_THEME, getThemePalette } from '$lib/theme';

function readBackdropColorTokens(): { rgb: string; maxAlpha: number } {
	if (typeof document === 'undefined' || !document.documentElement) {
		return {
			rgb: LIGHT_THEME.surface.backdropRgb,
			maxAlpha: LIGHT_THEME.surface.backdropAlpha
		};
	}
	const classList = document.documentElement.classList;
	const isDark = Boolean(classList?.contains('dark'));
	const darkPalette: DarkPaletteId = classList?.contains('dark-obsidian')
		? 'obsidian'
		: classList?.contains('dark-midnight')
			? 'midnight'
			: 'graphite';
	const fallback = getThemePalette(isDark, darkPalette).surface;
	if (
		typeof getComputedStyle !== 'function' ||
		typeof Element === 'undefined' ||
		!(document.documentElement instanceof Element)
	) {
		return { rgb: fallback.backdropRgb, maxAlpha: fallback.backdropAlpha };
	}
	const styles = getComputedStyle(document.documentElement);
	if (typeof styles?.getPropertyValue !== 'function') {
		return { rgb: fallback.backdropRgb, maxAlpha: fallback.backdropAlpha };
	}
	const rgb = styles.getPropertyValue('--t-backdrop-rgb').trim() || fallback.backdropRgb;
	const parsedAlpha = Number(styles.getPropertyValue('--t-backdrop-alpha').trim());
	const maxAlpha =
		Number.isFinite(parsedAlpha) && parsedAlpha > 0 ? parsedAlpha : fallback.backdropAlpha;
	return { rgb, maxAlpha };
}

export type ModalSwipeDirection = 'down' | 'up';

export interface ModalSwipeCloseParams {
	onClose: () => void;
	enabled?: boolean;
	backdrop?: () => HTMLElement | null;
}

export interface ModalExitTransitionOptions {
	duration?: number;
	start?: number;
	slideDuration?: number;
}

const DRAG_LOCK_PX = 10;
const CANCEL_OPPOSITE_PX = 8;
const SCROLL_EDGE_TOLERANCE_PX = 2;
const DISMISS_DISTANCE_PX = 140;
const MIN_DISMISS_DISTANCE_PX = 72;
const DISMISS_VIEWPORT_RATIO = 0.24;
const DISMISS_VELOCITY_PX_PER_MS = 0.45;
const MIN_FLICK_DISTANCE_PX = 40;
const ANIMATION_MS = 190;
const FULLSCREEN_TOLERANCE_PX = 4;

/**
 * Checks whether a modal card's layout size matches the current viewport dimensions.
 */
export function isFullScreenRect(
	rect: { width: number; height: number },
	viewport: { width: number; height: number }
): boolean {
	return (
		rect.width >= viewport.width - FULLSCREEN_TOLERANCE_PX &&
		rect.height >= viewport.height - FULLSCREEN_TOLERANCE_PX
	);
}

/**
 * Computes whether a swipe gesture has traveled far or fast enough to dismiss the modal.
 */
export function computeSwipeDismissDecision(params: {
	offsetY: number;
	velocityY: number;
	modalHeight: number;
	direction?: ModalSwipeDirection;
}): boolean {
	const dir = params.direction ?? (params.offsetY < 0 ? 'up' : 'down');
	const directionalOffset = dir === 'up' ? -params.offsetY : params.offsetY;
	const directionalVelocity = dir === 'up' ? -params.velocityY : params.velocityY;
	const distanceThreshold = Math.min(
		DISMISS_DISTANCE_PX,
		Math.max(MIN_DISMISS_DISTANCE_PX, params.modalHeight * DISMISS_VIEWPORT_RATIO)
	);
	if (directionalOffset >= distanceThreshold) return true;
	return (
		directionalVelocity >= DISMISS_VELOCITY_PX_PER_MS &&
		directionalOffset >= MIN_FLICK_DISTANCE_PX
	);
}

/**
 * Computes the relative backdrop opacity multiplier (`0.15..1`) as the modal slides away.
 */
export function computeBackdropOpacityRatio(offsetY: number, modalHeight: number): number {
	return Math.max(0.15, 1 - Math.abs(offsetY) / Math.max(200, modalHeight * 0.85));
}

/**
 * Determines which swipe-to-close directions may arm for the current touchstart state.
 */
export function canTouchStartSwipeDirections(params: {
	isTouchCapable: boolean;
	enabled: boolean;
	fullScreen: boolean;
	startedInTitleBar: boolean;
	atTop: boolean;
	atBottom: boolean;
	blockedControl: boolean;
}): { allowDown: boolean; allowUp: boolean } {
	if (!params.isTouchCapable || !params.enabled || !params.fullScreen || params.blockedControl) {
		return { allowDown: false, allowUp: false };
	}
	return {
		allowDown: params.startedInTitleBar || params.atTop,
		allowUp: params.atBottom
	};
}

/**
 * Checks whether downward pull-to-close may arm for the current touchstart state.
 */
export function canTouchStartSwipe(params: {
	isTouchCapable: boolean;
	enabled: boolean;
	fullScreen: boolean;
	startedInTitleBar: boolean;
	anyScrollableNotAtTop: boolean;
	blockedControl: boolean;
}): boolean {
	return canTouchStartSwipeDirections({
		isTouchCapable: params.isTouchCapable,
		enabled: params.enabled,
		fullScreen: params.fullScreen,
		startedInTitleBar: params.startedInTitleBar,
		atTop: !params.anyScrollableNotAtTop,
		atBottom: false,
		blockedControl: params.blockedControl
	}).allowDown;
}

function getViewportSize(): { width: number; height: number } {
	if (typeof window === 'undefined') return { width: 0, height: 0 };
	return {
		width: window.innerWidth || document.documentElement.clientWidth,
		height: window.innerHeight || document.documentElement.clientHeight
	};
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

function isAtScrollEdge(el: Element, edge: 'top' | 'bottom'): boolean {
	if (!isVerticallyScrollableElement(el)) return true;
	if (edge === 'top') {
		return el.scrollTop <= SCROLL_EDGE_TOLERANCE_PX;
	}
	return el.scrollTop + el.clientHeight >= el.scrollHeight - SCROLL_EDGE_TOLERANCE_PX;
}

function isModalBodyAtEdge(
	modalCard: HTMLElement,
	target: EventTarget | null,
	backdropEl: HTMLElement | null,
	edge: 'top' | 'bottom'
): boolean {
	let cur: Element | null =
		target instanceof Element ? target : target instanceof Node ? target.parentElement : null;

	while (cur) {
		if (!isAtScrollEdge(cur, edge)) {
			return false;
		}
		if (cur === modalCard || cur === backdropEl) break;
		cur = cur.parentElement;
	}

	if (backdropEl && !isAtScrollEdge(backdropEl, edge)) {
		return false;
	}

	// Check primary scrollable containers inside flex-column modals (e.g. Preferences/Notes)
	// so swiping outside the scroller respects the list's current scroll boundary.
	const descendants = modalCard.querySelectorAll('*');
	for (const el of descendants) {
		if (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.tagName === 'INPUT') {
			continue;
		}
		if (!isAtScrollEdge(el, edge)) {
			return false;
		}
	}

	return true;
}

/**
 * Svelte `out:` transition for modal cards paired with `modalSwipeClose`.
 * Full-screen modals slide down when closed via buttons, Escape, or backdrop clicks;
 * modals already dismissed by a swipe finish immediately without re-animating;
 * non-fullscreen dialogs fall back to Svelte's standard scale outro.
 */
export function modalExitTransition(
	node: HTMLElement,
	options: ModalExitTransitionOptions = {}
): TransitionConfig {
	if (node.dataset?.modalSwipedClosed) {
		node.style.pointerEvents = 'none';
		return {
			duration: 0,
			css: () => 'opacity: 0;'
		};
	}

	const viewport = getViewportSize();
	const fullScreen = isFullScreenRect(
		{ width: node.offsetWidth, height: node.offsetHeight },
		viewport
	);

	if (fullScreen) {
		node.style.pointerEvents = 'none';
		const backdrop = node.parentElement;
		if (backdrop) {
			backdrop.style.overflow = 'hidden';
			backdrop.style.pointerEvents = 'none';
		}
		const style = getComputedStyle(node);
		const baseTransform = style.transform === 'none' ? '' : `${style.transform} `;
		const travelY = Math.max(viewport.height, node.offsetHeight) + 24;
		return {
			duration: options.slideDuration ?? ANIMATION_MS,
			easing: cubicOut,
			css: (_t, u) => `transform: ${baseTransform}translate3d(0, ${u * travelY}px, 0);`
		};
	}

	return scale(node, {
		start: options.start ?? 0.94,
		duration: options.duration ?? 200,
		opacity: 0,
		easing: cubicOut
	});
}

/**
 * Enables pull-down (at top or from `[data-modal-titlebar]`) and pull-up (when scrolled to bottom)
 * touch swipe dismissal when a modal renders full screen.
 */
export function modalSwipeClose(node: HTMLElement, initialParams: ModalSwipeCloseParams) {
	let params = initialParams;
	let tracking = false;
	let dragDirection: ModalSwipeDirection | null = null;
	let allowDown = false;
	let allowUp = false;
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
		delete node.dataset.modalSwipedClosed;
		node.style.transition = '';
		node.style.transform = '';
		node.style.opacity = '';
		node.style.pointerEvents = '';
		const backdrop = getBackdrop();
		if (backdrop) {
			delete backdrop.dataset.swipeClosing;
			backdrop.style.transition = '';
			backdrop.style.backgroundColor = '';
			backdrop.style.opacity = '';
			backdrop.style.overflow = '';
			backdrop.style.pointerEvents = '';
		}
	}

	function resetGesture() {
		tracking = false;
		dragDirection = null;
		allowDown = false;
		allowUp = false;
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

	function slideOutAndClose(direction: ModalSwipeDirection) {
		clearTimer();
		animatingClose = true;
		tracking = false;
		dragDirection = null;
		allowDown = false;
		allowUp = false;
		node.dataset.modalSwipedClosed = direction;
		node.style.pointerEvents = 'none';

		const viewport = getViewportSize();
		const travelY = Math.max(viewport.height, modalHeight) + 24;
		const signedTravelY = direction === 'up' ? -travelY : travelY;
		const backdrop = getBackdrop();
		if (backdrop) {
			const { rgb } = readBackdropColorTokens();
			backdrop.style.overflow = 'hidden';
			backdrop.style.pointerEvents = 'none';
			backdrop.style.transition = `background-color ${ANIMATION_MS}ms ease-out`;
			backdrop.style.backgroundColor = `rgba(${rgb}, 0)`;
		}
		node.style.transition = `transform ${ANIMATION_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`;
		node.style.transform = `translate3d(0, ${signedTravelY}px, 0)`;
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
		const viewport = getViewportSize();
		const fullScreen = isFullScreenRect(
			{ width: node.offsetWidth, height: node.offsetHeight },
			viewport
		);
		const atTop = isModalBodyAtEdge(node, e.target, backdrop, 'top');
		const atBottom = isModalBodyAtEdge(node, e.target, backdrop, 'bottom');

		const dirs = canTouchStartSwipeDirections({
			isTouchCapable: hasTouchCapability(),
			enabled: params.enabled !== false,
			fullScreen,
			startedInTitleBar: inTitleBar,
			atTop,
			atBottom,
			blockedControl
		});

		if (!dirs.allowDown && !dirs.allowUp) {
			resetGesture();
			return;
		}

		clearTimer();
		if (offsetY === 0) {
			node.style.transition = '';
			if (backdrop) backdrop.style.transition = '';
		}
		tracking = true;
		dragDirection = null;
		allowDown = dirs.allowDown;
		allowUp = dirs.allowUp;
		startedInTitleBar = inTitleBar;
		startX = touch.clientX;
		startY = touch.clientY;
		lastY = touch.clientY;
		lastTime = performance.now();
		velocityY = 0;
		offsetY = 0;
		modalHeight = node.offsetHeight || viewport.height;
	}

	function handleTouchMove(e: TouchEvent) {
		if (!tracking || animatingClose || e.touches.length !== 1) return;
		const touch = e.touches[0];
		const dx = touch.clientX - startX;
		const dy = touch.clientY - startY;
		const backdrop = getBackdrop();

		if (dragDirection === null) {
			// Disarm if swiping horizontally (e.g. horizontal filter bars)
			if (Math.abs(dx) > DRAG_LOCK_PX && Math.abs(dx) > Math.abs(dy)) {
				resetGesture();
				return;
			}

			// If moving in a direction that should scroll inner content instead of closing,
			// disarm for the rest of this touch so reaching a boundary mid-scroll won't detach.
			if (dy < -CANCEL_OPPOSITE_PX && !allowUp) {
				resetGesture();
				return;
			}
			if (dy > CANCEL_OPPOSITE_PX && !allowDown) {
				resetGesture();
				return;
			}

			if (dy > 0 && allowDown && !startedInTitleBar && !isModalBodyAtEdge(node, e.target, backdrop, 'top')) {
				allowDown = false;
			}
			if (dy < 0 && allowUp && !isModalBodyAtEdge(node, e.target, backdrop, 'bottom')) {
				allowUp = false;
			}
			if (!allowDown && !allowUp) {
				resetGesture();
				return;
			}

			if (allowDown && dy > DRAG_LOCK_PX) {
				dragDirection = 'down';
				startY = touch.clientY - DRAG_LOCK_PX;
			} else if (allowUp && dy < -DRAG_LOCK_PX) {
				dragDirection = 'up';
				startY = touch.clientY + DRAG_LOCK_PX;
			} else {
				return;
			}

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

		const rawOffset = touch.clientY - startY;
		offsetY = dragDirection === 'down' ? Math.max(0, rawOffset) : Math.min(0, rawOffset);
		node.style.transform = `translate3d(0, ${offsetY}px, 0)`;
		if (backdrop) {
			const ratio = computeBackdropOpacityRatio(offsetY, modalHeight);
			const { rgb, maxAlpha } = readBackdropColorTokens();
			backdrop.style.backgroundColor = `rgba(${rgb}, ${(maxAlpha * ratio).toFixed(3)})`;
		}
	}

	function handleTouchEnd(e: TouchEvent) {
		if (!tracking || animatingClose) return;
		if (!dragDirection) {
			resetGesture();
			return;
		}
		if (e.touches.length > 0) return;

		if (
			computeSwipeDismissDecision({
				offsetY,
				velocityY,
				modalHeight,
				direction: dragDirection
			})
		) {
			slideOutAndClose(dragDirection);
		} else {
			snapBack();
		}
	}

	function handleTouchCancel() {
		if (!tracking || animatingClose) return;
		if (dragDirection) {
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
			if (params.enabled === false && (tracking || dragDirection !== null) && !animatingClose) {
				clearTimer();
				clearInlineStyles();
				resetGesture();
			}
		},
		destroy() {
			clearTimer();
			if (!animatingClose) {
				clearInlineStyles();
			}
			node.removeEventListener('touchstart', handleTouchStart);
			node.removeEventListener('touchmove', handleTouchMove);
			node.removeEventListener('touchend', handleTouchEnd);
			node.removeEventListener('touchcancel', handleTouchCancel);
		}
	};
}
