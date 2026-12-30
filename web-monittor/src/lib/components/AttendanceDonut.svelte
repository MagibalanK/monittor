<script lang="ts">
	import { tick } from "svelte";
	import { spring } from "svelte/motion";
	import {
		ChevronRight,
		Donut,
		ListCollapse,
	} from "lucide-svelte";
	import type { CourseDTO } from "$lib/types";
	import { isDesktopHover } from "$lib/stores/inputMode";
	import { resolvedTheme, userPreferences } from "$lib/stores/preferences";
	import { getThemedCourseColor } from "$lib/utils/constants";
	import CourseDayPills from "./CourseDayPills.svelte";
	import CourseIcon from "./CourseIcon.svelte";
	import {
		clamp01,
		interpolateBoxMetric,
		interpolateTextMetric,
		lerp,
		measureBoxMetric,
		measureTextMetric,
		readRelativeRect,
		type CardMetric,
		type OverallMetric,
		type Rect,
		type WeekStatMetric,
	} from "./donutMorph";

	type WeekStatKey = "conducted" | "attended" | "missed";

	let {
		courses,
		globalStats,
		thisWeekStats = { conducted: 0, attended: 0, missed: 0 },
		onSelectCourse,
	}: {
		courses: CourseDTO[];
		globalStats: {
			totalPresent: number;
			totalConducted: number;
			percentage: number;
		};
		thisWeekStats?: {
			conducted: number;
			attended: number;
			missed: number;
		};
		onSelectCourse: (course: CourseDTO) => void;
	} = $props();

	let detailedView = $state(false);
	let hoveredCourseId = $state<string | null>(null);
	const isDark = $derived($resolvedTheme === "dark");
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

	const weekStatItems = $derived.by(
		(): ReadonlyArray<{
			key: WeekStatKey;
			label: string;
			value: number;
			valueClass: string;
		}> => [
			{
				key: "conducted",
				label: "This Week",
				value: thisWeekStats.conducted,
				valueClass: "text-ink",
			},
			{
				key: "attended",
				label: "Attended",
				value: thisWeekStats.attended,
				valueClass: "text-present-text",
			},
			{
				key: "missed",
				label: "Missed",
				value: thisWeekStats.missed,
				valueClass: "text-absent-text",
			},
		],
	);

	let containerEl = $state<HTMLDivElement | null>(null);
	let donutWrapperEl = $state<HTMLDivElement | null>(null);
	let donutViewEl = $state<HTMLDivElement | null>(null);
	let detailedWrapperEl = $state<HTMLDivElement | null>(null);
	let headerOverallEl = $state<HTMLDivElement | null>(null);

	let donutOverallLabelEl = $state<HTMLElement | null>(null);
	let donutOverallPctEl = $state<HTMLElement | null>(null);
	let donutOverallFracEl = $state<HTMLElement | null>(null);
	let detailOverallLabelEl = $state<HTMLElement | null>(null);
	let detailOverallPctEl = $state<HTMLElement | null>(null);
	let detailOverallFracEl = $state<HTMLElement | null>(null);

	let donutWeekLabelEls = $state<Partial<Record<WeekStatKey, HTMLElement | null>>>({});
	let donutWeekValueEls = $state<Partial<Record<WeekStatKey, HTMLElement | null>>>({});
	let detailWeekLabelEls = $state<Partial<Record<WeekStatKey, HTMLElement | null>>>({});
	let detailWeekValueEls = $state<Partial<Record<WeekStatKey, HTMLElement | null>>>({});

	let barRefs = $state<Record<string, HTMLDivElement | null>>({});
	let cardRefs = $state<Record<string, HTMLDivElement | null>>({});
	let cardHeaderRefs = $state<Record<string, HTMLElement | null>>({});
	let cardIconRefs = $state<Record<string, HTMLElement | null>>({});
	let cardNameRefs = $state<Record<string, HTMLElement | null>>({});

	let legendRefs = $state<Record<string, HTMLElement | null>>({});
	let legendHeaderRefs = $state<Record<string, HTMLElement | null>>({});
	let legendIconRefs = $state<Record<string, HTMLElement | null>>({});
	let legendNameRefs = $state<Record<string, HTMLElement | null>>({});

	let donutOrigin = $state<Rect>({ x: 0, y: 0, w: 260, h: 260 });
	let headerTarget = $state<Rect>({ x: 0, y: 0, w: 180, h: 52 });
	let overallOrigin = $state<OverallMetric>({ label: null, pct: null, frac: null });
	let overallTarget = $state<OverallMetric>({ label: null, pct: null, frac: null });
	let weekStatOrigins = $state<Partial<Record<WeekStatKey, WeekStatMetric>>>({});
	let weekStatTargets = $state<Partial<Record<WeekStatKey, WeekStatMetric>>>({});
	let barTargets = $state<Record<string, Rect>>({});
	let barBorderW = $state(1.5);
	let cardMetrics = $state<Record<string, CardMetric>>({});
	let legendMetrics = $state<Record<string, CardMetric>>({});
	let donutBoxH = $state(0);
	let detailedBoxH = $state(0);

	function measureCardMetric(
		boxEl: Element,
		headerEl: Element | null | undefined,
		iconEl: Element | null | undefined,
		nameEl: Element | null | undefined,
		cRect: DOMRectReadOnly,
	): CardMetric {
		const box = measureBoxMetric(boxEl, cRect);
		return {
			box,
			headerHeight: headerEl ? headerEl.getBoundingClientRect().height : 0,
			icon: iconEl ? measureBoxMetric(iconEl, cRect) : null,
			name: nameEl ? measureTextMetric(nameEl, cRect) : null,
		};
	}

	function measureView(view: "donut" | "detailed") {
		if (!containerEl) return;
		const cRect = containerEl.getBoundingClientRect();

		if (view === "donut") {
			if (donutViewEl) {
				const h = donutViewEl.getBoundingClientRect().height;
				if (h > 0) donutBoxH = h;
			}
			if (donutWrapperEl) {
				donutOrigin = readRelativeRect(donutWrapperEl, cRect);
			}
			overallOrigin = {
				label: donutOverallLabelEl ? measureTextMetric(donutOverallLabelEl, cRect) : null,
				pct: donutOverallPctEl ? measureTextMetric(donutOverallPctEl, cRect) : null,
				frac: donutOverallFracEl ? measureTextMetric(donutOverallFracEl, cRect) : null,
			};
			const nextWeekOrigins: Partial<Record<WeekStatKey, WeekStatMetric>> = {};
			for (const stat of weekStatItems) {
				const lEl = donutWeekLabelEls[stat.key];
				const vEl = donutWeekValueEls[stat.key];
				if (lEl && vEl) {
					nextWeekOrigins[stat.key] = {
						label: measureTextMetric(lEl, cRect),
						value: measureTextMetric(vEl, cRect),
					};
				}
			}
			if (Object.keys(nextWeekOrigins).length > 0) {
				weekStatOrigins = nextWeekOrigins;
			}
			const nextLegends: Record<string, CardMetric> = {};
			for (const c of courses) {
				const lEl = legendRefs[c.id];
				if (lEl) {
					nextLegends[c.id] = measureCardMetric(
						lEl,
						legendHeaderRefs[c.id],
						legendIconRefs[c.id],
						legendNameRefs[c.id],
						cRect,
					);
				}
			}
			if (Object.keys(nextLegends).length > 0) legendMetrics = nextLegends;
			return;
		}

		if (detailedWrapperEl) {
			const h = detailedWrapperEl.getBoundingClientRect().height;
			if (h > 0) detailedBoxH = h;
		}
		if (headerOverallEl) {
			headerTarget = readRelativeRect(headerOverallEl, cRect);
		}
		overallTarget = {
			label: detailOverallLabelEl ? measureTextMetric(detailOverallLabelEl, cRect) : null,
			pct: detailOverallPctEl ? measureTextMetric(detailOverallPctEl, cRect) : null,
			frac: detailOverallFracEl ? measureTextMetric(detailOverallFracEl, cRect) : null,
		};
		const nextWeekTargets: Partial<Record<WeekStatKey, WeekStatMetric>> = {};
		for (const stat of weekStatItems) {
			const lEl = detailWeekLabelEls[stat.key];
			const vEl = detailWeekValueEls[stat.key];
			if (lEl && vEl) {
				nextWeekTargets[stat.key] = {
					label: measureTextMetric(lEl, cRect),
					value: measureTextMetric(vEl, cRect),
				};
			}
		}
		if (Object.keys(nextWeekTargets).length > 0) {
			weekStatTargets = nextWeekTargets;
		}
		const nextBars: Record<string, Rect> = {};
		const nextCards: Record<string, CardMetric> = {};
		let measuredBarBorder = false;
		for (const c of courses) {
			const bEl = barRefs[c.id];
			if (bEl) {
				nextBars[c.id] = readRelativeRect(bEl, cRect);
				if (!measuredBarBorder && typeof window !== "undefined") {
					barBorderW = parseFloat(getComputedStyle(bEl).borderTopWidth) || 1.5;
					measuredBarBorder = true;
				}
			}
			const cardEl = cardRefs[c.id];
			if (cardEl) {
				nextCards[c.id] = measureCardMetric(
					cardEl,
					cardHeaderRefs[c.id],
					cardIconRefs[c.id],
					cardNameRefs[c.id],
					cRect,
				);
			}
		}
		if (Object.keys(nextBars).length > 0) barTargets = nextBars;
		if (Object.keys(nextCards).length > 0) cardMetrics = nextCards;
	}

	let morphToken = 0;

	async function toggleView() {
		const token = ++morphToken;
		const wasMorphing = isMorphing;
		const hadActiveCourse = Boolean(lockedCourseId || hoveredCourseId);
		hoveredCourseId = null;
		if (!detailedView && hadActiveCourse) {
			lockedCourseId = null;
			await tick();
		}
		if (!wasMorphing) {
			measureView(detailedView ? "detailed" : "donut");
		}
		detailedView = !detailedView;
		isMorphing = true;
		await tick();
		measureView(detailedView ? "detailed" : "donut");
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

	function buildArcPath(
		startAngle: number,
		endAngle: number,
		convexStart = true,
	): string {
		const span = endAngle - startAngle;
		if (span <= 0.0001) return "";
		if (span >= Math.PI * 2 - 0.0001) {
			return [
				`M ${CX} ${CY - R_OUT}`,
				`A ${R_OUT} ${R_OUT} 0 1 1 ${CX} ${CY + R_OUT}`,
				`A ${R_OUT} ${R_OUT} 0 1 1 ${CX} ${CY - R_OUT}`,
				"Z",
				`M ${CX} ${CY - R_IN}`,
				`A ${R_IN} ${R_IN} 0 1 0 ${CX} ${CY + R_IN}`,
				`A ${R_IN} ${R_IN} 0 1 0 ${CX} ${CY - R_IN}`,
				"Z",
			].join(" ");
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

		// sweep=1 bulges outward for rounded pill starts; sweep=0 matches the visible domino seam for hit targets.
		const startSweep = convexStart ? 1 : 0;

		return [
			`M ${x1Out.toFixed(2)} ${y1Out.toFixed(2)}`,
			`A ${R_OUT} ${R_OUT} 0 ${largeArc} 1 ${x2Out.toFixed(2)} ${y2Out.toFixed(2)}`,
			`A ${R_CAP} ${R_CAP} 0 0 1 ${x2In.toFixed(2)} ${y2In.toFixed(2)}`,
			`A ${R_IN} ${R_IN} 0 ${largeArc} 0 ${x1In.toFixed(2)} ${y1In.toFixed(2)}`,
			`A ${R_CAP} ${R_CAP} 0 0 ${startSweep} ${x1Out.toFixed(2)} ${y1Out.toFixed(2)}`,
			"Z",
		].join(" ");
	}

	function buildWedgeClipPath(startAngle: number, endAngle: number): string {
		const span = endAngle - startAngle;
		const cutAngle = Math.max(startAngle + span * 0.35, endAngle - 0.24);
		const a1 = endAngle + 0.28;
		const rClip = SIZE;
		const x0 = CX + rClip * Math.sin(cutAngle);
		const y0 = CY - rClip * Math.cos(cutAngle);
		const x1 = CX + rClip * Math.sin(a1);
		const y1 = CY - rClip * Math.cos(a1);
		const large = a1 - cutAngle > Math.PI ? 1 : 0;
		return `M ${CX} ${CY} L ${x0.toFixed(2)} ${y0.toFixed(2)} A ${rClip} ${rClip} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)} Z`;
	}

	function buildMorphedArcToBar(
		startAngle: number,
		endAngle: number,
		bar: Rect,
		t: number,
		maxFraction = 1,
		includeWrapClip = false,
	): { full: string; wrapClip: string } {
		const span0 = endAngle - startAngle;
		if (span0 <= 0.0001 || maxFraction <= 0.0001) {
			return { full: "", wrapClip: "" };
		}

		const STEPS = Math.max(16, Math.round((span0 / (Math.PI * 2)) * 48));
		const CLIP_START_STEP = Math.floor(STEPS * 0.44);
		// Inset by half the measured bar border width so centered SVG stroke aligns with CSS border-box (bar.h)
		const ds = donutOrigin.w > 0 ? donutOrigin.w / SIZE : 1;
		const barCapR = Math.max(1, (bar.h - barBorderW) / 2);
		const h = ((STROKE_W * ds) / 2) * (1 - t) + barCapR * t;
		const midAngle = (startAngle + endAngle) / 2;
		// Wrap midpoint tangent angle into [-π, π] so every arc rotates smoothly to horizontal (0) without flipping
		let wrappedMid = ((midAngle + Math.PI) % (Math.PI * 2)) - Math.PI;
		if (wrappedMid < -Math.PI) wrappedMid += Math.PI * 2;

		const midX0 = donutOrigin.x + (CX + R * Math.sin(midAngle)) * ds;
		const midY0 = donutOrigin.y + (CY - R * Math.cos(midAngle)) * ds;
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
		const len0 = R * ds * span0;
		const curLen = len0 * (1 - t) + barCenterLen * t;
		const curSpan = span0 * (1 - t);

		const outerPts: string[] = [];
		const innerPts: string[] = [];
		const clipSamples: Array<{ px: number; py: number; nx: number; ny: number }> = [];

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

			if (includeWrapClip && i >= CLIP_START_STEP) {
				clipSamples.push({ px, py, nx, ny });
			}

			outerPts.push(
				`${(px + nx * h).toFixed(2)} ${(py + ny * h).toFixed(2)}`,
			);
			innerPts.unshift(
				`${(px - nx * h).toFixed(2)} ${(py - ny * h).toFixed(2)}`,
			);
		}

		const firstOut = outerPts[0];
		const firstIn = innerPts[0];

		const full = [
			`M ${firstOut}`,
			...outerPts.slice(1).map((p) => `L ${p}`),
			`A ${h.toFixed(2)} ${h.toFixed(2)} 0 0 1 ${firstIn}`,
			...innerPts.slice(1).map((p) => `L ${p}`),
			`A ${h.toFixed(2)} ${h.toFixed(2)} 0 0 1 ${firstOut}`,
			"Z",
		].join(" ");

		let wrapClip = "";
		if (includeWrapClip && clipSamples.length > 1) {
			const pad = h + 6;
			const outerClip: string[] = [];
			const innerClip: string[] = [];
			for (const s of clipSamples) {
				outerClip.push(
					`${(s.px + s.nx * pad).toFixed(2)} ${(s.py + s.ny * pad).toFixed(2)}`,
				);
				innerClip.unshift(
					`${(s.px - s.nx * pad).toFixed(2)} ${(s.py - s.ny * pad).toFixed(2)}`,
				);
			}
			const end = clipSamples[clipSamples.length - 1];
			const tx = -end.ny;
			const ty = end.nx;
			const endOut = `${(end.px + end.nx * pad + tx * pad).toFixed(2)} ${(end.py + end.ny * pad + ty * pad).toFixed(2)}`;
			const endIn = `${(end.px - end.nx * pad + tx * pad).toFixed(2)} ${(end.py - end.ny * pad + ty * pad).toFixed(2)}`;
			wrapClip = [
				`M ${outerClip[0]}`,
				...outerClip.slice(1).map((p) => `L ${p}`),
				`L ${endOut}`,
				`L ${endIn}`,
				...innerClip.map((p) => `L ${p}`),
				"Z",
			].join(" ");
		}

		return { full, wrapClip };
	}

	interface DonutSegment {
		course: CourseDTO;
		startAngle: number;
		endAngle: number;
		hasOd: boolean;
		hasAtt: boolean;
		trackPath: string;
		hitPath: string;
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
			const odEnd =
				startAngle + actualSpan * Math.min(1, odPlusAttendedRatio);
			const attEnd = startAngle + actualSpan * Math.min(1, attendedRatio);

			const trackPath = buildArcPath(startAngle, endAngle, true);
			const hitPath =
				numCourses === 1
					? trackPath
					: buildArcPath(startAngle, endAngle, false);

			return {
				course,
				startAngle,
				endAngle,
				hasOd: course.stats.od > 0 && odPlusAttendedRatio > 0.001,
				hasAtt: attendedRatio > 0.001,
				trackPath,
				hitPath,
				odPath:
					course.stats.od > 0 && odPlusAttendedRatio > 0.001
						? buildArcPath(startAngle, odEnd, true)
						: "",
				attendedPath:
					attendedRatio > 0.001
						? buildArcPath(startAngle, attEnd, true)
						: "",
			};
		});
	});

	interface MorphRenderItem {
		seg: DonutSegment;
		bar: Rect;
		courseColor: string;
		fullPath: string;
		wrapClipPath: string;
		odPath: string;
		attendedPath: string;
	}

	function buildMorphRenderItems(t: number): MorphRenderItem[] {
		const items: MorphRenderItem[] = [];
		const lastIdx = donutSegments.length - 1;
		for (let i = 0; i < donutSegments.length; i++) {
			const seg = donutSegments[i];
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
			const trackParts = buildMorphedArcToBar(
				seg.startAngle,
				seg.endAngle,
				bar,
				t,
				1,
				i === lastIdx && donutSegments.length > 1 && t < 0.12,
			);
			items.push({
				seg,
				bar,
				courseColor: getThemedCourseColor(seg.course.color, isDark),
				fullPath: trackParts.full,
				wrapClipPath: trackParts.wrapClip,
				odPath: seg.hasOd
					? buildMorphedArcToBar(
							seg.startAngle,
							seg.endAngle,
							bar,
							t,
							odRatio,
						).full
					: "",
				attendedPath: seg.hasAtt
					? buildMorphedArcToBar(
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
	const reverseUnlockedSegments = $derived(
		[...unlockedDonutSegments].reverse(),
	);
	const reverseHitSegments = $derived([...donutSegments].reverse());
	const wrapLastSegment = $derived(
		donutSegments.length > 1 &&
			(!topCourseId ||
				(topCourseId !== donutSegments[0].course.id &&
					topCourseId !==
						donutSegments[donutSegments.length - 1].course.id))
			? donutSegments[donutSegments.length - 1]
			: null,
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
		fill="var(--t-chart-grid)"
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
	<div class="shrink-0 flex items-center leading-tight">
		{#if course.stats.totalConducted === 0}
			<span class="text-[13px] font-semibold text-ink-subtle">
				No classes yet ✌😔
			</span>
		{:else if course.stats.bunks.type === "bunks_left"}
			<span class="text-[13px] font-extrabold text-present-text">
				Bunks left: {course.stats.bunks.count}
			</span>
		{:else if course.stats.bunks.impossible}
			<span class="text-[13px] font-extrabold text-absent-text">
				Cannot reach {course.threshold}%
			</span>
		{:else}
			<span class="text-[13px] font-extrabold text-absent-text">
				To recover: {course.stats.bunks.count}
			</span>
		{/if}
	</div>
{/snippet}

{#snippet legendBottomBar(course: CourseDTO, opacity = 1)}
	{@const courseColor = getThemedCourseColor(course.color, isDark)}
	{@const { attendedPct, odTotalPct } = getBarPercents(course)}
	<span
		class="absolute inset-x-0 bottom-0 h-1 bg-surface-track pointer-events-none overflow-hidden"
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
			class="block absolute inset-y-0 w-0.5 bg-threshold-tick"
			style="left: {course.threshold}%;"
		></span>
	</span>
{/snippet}

<section class="space-y-2.5">
	<div class="flex flex-wrap items-center justify-between gap-3 px-0.5">
		<h2
			class="text-lg font-extrabold tracking-tight text-ink leading-tight"
		>
			Attendance Overview
		</h2>

		{#if courses.length > 0}
			<div class="flex items-center gap-2 ml-auto">
				<button
					type="button"
					onclick={toggleView}
					class="paper-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-surface hover:bg-forecast-subtle text-[13px] font-extrabold text-ink"
				>
					{#if detailedView}
						<Donut class="w-3.5 h-3.5" /> Donut
					{:else}
						<ListCollapse class="w-3.5 h-3.5" /> Detailed
					{/if}
				</button>
			</div>
		{/if}
	</div>

	<div
		bind:this={containerEl}
		class="relative"
		style={curHeight !== null ? `height: ${curHeight.toFixed(1)}px;` : ""}
	>
		{#if isMorphing && courses.length > 0}
			{@const t = clamp01($morphSpring)}
			{@const ds = donutOrigin.w > 0 ? donutOrigin.w / SIZE : 1}
			{@const borderW = lerp(ARC_BORDER_W * ds, barBorderW, t)}
			{@const morphDetailOpacity = Math.max(0, (t - 0.35) / 0.65)}
			{@const legendFadeOut = Math.max(0, 1 - t * 2.4)}

			<!-- Morphing Overall % Display (Donut Center <-> Detailed Header) -->
			{#if overallOrigin.label && overallTarget.label}
				{@const m = interpolateTextMetric(overallOrigin.label, overallTarget.label, t)}
				<span
					class="absolute z-30 pointer-events-none font-bold uppercase tracking-wider text-ink-subtle whitespace-nowrap"
					style="left: {m.rect.x}px; top: {m.rect.y}px; font-size: {m.fontSize}px; line-height: {m.lineHeight}px; opacity: {legendFadeOut};"
				>
					Overall
				</span>
				<span
					class="absolute z-30 pointer-events-none font-bold uppercase tracking-wider text-ink-subtle whitespace-nowrap"
					style="left: {m.rect.x}px; top: {m.rect.y}px; font-size: {m.fontSize}px; line-height: {m.lineHeight}px; opacity: {morphDetailOpacity};"
				>
					Overall Attendance
				</span>
			{/if}
			{#if overallOrigin.pct && overallTarget.pct}
				{@const m = interpolateTextMetric(overallOrigin.pct, overallTarget.pct, t)}
				<span
					class="absolute z-30 pointer-events-none font-extrabold font-mono-num text-ink whitespace-nowrap"
					style="left: {m.rect.x}px; top: {m.rect.y}px; font-size: {m.fontSize}px; line-height: {m.lineHeight}px;"
				>
					{globalStats.percentage.toFixed(1)}%
				</span>
			{/if}
			{#if overallOrigin.frac && overallTarget.frac}
				{@const m = interpolateTextMetric(overallOrigin.frac, overallTarget.frac, t)}
				<span
					class="absolute z-30 pointer-events-none font-mono-num font-bold text-ink-muted whitespace-nowrap"
					style="left: {m.rect.x}px; top: {m.rect.y}px; font-size: {m.fontSize}px; line-height: {m.lineHeight}px; opacity: {legendFadeOut};"
				>
					{globalStats.totalPresent} / {globalStats.totalConducted}
				</span>
				<span
					class="absolute z-30 pointer-events-none font-mono-num font-bold text-ink-muted whitespace-nowrap"
					style="left: {m.rect.x}px; top: {m.rect.y}px; font-size: {m.fontSize}px; line-height: {m.lineHeight}px; opacity: {morphDetailOpacity};"
				>
					{globalStats.totalPresent} / {globalStats.totalConducted} classes
				</span>
			{/if}

			<!-- Morphing This Week Stats (Vertical beside Donut <-> Horizontal in Detailed Header) -->
			{#each weekStatItems as stat (stat.key)}
				{@const wFrom = weekStatOrigins[stat.key]}
				{@const wTo = weekStatTargets[stat.key]}
				{#if wFrom && wTo}
					{@const lm = interpolateTextMetric(wFrom.label, wTo.label, t)}
					{@const vm = interpolateTextMetric(wFrom.value, wTo.value, t)}
					<span
						class="absolute z-30 pointer-events-none font-bold uppercase tracking-wider text-ink-subtle whitespace-nowrap"
						style="left: {lm.rect.x}px; top: {lm.rect.y}px; font-size: {lm.fontSize}px; line-height: {lm.lineHeight}px;"
					>
						{stat.label}
					</span>
					<span
						class="absolute z-30 pointer-events-none font-extrabold font-mono-num whitespace-nowrap {stat.valueClass}"
						style="left: {vm.rect.x}px; top: {vm.rect.y}px; font-size: {vm.fontSize}px; line-height: {vm.lineHeight}px;"
					>
						{stat.value}
					</span>
				{/if}
			{/each}

			<!-- Morphing Detailed Header Dashed Divider -->
			{#if headerTarget.w > 0}
				<div
					class="absolute z-20 pointer-events-none border-b border-dashed border-edge-subtle"
					style="left: {headerTarget.x}px; top: {headerTarget.y + headerTarget.h - 1}px; width: {headerTarget.w}px; opacity: {t};"
				></div>
			{/if}

			<!-- Morphing Course Cards (Legend Pill <-> Detailed View Box, self-measured) -->
			{#each courses as course (course.id)}
				{@const lMetric = legendMetrics[course.id]}
				{@const cMetric = cardMetrics[course.id]}
				{#if lMetric && cMetric}
					{@const courseColor = getThemedCourseColor(
						course.color,
						isDark,
					)}
					{@const hasDonutArc = donutSegments.some(
						(s) => s.course.id === course.id,
					)}
					{@const { attendedPct, odTotalPct } =
						getBarPercents(course)}
					{@const b = interpolateBoxMetric(lMetric.box, cMetric.box, t)}
					{@const iconBox =
						lMetric.icon && cMetric.icon
							? interpolateBoxMetric(lMetric.icon, cMetric.icon, t)
							: null}
					{@const nameStyle =
						lMetric.name && cMetric.name
							? interpolateTextMetric(lMetric.name, cMetric.name, t)
							: null}
					{@const headerH = lerp(
						lMetric.headerHeight || 18,
						cMetric.headerHeight || 28,
						t,
					)}
					{@const iconSz = iconBox ? iconBox.rect.w : lerp(14, 28, t)}
					{@const iconRad = iconBox ? iconBox.borderRadius : lerp(6, 8, t)}
					<div
						class="paper-card-sm absolute z-10 pointer-events-none overflow-hidden flex flex-col justify-start"
						style="left: {b.rect.x}px; top: {b.rect.y}px; width: {b.rect.w}px; height: {b.rect.h}px; padding: {b.padTop}px {b.padRight}px {b.padBottom}px {b.padLeft}px; gap: {b.gap}px; border-radius: {b.borderRadius}px; border-width: {b.borderWidth}px;"
					>
						<div
							class="flex items-center justify-between gap-2 w-full shrink-0 relative"
							style="height: {headerH}px;"
						>
							<div
								class="flex items-center gap-2 min-w-0 flex-1"
							>
								<span
									class="border border-edge flex items-center justify-center shrink-0"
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
											class="w-3.5 h-3.5 text-ink"
										/>
									</span>
								</span>
								<span
									class="text-ink truncate min-w-0"
									style="font-size: {nameStyle
										? nameStyle.fontSize
										: lerp(13.5, 14, t)}px; line-height: {nameStyle
										? nameStyle.lineHeight
										: lerp(18, 20, t)}px; font-weight: {nameStyle
										? nameStyle.fontWeight
										: Math.round(lerp(700, 800, t))};"
								>
									{course.name}
								</span>
								<span
									class="text-[13px] font-mono-num font-extrabold px-2 py-0.5 rounded-md border border-edge shrink-0 {course
										.stats.totalConducted > 0 &&
									course.stats.percentage < course.threshold
										? 'bg-absent text-absent-ink'
										: 'bg-surface text-ink'}"
									style="opacity: {morphDetailOpacity};"
								>
									{course.stats.percentage.toFixed(1)}%
								</span>
							</div>

							<div
								class="text-[13px] font-mono-num font-bold text-ink-secondary shrink-0"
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
											class="text-transparent truncate select-none"
											style="font-size: {nameStyle
												? nameStyle.fontSize
												: lerp(13.5, 14, t)}px; line-height: {nameStyle
												? nameStyle.lineHeight
												: lerp(18, 20, t)}px; font-weight: {nameStyle
												? nameStyle.fontWeight
												: Math.round(lerp(700, 800, t))};"
											>{course.name}</span
										>
										<span
											class="inline-flex items-center gap-1.5 text-[12.5px] font-mono-num font-bold text-ink-subtle shrink-0"
										>
											<span
												>{course.stats.totalPresent}/{course
													.stats
													.totalConducted}</span
											>
											{#if course.stats.totalConducted > 0}
												{#if course.stats.bunks.type === "bunks_left"}
													<span
														class="font-sans font-extrabold text-present-text"
													>
														• Bunks: {course.stats
															.bunks.count}
													</span>
												{:else if course.stats.bunks.impossible}
													<span
														class="font-sans font-extrabold text-absent-text"
													>
														• Cannot reach {course.threshold}%
													</span>
												{:else}
													<span
														class="font-sans font-extrabold text-absent-text"
													>
														• Recover: {course.stats
															.bunks.count}
													</span>
												{/if}
											{/if}
										</span>
									</div>
									<span
										class="text-[13.5px] font-mono-num font-extrabold text-ink-strong shrink-0"
									>
										{course.stats.percentage.toFixed(0)}%
									</span>
								</div>
							{/if}
						</div>

						<div
							class="relative h-4 w-full rounded-full bg-surface-track border-[1.5px] border-edge overflow-hidden shrink-0"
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
									class="absolute inset-y-0 w-0.5 bg-threshold-tick"
									style="left: {course.threshold}%;"
								></div>
							{/if}
						</div>

						<div
							class="flex items-center justify-between gap-2 pt-0.5 w-full shrink-0"
							style="opacity: {morphDetailOpacity};"
						>
							<div class="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
								{@render courseBunksSummary(course)}
								<CourseDayPills schedules={course.schedules} />
							</div>
							<ChevronRight
								class="w-4 h-4 text-ink-muted shrink-0"
							/>
						</div>

						{@render legendBottomBar(course, legendFadeOut)}
					</div>
				{/if}
			{/each}

			<!-- Morphing Arcs <-> Horizontal Bars SVG Overlay -->
			{@const morphItems = buildMorphRenderItems(t)}
			{@const reverseMorphItems = [...morphItems].reverse()}
			{@const wrapMorphItem =
				morphItems.length > 1 && t < 0.12
					? morphItems[morphItems.length - 1]
					: null}
			{@const wrapMorphOpacity = wrapMorphItem
				? Math.max(0, 1 - t / 0.12)
				: 0}
			{@const thresholdOpacity = Math.max(0, (t - 0.65) / 0.35)}
			{#snippet morphItemLayers(item: MorphRenderItem)}
				<path
					d={item.fullPath}
					fill="var(--t-chart-grid)"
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
				<path
					d={item.fullPath}
					fill="none"
					stroke={item.courseColor}
					stroke-width={borderW}
					stroke-linejoin="round"
				/>
				{#if t > 0.001}
					<path
						d={item.fullPath}
						fill="none"
						stroke="var(--t-border-strong)"
						stroke-opacity={t}
						stroke-width={borderW}
						stroke-linejoin="round"
					/>
				{/if}
				{#if thresholdOpacity > 0.001}
					<rect
						x={item.bar.x +
							barBorderW +
							(item.seg.course.threshold / 100) *
								Math.max(0, item.bar.w - barBorderW * 2)}
						y={item.bar.y + barBorderW}
						width="2"
						height={Math.max(0, item.bar.h - barBorderW * 2)}
						fill="var(--t-chart-threshold-tick)"
						opacity={thresholdOpacity}
					/>
				{/if}
			{/snippet}
			<svg
				class="absolute inset-0 w-full h-full pointer-events-none overflow-visible z-20"
			>
				<defs>
					{#each morphItems as item (item.seg.course.id)}
						<clipPath id="morph-clip-{item.seg.course.id}">
							<path d={item.fullPath} />
						</clipPath>
					{/each}
					{#if wrapMorphItem?.wrapClipPath}
						<clipPath id="morph-wrap-clip">
							<path d={wrapMorphItem.wrapClipPath} />
						</clipPath>
					{/if}
				</defs>
				<g>
					{#each reverseMorphItems as item (item.seg.course.id)}
						<g>
							{@render morphItemLayers(item)}
						</g>
					{/each}
					{#if wrapMorphItem?.wrapClipPath && wrapMorphOpacity > 0.001}
						<g
							clip-path="url(#morph-wrap-clip)"
							opacity={wrapMorphOpacity}
						>
							{@render morphItemLayers(wrapMorphItem)}
						</g>
					{/if}
				</g>
			</svg>
		{/if}

		{#if courses.length === 0}
			<div
				class="rounded-xl border border-dashed border-edge-subtle bg-surface-muted p-8 text-center"
			>
				<p class="text-[13.5px] font-bold text-ink-muted">
					Add courses in your active semester to see attendance charts
				</p>
			</div>
		{:else if !detailedView}
			<!-- Single-Circle Donut Chart -->
			<div
				bind:this={donutViewEl}
				class="flex flex-col md:flex-row items-center justify-center gap-3 md:gap-10 py-2"
				style="opacity: {isMorphing ? 0 : 1};"
			>
				<div class="flex items-center justify-center gap-4 sm:gap-6 shrink-0">
				<div
					bind:this={donutWrapperEl}
					class="relative group focus:outline-none w-[200px] h-[200px] min-[430px]:w-[228px] min-[430px]:h-[228px] sm:w-[260px] sm:h-[260px] shrink-0"
				>
					{#snippet unlockedDonutSegment(seg: DonutSegment)}
						{@const segColor = getThemedCourseColor(
							seg.course.color,
							isDark,
						)}
						{@render donutArcFills(seg, segColor)}
						<path
							d={seg.trackPath}
							fill="none"
							stroke={segColor}
							stroke-width={ARC_BORDER_W}
							stroke-linejoin="round"
						/>
					{/snippet}
					<svg
						viewBox="0 0 {SIZE} {SIZE}"
						class="w-full h-full overflow-visible"
					>
						{#if wrapLastSegment}
							<defs>
								<clipPath id="donut-wrap-cap-clip">
									<path
										d={buildWedgeClipPath(
											wrapLastSegment.startAngle,
											wrapLastSegment.endAngle,
										)}
									/>
								</clipPath>
							</defs>
						{/if}

						<!-- Layer 1: Unlocked segments layered in domino z-order (prev end over next start) -->
						<g class="pointer-events-none">
							{#each reverseUnlockedSegments as seg (seg.course.id)}
								<g>
									{@render unlockedDonutSegment(seg)}
								</g>
							{/each}
							{#if wrapLastSegment}
								<g clip-path="url(#donut-wrap-cap-clip)">
									{@render unlockedDonutSegment(wrapLastSegment)}
								</g>
							{/if}
						</g>

						<!-- Layer 2: Active hovered or locked segment floats above neighbors & borders -->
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
									stroke="var(--t-chart-locked-arc-stroke)"
									stroke-width={ARC_BORDER_W}
									stroke-linejoin="round"
								/>
							</g>
						{/if}

						<!-- Layer 3: Stable hit targets matching visible domino seams -->
						<g>
							{#each reverseHitSegments as seg (seg.course.id)}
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
										d={isLockedHit
											? seg.trackPath
											: seg.hitPath}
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
								class="flex flex-col items-center justify-center px-3 w-[58%] h-[58%]"
							>
								<span
									class="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-ink-subtle truncate max-w-full"
								>
									{activeCourse.name}
								</span>
								<span
									class="text-2xl sm:text-3xl font-extrabold font-mono-num text-ink leading-tight whitespace-nowrap"
								>
									{activeCourse.stats.percentage.toFixed(1)}%
								</span>
								<span
									class="text-xs font-mono-num font-bold text-ink-muted whitespace-nowrap"
								>
									{activeCourse.stats.totalPresent} / {activeCourse
										.stats.totalConducted}
								</span>
							</div>
						{:else}
							<button
								type="button"
								onclick={toggleView}
								class="pointer-events-auto rounded-full flex flex-col items-center justify-center cursor-pointer focus:outline-none px-2 w-[60%] h-[60%]"
								aria-label="Expand donut chart to detailed course breakdown"
							>
								<span
									bind:this={donutOverallLabelEl}
									class="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-ink-subtle inline-block"
								>
									Overall
								</span>
								<span
									bind:this={donutOverallPctEl}
									class="text-2xl sm:text-3xl font-extrabold font-mono-num text-ink leading-tight whitespace-nowrap inline-block"
								>
									{globalStats.percentage.toFixed(1)}%
								</span>
								<span
									bind:this={donutOverallFracEl}
									class="text-xs font-mono-num font-bold text-ink-muted whitespace-nowrap inline-block"
								>
									{globalStats.totalPresent} / {globalStats.totalConducted}
								</span>
							</button>
						{/if}
					</div>
				</div>

				<div class="flex flex-col gap-3 sm:gap-3.5 shrink-0 text-left">
					{#each weekStatItems as stat (stat.key)}
						<div class="flex flex-col items-start">
							<span
								bind:this={donutWeekLabelEls[stat.key]}
								class="text-[11px] font-bold uppercase tracking-wider text-ink-subtle leading-tight whitespace-nowrap inline-block"
							>
								{stat.label}
							</span>
							<span
								bind:this={donutWeekValueEls[stat.key]}
								class="text-xl sm:text-2xl font-extrabold font-mono-num leading-tight inline-block {stat.valueClass}"
							>
								{stat.value}
							</span>
						</div>
					{/each}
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
										bind:this={legendHeaderRefs[course.id]}
										class="flex items-center gap-2 min-w-0"
									>
										<span
											bind:this={legendIconRefs[course.id]}
											class="w-3.5 h-3.5 rounded-md border border-edge shrink-0"
											style="background-color: {getThemedCourseColor(
												course.color,
												isDark,
											)};"
										></span>
										<span
											bind:this={legendNameRefs[course.id]}
											class="text-[13.5px] font-bold text-ink truncate"
											>{course.name}</span
										>
										<span
											class="inline-flex items-center gap-1.5 text-[12.5px] font-mono-num font-bold text-ink-subtle shrink-0"
										>
											<span
												>{course.stats.totalPresent}/{course
													.stats
													.totalConducted}</span
											>
											{#if course.stats.totalConducted > 0}
												{#if course.stats.bunks.type === "bunks_left"}
													<span
														class="font-sans font-extrabold text-present-text"
													>
														• Bunks: {course.stats
															.bunks.count}
													</span>
												{:else if course.stats.bunks.impossible}
													<span
														class="font-sans font-extrabold text-absent-text"
													>
														• Cannot reach {course.threshold}%
													</span>
												{:else}
													<span
														class="font-sans font-extrabold text-absent-text"
													>
														• Recover: {course.stats
															.bunks.count}
													</span>
												{/if}
											{/if}
										</span>
									</span>
									<span
										class="text-[13.5px] font-mono-num font-extrabold text-ink-strong shrink-0"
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
				bind:this={detailedWrapperEl}
				style={isMorphing ? "opacity: 0; pointer-events: none;" : undefined}
			>
				<div
					bind:this={headerOverallEl}
					class="mb-4 pb-3 border-b border-dashed border-edge-subtle flex flex-wrap items-center justify-between gap-x-6 gap-y-3"
				>
					<button
						type="button"
						onclick={toggleView}
						class="block text-left cursor-pointer focus:outline-none shrink-0 max-w-full"
						aria-label="Switch back to donut chart"
					>
						<p
							bind:this={detailOverallLabelEl}
							class="text-xs font-bold uppercase tracking-wider text-ink-subtle inline-block"
						>
							Overall Attendance
						</p>
						<div class="flex items-baseline gap-2">
							<span
								bind:this={detailOverallPctEl}
								class="text-3xl font-extrabold font-mono-num text-ink leading-tight inline-block"
							>
								{globalStats.percentage.toFixed(1)}%
							</span>
							<span
								bind:this={detailOverallFracEl}
								class="text-[13.5px] font-mono-num font-bold text-ink-muted inline-block"
							>
								{globalStats.totalPresent} / {globalStats.totalConducted}
								classes
							</span>
						</div>
					</button>

					<div class="flex flex-wrap items-center gap-x-6 gap-y-2 sm:gap-x-8 md:gap-x-10 shrink-0 max-w-full">
						{#each weekStatItems as stat (stat.key)}
							<div class="flex flex-col items-start">
								<span
									bind:this={detailWeekLabelEls[stat.key]}
									class="text-[11px] font-bold uppercase tracking-wider text-ink-subtle leading-tight whitespace-nowrap inline-block"
								>
									{stat.label}
								</span>
								<span
									bind:this={detailWeekValueEls[stat.key]}
									class="text-xl sm:text-2xl font-extrabold font-mono-num leading-tight inline-block {stat.valueClass}"
								>
									{stat.value}
								</span>
							</div>
						{/each}
					</div>
				</div>

				<div
					class="grid grid-cols-1 gap-4 w-full mx-auto {courses.length > 1
						? 'max-w-md md:max-w-[57rem] md:grid-cols-2'
						: 'max-w-md'}"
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
						class="paper-card-sm w-full max-w-md p-3.5 sm:p-4 hover:bg-surface-muted-hover cursor-pointer flex flex-col justify-start gap-2 relative"
					>
						<!-- Above Bar: Course Name & Percentage (Left) | Attended / Conducted (Right) -->
						<div
							bind:this={cardHeaderRefs[course.id]}
							class="flex items-center justify-between gap-2"
						>
							<div
								class="flex items-center gap-2 min-w-0 flex-1"
							>
								<span
									bind:this={cardIconRefs[course.id]}
									class="w-7 h-7 rounded-lg border border-edge flex items-center justify-center shrink-0"
									style="background-color: {courseColor};"
								>
									<CourseIcon
										name={course.iconSvg}
										class="w-3.5 h-3.5 text-ink"
									/>
								</span>
								<span
									bind:this={cardNameRefs[course.id]}
									class="text-sm font-extrabold text-ink truncate min-w-0"
									>{course.name}</span
								>
								<span
									class="text-[13px] font-mono-num font-extrabold px-2 py-0.5 rounded-md border border-edge shrink-0 {course
										.stats.totalConducted > 0 &&
									course.stats.percentage < course.threshold
										? 'bg-absent text-absent-ink'
										: 'bg-surface text-ink'}"
								>
									{course.stats.percentage.toFixed(1)}%
								</span>
							</div>

							<div
								class="text-[13px] font-mono-num font-bold text-ink-secondary shrink-0"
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
							class="relative h-4 w-full rounded-full bg-surface-track border-[1.5px] border-edge overflow-hidden"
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
								class="absolute inset-y-0 w-0.5 bg-threshold-tick z-30"
								style="left: {course.threshold}%;"
								title="Threshold: {course.threshold}%"
							></div>
						</div>

						<!-- Below Bar: Bunks Left / Classes to Recover + Day Pills (Left) | More Info (Right) -->
						<div
							class="flex items-center justify-between gap-2 pt-0.5"
						>
							<div class="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
								{@render courseBunksSummary(course)}
								<CourseDayPills schedules={course.schedules} />
							</div>

							<ChevronRight
								class="w-4 h-4 text-ink-muted shrink-0"
							/>
						</div>
					</div>
				{/each}
			</div>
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
		background-color: var(--t-surface-muted-hover);
	}
</style>
