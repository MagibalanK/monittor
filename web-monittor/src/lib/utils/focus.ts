import { tick } from 'svelte';

/**
 * Svelte action that focuses the attached element once after mount when `enabled` is true.
 */
export function focusOnMount(node: HTMLElement, enabled = true) {
	if (!enabled) return;
	void tick().then(() => {
		if (node.isConnected) node.focus();
	});
}
