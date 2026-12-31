import { describe, expect, it } from "vitest";
import {
	computeBlobGeometry,
	createBlobState,
	formatBlobStyle,
	MIN_SPAN_SLOTS,
	retargetBlobState,
	stepBlobState,
} from "./tabBlobPhysics";

function simulate(from: number, to: number, tabCount: number, fps: number) {
	const dt = 1 / fps;
	let state = retargetBlobState(createBlobState(from), to);
	let maxSpan = 1;
	let minSpan = 1;
	let minScaleY = 1;
	let maxScaleY = 1;
	let settled = false;
	let elapsed = 0;

	for (let i = 0; i < fps * 2; i++) {
		const res = stepBlobState(state, dt);
		state = res.state;
		elapsed += dt;
		const geo = computeBlobGeometry(state, tabCount);
		maxSpan = Math.max(maxSpan, geo.spanSlots);
		minSpan = Math.min(minSpan, geo.spanSlots);
		minScaleY = Math.min(minScaleY, geo.scaleY);
		maxScaleY = Math.max(maxScaleY, geo.scaleY);
		if (res.settled) {
			settled = true;
			break;
		}
	}

	return { state, maxSpan, minSpan, minScaleY, maxScaleY, settled, elapsed };
}

describe("tabBlobPhysics", () => {
	it("stretches horizontally and squishes vertically when moving right", () => {
		const result = simulate(0, 2, 4, 60);
		expect(result.settled).toBe(true);
		expect(result.maxSpan).toBeGreaterThan(1.4);
		expect(result.minSpan).toBeLessThan(1);
		expect(result.minScaleY).toBeLessThan(0.95);
		expect(result.maxScaleY).toBeGreaterThan(1);
		expect(result.state.left).toBe(2);
		expect(result.state.right).toBe(2);
	});

	it("stretches symmetrically when moving left", () => {
		const right = simulate(0, 3, 4, 60);
		const left = simulate(3, 0, 4, 60);
		expect(left.settled).toBe(true);
		expect(Math.abs(left.maxSpan - right.maxSpan)).toBeLessThan(0.01);
		expect(Math.abs(left.minSpan - right.minSpan)).toBeLessThan(0.01);
		expect(left.state.left).toBe(0);
		expect(left.state.right).toBe(0);
	});

	it("produces virtually identical motion across 30Hz, 60Hz, and 120Hz", () => {
		const s30 = simulate(0, 3, 4, 30);
		const s60 = simulate(0, 3, 4, 60);
		const s120 = simulate(0, 3, 4, 120);

		expect(Math.abs(s30.maxSpan - s60.maxSpan)).toBeLessThan(0.06);
		expect(Math.abs(s120.maxSpan - s60.maxSpan)).toBeLessThan(0.03);
		expect(s30.settled && s60.settled && s120.settled).toBe(true);
		expect(Math.abs(s120.elapsed - s60.elapsed)).toBeLessThan(0.05);
	});

	it("keeps outer edges inside the track while squishing against walls", () => {
		const overshootRight = computeBlobGeometry(
			{ left: 3.12, leftVel: 0, right: 3.25, rightVel: 0, target: 3, direction: 1 },
			4,
		);
		expect(overshootRight.right).toBe(3);
		expect(overshootRight.left).toBe(3.12);
		expect(overshootRight.spanSlots).toBeCloseTo(0.88, 2);

		const extremeLeft = computeBlobGeometry(
			{ left: -0.4, leftVel: 0, right: -0.35, rightVel: 0, target: 0, direction: -1 },
			4,
		);
		expect(extremeLeft.left).toBe(0);
		expect(extremeLeft.spanSlots).toBeCloseTo(MIN_SPAN_SLOTS, 4);
	});

	it("preserves velocity when retargeted mid-flight", () => {
		let state = retargetBlobState(createBlobState(0), 3);
		for (let i = 0; i < 6; i++) {
			state = stepBlobState(state, 1 / 60).state;
		}
		const prevLeft = state.left;
		const prevLeftVel = state.leftVel;
		const retargeted = retargetBlobState(state, 0);
		expect(retargeted.left).toBe(prevLeft);
		expect(retargeted.leftVel).toBe(prevLeftVel);
		expect(retargeted.direction).toBe(-1);
		expect(retargeted.target).toBe(0);
	});

	it("formats exact CSS positions matching gap-1 equal slots", () => {
		const geo = computeBlobGeometry(createBlobState(0), 4);
		expect(formatBlobStyle(geo, 4)).toBe(
			"left: calc((100% + 0.25rem) * 0.00000); right: calc((100% + 0.25rem) * 0.75000); transform: scaleY(1.0000);",
		);
		const lastGeo = computeBlobGeometry(createBlobState(3), 4);
		expect(formatBlobStyle(lastGeo, 4)).toBe(
			"left: calc((100% + 0.25rem) * 0.75000); right: calc((100% + 0.25rem) * 0.00000); transform: scaleY(1.0000);",
		);
	});

	it("formats vertical CSS positions matching gap-1 equal slots", () => {
		const geo = computeBlobGeometry(createBlobState(0), 4);
		expect(formatBlobStyle(geo, 4, "vertical")).toBe(
			"top: calc((100% + 0.25rem) * 0.00000); bottom: calc((100% + 0.25rem) * 0.75000); transform: scaleX(1.0000);",
		);
		const lastGeo = computeBlobGeometry(createBlobState(3), 4);
		expect(formatBlobStyle(lastGeo, 4, "vertical")).toBe(
			"top: calc((100% + 0.25rem) * 0.75000); bottom: calc((100% + 0.25rem) * 0.00000); transform: scaleX(1.0000);",
		);
	});
});
