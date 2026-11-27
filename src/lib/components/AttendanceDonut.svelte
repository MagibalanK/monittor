<script lang="ts">
	import { tick } from "svelte";
	import { spring } from "svelte/motion";
	import {
		BarChart3,
		ChevronRight,
		Donut,
		ListCollapse,
	} from "lucide-svelte";
	import type { CourseDTO } from "$lib/types";
	import { isDesktopHover } from "$lib/stores/inputMode";
	import { themeMode, userPreferences } from "$lib/stores/preferences";
	import { getThemedCourseColor } from "$lib/utils/constants";
	import CourseIcon from "./CourseIcon.svelte";

	let {
		courses,
		globalStats,
		onSelectCourse,
	}: {
		courses: CourseDTO[];
		globalStats: {
			totalPresent: number;
			totalConducted: number;
			percentage: number;
		};
		onSelectCourse: (course: CourseDTO) => void;
	} = $props();

	let detailedView = $state(false);
	let hoveredCourseId = $state<string | null>(null);
	const isDark = $derived($themeMode === "dark");
	let lockedCourseId = $state<string | null>(null);

	function handleWindowClick(e: MouseEvent) {
		if (!lockedCourseId) return;
		const target = e.target as Element | null;
		if (!target?.closest("[data-donut-arc]")) {
			lockedCourseId = null;
			hoveredCourseId = null;
		}
	}

	// Spring-driven morph progress: 0 = Donut, 1 = Detailed Bars
	const morphSpring = spring(0, {
		stiffness: 0.1,
		damping: 0.85,
		precision: 0.001,
	});

	$effect(() => {
		if ($userPreferences.launchOverviewView === "detailed") {
			detailedView = true;
			morphSpring.set(1, { hard: true });
		}
	});

	let isMorphing = $state(false);

	let containerEl = $state<HTMLDivElement | null>(null);
	let donutWrapperEl = $state<HTMLDivElement | null>(null);
	let donutViewEl = $state<HTMLDivElement | null>(null);
	let detailedViewEl = $state<HTMLDivElement | null>(null);
	let headerOverallEl = $state<HTMLDivElement | null>(null);
	let barRefs = $state<Record<string, HTMLDivElement | null>>({});
	let cardRefs = $state<Record<string, HTMLDivElement | null>>({});
	let legendRefs = $state<Record<string, HTMLElement | null>>({});

	interface Rect {
		x: number;
		y: number;
		w: number;
		h: number;
	}

	let donutOrigin = $state<Rect>({ x: 0, y: 0, w: 260, h: 260 });
	let headerTarget = $state<Rect>({ x: 0, y: 0, w: 180, h: 52 });
	let barTargets = $state<Record<string, Rect>>({});
	let cardTargets = $state<Record<string, Rect>>({});
	let legendTargets = $state<Record<string, Rect>>({});
	let donutBoxH = $state(0);
	let detailedBoxH = $state(0);
	let cardPadTarget = $state<{ top: number; left: number }>({
		top: 16,
		left: 16,
	});

	function measureMorphTargets() {
		if (!containerEl) return;
		const cRect = containerEl.getBoundingClientRect();

		if (donutViewEl) {
			const h = donutViewEl.getBoundingClientRect().height;
			if (h > 0) donutBoxH = h;
		}
		if (detailedViewEl) {
			const headerH = headerOverallEl
				? headerOverallEl.getBoundingClientRect().height + 16
				: 0;
			const h = headerH + detailedViewEl.getBoundingClientRect().height;
			if (h > 0) detailedBoxH = h;
		}

		if (donutWrapperEl) {
			const dRect = donutWrapperEl.getBoundingClientRect();
			donutOrigin = {
				x: dRect.left - cRect.left,
				y: dRect.top - cRect.top,
				w: dRect.width,
				h: dRect.height,
			};
		}

		if (headerOverallEl) {
			const hRect = headerOverallEl.getBoundingClientRect();
			headerTarget = {
				x: hRect.left - cRect.left,
				y: hRect.top - cRect.top,
				w: hRect.width,
				h: hRect.height,
			};
		}

		const nextBars: Record<string, Rect> = {};
		const nextCards: Record<string, Rect> = {};
		const nextLegends: Record<string, Rect> = {};
		for (const c of courses) {
			const bEl = barRefs[c.id];
			if (bEl) {
				const r = bEl.getBoundingClientRect();
				nextBars[c.id] = {
					x: r.left - cRect.left,
					y: r.top - cRect.top,
					w: r.width,
					h: r.height,
				};
			}
			const cardEl = cardRefs[c.id];
			if (cardEl) {
				const r = cardEl.getBoundingClientRect();
				if (Object.keys(nextCards).length === 0 && typeof window !== "undefined") {
					const cs = getComputedStyle(cardEl);
					cardPadTarget = {
						top: parseFloat(cs.paddingTop) || 14,
						left: parseFloat(cs.paddingLeft) || 14,
					};
				}
				nextCards[c.id] = {
					x: r.left - cRect.left,
					y: r.top - cRect.top,
					w: r.width,
					h: r.height,
				};
			}
			const lEl = legendRefs[c.id];
			if (lEl) {
				const r = lEl.getBoundingClientRect();
				nextLegends[c.id] = {
					x: r.left - cRect.left,
					y: r.top - cRect.top,
					w: r.width,
					h: r.height,
				};
			}
		}
		if (Object.keys(nextBars).length > 0) barTargets = nextBars;
		if (Object.keys(nextCards).length > 0) cardTargets = nextCards;
		if (Object.keys(nextLegends).length > 0) legendTargets = nextLegends;
	}

	let morphToken = 0;

	async function toggleView() {
		const token = ++morphToken;
		hoveredCourseId = null;
		measureMorphTargets();
		detailedView = !detailedView;
		isMorphing = true;
		await tick();
		measureMorphTargets();
		await morphSpring.set(detailedView ? 1 : 0);
		if (token === morphToken) {
			isMorphing = false;
		}
	}

	// Donut SVG constants
	const SIZE = 260;
	const CX = 130;
	const CY = 130;
	const R = 94;
	const STROKE_W = 34;
	const R_OUT = R + STROKE_W / 2;
	const R_IN = R - STROKE_W / 2;
	const R_CAP = STROKE_W / 2;
	const ARC_BORDER_W = 1.5;

	interface ArcGeometry {
		full: string;
		rimPath: string;
		convexCap: string;
		concaveCap: string;
	}

	function buildArcGeometry(
		startAngle: number,
		endAngle: number,
		convexStart = false,
	): ArcGeometry {
		const span = endAngle - startAngle;
		if (span <= 0.0001) {
			return {
				full: "",
				rimPath: "",
				convexCap: "",
				concaveCap: "",
			};
		}
		if (span >= Math.PI * 2 - 0.0001) {
			const full = [
				`M ${CX} ${CY - R_OUT}`,
				`A ${R_OUT} ${R_OUT} 0 1 1 ${CX} ${CY + R_OUT}`,
				`A ${R_OUT} ${R_OUT} 0 1 1 ${CX} ${CY - R_OUT}`,
				"Z",
				`M ${CX} ${CY - R_IN}`,
				`A ${R_IN} ${R_IN} 0 1 0 ${CX} ${CY + R_IN}`,
				`A ${R_IN} ${R_IN} 0 1 0 ${CX} ${CY - R_IN}`,
				"Z",
			].join(" ");
			return {
				full,
				rimPath: full,
				convexCap: "",
				concaveCap: "",
			};
		}

		const largeArc = span > Math.PI ? 1 : 0;
		const s1 = Math.sin(startAngle);
		const c1 = Math.cos(startAngle);
		const s2 = Math.sin(endAngle);
		const c2 = Math.cos(endAngle);

		const x1Out = CX + R_OUT * s1;
		const y1Out = CY - R_OUT * c1;
		const x2Out = CX + R_OUT * s2;
		const y2Out = CY - R_OUT * c2;
		const x2In = CX + R_IN * s2;
		const y2In = CY - R_IN * c2;
		const x1In = CX + R_IN * s1;
		const y1In = CY - R_IN * c1;

		// sweep=0 curves clockwise (concave pocket fitting under the previous arc's convex ending);
		// sweep=1 bulges outward for a rounded pill start (single partial arc).
		const startSweep = convexStart ? 1 : 0;

		// Split unlocked borders into rims + convex cap so every arc's convex end sits over the next arc's start like dominos
		const stubAngle = Math.min(span * 0.35, 0.04);
		const stubStartAngle = endAngle - stubAngle;
		const rimEndAngle = Math.min(endAngle, stubStartAngle + 0.003);
		const rimLargeArc = rimEndAngle - startAngle > Math.PI ? 1 : 0;

		const sStub = Math.sin(stubStartAngle);
		const cStub = Math.cos(stubStartAngle);
		const xStubOut = CX + R_OUT * sStub;
		const yStubOut = CY - R_OUT * cStub;
		const xStubIn = CX + R_IN * sStub;
		const yStubIn = CY - R_IN * cStub;

		const sRim = Math.sin(rimEndAngle);
		const cRim = Math.cos(rimEndAngle);
		const xRimOut = CX + R_OUT * sRim;
		const yRimOut = CY - R_OUT * cRim;
		const xRimIn = CX + R_IN * sRim;
		const yRimIn = CY - R_IN * cRim;

		const rimPath = [
			`M ${x1Out.toFixed(2)} ${y1Out.toFixed(2)}`,
			`A ${R_OUT} ${R_OUT} 0 ${rimLargeArc} 1 ${xRimOut.toFixed(2)} ${yRimOut.toFixed(2)}`,
			`M ${xRimIn.toFixed(2)} ${yRimIn.toFixed(2)}`,
			`A ${R_IN} ${R_IN} 0 ${rimLargeArc} 0 ${x1In.toFixed(2)} ${y1In.toFixed(2)}`,
		].join(" ");

		const convexCap = [
			`M ${xStubOut.toFixed(2)} ${yStubOut.toFixed(2)}`,
			`A ${R_OUT} ${R_OUT} 0 0 1 ${x2Out.toFixed(2)} ${y2Out.toFixed(2)}`,
			`A ${R_CAP} ${R_CAP} 0 0 1 ${x2In.toFixed(2)} ${y2In.toFixed(2)}`,
			`A ${R_IN} ${R_IN} 0 0 0 ${xStubIn.toFixed(2)} ${yStubIn.toFixed(2)}`,
		].join(" ");

		const concaveCap = [
			`M ${x1In.toFixed(2)} ${y1In.toFixed(2)}`,
			`A ${R_CAP} ${R_CAP} 0 0 ${startSweep} ${x1Out.toFixed(2)} ${y1Out.toFixed(2)}`,
		].join(" ");

		const full = [
			`M ${x1Out.toFixed(2)} ${y1Out.toFixed(2)}`,
			`A ${R_OUT} ${R_OUT} 0 ${largeArc} 1 ${x2Out.toFixed(2)} ${y2Out.toFixed(2)}`,
			`A ${R_CAP} ${R_CAP} 0 0 1 ${x2In.toFixed(2)} ${y2In.toFixed(2)}`,
			`A ${R_IN} ${R_IN} 0 ${largeArc} 0 ${x1In.toFixed(2)} ${y1In.toFixed(2)}`,
			`A ${R_CAP} ${R_CAP} 0 0 ${startSweep} ${x1Out.toFixed(2)} ${y1Out.toFixed(2)}`,
			"Z",
		].join(" ");

		return { full, rimPath, convexCap, concaveCap };
	}

	function buildMorphedArcToBarParts(
		startAngle: number,
		endAngle: number,
		bar: Rect,
		t: number,
		maxFraction = 1,
	): { full: string; rimBorder: string; convexCap: string; startCap: string } {
		const span0 = endAngle - startAngle;
		if (span0 <= 0.0001 || maxFraction <= 0.0001) {
			return { full: "", rimBorder: "", convexCap: "", startCap: "" };
		}

		const STEPS = 16;
		// Inset by half the target stroke width (1.5 / 2 = 0.75) so centered SVG stroke aligns with CSS border-box (bar.h)
		const barCapR = Math.max(1, (bar.h - 1.5) / 2);
		const h = (STROKE_W / 2) * (1 - t) + barCapR * t;
		const midAngle = (startAngle + endAngle) / 2;
		// Wrap midpoint tangent angle into [-π, π] so every arc rotates smoothly to horizontal (0) without flipping
		let wrappedMid = ((midAngle + Math.PI) % (Math.PI * 2)) - Math.PI;
		if (wrappedMid < -Math.PI) wrappedMid += Math.PI * 2;

		const midX0 = donutOrigin.x + CX + R * Math.sin(midAngle);
		const midY0 = donutOrigin.y + CY - R * Math.cos(midAngle);
		const midX1 = bar.x + bar.w / 2;
		const midY1 = bar.y + bar.h / 2;

		const curMidX = midX0 * (1 - t) + midX1 * t;
		const curMidY = midY0 * (1 - t) + midY1 * t;
		const curMidRot = wrappedMid * (1 - t);
		const sinRot = Math.sin(curMidRot);
		const cosRot = Math.cos(curMidRot);

		// At t=1, semicircular end caps add bar.h total width, so centerline spans bar.w - bar.h.
		// To match CSS `width: {maxFraction*100}%` rounded-full right edge (and not overshoot by (1-maxFraction)*bar.h),
		// target the bar centerline fraction where leftEdge..rightEdge = maxFraction * bar.w.
		const barCenterLen = Math.max(0, bar.w - bar.h);
		const targetBarFrac =
			barCenterLen > 0
				? Math.max(0, (maxFraction * bar.w - bar.h) / barCenterLen)
				: 0;
		const effectiveFrac = maxFraction * (1 - t) + targetBarFrac * t;
		const len0 = R * span0;
		const curLen = len0 * (1 - t) + barCenterLen * t;
		const curSpan = span0 * (1 - t);

		const outerPts: string[] = [];
		const innerPts: string[] = [];
		let startCenterPx = 0;
		let startCenterPy = 0;
		let startNx = 0;
		let startNy = 0;

		for (let i = 0; i <= STEPS; i++) {
			const u = (i / STEPS) * effectiveFrac;
			const offsetFrac = u - 0.5;
			const delta = offsetFrac * curSpan;

			let lx: number;
			let ly: number;
			if (Math.abs(curSpan) > 0.004) {
				const curR = curLen / curSpan;
				lx = curR * Math.sin(delta);
				ly = curR * (1 - Math.cos(delta));
			} else {
				const s = offsetFrac * curLen;
				lx = s;
				ly = 0.5 * s * delta;
			}

			const px = curMidX + lx * cosRot - ly * sinRot;
			const py = curMidY + lx * sinRot + ly * cosRot;

			const totalAng = curMidRot + delta;
			const nx = Math.sin(totalAng);
			const ny = -Math.cos(totalAng);

			if (i === 0) {
				startCenterPx = px;
				startCenterPy = py;
				startNx = nx;
				startNy = ny;
			}

			outerPts.push(
				`${(px + nx * h).toFixed(2)} ${(py + ny * h).toFixed(2)}`,
			);
			innerPts.unshift(
				`${(px - nx * h).toFixed(2)} ${(py - ny * h).toFixed(2)}`,
			);
		}

		// Smoothly morph start cap from concave pocket (t=0) to convex rounded bar cap (t=1)
		const startTx = -startNy;
		const startTy = startNx;
		const capBulge = 2 * t - 1;
		const startCapPts: string[] = [];
		for (let k = 1; k < 6; k++) {
			const a = -Math.PI / 2 + (k / 6) * Math.PI;
			const rad = Math.sin(a) * h;
			const tang = Math.cos(a) * h * capBulge;
			startCapPts.push(
				`L ${(startCenterPx + startNx * rad - startTx * tang).toFixed(2)} ${(startCenterPy + startNy * rad - startTy * tang).toFixed(2)}`,
			);
		}

		const firstOut = outerPts[0];
		const firstIn = innerPts[0];
		const lastIn = innerPts[innerPts.length - 1];
		const stubOut = outerPts[outerPts.length - 2];
		const endOut = outerPts[outerPts.length - 1];
		const stubIn = innerPts[1];

		const rimBorder = [
			`M ${firstOut}`,
			...outerPts.slice(1, -1).map((p) => `L ${p}`),
			`M ${stubIn}`,
			...innerPts.slice(2).map((p) => `L ${p}`),
		].join(" ");

		const convexCap = [
			`M ${stubOut}`,
			`L ${endOut}`,
			`A ${h.toFixed(2)} ${h.toFixed(2)} 0 0 1 ${firstIn}`,
			`L ${stubIn}`,
		].join(" ");

		const startCap = [
			`M ${lastIn}`,
			...startCapPts,
			`L ${firstOut}`,
		].join(" ");

		const full = [
			`M ${firstOut}`,
			...outerPts.slice(1).map((p) => `L ${p}`),
			`A ${h.toFixed(2)} ${h.toFixed(2)} 0 0 1 ${firstIn}`,
			...innerPts.slice(1).map((p) => `L ${p}`),
			...startCapPts,
			"Z",
		].join(" ");

		return { full, rimBorder, convexCap, startCap };
	}

	interface DonutSegment {
		course: CourseDTO;
		prevCourse: CourseDTO;
		startAngle: number;
		endAngle: number;
		odEnd: number;
		attEnd: number;
		hasOd: boolean;
		hasAtt: boolean;
		trackPath: string;
		rimPath: string;
		convexCap: string;
		concavePath: string;
		odPath: string;
		attendedPath: string;
	}

	const donutSegments = $derived.by((): DonutSegment[] => {
		if (courses.length === 0) return [];

		const totalAllConducted = courses.reduce(
			(acc, c) => acc + c.stats.totalConducted,
			0,
		);
		const activeCourses =
			totalAllConducted > 0
				? courses.filter((c) => c.stats.totalConducted > 0)
				: courses;

		const numCourses = activeCourses.length;
		if (numCourses === 0) return [];

		const FULL_CIRCLE = Math.PI * 2;
		const minSpan = numCourses > 1 ? 0.18 : FULL_CIRCLE;
		const remainingSpan = Math.max(0, FULL_CIRCLE - numCourses * minSpan);

		let cursor = 0;

		return activeCourses.map((course, idx) => {
			const span =
				numCourses > 1
					? minSpan +
						(totalAllConducted > 0
							? course.stats.totalConducted / totalAllConducted
							: 1 / numCourses) *
							remainingSpan
					: FULL_CIRCLE;

			const startAngle = cursor;
			const endAngle =
				idx === numCourses - 1 ? FULL_CIRCLE : cursor + span;
			cursor = endAngle;

			let attendedRatio = 0;
			let odPlusAttendedRatio = 0;
			if (course.stats.totalConducted > 0) {
				attendedRatio =
					course.stats.attended / course.stats.totalConducted;
				odPlusAttendedRatio =
					(course.stats.attended + course.stats.od) /
					course.stats.totalConducted;
			}

			const actualSpan = endAngle - startAngle;
			const convexStart = numCourses === 1;

			const odEnd =
				startAngle + actualSpan * Math.min(1, odPlusAttendedRatio);
			const attEnd = startAngle + actualSpan * Math.min(1, attendedRatio);

			const prevCourse =
				activeCourses[(idx - 1 + numCourses) % numCourses];
			const trackGeo = buildArcGeometry(
				startAngle,
				endAngle,
				convexStart,
			);

			return {
				course,
				prevCourse,
				startAngle,
				endAngle,
				odEnd,
				attEnd,
				hasOd: course.stats.od > 0 && odPlusAttendedRatio > 0.001,
				hasAtt: attendedRatio > 0.001,
				trackPath: trackGeo.full,
				rimPath: trackGeo.rimPath,
				convexCap: trackGeo.convexCap,
				concavePath: trackGeo.concaveCap,
				odPath:
					course.stats.od > 0 && odPlusAttendedRatio > 0.001
						? buildArcGeometry(startAngle, odEnd, convexStart).full
						: "",
				attendedPath:
					attendedRatio > 0.001
						? buildArcGeometry(startAngle, attEnd, convexStart).full
						: "",
			};
		});
	});

	interface MorphRenderItem {
		seg: DonutSegment;
		bar: Rect;
		courseColor: string;
		fullPath: string;
		rimBorderPath: string;
		convexCapPath: string;
		startCapPath: string;
		odPath: string;
		attendedPath: string;
	}

	function buildMorphRenderItems(t: number): MorphRenderItem[] {
		const items: MorphRenderItem[] = [];
		for (const seg of donutSegments) {
			const bar = barTargets[seg.course.id];
			if (!bar) continue;
			const conducted = seg.course.stats.totalConducted;
			const attRatio =
				conducted > 0
					? Math.min(1, seg.course.stats.attended / conducted)
					: 0;
			const odRatio =
				conducted > 0
					? Math.min(
							1,
							(seg.course.stats.attended + seg.course.stats.od) /
								conducted,
						)
					: 0;
			const trackParts = buildMorphedArcToBarParts(
				seg.startAngle,
				seg.endAngle,
				bar,
				t,
				1,
			);
			items.push({
				seg,
				bar,
				courseColor: getThemedCourseColor(seg.course.color, isDark),
				fullPath: trackParts.full,
				rimBorderPath: trackParts.rimBorder,
				convexCapPath: trackParts.convexCap,
				startCapPath: trackParts.startCap,
				odPath: seg.hasOd
					? buildMorphedArcToBarParts(
							seg.startAngle,
							seg.endAngle,
							bar,
							t,
							odRatio,
						).full
					: "",
				attendedPath: seg.hasAtt
					? buildMorphedArcToBarParts(
							seg.startAngle,
							seg.endAngle,
							bar,
							t,
							attRatio,
						).full
					: "",
			});
		}
		return items;
	}

	const effectiveHoveredId = $derived(
		$isDesktopHover && !lockedCourseId ? hoveredCourseId : null,
	);
	const topCourseId = $derived(lockedCourseId ?? effectiveHoveredId);
	const unlockedDonutSegments = $derived(
		topCourseId
			? donutSegments.filter((s) => s.course.id !== topCourseId)
			: donutSegments,
	);
	const topDonutSegment = $derived(
		topCourseId
			? (donutSegments.find((s) => s.course.id === topCourseId) ?? null)
			: null,
	);

	const curHeight = $derived(
		isMorphing && donutBoxH > 0 && detailedBoxH > 0
			? donutBoxH * (1 - $morphSpring) + detailedBoxH * $morphSpring
			: null,
	);

	function getBarPercents(course: CourseDTO): {
		attendedPct: number;
		odTotalPct: number;
	} {
		const conducted = course.stats.totalConducted;
		if (conducted <= 0) return { attendedPct: 0, odTotalPct: 0 };
		const attendedPct = Math.min(
			100,
			(course.stats.attended / conducted) * 100,
		);
		const odTotalPct = Math.min(
			100,
			((course.stats.attended + course.stats.od) / conducted) * 100,
		);
		return { attendedPct, odTotalPct };
	}

	const activeCourseId = $derived(lockedCourseId ?? effectiveHoveredId);
	const activeCourse = $derived(
		activeCourseId
			? (courses.find((c) => c.id === activeCourseId) ?? null)
			: null,
	);
