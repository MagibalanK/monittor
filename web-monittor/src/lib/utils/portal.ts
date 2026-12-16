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

export interface AnchoredPopupPosition {
	left: number;
	top: number;
	placedAbove: boolean;
}

export interface AnchoredPopupSpec {
	anchorEl: HTMLElement | null;
	popupWidth: number;
	height: number;
	/** Preserve current above/below side during scroll/re-measure (default true). */
	lockSide?: boolean;
}

export interface AnchoredPopupController {
	readonly position: AnchoredPopupPosition;
	setSpec(spec: AnchoredPopupSpec): void;
	refresh(lockSide?: boolean): AnchoredPopupPosition;
	follow(): AnchoredPopupPosition;
}

/**
 * Owns anchored-popup placement, horizontal offset tracking, above/below
 * side-locking, scroll following, and viewport-safe resize repositioning.
 */
export function createAnchoredPopup(
	initialSpec: AnchoredPopupSpec,
	onChange?: (pos: AnchoredPopupPosition) => void
): AnchoredPopupController {
	let spec = { ...initialSpec };
	let leftOffset = 0;
	let current = computeAnchoredPosition(spec.anchorEl, spec.popupWidth, spec.height);
	if (spec.anchorEl && typeof window !== 'undefined') {
		leftOffset = current.left - spec.anchorEl.getBoundingClientRect().left;
	}

	function emit(next: AnchoredPopupPosition): AnchoredPopupPosition {
		current = next;
		onChange?.(next);
		return next;
	}

	function refresh(lockSide = spec.lockSide ?? true): AnchoredPopupPosition {
		const next = computeAnchoredPosition(spec.anchorEl, spec.popupWidth, spec.height);
		if (!spec.anchorEl || typeof window === 'undefined') {
			return emit(next);
		}
		const rect = spec.anchorEl.getBoundingClientRect();
		leftOffset = next.left - rect.left;
		if (!lockSide) {
			return emit(next);
		}
		const top = current.placedAbove
			? Math.max(12, rect.top - 6 - spec.height)
			: Math.min(rect.bottom + 6, Math.max(12, window.innerHeight - spec.height - 12));
		return emit({ left: next.left, top, placedAbove: current.placedAbove });
	}

	function follow(): AnchoredPopupPosition {
		if (!spec.anchorEl || typeof window === 'undefined') return current;
		const rect = spec.anchorEl.getBoundingClientRect();
		return emit({
			left: rect.left + leftOffset,
			top: current.placedAbove ? rect.top - 6 - spec.height : rect.bottom + 6,
			placedAbove: current.placedAbove
		});
	}

	return {
		get position() {
			return current;
		},
		setSpec(nextSpec: AnchoredPopupSpec) {
			spec = { ...nextSpec };
		},
		refresh,
		follow
	};
}

export interface DismissOnOutsideParams {
	enabled?: boolean;
	allowInside?: () => HTMLElement | null;
	shouldDismiss?: (target: EventTarget | null) => boolean;
	onDismiss: () => void;
	onScroll?: () => void;
	onResize?: () => void;
}

/**
 * Dismisses a floating popup when the user clicks or touches outside it,
 * while optionally keeping its position synced during scroll and resize.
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

	function handleResize() {
		if (params.enabled === false) return;
		params.onResize?.();
	}

	function syncListeners(enable: boolean) {
		if (typeof window === 'undefined') return;
		if (enable && !listening) {
			listening = true;
			window.addEventListener('pointerdown', handlePointerDown);
			if (params.onScroll) {
				window.addEventListener('scroll', handleScroll, { capture: true, passive: true });
			}
			if (params.onResize) {
				window.addEventListener('resize', handleResize);
			}
		} else if (!enable && listening) {
			listening = false;
			window.removeEventListener('pointerdown', handlePointerDown);
			window.removeEventListener('scroll', handleScroll, { capture: true });
			window.removeEventListener('resize', handleResize);
		}
	}

	syncListeners(params.enabled !== false);

	return {
		update(nextParams: DismissOnOutsideParams) {
			const hadScroll = Boolean(params.onScroll);
			const hasScroll = Boolean(nextParams.onScroll);
			const hadResize = Boolean(params.onResize);
			const hasResize = Boolean(nextParams.onResize);
			params = nextParams;
			if (listening && (hadScroll !== hasScroll || hadResize !== hasResize)) {
				syncListeners(false);
			}
			syncListeners(params.enabled !== false);
		},
		destroy() {
			syncListeners(false);
		}
	};
}
