<script lang="ts">
	import { fade, scale, slide } from "svelte/transition";
	import { cubicOut } from "svelte/easing";
	import {
		AlertCircle,
		ChevronDown,
		ChevronUp,
		Clock,
		Pencil,
		RotateCcw,
		Sparkles,
		TrendingUp,
		X,
	} from "lucide-svelte";
	import type { CourseDTO } from "$lib/types";
	import { themeMode } from "$lib/stores/preferences";
	import { getThemedCourseColor } from "$lib/utils/constants";
	import type { AttendanceStatus, TimelinePoint } from "$lib/utils/calculations";
	import { projectForecast } from "$lib/forecast";
	import { DAY_LABELS, formatTimeShort } from "$lib/utils/dates";
	import CourseIcon from "./CourseIcon.svelte";

	let {
		course,
		excludeWeekends,
		onClose,
		onEditCourse,
	}: {
		course: CourseDTO;
		excludeWeekends: boolean;
		onClose: () => void;
		onEditCourse: (course: CourseDTO) => void;
	} = $props();

	let forecastMode = $state(false);
	let simTotal = $state(0);
	let simAttended = $state(0);
	let includeOd = $state(true);

	// The OD toggle applies only in Forecast Mode; its one effective value is an input.
	const effectiveIncludeOd = $derived(
		forecastMode ? includeOd : course.odIsPresent,
	);

	$effect(() => {
		includeOd = course.odIsPresent;
		forecastMode = false;
		simTotal = course.stats.totalConducted;
		simAttended = course.stats.totalPresent;
	});

	const forecast = $derived(
		projectForecast({
			course,
			// Outside Forecast Mode the saved course is the projection input.
			simTotal: forecastMode ? simTotal : course.stats.totalConducted,
			simAttended: forecastMode ? simAttended : course.stats.totalPresent,
			includeOd: effectiveIncludeOd,
			excludeWeekends,
		}),
	);

	const baseStats = $derived(forecast.baseStats);
	const projectedStats = $derived(forecast.stats);
	const baseTimeline = $derived(forecast.timeline);
	const forecastPoints = $derived(forecast.points);
	const upcomingTotal = $derived(
		Math.max(0, projectedStats.totalConducted - baseStats.totalConducted),
	);
	const combinedPoints = $derived([...baseTimeline, ...forecastPoints]);

	const repeatingScheduleSummary = $derived(
		course.schedules
			.filter((s) => s.scheduleType === "REPEATING" && s.day)
			.map((s) => {
				const dayStr = s.day ? DAY_LABELS[s.day] : "";
				const timeStr = s.startTime
					? ` ${formatTimeShort(s.startTime)}`
					: "";
				return `${dayStr}${timeStr}`;
			}),
	);

	// SVG Line Chart geometry
	const W = 540;
	const H = 220;
	const PAD_L = 42;
	const PAD_R = 16;
	const PAD_T = 16;
	const PAD_B = 34;
	const PLOT_W = W - PAD_L - PAD_R;
	const PLOT_H = H - PAD_T - PAD_B;

	function xPos(index: number, total: number): number {
		if (total <= 1) return PAD_L + PLOT_W / 2;
		return PAD_L + (index / (total - 1)) * PLOT_W;
	}

	function yPos(pct: number): number {
		const clamped = Math.min(100, Math.max(0, pct));
		return PAD_T + PLOT_H - (clamped / 100) * PLOT_H;
	}

	const actualPolyline = $derived.by(() => {
		if (baseTimeline.length === 0) return "";
		const total = combinedPoints.length;
		return baseTimeline
			.map(
				(pt, idx) =>
					`${xPos(idx, total).toFixed(1)},${yPos(pt.percentage).toFixed(1)}`,
			)
			.join(" ");
	});

	const forecastPolyline = $derived.by(() => {
		if (forecastPoints.length === 0) return "";
		const total = combinedPoints.length;
		const startIdx = baseTimeline.length > 0 ? baseTimeline.length - 1 : 0;
		const segment: TimelinePoint[] =
			baseTimeline.length > 0
				? [baseTimeline[baseTimeline.length - 1], ...forecastPoints]
				: forecastPoints;
		return segment
			.map(
				(pt, offset) =>
					`${xPos(startIdx + offset, total).toFixed(1)},${yPos(pt.percentage).toFixed(1)}`,
			)
			.join(" ");
	});

	let hoveredIdx = $state<number | null>(null);
	const hoveredPoint = $derived(
		hoveredIdx !== null ? (combinedPoints[hoveredIdx] ?? null) : null,
	);

	let modalEl = $state<HTMLDivElement | null>(null);
	let forecastOverflowsHeight = $state(false);

	$effect(() => {
		if (!forecastMode || !modalEl) {
			forecastOverflowsHeight = false;
			return;
		}

		const updateOverflow = () => {
			if (!modalEl) return;
			forecastOverflowsHeight = modalEl.scrollHeight > window.innerHeight;
		};

		updateOverflow();
		const ro = new ResizeObserver(updateOverflow);
		ro.observe(modalEl);
		window.addEventListener("resize", updateOverflow);

		return () => {
			ro.disconnect();
			window.removeEventListener("resize", updateOverflow);
		};
	});

	const isDark = $derived($themeMode === "dark");

	function pointFill(pt: TimelinePoint): string {
		if (pt.isForecast) return isDark ? "#C4B5FD" : "#8B5CF6";
		switch (pt.status as AttendanceStatus) {
			case "ATTENDED":
				return isDark ? "#6EE7B7" : "#22C55E";
			case "OD":
				return isDark ? "#FDE047" : "#EAB308";
			case "ABSENT":
				return isDark ? "#FDA4AF" : "#EF4444";
			default:
				return isDark ? "#94A3B8" : "#6B7280";
		}
	}
