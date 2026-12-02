/**
 * Svelte action that portals an element directly to document.body so fixed
 * popups never get clipped or trapped under ancestor overflow/transform/filter contexts.
 */
export function portal(node: HTMLElement) {
	document.body.appendChild(node);
	return {
		destroy() {
			node.remove();
		}
	};
}

/**
 * Computes viewport-safe fixed coordinates anchored near `anchorEl`.
 */
export function computeAnchoredPosition(
	anchorEl: HTMLElement | null,
	popupWidth: number,
	estimatedHeight: number
): { left: number; top: number; placedAbove: boolean } {
	if (!anchorEl || typeof window === 'undefined') {
		return { left: 12, top: 12, placedAbove: false };
	}

	const rect = anchorEl.getBoundingClientRect();
	const left = Math.max(12, Math.min(rect.left, window.innerWidth - popupWidth - 12));
	let top = rect.bottom + 6;
	let placedAbove = false;

	if (top + estimatedHeight > window.innerHeight - 12) {
		placedAbove = true;
		const aboveTop = rect.top - 6 - estimatedHeight;
		top = aboveTop >= 12 ? aboveTop : Math.max(12, window.innerHeight - estimatedHeight - 12);
	}

	return { left, top, placedAbove };
}

export interface DismissOnOutsideParams {
	enabled?: boolean;
	allowInside?: () => HTMLElement | null;
	shouldDismiss?: (target: EventTarget | null) => boolean;
	onDismiss: () => void;
	onScroll?: () => void;
}

/**
 * Dismisses a floating popup when the user clicks or touches outside it,
 * while optionally keeping its position synced during scroll.
 */
export function dismissOnOutside(node: HTMLElement, initialParams: DismissOnOutsideParams) {
	let params = initialParams;
	let listening = false;

	function handlePointerDown(e: PointerEvent) {
		if (params.enabled === false) return;
		const target = e.target;
		const container = params.allowInside?.() ?? node;
		if (container && target instanceof Node && container.contains(target)) return;
		if (params.shouldDismiss && !params.shouldDismiss(target)) return;
		params.onDismiss();
	}

	function handleScroll() {
		if (params.enabled === false) return;
		params.onScroll?.();
	}

	function syncListeners(enable: boolean) {
		if (typeof window === 'undefined') return;
		if (enable && !listening) {
			listening = true;
			window.addEventListener('pointerdown', handlePointerDown);
			if (params.onScroll) {
				window.addEventListener('scroll', handleScroll, { capture: true, passive: true });
			}
		} else if (!enable && listening) {
			listening = false;
			window.removeEventListener('pointerdown', handlePointerDown);
			window.removeEventListener('scroll', handleScroll, { capture: true });
		}
	}

	syncListeners(params.enabled !== false);

	return {
		update(nextParams: DismissOnOutsideParams) {
			const hadScroll = Boolean(params.onScroll);
			const hasScroll = Boolean(nextParams.onScroll);
			params = nextParams;
			if (listening && hadScroll !== hasScroll) {
				syncListeners(false);
			}
			syncListeners(params.enabled !== false);
		},
		destroy() {
			syncListeners(false);
		}
	};
}