</script>

<svelte:window onclick={handleWindowClick} />

{#snippet donutArcFills(seg: DonutSegment, courseColor: string)}
	<!-- 1. Gray Background Layer (Absent / No-data) -->
	<path
		d={seg.trackPath}
		fill={isDark ? "#31384E" : "#E5E7EB"}
		fill-rule="evenodd"
	/>

	<!-- 2. OD Layer (Pastel Color @ Reduced Opacity) -->
	{#if seg.odPath}
		<path
			d={seg.odPath}
			fill={courseColor}
			fill-opacity="0.45"
			fill-rule="evenodd"
			class="pointer-events-none"
		/>
	{/if}

	<!-- 3. Attended Layer (Solid Pastel Color) -->
	{#if seg.attendedPath}
		<path
			d={seg.attendedPath}
			fill={courseColor}
			fill-rule="evenodd"
		/>
	{/if}
{/snippet}

{#snippet courseBunksSummary(course: CourseDTO)}
	<div>
		{#if course.stats.totalConducted === 0}
			<span class="text-xs font-semibold text-gray-500">
				No classes yet ✌😔
			</span>
		{:else if course.stats.bunks.type === "bunks_left"}
			<span class="text-xs font-extrabold text-emerald-700">
				Bunks left: {course.stats.bunks.count}
			</span>
		{:else if course.stats.bunks.impossible}
			<span class="text-xs font-extrabold text-rose-700">
				Cannot reach {course.threshold}%
			</span>
		{:else}
			<span class="text-xs font-extrabold text-rose-700">
				To recover: {course.stats.bunks.count}
			</span>
		{/if}
	</div>
{/snippet}

{#snippet legendBottomBar(course: CourseDTO, opacity = 1)}
	{@const courseColor = getThemedCourseColor(course.color, isDark)}
	{@const { attendedPct, odTotalPct } = getBarPercents(course)}
	<span
		class="absolute inset-x-0 bottom-0 h-1 bg-gray-200 pointer-events-none overflow-hidden"
		style="opacity: {opacity};"
		aria-hidden="true"
	>
		<span
			class="block absolute inset-y-0 left-0 rounded-r-full transition-[width] duration-300"
			style="width: {odTotalPct}%; background-color: {courseColor}; opacity: 0.45;"
		></span>
		<span
			class="block absolute inset-y-0 left-0 rounded-r-full transition-[width] duration-300"
			style="width: {attendedPct}%; background-color: {courseColor};"
		></span>
		<span
			class="block absolute inset-y-0 w-0.5 bg-gray-900/70"
			style="left: {course.threshold}%;"
		></span>
	</span>
{/snippet}

<section class="space-y-2.5">
	<div class="flex flex-wrap items-center justify-between gap-3 px-0.5">
		<h2
			class="text-lg font-extrabold tracking-tight text-gray-900 leading-tight"
		>
			Attendance Overview
		</h2>

		{#if courses.length > 0}
			<button
				type="button"
				onclick={toggleView}
				class="paper-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-[#F5F3FF] text-xs font-extrabold text-gray-900"
			>
				{#if detailedView}
					<Donut class="w-3.5 h-3.5" /> Donut
				{:else}
					<ListCollapse class="w-3.5 h-3.5" /> Detailed
				{/if}
			</button>
		{/if}
	</div>

	<div
		bind:this={containerEl}
		class="relative"
		style={curHeight !== null ? `height: ${curHeight.toFixed(1)}px;` : ""}
	>
		{#if isMorphing && courses.length > 0}
			{@const t = Math.min(1, Math.max(0, $morphSpring))}
			{@const startCx = donutOrigin.x + CX}
			{@const startCy = donutOrigin.y + CY}
			{@const ox = startCx * (1 - t) + headerTarget.x * t}
			{@const oy = startCy * (1 - t) + headerTarget.y * t}
			{@const borderW = ARC_BORDER_W * (1 - t) + 1.5 * t}

			<!-- Morphing Overall % Display (Donut Center <-> Detailed Header) -->
			<div
				class="absolute z-30 pointer-events-none whitespace-nowrap"
				style="left: {ox}px; top: {oy}px; transform: translate({-50 *
					(1 - t)}%, {-50 * (1 - t)}%);"
			>
				<div class="relative h-4">
					<p
						class="text-[11px] font-bold uppercase tracking-wider text-gray-500 absolute top-0 whitespace-nowrap"
						style="left: {(1 - t) *
							50}%; transform: translateX({-50 * (1 - t)}%);"
					>
						{t < 0.5 ? "Overall" : "Overall Attendance"}
					</p>
				</div>
				<div class="relative inline-flex items-baseline">
					<span
						class="text-3xl font-extrabold font-mono-num text-gray-900"
					>
						{globalStats.percentage.toFixed(1)}%
					</span>
					<span
						class="text-xs font-mono-num font-bold text-gray-600 absolute left-full bottom-1 ml-2 whitespace-nowrap"
						style="opacity: {Math.max(0, (t - 0.45) / 0.45)};"
					>
						{globalStats.totalPresent} / {globalStats.totalConducted}
						classes
					</span>
				</div>
				<p
					class="text-[11px] font-mono-num font-bold text-gray-600 text-center"
					style="opacity: {Math.max(0, 1 - t * 2.2)};"
				>
					{globalStats.totalPresent} / {globalStats.totalConducted}
				</p>
			</div>

			<!-- Morphing Course Cards (Legend Pill <-> Detailed View Box) -->
			{@const morphDetailOpacity = Math.max(0, (t - 0.35) / 0.65)}
			{@const legendFadeOut = Math.max(0, 1 - t * 2.4)}
			{#each courses as course (course.id)}
				{@const lRect = legendTargets[course.id]}
				{@const cRect = cardTargets[course.id]}
				{#if lRect && cRect}
					{@const courseColor = getThemedCourseColor(
						course.color,
						isDark,
					)}
					{@const hasDonutArc = donutSegments.some(
						(s) => s.course.id === course.id,
					)}
					{@const { attendedPct, odTotalPct } =
						getBarPercents(course)}
					{@const cx = lRect.x * (1 - t) + cRect.x * t}
					{@const cy = lRect.y * (1 - t) + cRect.y * t}
					{@const cw = lRect.w * (1 - t) + cRect.w * t}
					{@const ch = lRect.h * (1 - t) + cRect.h * t}
					{@const padTop = 8 * (1 - t) + cardPadTarget.top * t}
					{@const padBottom = 10 * (1 - t) + cardPadTarget.top * t}
					{@const padX = 12 * (1 - t) + cardPadTarget.left * t}
					{@const iconSz = 14 + 14 * t}
					{@const iconRad = 6 + 2 * t}
					<div
						class="paper-card-sm absolute z-10 pointer-events-none overflow-hidden flex flex-col justify-start"
						style="left: {cx}px; top: {cy}px; width: {cw}px; height: {ch}px; padding: {padTop}px {padX}px {padBottom}px; gap: {8 *
							t}px;"
					>
						<div
							class="flex items-center justify-between gap-2 w-full shrink-0 relative"
							style="height: {16 + 12 * t}px;"
						>
							<div
								class="flex items-center gap-2 min-w-0 flex-1"
							>
								<span
									class="border border-gray-800 flex items-center justify-center shrink-0"
									style="width: {iconSz}px; height: {iconSz}px; border-radius: {iconRad}px; background-color: {courseColor};"
								>
									<span
										style="opacity: {Math.max(
											0,
											(t - 0.25) / 0.55,
										)};"
									>
										<CourseIcon
											name={course.iconSvg}
											class="w-3.5 h-3.5 text-gray-900"
										/>
									</span>
								</span>
								<span
									class="text-gray-900 truncate min-w-0"
									style="font-size: {12 +
										2 * t}px; line-height: {16 +
										4 * t}px; font-weight: {Math.round(
										700 + 100 * t,
									)};"
								>
									{course.name}
								</span>
								<span
									class="text-xs font-mono-num font-extrabold px-2 py-0.5 rounded-md border border-gray-800 shrink-0 {course
										.stats.totalConducted > 0 &&
									course.stats.percentage < course.threshold
										? 'bg-[#FDA4AF] text-rose-950'
										: 'bg-white text-gray-900'}"
									style="opacity: {morphDetailOpacity};"
								>
									{course.stats.percentage.toFixed(1)}%
								</span>
							</div>

							<div
								class="text-xs font-mono-num font-bold text-gray-700 shrink-0"
								style="opacity: {morphDetailOpacity};"
							>
								<span
									>{course.stats.totalPresent} / {course.stats
										.totalConducted}</span
								>
							</div>

							{#if legendFadeOut > 0.005}
								<div
									class="absolute inset-0 flex items-center justify-between gap-2 pointer-events-none"
									style="opacity: {legendFadeOut};"
								>
									<div
										class="flex items-center gap-2 min-w-0 flex-1 overflow-hidden"
										style="padding-left: {iconSz + 8}px;"
									>
										<span
											class="text-xs font-bold text-transparent truncate select-none"
											>{course.name}</span
										>
										<span
											class="inline-flex items-center gap-1.5 text-[11px] font-mono-num font-bold text-gray-500 shrink-0"
										>
											<span
												>{course.stats.totalPresent}/{course
													.stats
													.totalConducted}</span
											>
											{#if course.stats.totalConducted > 0}
												{#if course.stats.bunks.type === "bunks_left"}
													<span
														class="font-sans font-extrabold text-emerald-700"
													>
														• Bunks: {course.stats
															.bunks.count}
													</span>
												{:else if course.stats.bunks.impossible}
													<span
														class="font-sans font-extrabold text-rose-700"
													>
														• Cannot reach {course.threshold}%
													</span>
												{:else}
													<span
														class="font-sans font-extrabold text-rose-700"
													>
														• Recover: {course.stats
															.bunks.count}
													</span>
												{/if}
											{/if}
										</span>
									</div>
									<span
										class="text-xs font-mono-num font-extrabold text-gray-800 shrink-0"
									>
										{course.stats.percentage.toFixed(0)}%
									</span>
								</div>
							{/if}
						</div>

						<div
							class="relative h-4 w-full rounded-full bg-gray-200 border-[1.5px] border-gray-800 overflow-hidden shrink-0"
							style="opacity: {hasDonutArc ? 0 : morphDetailOpacity};"
						>
							{#if !hasDonutArc}
								<div
									class="absolute inset-y-0 left-0 rounded-full"
									style="width: {odTotalPct}%; background-color: {courseColor}; opacity: 0.45;"
								></div>
								<div
									class="absolute inset-y-0 left-0 rounded-full"
									style="width: {attendedPct}%; background-color: {courseColor};"
								></div>
								<div
									class="absolute inset-y-0 w-0.5 bg-gray-900/70"
									style="left: {course.threshold}%;"
								></div>
							{/if}
						</div>

						<div
							class="flex items-center justify-between gap-2 pt-0.5 w-full shrink-0"
							style="opacity: {morphDetailOpacity};"
						>
							{@render courseBunksSummary(course)}
							<ChevronRight
								class="w-4 h-4 text-gray-600 shrink-0"
							/>
						</div>

						{@render legendBottomBar(course, legendFadeOut)}
					</div>
				{/if}
			{/each}

			<!-- Morphing Arcs <-> Horizontal Bars SVG Overlay -->
			{@const morphItems = buildMorphRenderItems(t)}
			{@const startCapOpacity = Math.min(1, t / 0.25)}
			{@const thresholdOpacity = Math.max(0, (t - 0.65) / 0.35)}
			<svg
				class="absolute inset-0 w-full h-full pointer-events-none overflow-visible z-20"
			>
				<defs>
					{#each morphItems as item (item.seg.course.id)}
						<clipPath id="morph-clip-{item.seg.course.id}">
							<path d={item.fullPath} />
						</clipPath>
					{/each}
				</defs>
				<g>
					{#each morphItems as item (item.seg.course.id)}
						<path
							d={item.fullPath}
							fill={isDark ? "#31384E" : "#E5E7EB"}
						/>
						<g clip-path="url(#morph-clip-{item.seg.course.id})">
							{#if item.odPath}
								<path
									d={item.odPath}
									fill={item.courseColor}
									fill-opacity="0.45"
								/>
							{/if}
							{#if item.attendedPath}
								<path
									d={item.attendedPath}
									fill={item.courseColor}
								/>
							{/if}
						</g>
					{/each}
				</g>
				<g>
					{#each morphItems as item (item.seg.course.id)}
						<path
							d={item.rimBorderPath}
							fill="none"
							stroke={item.courseColor}
							stroke-width={borderW}
							stroke-linecap="butt"
						/>
						{#if item.startCapPath && startCapOpacity > 0.001}
							<path
								d={item.startCapPath}
								fill="none"
								stroke={item.courseColor}
								stroke-opacity={startCapOpacity}
								stroke-width={borderW}
								stroke-linejoin="round"
								stroke-linecap="butt"
							/>
						{/if}
					{/each}
					{#each morphItems as item (item.seg.course.id)}
						<path
							d={item.convexCapPath}
							fill="none"
							stroke={item.courseColor}
							stroke-width={borderW}
							stroke-linejoin="round"
							stroke-linecap="butt"
						/>
					{/each}
					{#if t > 0.001}
						{#each morphItems as item (item.seg.course.id)}
							<path
								d={item.fullPath}
								fill="none"
								stroke={isDark ? "#47506A" : "#1f2937"}
								stroke-opacity={t}
								stroke-width={borderW}
								stroke-linejoin="round"
							/>
						{/each}
					{/if}
					{#if thresholdOpacity > 0.001}
						{#each morphItems as item (item.seg.course.id)}
							<rect
								x={item.bar.x +
									1.5 +
									(item.seg.course.threshold / 100) *
										Math.max(0, item.bar.w - 3)}
								y={item.bar.y + 1.5}
								width="2"
								height={Math.max(0, item.bar.h - 3)}
								fill={isDark
									? "rgba(241, 245, 249, 0.85)"
									: "rgba(17, 24, 39, 0.7)"}
								opacity={thresholdOpacity}
							/>
						{/each}
					{/if}
				</g>
			</svg>
		{/if}

		{#if detailedView && courses.length > 0}
			<div
				bind:this={headerOverallEl}
				class="mb-4 pb-3 border-b border-dashed border-gray-300"
				style="opacity: {isMorphing ? 0 : 1};"
			>
				<button
					type="button"
					onclick={toggleView}
					class="block w-full text-left cursor-pointer focus:outline-none"
					aria-label="Switch back to donut chart"
				>
					<p
						class="text-[11px] font-bold uppercase tracking-wider text-gray-500"
					>
						Overall Attendance
					</p>
					<div class="flex items-baseline gap-2">
						<span
							class="text-3xl font-extrabold font-mono-num text-gray-900"
						>
							{globalStats.percentage.toFixed(1)}%
						</span>
						<span
							class="text-xs font-mono-num font-bold text-gray-600"
						>
							{globalStats.totalPresent} / {globalStats.totalConducted}
							classes
						</span>
					</div>
				</button>
			</div>
		{/if}

		{#if courses.length === 0}
			<div
				class="rounded-xl border border-dashed border-gray-300 bg-[#FAF6EE] p-8 text-center"
			>
				<p class="text-xs font-bold text-gray-600">
					Add courses in your active semester to see attendance charts
				</p>
			</div>
		{:else if !detailedView}
			<!-- Single-Circle Donut Chart -->
			<div
				bind:this={donutViewEl}
				class="flex flex-col md:flex-row items-center justify-center gap-6 md:gap-10 py-2"
				style="opacity: {isMorphing ? 0 : 1};"
			>
				<div
					bind:this={donutWrapperEl}
					class="relative group focus:outline-none"
				>
					<svg
						width={SIZE}
						height={SIZE}
						viewBox="0 0 {SIZE} {SIZE}"
						class="overflow-visible"
					>
						<!-- Layer 1: Unlocked segment fills -->
						<g class="pointer-events-none">
							{#each unlockedDonutSegments as seg (seg.course.id)}
								{@render donutArcFills(
									seg,
									getThemedCourseColor(
										seg.course.color,
										isDark,
									),
								)}
							{/each}
						</g>

						<!-- Layer 2A: Unlocked segment outer & inner rims -->
						<g class="pointer-events-none">
							{#each unlockedDonutSegments as seg (seg.course.id)}
								<path
									d={seg.rimPath}
									fill="none"
									stroke={getThemedCourseColor(
										seg.course.color,
										isDark,
									)}
									stroke-width={ARC_BORDER_W}
									stroke-linecap="butt"
								/>
							{/each}
						</g>

						<!-- Layer 2B: Unlocked convex caps drawn over the next segment's start (like dominos) -->
						<g class="pointer-events-none">
							{#each unlockedDonutSegments as seg (seg.course.id)}
								{#if topDonutSegment && seg.prevCourse.id === topDonutSegment.course.id && seg.concavePath}
									<path
										d={seg.concavePath}
										fill="none"
										stroke={getThemedCourseColor(
											seg.prevCourse.color,
											isDark,
										)}
										stroke-width={ARC_BORDER_W}
										stroke-linecap="round"
									/>
								{/if}
								{#if seg.convexCap}
									<path
										d={seg.convexCap}
										fill="none"
										stroke={getThemedCourseColor(
											seg.course.color,
											isDark,
										)}
										stroke-width={ARC_BORDER_W}
										stroke-linejoin="round"
										stroke-linecap="butt"
									/>
								{/if}
							{/each}
						</g>

						<!-- Layer 3: Active hovered or locked segment floats above neighbors & borders -->
						{#if topDonutSegment}
							{@const topColor = getThemedCourseColor(
								topDonutSegment.course.color,
								isDark,
							)}
							{@const isTopLocked =
								lockedCourseId === topDonutSegment.course.id}
							<g
								class="pointer-events-none {isTopLocked
									? 'donut-arc-locked'
									: ''}"
								style={isTopLocked
									? `transform-origin: ${CX}px ${CY}px;`
									: undefined}
							>
								{@render donutArcFills(
									topDonutSegment,
									topColor,
								)}
								<path
									d={topDonutSegment.trackPath}
									fill="none"
									stroke={isDark ? "#FFFFFF" : "#1f2937"}
									stroke-width={ARC_BORDER_W}
									stroke-linejoin="round"
								/>
							</g>
						{/if}

						<!-- Layer 4: Stable hit targets so hover & focus never drop when layering shifts -->
						<g>
							{#each donutSegments as seg (seg.course.id)}
								{@const isLockedHit =
									lockedCourseId === seg.course.id}
								<g
									data-donut-arc
									role="button"
									tabindex="0"
									aria-label="{seg.course
										.name}: {seg.course.stats.percentage.toFixed(
										1,
									)}%"
									class="cursor-pointer focus:outline-none {isLockedHit
										? 'donut-arc-locked'
										: ''}"
									style={isLockedHit
										? `transform-origin: ${CX}px ${CY}px;`
										: undefined}
									onclick={(e) => {
										e.stopPropagation();
										lockedCourseId = seg.course.id;
										hoveredCourseId = null;
									}}
									onkeydown={(e) => {
										if (
											e.key === "Enter" ||
											e.key === " "
										) {
											e.preventDefault();
											e.stopPropagation();
											lockedCourseId = seg.course.id;
											hoveredCourseId = null;
										}
									}}
									onmouseenter={() => {
										if ($isDesktopHover && !lockedCourseId) {
											hoveredCourseId = seg.course.id;
										}
									}}
									onmouseleave={() => {
										if (
											$isDesktopHover &&
											hoveredCourseId === seg.course.id
										) {
											hoveredCourseId = null;
										}
									}}
								>
									<path
										d={seg.trackPath}
										fill="transparent"
										fill-rule="evenodd"
									/>
								</g>
							{/each}
						</g>
					</svg>

					<!-- Center Readout -->
					<div
						class="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-center"
					>
						{#if activeCourse}
							<div
								class="flex flex-col items-center justify-center px-8"
							>
								<span
									class="text-[11px] font-bold uppercase tracking-wider text-gray-500 truncate max-w-30"
								>
									{activeCourse.name}
								</span>
								<span
									class="text-3xl font-extrabold font-mono-num text-gray-900 leading-tight"
								>
									{activeCourse.stats.percentage.toFixed(1)}%
								</span>
								<span
									class="text-[11px] font-mono-num font-bold text-gray-600"
								>
									{activeCourse.stats.totalPresent} / {activeCourse
										.stats.totalConducted}
								</span>
							</div>
						{:else}
							<button
								type="button"
								onclick={toggleView}
								class="pointer-events-auto rounded-full flex flex-col items-center justify-center cursor-pointer focus:outline-none px-4"
								style="width: {(R_IN - 1) * 2}px; height: {(R_IN - 1) * 2}px;"
								aria-label="Expand donut chart to detailed course breakdown"
							>
								<span
									class="text-[11px] font-bold uppercase tracking-wider text-gray-500"
								>
									Overall
								</span>
								<span
									class="text-3xl font-extrabold font-mono-num text-gray-900 leading-tight"
								>
									{globalStats.percentage.toFixed(1)}%
								</span>
								<span
									class="text-[11px] font-mono-num font-bold text-gray-600"
								>
									{globalStats.totalPresent} / {globalStats.totalConducted}
								</span>
							</button>
						{/if}
					</div>
				</div>

				<!-- Legend -->
				<div class="w-full max-w-md space-y-3">
					<div class="grid grid-cols-1 gap-0">
						{#each courses as course (course.id)}
							<button
								type="button"
								onmouseenter={() => {
									if ($isDesktopHover && !lockedCourseId) {
										hoveredCourseId = course.id;
									}
								}}
								onmouseleave={() => {
									if (
										$isDesktopHover &&
										hoveredCourseId === course.id
									) {
										hoveredCourseId = null;
									}
								}}
								onclick={() => onSelectCourse(course)}
								class="legend-btn w-full block text-left py-1 first:pt-0 last:pb-0 cursor-pointer"
							>
								<span
									bind:this={legendRefs[course.id]}
									class="legend-card paper-card-sm w-full relative overflow-hidden px-3 pt-2 pb-2.5 flex items-center justify-between gap-2 transition-colors {activeCourseId ===
									course.id
										? 'legend-card-active'
										: ''}"
								>
									<span
										class="flex items-center gap-2 min-w-0"
									>
										<span
											class="w-3.5 h-3.5 rounded-md border border-gray-800 shrink-0"
											style="background-color: {getThemedCourseColor(
												course.color,
												isDark,
											)};"
										></span>
										<span
											class="text-xs font-bold text-gray-900 truncate"
											>{course.name}</span
										>
										<span
											class="inline-flex items-center gap-1.5 text-[11px] font-mono-num font-bold text-gray-500 shrink-0"
										>
											<span
												>{course.stats.totalPresent}/{course
													.stats
													.totalConducted}</span
											>
											{#if course.stats.totalConducted > 0}
												{#if course.stats.bunks.type === "bunks_left"}
													<span
														class="font-sans font-extrabold text-emerald-700"
													>
														• Bunks: {course.stats
															.bunks.count}
													</span>
												{:else if course.stats.bunks.impossible}
													<span
														class="font-sans font-extrabold text-rose-700"
													>
														• Cannot reach {course.threshold}%
													</span>
												{:else}
													<span
														class="font-sans font-extrabold text-rose-700"
													>
														• Recover: {course.stats
															.bunks.count}
													</span>
												{/if}
											{/if}
										</span>
									</span>
									<span
										class="text-xs font-mono-num font-extrabold text-gray-800 shrink-0"
									>
										{course.stats.percentage.toFixed(0)}%
									</span>
									{@render legendBottomBar(course)}
								</span>
							</button>
						{/each}
					</div>
				</div>
			</div>
		{:else}
			<!-- Detailed Morphed Horizontal Bars View -->
			<div
				bind:this={detailedViewEl}
				class="grid grid-cols-1 gap-4 w-full mx-auto {courses.length > 1
					? 'max-w-md md:max-w-[57rem] md:grid-cols-2'
					: 'max-w-md'}"
				style={isMorphing
					? "opacity: 0; pointer-events: none;"
					: undefined}
			>
				{#each courses as course (course.id)}
					{@const courseColor = getThemedCourseColor(
						course.color,
						isDark,
					)}
					{@const { attendedPct, odTotalPct } = getBarPercents(course)}
					<div
						bind:this={cardRefs[course.id]}
						role="button"
						tabindex="0"
						onclick={() => onSelectCourse(course)}
						onkeydown={(e) => {
							if (e.key === "Enter" || e.key === " ") {
								e.preventDefault();
								onSelectCourse(course);
							}
						}}
						class="paper-card-sm w-full max-w-md p-3.5 sm:p-4 hover:bg-[#FAF6EE] cursor-pointer flex flex-col justify-start gap-2 relative"
					>
						<!-- Above Bar: Course Name & Percentage (Left) | Attended / Conducted (Right) -->
						<div class="flex items-center justify-between gap-2">
							<div
								class="flex items-center gap-2 min-w-0 flex-1"
							>
								<span
									class="w-7 h-7 rounded-lg border border-gray-800 flex items-center justify-center shrink-0"
									style="background-color: {courseColor};"
								>
									<CourseIcon
										name={course.iconSvg}
										class="w-3.5 h-3.5 text-gray-900"
									/>
								</span>
								<span
									class="text-sm font-extrabold text-gray-900 truncate min-w-0"
									>{course.name}</span
								>
								<span
									class="text-xs font-mono-num font-extrabold px-2 py-0.5 rounded-md border border-gray-800 shrink-0 {course
										.stats.totalConducted > 0 &&
									course.stats.percentage < course.threshold
										? 'bg-[#FDA4AF] text-rose-950'
										: 'bg-white text-gray-900'}"
								>
									{course.stats.percentage.toFixed(1)}%
								</span>
							</div>

							<div
								class="text-xs font-mono-num font-bold text-gray-700 shrink-0"
							>
								<span
									>{course.stats.totalPresent} / {course.stats
										.totalConducted}</span
								>
							</div>
						</div>

						<!-- Horizontal Layered Progress Bar -->
						<div
							bind:this={barRefs[course.id]}
							class="relative h-4 w-full rounded-full bg-gray-200 border-[1.5px] border-gray-800 overflow-hidden"
						>
							<!-- OD + Attended layer -->
							<div
								class="absolute inset-y-0 left-0 rounded-full transition-[width] duration-300"
								style="width: {odTotalPct}%; background-color: {courseColor}; opacity: 0.45;"
							></div>
							<!-- Solid Attended layer -->
							<div
								class="absolute inset-y-0 left-0 rounded-full transition-[width] duration-300"
								style="width: {attendedPct}%; background-color: {courseColor};"
							></div>
							<!-- Threshold target marker -->
							<div
								class="absolute inset-y-0 w-0.5 bg-gray-900/70 z-30"
								style="left: {course.threshold}%;"
								title="Threshold: {course.threshold}%"
							></div>
						</div>

						<!-- Below Bar: Bunks Left / Classes to Recover (Left) | More Info (Right) -->
						<div
							class="flex items-center justify-between gap-2 pt-0.5"
						>
							{@render courseBunksSummary(course)}

							<ChevronRight
								class="w-4 h-4 text-gray-600 shrink-0"
							/>
						</div>
					</div>
				{/each}
			</div>
		{/if}
	</div>
</section>

<style>
	@keyframes donutArcPop {
		from {
			transform: scale(1);
		}
		to {
			transform: scale(1.06);
		}
	}

	.donut-arc-locked {
		animation: donutArcPop 200ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
	}

	.legend-btn:hover .legend-card,
	.legend-card-active {
		background-color: #faf6ee;
	}

	:global(html.dark) .legend-btn:hover .legend-card,
	:global(html.dark) .legend-card-active {
		background-color: #2c3347;
	}
</style>
