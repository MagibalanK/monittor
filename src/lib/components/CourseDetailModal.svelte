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
	import { resolvedTheme } from "$lib/stores/preferences";
	import { getThemedCourseColor } from "$lib/utils/constants";
	import type {
		AttendanceStatus,
		TimelinePoint,
	} from "$lib/utils/calculations";
	import { projectForecast } from "$lib/forecast";
	import { DAY_LABELS, formatTimeShort } from "$lib/utils/dates";
	import {
		applyGuardedNumericInput,
		commitNumericDraft,
		handleGuardedNumericKeyDown,
		stepNumericValue,
		type NumericGuardOptions,
	} from "$lib/utils/inputGuards";
	import { modalExitTransition, modalSwipeClose } from "$lib/utils/modalSwipeClose";
	import { lockScroll } from "$lib/utils/scrollLock";
	import CourseIcon from "./CourseIcon.svelte";

	const FORECAST_MAX_CLASSES = 500;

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
	let simTotalText = $state("0");
	let simAttended = $state(0);
	let simAttendedText = $state("0");
	let includeOd = $state(true);
	let simThreshold = $state(75);

	// The OD toggle and threshold slider apply only in Forecast Mode; each effective value is an input.
	const effectiveIncludeOd = $derived(
		forecastMode ? includeOd : course.odIsPresent,
	);
	const effectiveThreshold = $derived(
		forecastMode ? simThreshold : course.threshold,
	);

	$effect(() => {
		includeOd = course.odIsPresent;
		simThreshold = course.threshold;
		forecastMode = false;
		simTotal = course.stats.totalConducted;
		simTotalText = String(course.stats.totalConducted);
		simAttended = course.stats.totalPresent;
		simAttendedText = String(course.stats.totalPresent);
	});

	const forecast = $derived(
		projectForecast({
			course,
			// Outside Forecast Mode the saved course is the projection input.
			simTotal: forecastMode ? simTotal : course.stats.totalConducted,
			simAttended: forecastMode ? simAttended : course.stats.totalPresent,
			includeOd: effectiveIncludeOd,
			threshold: effectiveThreshold,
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
	const maxForecastTotal = $derived(
		Math.max(FORECAST_MAX_CLASSES, baseStats.totalConducted),
	);
	const maxForecastAttended = $derived(
		Math.min(
			maxForecastTotal,
			Math.max(0, simTotal),
			baseStats.totalPresent + upcomingTotal,
		),
	);
	const attendedGuardOptions = $derived<NumericGuardOptions>({
		min: 0,
		max: maxForecastAttended,
		allowDecimal: false,
		fallback: 0,
	});
	const totalGuardOptions = $derived<NumericGuardOptions>({
		min: 0,
		max: maxForecastTotal,
		allowDecimal: false,
		fallback: 0,
	});
	const combinedPoints = $derived([...baseTimeline, ...forecastPoints]);

	function syncAttendedToBounds(nextTotal: number, odDelta = 0) {
		const nextBasePresent =
			course.stats.attended + (includeOd ? course.stats.od : 0);
		const nextBaseConducted =
			course.stats.attended + course.stats.absent + course.stats.od;
		const nextUpcoming = Math.max(0, nextTotal - nextBaseConducted);
		const nextMaxTotal = Math.max(FORECAST_MAX_CLASSES, nextBaseConducted);
		const nextMaxAttended = Math.min(
			nextMaxTotal,
			Math.max(0, nextTotal),
			nextBasePresent + nextUpcoming,
		);
		simAttended = Math.min(
			nextMaxAttended,
			Math.max(0, simAttended + odDelta),
		);
		simAttendedText = String(simAttended);
	}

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

	const isDark = $derived($resolvedTheme === "dark");

	function pointFill(pt: TimelinePoint): string {
		if (pt.isForecast) return "var(--t-chart-point-forecast)";
		switch (pt.status as AttendanceStatus) {
			case "ATTENDED":
				return "var(--t-chart-point-attended)";
			case "OD":
				return "var(--t-chart-point-od)";
			case "ABSENT":
				return "var(--t-chart-point-absent)";
			default:
				return "var(--t-chart-point-fallback)";
		}
	}
</script>

<svelte:window
	onkeydown={(e) => {
		if (e.key === "Escape") onClose();
	}}
/>

<div
	use:lockScroll
	transition:fade={{ duration: 160 }}
	class="fixed inset-0 z-50 bg-backdrop backdrop-blur-[1px] flex items-center justify-center overscroll-contain {forecastMode
		? `max-[419px]:px-0 min-[420px]:px-3 sm:px-5 ${forecastOverflowsHeight ? 'py-0 overflow-hidden' : 'py-3 sm:py-5 overflow-y-auto'}`
		: 'p-3 sm:p-5 overflow-y-auto'}"
	onclick={(e) => {
		if (e.target === e.currentTarget) onClose();
	}}
	onkeydown={(e) => {
		if (e.key === "Escape") onClose();
	}}
	role="dialog"
	aria-modal="true"
	tabindex="-1"
>
	<div
		bind:this={modalEl}
		use:modalSwipeClose={{ onClose }}
		in:scale={{
			start: 0.94,
			duration: 200,
			opacity: 0,
			easing: cubicOut,
		}}
		out:modalExitTransition
		class="paper-card w-full bg-surface-raised p-5 sm:p-6 transition-[max-width] duration-300 {forecastMode
			? `max-w-4xl forecast-modal ${forecastOverflowsHeight ? 'forecast-modal-overflows' : ''}`
			: 'max-w-2xl'}"
	>
		<!-- Modal Header -->
		<div
			data-modal-titlebar
			class="flex items-start justify-between gap-3 pb-4 border-b border-dashed border-edge-subtle"
		>
			<div class="flex items-start gap-3 min-w-0 flex-1">
				<span
					class="w-11 h-11 rounded-xl border-[1.5px] border-edge flex items-center justify-center shrink-0"
					style="background-color: {getThemedCourseColor(
						course.color,
						isDark,
					)};"
				>
					<CourseIcon
						name={course.iconSvg}
						class="w-5 h-5 text-ink"
					/>
				</span>
				<div class="min-w-0">
					<div class="flex flex-wrap items-center gap-2">
						<h2
							class="text-lg sm:text-xl font-extrabold text-ink truncate"
						>
							{course.name}
						</h2>
					</div>
					<div
						class="flex flex-wrap items-center gap-2 mt-1 text-[13px] text-ink-muted"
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
					class="p-1.5 rounded-lg text-ink-muted hover:text-ink-hover hover:bg-surface-subtle-hover transition-colors"
					title="Edit course"
					aria-label="Edit course"
				>
					<Pencil class="w-4 h-4" />
				</button>
				<button
					type="button"
					onclick={onClose}
					class="p-1.5 rounded-lg text-ink-muted hover:text-ink-hover hover:bg-surface-subtle-hover transition-colors"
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
					<div class="paper-card-sm p-2.5 bg-surface-muted">
						<p
							class="text-[11.5px] font-bold uppercase text-ink-subtle"
						>
							Current %
						</p>
						<p
							class="text-lg font-extrabold font-mono-num text-ink"
						>
							{projectedStats.percentage.toFixed(1)}%
						</p>
					</div>
					<div class="paper-card-sm p-2.5 bg-surface-muted">
						<p
							class="text-[11.5px] font-bold uppercase text-ink-subtle"
						>
							Present / Total
						</p>
						<p
							class="text-lg font-extrabold font-mono-num text-ink"
						>
							{projectedStats.totalPresent}/{projectedStats.totalConducted}
						</p>
					</div>
					<div class="paper-card-sm p-2.5 bg-surface-muted">
						<p
							class="text-[11.5px] font-bold uppercase text-ink-subtle"
						>
							OD / Cancelled
						</p>
						<p
							class="text-lg font-extrabold font-mono-num text-ink"
						>
							{course.stats.od} / {course.stats.cancelled}
						</p>
					</div>
					<div
						class="paper-card-sm p-2.5 {projectedStats.bunks
							.type === 'bunks_left'
							? 'bg-present-subtle'
							: 'bg-absent-subtle'}"
					>
						<p
							class="text-[11.5px] font-bold uppercase text-ink-muted"
						>
							{projectedStats.bunks.type === "bunks_left"
								? "Bunks Left"
								: "To Recover"}
						</p>
						<p
							class="text-lg font-extrabold font-mono-num text-ink"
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
					<div
						class="flex items-center justify-between px-0.5 text-[13px]"
					>
						<span class="text-sm font-extrabold text-ink">
							Trend
						</span>
						{#if hoveredPoint}
							<span class="font-mono-num font-bold text-ink-secondary">
								{hoveredPoint.label}: {hoveredPoint.percentage.toFixed(
									1,
								)}% ({hoveredPoint.attendedCumulative}/{hoveredPoint.conductedCumulative})
							</span>
						{:else}
							<span class="text-[12.5px] text-ink-subtle">
								{forecastMode
									? ""
									: `${baseTimeline.length} recorded class${baseTimeline.length === 1 ? "" : "es"}`}
							</span>
						{/if}
					</div>

					<div class="paper-card-sm p-3.5 bg-surface">
						{#if combinedPoints.length === 0}
							<div
								class="h-44 flex items-center justify-center text-[13px] text-ink-subtle border border-dashed border-edge-subtle rounded-xl bg-surface-muted"
							>
								Mark classes or toggle Forecast Mode to plot
								your attendance trajectory.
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
										stroke="var(--t-chart-grid)"
										stroke-width="1"
									/>
									<text
										x={PAD_L - 8}
										y={ty + 3.5}
										text-anchor="end"
										class="fill-ink-subtle text-[11.5px] font-mono-num"
									>
										{tick}%
									</text>
								{/each}

								<!-- Threshold Dashed Line -->
								<line
									x1={PAD_L}
									y1={yPos(effectiveThreshold)}
									x2={W - PAD_R}
									y2={yPos(effectiveThreshold)}
									stroke="var(--t-chart-threshold-line)"
									stroke-width="1.5"
									stroke-dasharray="5 4"
								/>
								<text
									x={W - PAD_R}
									y={yPos(effectiveThreshold) - 5}
									text-anchor="end"
									class="fill-absent-fill text-[11.5px] font-bold"
								>
									Goal {effectiveThreshold}%
								</text>

								<!-- Actual Polyline -->
								{#if actualPolyline}
									<polyline
										fill="none"
										stroke="var(--t-chart-actual-line)"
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
										stroke="var(--t-chart-forecast-line)"
										stroke-width="2.5"
										stroke-dasharray="6 4"
										stroke-linejoin="round"
										stroke-linecap="round"
										points={forecastPolyline}
									/>
								{/if}

								<!-- Interactive Data Points -->
								{#each combinedPoints as pt, idx}
									{@const cx = xPos(
										idx,
										combinedPoints.length,
									)}
									{@const cy = yPos(pt.percentage)}
									<circle
										{cx}
										{cy}
										r={hoveredIdx === idx ? 5.5 : 4}
										fill={pointFill(pt)}
										stroke="var(--t-chart-point-stroke)"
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
											class="fill-ink-secondary text-[10.5px] font-mono-num"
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
							class="inline-flex items-center gap-1.5 text-sm font-extrabold text-ink"
						>
							Forecast
						</span>
						<button
							type="button"
							onclick={() => {
								includeOd = course.odIsPresent;
								simThreshold = course.threshold;
								simTotal = course.stats.totalConducted;
								simTotalText = String(
									course.stats.totalConducted,
								);
								simAttended = course.stats.totalPresent;
								simAttendedText = String(
									course.stats.totalPresent,
								);
							}}
							class="text-[12.5px] font-bold text-ink-muted hover:text-ink-hover inline-flex items-center gap-1"
						>
							<RotateCcw class="w-3 h-3" /> Reset
						</button>
					</div>

					<div
						class="paper-card-sm p-4 bg-surface-muted space-y-4 flex-1 flex flex-col justify-between"
					>
						<div class="space-y-4">
							<!-- Attended Classes Control -->
							<div class="space-y-1.5">
								<label
									for="forecast-attended"
									class="block text-[13px] font-bold text-ink"
									>Attended Classes</label
								>
								<div
									class="flex items-center justify-center gap-2"
								>
									<button
										type="button"
										onclick={() => {
											simAttended = stepNumericValue(
												String(simAttended),
												-1,
												attendedGuardOptions,
											);
											simAttendedText =
												String(simAttended);
										}}
										disabled={simAttended <= 0}
										class="paper-btn p-1.5 rounded-lg bg-surface hover:bg-surface-muted-hover disabled:opacity-40"
										aria-label="Decrease attended classes"
									>
										<ChevronDown
											class="w-4 h-4 text-ink"
										/>
									</button>
									<input
										id="forecast-attended"
										type="text"
										inputmode="numeric"
										value={simAttendedText}
										onkeydown={(e) =>
											handleGuardedNumericKeyDown(
												e,
												attendedGuardOptions,
												(next) => {
													simAttended = next;
													simAttendedText =
														String(next);
												},
											)}
										oninput={(e) => {
											const next =
												applyGuardedNumericInput(
													e.currentTarget,
													simAttendedText,
													attendedGuardOptions,
												);
											simAttendedText = next;
											if (next !== "") {
												simAttended = Number(next);
											}
										}}
										onblur={() => {
											const next = commitNumericDraft(
												simAttendedText,
												attendedGuardOptions,
											);
											simAttended = next;
											simAttendedText = String(next);
										}}
										class="w-16 px-2 py-1 text-center rounded-lg border border-edge bg-surface font-mono-num text-sm font-extrabold"
									/>
									<button
										type="button"
										onclick={() => {
											simAttended = stepNumericValue(
												String(simAttended),
												1,
												attendedGuardOptions,
											);
											simAttendedText =
												String(simAttended);
										}}
										disabled={simAttended >=
											maxForecastAttended}
										class="paper-btn p-1.5 rounded-lg bg-surface hover:bg-surface-muted-hover disabled:opacity-40"
										aria-label="Increase attended classes"
									>
										<ChevronUp
											class="w-4 h-4 text-ink"
										/>
									</button>
								</div>
							</div>
							<!-- Total Classes Control -->
							<div class="space-y-1.5">
								<label
									for="forecast-total"
									class="block text-[13px] font-bold text-ink"
									>Total Classes</label
								>
								<div
									class="flex items-center justify-center gap-2"
								>
									<button
										type="button"
										onclick={() => {
											const next = stepNumericValue(
												String(simTotal),
												-1,
												totalGuardOptions,
											);
											simTotal = next;
											simTotalText = String(next);
											syncAttendedToBounds(next);
										}}
										disabled={simTotal <= 0}
										class="paper-btn p-1.5 rounded-lg bg-surface hover:bg-surface-muted-hover disabled:opacity-40"
										aria-label="Decrease total classes"
									>
										<ChevronDown
											class="w-4 h-4 text-ink"
										/>
									</button>
									<input
										id="forecast-total"
										type="text"
										inputmode="numeric"
										value={simTotalText}
										onkeydown={(e) =>
											handleGuardedNumericKeyDown(
												e,
												totalGuardOptions,
												(next) => {
													simTotal = next;
													simTotalText = String(next);
													syncAttendedToBounds(next);
												},
											)}
										oninput={(e) => {
											const next =
												applyGuardedNumericInput(
													e.currentTarget,
													simTotalText,
													totalGuardOptions,
												);
											simTotalText = next;
											if (next !== "") {
												simTotal = Number(next);
											}
										}}
										onblur={() => {
											const next = commitNumericDraft(
												simTotalText,
												totalGuardOptions,
											);
											simTotal = next;
											simTotalText = String(next);
											syncAttendedToBounds(next);
										}}
										class="w-16 px-2 py-1 text-center rounded-lg border border-edge bg-surface font-mono-num text-sm font-extrabold"
									/>
									<button
										type="button"
										onclick={() => {
											const next = stepNumericValue(
												String(simTotal),
												1,
												totalGuardOptions,
											);
											simTotal = next;
											simTotalText = String(next);
											syncAttendedToBounds(next);
										}}
										disabled={simTotal >= maxForecastTotal}
										class="paper-btn p-1.5 rounded-lg bg-surface hover:bg-surface-muted-hover disabled:opacity-40"
										aria-label="Increase total classes"
									>
										<ChevronUp
											class="w-4 h-4 text-ink"
										/>
									</button>
								</div>
							</div>

							<!-- Target Threshold Slider -->
							<div class="space-y-1">
								<div
									class="flex items-center justify-between gap-2"
								>
									<label
										for="forecast-threshold"
										class="text-[13px] font-bold text-ink"
									>
										Target Threshold
									</label>
									<span
										class="text-[13px] font-extrabold font-mono-num text-ink"
									>
										{simThreshold}%
									</span>
								</div>
								<input
									id="forecast-threshold"
									type="range"
									min="1"
									max="100"
									step={Number.isInteger(course.threshold)
										? 1
										: 0.5}
									bind:value={simThreshold}
									class="w-full accent-forecast-accent cursor-pointer"
								/>
								<div
									class="flex items-center justify-between text-[11.5px] font-mono-num text-ink-subtle"
								>
									<span>1%</span>
									<span>100%</span>
								</div>
							</div>

							<!-- Include OD Classes Checkbox -->
							<label
								class="flex items-center gap-2.5 p-2.5 rounded-xl bg-surface border border-edge cursor-pointer select-none"
							>
								<input
									type="checkbox"
									bind:checked={includeOd}
									onchange={() =>
										syncAttendedToBounds(
											simTotal,
											(includeOd ? 1 : -1) *
												course.stats.od,
										)}
									class="w-4 h-4 accent-forecast-accent rounded"
								/>
								<span class="text-[13px] font-bold text-ink">
									Include OD Classes as Present
								</span>
							</label>

							<!-- Outcome Card -->
							<div
								class="p-3 rounded-xl bg-surface border-[1.5px] border-edge space-y-1"
							>
								<p
									class="text-xs font-bold uppercase text-ink-subtle"
								>
									Projected Result
								</p>
								<p
									class="text-base font-extrabold text-ink font-mono-num"
								>
									{projectedStats.percentage.toFixed(2)}%
									<span
										class="text-[13px] font-normal text-ink-muted"
									>
										({projectedStats.totalPresent} / {projectedStats.totalConducted})
									</span>
								</p>
								<p
									class="text-[13px] font-bold {projectedStats
										.bunks.type === 'bunks_left'
										? 'text-present-text'
										: 'text-absent-text'}"
								>
									{#if projectedStats.bunks.type === "bunks_left"}
										{projectedStats.bunks.count} bunk{projectedStats
											.bunks.count === 1
											? ""
											: "s"} left.
									{:else if projectedStats.bunks.impossible}
										Cannot reach {effectiveThreshold}% at 100%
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
							class="flex items-start gap-2 text-[12.5px] text-ink-secondary bg-surface border border-edge-subtle rounded-xl p-2.5"
						>
							<AlertCircle
								class="w-4 h-4 shrink-0 mt-0.5 text-ink-subtle"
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
			class="pt-4 mt-4 border-t border-dashed border-edge-subtle flex items-center justify-between gap-3"
		>
			<span class="text-[12.5px] text-ink-subtle">
				OD {course.odIsPresent
					? "counts as Present ✓"
					: "does not count as Present ×"}
			</span>
			<button
				type="button"
				onclick={() => (forecastMode = !forecastMode)}
				class="paper-btn inline-flex items-center gap-2 px-4 py-2 rounded-xl text-[13px] font-extrabold {forecastMode
					? 'bg-surface-track text-ink'
					: 'bg-surface hover:bg-surface-subtle-hover text-ink'}"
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