</script>

<svelte:window
	onkeydown={(e) => {
		if (e.key === "Escape") onClose();
	}}
/>

<div
	transition:fade={{ duration: 160 }}
	class="fixed inset-0 z-50 bg-gray-900/45 backdrop-blur-[1px] flex items-center justify-center {forecastMode
		? `max-[419px]:px-0 min-[420px]:px-3 sm:px-5 ${forecastOverflowsHeight ? 'py-0 overflow-hidden' : 'py-3 sm:py-5 overflow-y-auto'}`
		: 'p-3 sm:p-5 overflow-y-auto'}"
	onclick={(e) => {
		if (e.target === e.currentTarget) onClose();
	}}
	role="dialog"
	aria-modal="true"
>
	<div
		bind:this={modalEl}
		transition:scale={{
			start: 0.94,
			duration: 200,
			opacity: 0,
			easing: cubicOut,
		}}
		class="paper-card w-full bg-[#FFFDF8] p-5 sm:p-6 transition-[max-width] duration-300 {forecastMode
			? `max-w-4xl forecast-modal ${forecastOverflowsHeight ? 'forecast-modal-overflows' : ''}`
			: 'max-w-2xl'}"
	>
		<!-- Modal Header -->
		<div
			class="flex items-start justify-between gap-3 pb-4 border-b border-dashed border-gray-300"
		>
			<div class="flex items-start gap-3 min-w-0 flex-1">
				<span
					class="w-11 h-11 rounded-xl border-[1.5px] border-gray-800 flex items-center justify-center shrink-0"
					style="background-color: {getThemedCourseColor(course.color, isDark)};"
				>
					<CourseIcon
						name={course.iconSvg}
						class="w-5 h-5 text-gray-900"
					/>
				</span>
				<div class="min-w-0">
					<div class="flex flex-wrap items-center gap-2">
						<h2
							class="text-lg sm:text-xl font-extrabold text-gray-900 truncate"
						>
							{course.name}
						</h2>
					</div>
					<div
						class="flex flex-wrap items-center gap-2 mt-1 text-xs text-gray-600"
					>
						{#if repeatingScheduleSummary.length > 0}
							<span class="inline-flex items-center gap-1">
								{repeatingScheduleSummary.join(" • ")}
							</span>
						{:else}
							<span>No repeating slots configured</span>
						{/if}
					</div>
				</div>
			</div>

			<div class="flex items-center gap-1 shrink-0">
				<button
					type="button"
					onclick={() => {
						const targetCourse = course;
						onClose();
						onEditCourse(targetCourse);
					}}
					class="p-1.5 rounded-lg text-gray-600 hover:text-gray-900 hover:bg-gray-100 transition-colors"
					title="Edit course"
					aria-label="Edit course"
				>
					<Pencil class="w-4 h-4" />
				</button>
				<button
					type="button"
					onclick={onClose}
					class="p-1.5 rounded-lg text-gray-600 hover:text-gray-900 hover:bg-gray-100 transition-colors"
					aria-label="Close course modal"
				>
					<X class="w-4 h-4" />
				</button>
			</div>
		</div>

		<!-- Body: Default vs Expanded Forecast Split Layout -->
		<div
			class="pt-4 grid gap-5 {forecastMode
				? 'lg:grid-cols-12'
				: 'grid-cols-1'}"
		>
			<!-- Existing Metrics + Cumulative Line Chart -->
			<div class="space-y-4 {forecastMode ? 'lg:col-span-7' : ''}">
				<!-- Quick Summary Strip -->
				<div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
					<div class="paper-card-sm p-2.5 bg-[#FAF6EE]">
						<p
							class="text-[10px] font-bold uppercase text-gray-500"
						>
							Current %
						</p>
						<p
							class="text-lg font-extrabold font-mono-num text-gray-900"
						>
							{projectedStats.percentage.toFixed(1)}%
						</p>
					</div>
					<div class="paper-card-sm p-2.5 bg-[#FAF6EE]">
						<p
							class="text-[10px] font-bold uppercase text-gray-500"
						>
							Present / Total
						</p>
						<p
							class="text-lg font-extrabold font-mono-num text-gray-900"
						>
							{projectedStats.totalPresent}/{projectedStats.totalConducted}
						</p>
					</div>
					<div class="paper-card-sm p-2.5 bg-[#FAF6EE]">
						<p
							class="text-[10px] font-bold uppercase text-gray-500"
						>
							OD / Cancelled
						</p>
						<p
							class="text-lg font-extrabold font-mono-num text-gray-900"
						>
							{course.stats.od} / {course.stats.cancelled}
						</p>
					</div>
					<div
						class="paper-card-sm p-2.5 {projectedStats.bunks
							.type === 'bunks_left'
							? 'bg-[#ECFDF5]'
							: 'bg-[#FFF1F2]'}"
					>
						<p
							class="text-[10px] font-bold uppercase text-gray-600"
						>
							{projectedStats.bunks.type === "bunks_left"
								? "Bunks Left"
								: "To Recover"}
						</p>
						<p
							class="text-lg font-extrabold font-mono-num text-gray-900"
						>
							{projectedStats.totalConducted === 0
								? "—"
								: projectedStats.bunks.impossible
									? "N/A"
									: projectedStats.bunks.count}
						</p>
					</div>
				</div>

				<!-- Cumulative Attendance Line Chart -->
				<div class="space-y-2">
					<div class="flex items-center justify-between px-0.5 text-xs">
						<span class="text-sm font-extrabold text-gray-900">
							Trend
						</span>
						{#if hoveredPoint}
							<span class="font-mono-num font-bold text-gray-700">
								{hoveredPoint.label}: {hoveredPoint.percentage.toFixed(
									1,
								)}% ({hoveredPoint.attendedCumulative}/{hoveredPoint.conductedCumulative})
							</span>
						{:else}
							<span class="text-[11px] text-gray-500">
								{forecastMode
									? ""
									: `${baseTimeline.length} recorded class${baseTimeline.length === 1 ? "" : "es"}`}
							</span>
						{/if}
					</div>

					<div class="paper-card-sm p-3.5 bg-white">

					{#if combinedPoints.length === 0}
						<div
							class="h-44 flex items-center justify-center text-xs text-gray-500 border border-dashed border-gray-300 rounded-xl bg-[#FAF6EE]"
						>
							Mark classes or toggle Forecast Mode to plot your
							attendance trajectory.
						</div>
					{:else}
						<svg
							viewBox="0 0 {W} {H}"
							class="w-full h-auto overflow-visible"
						>
							<!-- Y-Axis Gridlines -->
							{#each [0, 25, 50, 75, 100] as tick}
								{@const ty = yPos(tick)}
								<line
									x1={PAD_L}
									y1={ty}
									x2={W - PAD_R}
									y2={ty}
									stroke={isDark ? "#32394D" : "#E5E7EB"}
									stroke-width="1"
								/>
								<text
									x={PAD_L - 8}
									y={ty + 3.5}
									text-anchor="end"
									class="fill-gray-500 text-[10px] font-mono-num"
								>
									{tick}%
								</text>
							{/each}

							<!-- Threshold Dashed Line -->
							<line
								x1={PAD_L}
								y1={yPos(course.threshold)}
								x2={W - PAD_R}
								y2={yPos(course.threshold)}
								stroke={isDark ? "#FB7185" : "#EF4444"}
								stroke-width="1.5"
								stroke-dasharray="5 4"
							/>
							<text
								x={W - PAD_R}
								y={yPos(course.threshold) - 5}
								text-anchor="end"
								class="fill-rose-600 text-[10px] font-bold"
							>
								Goal {course.threshold}%
							</text>

							<!-- Actual Polyline -->
							{#if actualPolyline}
								<polyline
									fill="none"
									stroke={isDark ? "#E2E8F0" : "#1F2937"}
									stroke-width="2.5"
									stroke-linejoin="round"
									stroke-linecap="round"
									points={actualPolyline}
								/>
							{/if}

							<!-- Forecast Dashed Polyline -->
							{#if forecastPolyline}
								<polyline
									fill="none"
									stroke={isDark ? "#C4B5FD" : "#7C3AED"}
									stroke-width="2.5"
									stroke-dasharray="6 4"
									stroke-linejoin="round"
									stroke-linecap="round"
									points={forecastPolyline}
								/>
							{/if}

							<!-- Interactive Data Points -->
							{#each combinedPoints as pt, idx}
								{@const cx = xPos(idx, combinedPoints.length)}
								{@const cy = yPos(pt.percentage)}
								<circle
									{cx}
									{cy}
									r={hoveredIdx === idx ? 5.5 : 4}
									fill={pointFill(pt)}
									stroke={isDark ? "#1B1F2B" : "#1F2937"}
									stroke-width="1.5"
									role="presentation"
									class="cursor-pointer transition-all"
									onmouseenter={() => (hoveredIdx = idx)}
									onmouseleave={() => (hoveredIdx = null)}
								/>

								<!-- Sparse X-Axis Labels -->
								{#if combinedPoints.length <= 8 || idx === 0 || idx === combinedPoints.length - 1 || idx % Math.ceil(combinedPoints.length / 6) === 0}
									<text
										x={cx}
										y={H - 8}
										text-anchor="middle"
										class="fill-gray-600 text-[9px] font-mono-num"
									>
										{pt.label}
									</text>
								{/if}
							{/each}
						</svg>
					{/if}
					</div>
				</div>
			</div>

			<!-- Forecast Engine Panel (Revealed in Forecast Mode) -->
			{#if forecastMode}
				<div
					transition:slide={{ duration: 240 }}
					class="lg:col-span-5 flex flex-col space-y-2"
				>
					<div class="flex items-center justify-between px-0.5">
						<span
							class="inline-flex items-center gap-1.5 text-sm font-extrabold text-gray-900"
						>
							Forecast
						</span>
						<button
							type="button"
							onclick={() => {
								includeOd = course.odIsPresent;
								simTotal = baseStats.totalConducted;
								simAttended = baseStats.totalPresent;
							}}
							class="text-[11px] font-bold text-gray-600 hover:text-gray-900 inline-flex items-center gap-1"
						>
							<RotateCcw class="w-3 h-3" /> Reset
						</button>
					</div>

					<div
						class="paper-card-sm p-4 bg-[#F5F3FF] space-y-4 flex-1 flex flex-col justify-between"
					>
						<div class="space-y-4">

						<!-- Attended Classes Control -->
						<div class="space-y-1.5">
							<label
								for="forecast-attended"
								class="block text-xs font-bold text-gray-900"
								>Attended Classes</label
							>
							<div class="flex items-center justify-center gap-2">
								<button
									type="button"
									onclick={() => simAttended--}
									disabled={simAttended <=
										baseStats.totalPresent}
									class="paper-btn p-1.5 rounded-lg bg-white hover:bg-[#FAF6EE] disabled:opacity-40"
									aria-label="Decrease attended classes"
								>
									<ChevronDown
										class="w-4 h-4 text-gray-900"
									/>
								</button>
								<input
									id="forecast-attended"
									type="number"
									min={baseStats.totalPresent}
									max={baseStats.totalPresent + upcomingTotal}
									bind:value={simAttended}
									class="w-16 px-2 py-1 text-center rounded-lg border border-gray-800 bg-white font-mono-num text-sm font-extrabold [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
								/>
								<button
									type="button"
									onclick={() => simAttended++}
									disabled={simAttended >=
										baseStats.totalPresent + upcomingTotal}
									class="paper-btn p-1.5 rounded-lg bg-white hover:bg-[#FAF6EE] disabled:opacity-40"
									aria-label="Increase attended classes"
								>
									<ChevronUp class="w-4 h-4 text-gray-900" />
								</button>
							</div>
						</div>
						<!-- Total Classes Control -->
						<div class="space-y-1.5">
							<label
								for="forecast-total"
								class="block text-xs font-bold text-gray-900"
								>Total Classes</label
							>
							<div class="flex items-center justify-center gap-2">
								<button
									type="button"
									onclick={() => simTotal--}
									disabled={simTotal <=
										baseStats.totalConducted}
									class="paper-btn p-1.5 rounded-lg bg-white hover:bg-[#FAF6EE] disabled:opacity-40"
									aria-label="Decrease total classes"
								>
									<ChevronDown
										class="w-4 h-4 text-gray-900"
									/>
								</button>
								<input
									id="forecast-total"
									type="number"
									min={baseStats.totalConducted}
									max={baseStats.totalConducted + 60}
									bind:value={simTotal}
									class="w-16 px-2 py-1 text-center rounded-lg border border-gray-800 bg-white font-mono-num text-sm font-extrabold [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
								/>
								<button
									type="button"
									onclick={() => simTotal++}
									disabled={simTotal >=
										baseStats.totalConducted + 60}
									class="paper-btn p-1.5 rounded-lg bg-white hover:bg-[#FAF6EE] disabled:opacity-40"
									aria-label="Increase total classes"
								>
									<ChevronUp class="w-4 h-4 text-gray-900" />
								</button>
							</div>
						</div>

						<!-- Include OD Classes Checkbox -->
						<label
							class="flex items-center gap-2.5 p-2.5 rounded-xl bg-white border border-gray-800 cursor-pointer select-none"
						>
							<input
								type="checkbox"
								bind:checked={includeOd}
								class="w-4 h-4 accent-violet-600 rounded"
							/>
							<span class="text-xs font-bold text-gray-900">
								Include OD Classes as Present
							</span>
						</label>

						<!-- Outcome Card -->
						<div
							class="p-3 rounded-xl bg-white border-[1.5px] border-gray-800 space-y-1"
						>
							<p
								class="text-[11px] font-bold uppercase text-gray-500"
							>
								Projected Result
							</p>
							<p
								class="text-base font-extrabold text-gray-900 font-mono-num"
							>
								{projectedStats.percentage.toFixed(2)}%
								<span class="text-xs font-normal text-gray-600">
									({projectedStats.totalPresent} / {projectedStats.totalConducted})
								</span>
							</p>
							<p
								class="text-xs font-bold {projectedStats.bunks
									.type === 'bunks_left'
									? 'text-emerald-700'
									: 'text-rose-700'}"
							>
								{#if projectedStats.totalConducted === 0}
									Add upcoming classes to simulate.
								{:else if projectedStats.bunks.type === "bunks_left"}
									{projectedStats.bunks.count} bunk{projectedStats
										.bunks.count === 1
										? ""
										: "s"} left.
								{:else if projectedStats.bunks.impossible}
									Cannot reach {course.threshold}% at 100%
									target.
								{:else}
									{projectedStats.bunks.count} class{projectedStats
										.bunks.count === 1
										? ""
										: "es"} to recover.
								{/if}
							</p>
						</div>
					</div>

					<!-- Disclaimer -->
					<div
						class="flex items-start gap-2 text-[11px] text-violet-950 bg-violet-100 border border-violet-300 rounded-xl p-2.5"
					>
						<AlertCircle
							class="w-4 h-4 shrink-0 mt-0.5 text-violet-700"
						/>
						<p>
							Forecast simulation only — doesn't modify actual
							records
						</p>
					</div>
					</div>
				</div>
			{/if}
		</div>

		<!-- Bottom Action -->
		<div
			class="pt-4 mt-4 border-t border-dashed border-gray-300 flex items-center justify-between gap-3"
		>
			<span class="text-[11px] text-gray-500">
				OD {course.odIsPresent
					? "counts as Present ✓"
					: "does not count as Present ×"}
			</span>
			<button
				type="button"
				onclick={() => (forecastMode = !forecastMode)}
				class="paper-btn inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-extrabold {forecastMode
					? 'bg-[#E5E7EB] text-gray-900'
					: 'bg-[#C4B5FD] hover:bg-[#a78bfa] text-gray-900'}"
			>
				<TrendingUp class="w-4 h-4" />
				{forecastMode ? "Close Forecast" : "Forecast"}
			</button>
		</div>
	</div>
</div>

<style>
	@media (max-width: 419px) {
		.forecast-modal {
			max-width: 100%;
			border-radius: 0;
			border-left-width: 0;
			border-right-width: 0;
		}
	}

	.forecast-modal-overflows {
		max-height: 100vh;
		max-height: 100dvh;
		overflow-y: auto;
		border-radius: 0;
		border-top-width: 0;
		border-bottom-width: 0;
	}
</style>
