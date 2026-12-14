import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAnchoredPopup, dismissOnOutside } from './portal';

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

	it('also invokes onResize while enabled and detaches resize listeners when disabled', () => {
		const fakeWindow = createFakeWindow();
		vi.stubGlobal('window', fakeWindow);
		vi.stubGlobal('Node', FakeNode);

		const popup = new FakeNode();
		const onResize = vi.fn();
		const action = dismissOnOutside(popup as unknown as HTMLElement, {
			onDismiss: vi.fn(),
			onResize
		});

		fakeWindow.dispatch('resize', {});
		expect(onResize).toHaveBeenCalledTimes(1);

		action.update({ enabled: false, onDismiss: vi.fn(), onResize });
		fakeWindow.dispatch('resize', {});
		expect(onResize).toHaveBeenCalledTimes(1);

		action.destroy();
	});
});

describe('createAnchoredPopup', () => {
	it('places above when near viewport bottom, preserves side on refresh/follow, and flips on unlocked resize', () => {
		let rect = { left: 200, top: 680, bottom: 720, width: 80, height: 40 };
		const fakeWindow = { innerWidth: 320, innerHeight: 740 };
		vi.stubGlobal('window', fakeWindow);

		const anchorEl = {
			getBoundingClientRect: () => rect
		} as unknown as HTMLElement;

		const updates: { left: number; top: number; placedAbove: boolean }[] = [];
		const controller = createAnchoredPopup(
			{ anchorEl, popupWidth: 160, height: 120 },
			(next) => updates.push(next)
		);

		// Clamped right inside 320px viewport (320 - 160 - 12 = 148) and flipped above (680 - 6 - 120 = 554)
		expect(controller.position).toEqual({ left: 148, top: 554, placedAbove: true });

		// Scroll anchor upward so plenty of room exists below; locked refresh keeps placedAbove: true
		rect = { left: 210, top: 200, bottom: 240, width: 80, height: 40 };
		expect(controller.refresh(true)).toEqual({ left: 148, top: 74, placedAbove: true });

		// follow() tracks horizontal offset (-62) and keeps side-lock
		rect = { left: 220, top: 210, bottom: 250, width: 80, height: 40 };
		expect(controller.follow()).toEqual({ left: 158, top: 84, placedAbove: true });

		// Unlocked resize refresh re-evaluates side and flips below (250 + 6 = 256)
		expect(controller.refresh(false)).toEqual({ left: 148, top: 256, placedAbove: false });
		expect(updates).toHaveLength(3);
	});
});
