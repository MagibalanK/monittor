const LOCK_CLASS = 'modal-scroll-locked';

const activeNodes: HTMLElement[] = [];
let savedBodyPaddingRight: string | null = null;
let listenersAttached = false;
let lastTouchX = 0;
let lastTouchY = 0;

function isVerticallyScrollable(el: Element): boolean {
	const style = getComputedStyle(el);
	const overflowY = style.overflowY;
	return (overflowY === 'auto' || overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 1;
}

function isHorizontallyScrollable(el: Element): boolean {
	const style = getComputedStyle(el);
	const overflowX = style.overflowX;
	return (overflowX === 'auto' || overflowX === 'scroll') && el.scrollWidth > el.clientWidth + 1;
}

function canScrollInDirection(el: Element, dx: number, dy: number): boolean {
	if (Math.abs(dy) >= Math.abs(dx)) {
		if (!isVerticallyScrollable(el)) return false;
		if (dy > 0) return el.scrollTop > 0;
		if (dy < 0) return el.scrollTop + el.clientHeight < el.scrollHeight - 1;
		return false;
	}
	if (!isHorizontallyScrollable(el)) return false;
	if (dx > 0) return el.scrollLeft > 0;
	if (dx < 0) return el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
	return false;
}

function handleTouchStart(event: TouchEvent) {
	if (event.touches.length !== 1) return;
	lastTouchX = event.touches[0].clientX;
	lastTouchY = event.touches[0].clientY;
}

function handleTouchMove(event: TouchEvent) {
	if (activeNodes.length === 0 || event.touches.length !== 1) return;

	const touch = event.touches[0];
	const dx = touch.clientX - lastTouchX;
	const dy = touch.clientY - lastTouchY;
	lastTouchX = touch.clientX;
	lastTouchY = touch.clientY;

	if (dx === 0 && dy === 0) return;

	const topModal = activeNodes[activeNodes.length - 1];
	const target = event.target;
	if (typeof Node !== 'undefined' && (!(target instanceof Node) || !topModal.contains(target))) {
		if (event.cancelable) event.preventDefault();
		return;
	}

	if (topModal.dataset?.swipeClosing === 'true') {
		if (event.cancelable) event.preventDefault();
		return;
	}

	let cur: Element | null =
		typeof Element !== 'undefined' && target instanceof Element
			? target
			: typeof Node !== 'undefined' && target instanceof Node
				? target.parentElement
				: null;

	if (typeof HTMLInputElement !== 'undefined' && cur instanceof HTMLInputElement && cur.type === 'range') {
		return;
	}

	while (cur) {
		if (canScrollInDirection(cur, dx, dy)) {
			return;
		}
		if (cur === topModal) break;
		cur = cur.parentElement;
	}

	if (event.cancelable) {
		event.preventDefault();
	}
}

function syncScrollLock() {
	if (typeof document === 'undefined' || typeof window === 'undefined') return;

	const shouldLock = activeNodes.length > 0;
	const docEl = document.documentElement;

	if (shouldLock) {
		if (!docEl.classList.contains(LOCK_CLASS)) {
			const scrollbarWidth = Math.max(0, window.innerWidth - docEl.clientWidth);
			savedBodyPaddingRight = document.body.style.paddingRight;
			if (scrollbarWidth > 0) {
				const currentPadding = Number.parseFloat(getComputedStyle(document.body).paddingRight) || 0;
				document.body.style.paddingRight = `${currentPadding + scrollbarWidth}px`;
			}
			docEl.classList.add(LOCK_CLASS);
		}
		if (!listenersAttached) {
			listenersAttached = true;
			document.addEventListener('touchstart', handleTouchStart, { passive: true, capture: true });
			document.addEventListener('touchmove', handleTouchMove, { passive: false, capture: true });
		}
	} else {
		docEl.classList.remove(LOCK_CLASS);
		if (savedBodyPaddingRight !== null) {
			document.body.style.paddingRight = savedBodyPaddingRight;
			savedBodyPaddingRight = null;
		}
		if (listenersAttached) {
			listenersAttached = false;
			document.removeEventListener('touchstart', handleTouchStart, { capture: true });
			document.removeEventListener('touchmove', handleTouchMove, { capture: true });
		}
	}
}

/**
 * Svelte action that locks background viewport scrolling while a modal backdrop is mounted.
 * Supports stacked modals via a node stack and blocks mobile touch-scroll chaining when
 * gestures start on non-scrollable modal areas or hit a scrollable container's edge.
 */
export function lockScroll(node: HTMLElement) {
	activeNodes.push(node);
	syncScrollLock();

	return {
		destroy() {
			const idx = activeNodes.lastIndexOf(node);
			if (idx !== -1) {
				activeNodes.splice(idx, 1);
			}
			syncScrollLock();
		}
	};
}

export function resetScrollLockForTests() {
	activeNodes.length = 0;
	syncScrollLock();
}
