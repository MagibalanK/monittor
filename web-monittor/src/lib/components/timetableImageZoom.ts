export const MIN_ZOOM_SCALE = 1;
export const MAX_ZOOM_SCALE = 4;
export const DOUBLE_TAP_ZOOM_SCALE = 2.5;

export interface ZoomTransform {
	scale: number;
	tx: number;
	ty: number;
}

export interface ZoomBounds {
	viewportWidth: number;
	viewportHeight: number;
	contentWidth: number;
	contentHeight: number;
}

export function clampZoomScale(scale: number): number {
	if (!Number.isFinite(scale)) return MIN_ZOOM_SCALE;
	return Math.min(MAX_ZOOM_SCALE, Math.max(MIN_ZOOM_SCALE, scale));
}

export function clampPanOffset(
	tx: number,
	ty: number,
	scale: number,
	bounds: ZoomBounds
): { tx: number; ty: number } {
	const safeScale = clampZoomScale(scale);
	if (safeScale <= MIN_ZOOM_SCALE + 0.001) {
		return { tx: 0, ty: 0 };
	}
	const maxTx = Math.max(0, (bounds.contentWidth * safeScale - bounds.viewportWidth) / 2);
	const maxTy = Math.max(0, (bounds.contentHeight * safeScale - bounds.viewportHeight) / 2);
	return {
		tx: Math.min(maxTx, Math.max(-maxTx, tx)) || 0,
		ty: Math.min(maxTy, Math.max(-maxTy, ty)) || 0
	};
}

export function computeZoomAtPoint(params: {
	current: ZoomTransform;
	nextScale: number;
	anchorX: number;
	anchorY: number;
	targetX?: number;
	targetY?: number;
	bounds: ZoomBounds;
}): ZoomTransform {
	const { current, bounds } = params;
	const nextScale = clampZoomScale(params.nextScale);
	const cx = bounds.viewportWidth / 2;
	const cy = bounds.viewportHeight / 2;
	const targetX = params.targetX ?? params.anchorX;
	const targetY = params.targetY ?? params.anchorY;

	const contentX = (params.anchorX - cx - current.tx) / current.scale;
	const contentY = (params.anchorY - cy - current.ty) / current.scale;

	const rawTx = targetX - cx - contentX * nextScale;
	const rawTy = targetY - cy - contentY * nextScale;
	const clamped = clampPanOffset(rawTx, rawTy, nextScale, bounds);

	return {
		scale: nextScale,
		tx: clamped.tx,
		ty: clamped.ty
	};
}

export function computePinchTransform(params: {
	initial: ZoomTransform;
	initialDistance: number;
	initialMidX: number;
	initialMidY: number;
	currentDistance: number;
	currentMidX: number;
	currentMidY: number;
	bounds: ZoomBounds;
}): ZoomTransform {
	if (params.initialDistance <= 0) return params.initial;
	const ratio = params.currentDistance / params.initialDistance;
	return computeZoomAtPoint({
		current: params.initial,
		nextScale: params.initial.scale * ratio,
		anchorX: params.initialMidX,
		anchorY: params.initialMidY,
		targetX: params.currentMidX,
		targetY: params.currentMidY,
		bounds: params.bounds
	});
}
