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
