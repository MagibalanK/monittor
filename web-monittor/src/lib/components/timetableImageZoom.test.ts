import { describe, expect, it } from 'vitest';
import {
	MAX_ZOOM_SCALE,
	MIN_ZOOM_SCALE,
	clampPanOffset,
	clampZoomScale,
	computePinchTransform,
	computeZoomAtPoint
} from './timetableImageZoom';

const BOUNDS = {
	viewportWidth: 400,
	viewportHeight: 800,
	contentWidth: 400,
	contentHeight: 260
};

describe('timetable image zoom math', () => {
	it('clamps scale within bounds and resets pan at 1x', () => {
		expect(clampZoomScale(0.4)).toBe(MIN_ZOOM_SCALE);
		expect(clampZoomScale(10)).toBe(MAX_ZOOM_SCALE);
		expect(clampPanOffset(120, -80, 1, BOUNDS)).toEqual({ tx: 0, ty: 0 });
	});

	it('clamps pan offset to scaled image overflow', () => {
		// At 2x, 400px image is 800px wide inside 400px viewport -> maxTx = 200.
		// Height is 520px inside 800px viewport -> maxTy = 0.
		expect(clampPanOffset(350, 90, 2, BOUNDS)).toEqual({ tx: 200, ty: 0 });
		expect(clampPanOffset(-350, -90, 2, BOUNDS)).toEqual({ tx: -200, ty: 0 });
	});

	it('keeps pinch midpoint anchored while zooming', () => {
		const next = computePinchTransform({
			initial: { scale: 1, tx: 0, ty: 0 },
			initialDistance: 100,
			initialMidX: 300,
			initialMidY: 400,
			currentDistance: 200,
			currentMidX: 300,
			currentMidY: 400,
			bounds: BOUNDS
		});
		expect(next.scale).toBe(2);
		expect(next.tx).toBe(-100);
		expect(next.ty).toBe(0);
	});

	it('handles zoom-at-point cleanly back down to 1x', () => {
		const zoomed = computeZoomAtPoint({
			current: { scale: 2, tx: -100, ty: 0 },
			nextScale: 0.8,
			anchorX: 200,
			anchorY: 400,
			bounds: BOUNDS
		});
		expect(zoomed).toEqual({ scale: 1, tx: 0, ty: 0 });
	});
});
