import { afterEach, describe, expect, it, vi } from 'vitest';
import { dismissOnOutside } from './portal';

class FakeNode {
	children: FakeNode[];
	constructor(children: FakeNode[] = []) {
		this.children = children;
	}
	contains(other: unknown): boolean {
		if (other === this) return true;
		return this.children.some((child) => child.contains(other));
	}
}

function createFakeWindow() {
	const listeners = new Map<string, Set<(e: unknown) => void>>();
	return {
		listeners,
		addEventListener(type: string, fn: (e: unknown) => void) {
			const set = listeners.get(type) ?? new Set();
			set.add(fn);
			listeners.set(type, set);
		},
		removeEventListener(type: string, fn: (e: unknown) => void) {
			listeners.get(type)?.delete(fn);
		},
		dispatch(type: string, event: Record<string, unknown>) {
			for (const fn of [...(listeners.get(type) ?? [])]) {
				fn(event);
			}
		}
	};
}

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('dismissOnOutside', () => {
	it('dismisses on outside pointerdown while syncing position on scroll without closing', () => {
		const fakeWindow = createFakeWindow();
		vi.stubGlobal('window', fakeWindow);
		vi.stubGlobal('Node', FakeNode);

		const innerChild = new FakeNode();
		const popup = new FakeNode([innerChild]);
		const outside = new FakeNode();
		const onDismiss = vi.fn();
		const onScroll = vi.fn();

		const action = dismissOnOutside(popup as unknown as HTMLElement, {
			onDismiss,
			onScroll
		});

		// Scrolling does not dismiss; it syncs popup position
		fakeWindow.dispatch('scroll', { target: outside });
		expect(onDismiss).not.toHaveBeenCalled();
		expect(onScroll).toHaveBeenCalledTimes(1);

		// Tapping or clicking inside the popup does not dismiss
		fakeWindow.dispatch('pointerdown', { target: innerChild, pointerType: 'touch' });
		fakeWindow.dispatch('pointerdown', { target: innerChild, pointerType: 'mouse' });
		expect(onDismiss).not.toHaveBeenCalled();

		// Clicking or touching outside dismisses immediately
		fakeWindow.dispatch('pointerdown', { target: outside, pointerType: 'mouse' });
		fakeWindow.dispatch('pointerdown', { target: outside, pointerType: 'touch' });
		expect(onDismiss).toHaveBeenCalledTimes(2);

		// Disabling detaches listeners
		action.update({
			enabled: false,
			onDismiss,
			onScroll
		});
		fakeWindow.dispatch('pointerdown', { target: outside });
		fakeWindow.dispatch('scroll', { target: outside });
		expect(onDismiss).toHaveBeenCalledTimes(2);
		expect(onScroll).toHaveBeenCalledTimes(1);

		action.destroy();
	});
});
