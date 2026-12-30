export interface Rect {
	x: number;
	y: number;
	w: number;
	h: number;
}

export interface TextMetric {
	rect: Rect;
	fontSize: number;
	fontWeight: number;
	lineHeight: number;
}

export interface BoxMetric {
	rect: Rect;
	padTop: number;
	padRight: number;
	padBottom: number;
	padLeft: number;
	gap: number;
	borderRadius: number;
	borderWidth: number;
}

export interface WeekStatMetric {
	label: TextMetric;
	value: TextMetric;
}

export interface CardMetric {
	box: BoxMetric;
	headerHeight: number;
	icon: BoxMetric | null;
	name: TextMetric | null;
}

export interface OverallMetric {
	label: TextMetric | null;
	pct: TextMetric | null;
	frac: TextMetric | null;
}

export function clamp01(value: number): number {
	return Math.min(1, Math.max(0, value));
}

export function lerp(from: number, to: number, t: number): number {
	return from + (to - from) * t;
}

export function lerpRect(from: Rect, to: Rect, t: number): Rect {
	return {
		x: lerp(from.x, to.x, t),
		y: lerp(from.y, to.y, t),
		w: lerp(from.w, to.w, t),
		h: lerp(from.h, to.h, t)
	};
}

export function readRelativeRect(el: Element, containerRect: DOMRectReadOnly): Rect {
	const r = el.getBoundingClientRect();
	return {
		x: r.left - containerRect.left,
		y: r.top - containerRect.top,
		w: r.width,
		h: r.height
	};
}

export function measureTextMetric(el: Element, containerRect: DOMRectReadOnly): TextMetric {
	const rect = readRelativeRect(el, containerRect);
	const cs = getComputedStyle(el);
	const fontSize = parseFloat(cs.fontSize) || 14;
	const fontWeight = parseFloat(cs.fontWeight) || 700;
	const parsedLineHeight = parseFloat(cs.lineHeight);
	const lineHeight = Number.isFinite(parsedLineHeight) ? parsedLineHeight : fontSize * 1.2;
	return { rect, fontSize, fontWeight, lineHeight };
}

export function measureBoxMetric(el: Element, containerRect: DOMRectReadOnly): BoxMetric {
	const rect = readRelativeRect(el, containerRect);
	const cs = getComputedStyle(el);
	return {
		rect,
		padTop: parseFloat(cs.paddingTop) || 0,
		padRight: parseFloat(cs.paddingRight) || 0,
		padBottom: parseFloat(cs.paddingBottom) || 0,
		padLeft: parseFloat(cs.paddingLeft) || 0,
		gap: parseFloat(cs.rowGap) || parseFloat(cs.gap) || 0,
		borderRadius: parseFloat(cs.borderTopLeftRadius) || 0,
		borderWidth: parseFloat(cs.borderTopWidth) || 0
	};
}

export function interpolateTextMetric(from: TextMetric, to: TextMetric, t: number) {
	return {
		rect: lerpRect(from.rect, to.rect, t),
		fontSize: lerp(from.fontSize, to.fontSize, t),
		fontWeight: Math.round(lerp(from.fontWeight, to.fontWeight, t)),
		lineHeight: lerp(from.lineHeight, to.lineHeight, t)
	};
}

export function interpolateBoxMetric(from: BoxMetric, to: BoxMetric, t: number) {
	return {
		rect: lerpRect(from.rect, to.rect, t),
		padTop: lerp(from.padTop, to.padTop, t),
		padRight: lerp(from.padRight, to.padRight, t),
		padBottom: lerp(from.padBottom, to.padBottom, t),
		padLeft: lerp(from.padLeft, to.padLeft, t),
		gap: lerp(from.gap, to.gap, t),
		borderRadius: lerp(from.borderRadius, to.borderRadius, t),
		borderWidth: lerp(from.borderWidth, to.borderWidth, t)
	};
}
