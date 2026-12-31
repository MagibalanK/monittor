export interface SpringParams {
	stiffness: number;
	dampingRatio: number;
}

export interface BlobEdgeState {
	left: number;
	leftVel: number;
	right: number;
	rightVel: number;
	target: number;
	direction: 1 | -1;
}

export interface BlobGeometry {
	left: number;
	right: number;
	spanSlots: number;
	scaleY: number;
}

/**
 * Leading edge shoots ahead with a slight elastic overshoot while the trailing
 * edge lags behind, producing a fluid capsule stretch and squishy settle.
 */
export const LEADING_SPRING: SpringParams = {
	stiffness: 700,
	dampingRatio: 0.64,
};

export const TRAILING_SPRING: SpringParams = {
	stiffness: 230,
	dampingRatio: 0.66,
};

export const FIXED_STEP_SECONDS = 1 / 240;
export const MAX_FRAME_SECONDS = 1 / 20;
export const MIN_SPAN_SLOTS = 0.84;

const SETTLE_POS_EPSILON = 0.0015;
const SETTLE_VEL_EPSILON = 0.02;
const MIN_SCALE_Y = 0.84;
const MAX_SCALE_Y = 1.06;

function dampingCoefficient(params: SpringParams): number {
	return 2 * params.dampingRatio * Math.sqrt(params.stiffness);
}

const LEADING_DAMPING = dampingCoefficient(LEADING_SPRING);
const TRAILING_DAMPING = dampingCoefficient(TRAILING_SPRING);

export function createBlobState(index: number): BlobEdgeState {
	const safeIndex = Number.isFinite(index) ? Math.max(0, index) : 0;
	return {
		left: safeIndex,
		leftVel: 0,
		right: safeIndex,
		rightVel: 0,
		target: safeIndex,
		direction: 1,
	};
}

export function retargetBlobState(
	state: BlobEdgeState,
	nextIndex: number,
): BlobEdgeState {
	const safeNext = Math.max(0, nextIndex);
	const center = (state.left + state.right) / 2;
	return {
		...state,
		target: safeNext,
		direction: safeNext >= center ? 1 : -1,
	};
}

/**
 * Advances both capsule edges using frame-rate-independent fixed substeps so
 * the squish curve feels identical on 30Hz, 60Hz, 90Hz, and 120Hz screens.
 */
export function stepBlobState(
	state: BlobEdgeState,
	dtSeconds: number,
): { state: BlobEdgeState; settled: boolean } {
	const clampedDt = Math.max(0, Math.min(dtSeconds, MAX_FRAME_SECONDS));
	if (clampedDt === 0) {
		return { state, settled: isBlobSettled(state) };
	}

	const goingRight = state.direction === 1;
	const leftK = goingRight ? TRAILING_SPRING.stiffness : LEADING_SPRING.stiffness;
	const leftC = goingRight ? TRAILING_DAMPING : LEADING_DAMPING;
	const rightK = goingRight ? LEADING_SPRING.stiffness : TRAILING_SPRING.stiffness;
	const rightC = goingRight ? LEADING_DAMPING : TRAILING_DAMPING;

	let { left, leftVel, right, rightVel } = state;
	const { target } = state;
	let remaining = clampedDt;

	while (remaining > 0) {
		const dt = Math.min(remaining, FIXED_STEP_SECONDS);
		leftVel += (leftK * (target - left) - leftC * leftVel) * dt;
		left += leftVel * dt;
		rightVel += (rightK * (target - right) - rightC * rightVel) * dt;
		right += rightVel * dt;
		remaining -= dt;
	}

	const next: BlobEdgeState = {
		...state,
		left,
		leftVel,
		right,
		rightVel,
	};

	if (isBlobSettled(next)) {
		return { state: createBlobState(target), settled: true };
	}

	return { state: next, settled: false };
}

function isBlobSettled(state: BlobEdgeState): boolean {
	return (
		Math.abs(state.left - state.target) < SETTLE_POS_EPSILON &&
		Math.abs(state.right - state.target) < SETTLE_POS_EPSILON &&
		Math.abs(state.leftVel) < SETTLE_VEL_EPSILON &&
		Math.abs(state.rightVel) < SETTLE_VEL_EPSILON
	);
}

/**
 * Clamps outer edges flush to the pill track bounds while permitting the inner
 * edge to compress briefly against the wall for a tactile jelly squish.
 */
export function computeBlobGeometry(
	state: BlobEdgeState,
	tabCount: number,
): BlobGeometry {
	const count = Math.max(1, tabCount);
	const maxIndex = count - 1;
	const maxWallOvershoot = 1 - MIN_SPAN_SLOTS;

	let left = Math.max(0, Math.min(maxIndex + maxWallOvershoot, state.left));
	let right = Math.min(maxIndex, Math.max(-maxWallOvershoot, state.right));

	let spanSlots = 1 + (right - left);
	if (spanSlots < MIN_SPAN_SLOTS) {
		const deficit = MIN_SPAN_SLOTS - spanSlots;
		if (left <= 0) {
			right += deficit;
		} else if (right >= maxIndex) {
			left -= deficit;
		} else {
			left -= deficit / 2;
			right += deficit / 2;
		}
		spanSlots = MIN_SPAN_SLOTS;
	}

	const rawScaleY = Math.pow(spanSlots, spanSlots > 1 ? -0.22 : -0.35);
	const scaleY = Math.min(MAX_SCALE_Y, Math.max(MIN_SCALE_Y, rawScaleY));

	return { left, right, spanSlots, scaleY };
}

/**
 * Exact position along the main axis inside a flex row/column of `tabCount`
 * equal buttons separated by Tailwind `gap-1` (0.25rem).
 */
export function formatBlobStyle(
	geometry: BlobGeometry,
	tabCount: number,
	orientation: "horizontal" | "vertical" = "horizontal",
): string {
	const count = Math.max(1, tabCount);
	const startFrac = geometry.left / count;
	const endFrac = (count - 1 - geometry.right) / count;
	if (orientation === "vertical") {
		return `top: calc((100% + 0.25rem) * ${startFrac.toFixed(5)}); bottom: calc((100% + 0.25rem) * ${endFrac.toFixed(5)}); transform: scaleX(${geometry.scaleY.toFixed(4)});`;
	}
	return `left: calc((100% + 0.25rem) * ${startFrac.toFixed(5)}); right: calc((100% + 0.25rem) * ${endFrac.toFixed(5)}); transform: scaleY(${geometry.scaleY.toFixed(4)});`;
}
