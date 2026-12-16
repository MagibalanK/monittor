import { afterEach, describe, expect, it, vi } from 'vitest';
import { lockScroll, resetScrollLockForTests } from './scrollLock';

class FakeNode {
	parentElement: FakeElement | null = null;
	contains(other: unknown): boolean {
		return other === this;
	}
}

class FakeElement extends FakeNode {
	children: FakeElement[] = [];
	overflowY = 'visible';
	overflowX = 'visible';
	scrollHeight = 100;
	clientHeight = 100;
	scrollTop = 0;
	scrollWidth = 100;
	clientWidth = 100;
	scrollLeft = 0;
	dataset: Record<string, string> = {};
	style: Record<string, string> = { paddingRight: '' };

	constructor(props: Partial<FakeElement> = {}, children: FakeElement[] = []) {
		super();
		Object.assign(this, props);
		for (const child of children) {
			child.parentElement = this;
			this.children.push(child);
		}
	}

	override contains(other: unknown): boolean {
		if (other === this) return true;
		return this.children.some((child) => child.contains(other));
	}
}

class FakeRangeInput extends FakeElement {
	type = 'range';
}

function setupFakeDom(options: { windowWidth?: number; clientWidth?: number } = {}) {
	const classes = new Set<string>();
	const listeners = new Map<string, Set<(e: unknown) => void>>();

	const docEl = new FakeElement({ clientWidth: options.clientWidth ?? 390 });
	const docElWithClasses = Object.assign(docEl, {
		classList: {
			add: (c: string) => classes.add(c),
			remove: (c: string) => classes.delete(c),
			contains: (c: string) => classes.has(c)
		}
	});

	const body = new FakeElement();

	const fakeDocument = {
		documentElement: docElWithClasses,
		body,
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

	vi.stubGlobal('Node', FakeNode);
	vi.stubGlobal('Element', FakeElement);
	vi.stubGlobal('HTMLInputElement', FakeRangeInput);
	vi.stubGlobal('document', fakeDocument);
	vi.stubGlobal('window', { innerWidth: options.windowWidth ?? 390 });
	vi.stubGlobal('getComputedStyle', (el: FakeElement) => ({
		overflowY: el.overflowY,
		overflowX: el.overflowX,
		paddingRight: el.style.paddingRight || '0px'
	}));

	return { classes, body, fakeDocument };
}

function swipe(
	fakeDocument: ReturnType<typeof setupFakeDom>['fakeDocument'],
	target: FakeElement,
	start: { x: number; y: number },
	end: { x: number; y: number }
) {
	fakeDocument.dispatch('touchstart', {
		touches: [{ clientX: start.x, clientY: start.y }],
		target
	});
	const preventDefault = vi.fn();
	fakeDocument.dispatch('touchmove', {
		touches: [{ clientX: end.x, clientY: end.y }],
		target,
		cancelable: true,
		preventDefault
	});
	return preventDefault;
}

afterEach(() => {
	resetScrollLockForTests();
	vi.unstubAllGlobals();
});

describe('lockScroll', () => {
	it('locks root scrolling with reference counting across stacked modals and compensates scrollbar width', () => {
		const { classes, body } = setupFakeDom({ windowWidth: 1015, clientWidth: 1000 });
		body.style.paddingRight = '4px';

		const modal1 = new FakeElement();
		const modal2 = new FakeElement();

		const lock1 = lockScroll(modal1 as unknown as HTMLElement);
		expect(classes.has('modal-scroll-locked')).toBe(true);
		expect(body.style.paddingRight).toBe('19px');

		const lock2 = lockScroll(modal2 as unknown as HTMLElement);
		expect(classes.has('modal-scroll-locked')).toBe(true);
		expect(body.style.paddingRight).toBe('19px');

		lock2.destroy();
		expect(classes.has('modal-scroll-locked')).toBe(true);
		expect(body.style.paddingRight).toBe('19px');

		lock1.destroy();
		expect(classes.has('modal-scroll-locked')).toBe(false);
		expect(body.style.paddingRight).toBe('4px');
	});

	it('prevents background scroll when touch starts on a non-scrollable modal area', () => {
		const { fakeDocument } = setupFakeDom();
		const header = new FakeElement();
		const modal = new FakeElement({}, [header]);
		const lock = lockScroll(modal as unknown as HTMLElement);

		const prevent = swipe(fakeDocument, header, { x: 100, y: 200 }, { x: 100, y: 150 });
		expect(prevent).toHaveBeenCalledTimes(1);

		lock.destroy();
	});

	it('prevents inner container scrolling while backdrop marks swipeClosing as active', () => {
		const { fakeDocument } = setupFakeDom();
		const item = new FakeElement();
		const list = new FakeElement(
			{
				overflowY: 'auto',
				scrollHeight: 600,
				clientHeight: 300,
				scrollTop: 50
			},
			[item]
		);
		const modal = new FakeElement({ dataset: { swipeClosing: 'true' } }, [list]);
		const lock = lockScroll(modal as unknown as HTMLElement);

		const prevent = swipe(fakeDocument, item, { x: 100, y: 200 }, { x: 100, y: 160 });
		expect(prevent).toHaveBeenCalledTimes(1);

		delete modal.dataset.swipeClosing;
		const preventAfter = swipe(fakeDocument, item, { x: 100, y: 200 }, { x: 100, y: 160 });
		expect(preventAfter).not.toHaveBeenCalled();

		lock.destroy();
	});

	it('allows vertical scroll inside an overflowed modal list, but blocks chaining at top/bottom edges', () => {
		const { fakeDocument } = setupFakeDom();
		const item = new FakeElement();
		const list = new FakeElement(
			{
				overflowY: 'auto',
				scrollHeight: 600,
				clientHeight: 300,
				scrollTop: 50
			},
			[item]
		);
		const modal = new FakeElement({}, [list]);
		const lock = lockScroll(modal as unknown as HTMLElement);

		// Middle of scroll container allows both directions
		expect(swipe(fakeDocument, item, { x: 50, y: 200 }, { x: 50, y: 160 })).not.toHaveBeenCalled();
		expect(swipe(fakeDocument, item, { x: 50, y: 200 }, { x: 50, y: 240 })).not.toHaveBeenCalled();

		// At top (scrollTop = 0), pulling down is blocked while pushing up is allowed
		list.scrollTop = 0;
		expect(swipe(fakeDocument, item, { x: 50, y: 200 }, { x: 50, y: 240 })).toHaveBeenCalledTimes(1);
		expect(swipe(fakeDocument, item, { x: 50, y: 200 }, { x: 50, y: 160 })).not.toHaveBeenCalled();

		// At bottom, pushing up is blocked while pulling down is allowed
		list.scrollTop = 300;
		expect(swipe(fakeDocument, item, { x: 50, y: 200 }, { x: 50, y: 160 })).toHaveBeenCalledTimes(1);
		expect(swipe(fakeDocument, item, { x: 50, y: 200 }, { x: 50, y: 240 })).not.toHaveBeenCalled();

		lock.destroy();
	});

	it('allows horizontal scrolling on pill bars while blocking vertical touches on them', () => {
		const { fakeDocument } = setupFakeDom();
		const pill = new FakeElement();
		const pillStrip = new FakeElement(
			{
				overflowX: 'auto',
				overflowY: 'hidden',
				scrollWidth: 600,
				clientWidth: 320,
				scrollLeft: 40
			},
			[pill]
		);
		const modal = new FakeElement({}, [pillStrip]);
		const lock = lockScroll(modal as unknown as HTMLElement);

		expect(swipe(fakeDocument, pill, { x: 180, y: 100 }, { x: 120, y: 100 })).not.toHaveBeenCalled();
		expect(swipe(fakeDocument, pill, { x: 180, y: 100 }, { x: 180, y: 140 })).toHaveBeenCalledTimes(1);

		lock.destroy();
	});

	it('isolates stacked modals so touching a child modal never scrolls the parent modal behind it', () => {
		const { fakeDocument } = setupFakeDom();
		const parentItem = new FakeElement();
		const parentList = new FakeElement(
			{ overflowY: 'auto', scrollHeight: 800, clientHeight: 400, scrollTop: 100 },
			[parentItem]
		);
		const parentModal = new FakeElement({}, [parentList]);

		const childCard = new FakeElement();
		const childModal = new FakeElement({}, [childCard]);

		const parentLock = lockScroll(parentModal as unknown as HTMLElement);
		const childLock = lockScroll(childModal as unknown as HTMLElement);

		expect(swipe(fakeDocument, childCard, { x: 100, y: 200 }, { x: 100, y: 140 })).toHaveBeenCalledTimes(1);
		// Even touching parent while child is on top is blocked
		expect(swipe(fakeDocument, parentItem, { x: 100, y: 200 }, { x: 100, y: 140 })).toHaveBeenCalledTimes(1);

		childLock.destroy();
		expect(swipe(fakeDocument, parentItem, { x: 100, y: 200 }, { x: 100, y: 140 })).not.toHaveBeenCalled();

		parentLock.destroy();
	});

	it('does not block multi-touch pinch zoom or range inputs', () => {
		const { fakeDocument } = setupFakeDom();
		const range = new FakeRangeInput();
		const modal = new FakeElement({}, [range]);
		const lock = lockScroll(modal as unknown as HTMLElement);

		expect(swipe(fakeDocument, range, { x: 40, y: 100 }, { x: 90, y: 100 })).not.toHaveBeenCalled();

		const preventDefault = vi.fn();
		fakeDocument.dispatch('touchmove', {
			touches: [
				{ clientX: 50, clientY: 100 },
				{ clientX: 150, clientY: 200 }
			],
			target: modal,
			cancelable: true,
			preventDefault
		});
		expect(preventDefault).not.toHaveBeenCalled();

		lock.destroy();
	});
});
