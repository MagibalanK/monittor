<script lang="ts">
	import type { PercentageBin } from "$lib/utils/sharedStats";

	let {
		bins,
		mode = "bars",
		accentColor,
		threshold = 75,
		classAverage = null,
		viewerPercentage = null,
		yAxisLabel = "Students",
	}: {
		bins: PercentageBin[];
		mode?: "bars" | "curve";
		accentColor: string;
		threshold?: number;
		classAverage?: number | null;
		viewerPercentage?: number | null;
		yAxisLabel?: string;
	} = $props();

	let hoveredIdx = $state<number | null>(null);

	const W = 420;
	const H = 178;
	const PAD_L = 34;
	const PAD_R = 14;
	const PAD_T = 22;
	const PAD_B = 26;
	const PLOT_W = W - PAD_L - PAD_R;
	const PLOT_H = H - PAD_T - PAD_B;
	const BASE_Y = PAD_T + PLOT_H;

	const maxCount = $derived(Math.max(1, ...bins.map((b) => b.count)));

	const yTicks = $derived.by(() => {
		const ceil = Math.max(2, maxCount);
		const step = ceil <= 4 ? 1 : Math.ceil(ceil / 4);
		const top = Math.ceil(ceil / step) * step;
		const ticks: number[] = [];
		for (let v = 0; v <= top; v += step) {
			ticks.push(v);
		}
		return ticks;
	});

	const yMax = $derived(yTicks[yTicks.length - 1] || 2);

	function xPos(pct: number): number {
		const clamped = Math.min(100, Math.max(0, pct));
		return PAD_L + (clamped / 100) * PLOT_W;
	}

	function yPos(count: number): number {
		const clamped = Math.max(0, Math.min(yMax, count));
		return BASE_Y - (clamped / yMax) * PLOT_H;
	}

	const viewerBinIdx = $derived.by(() => {
		if (viewerPercentage === null || bins.length === 0) return -1;
		const clamped = Math.min(100, Math.max(0, viewerPercentage));
		const step = 100 / bins.length;
		return Math.min(bins.length - 1, Math.max(0, Math.floor(clamped / step)));
	});

	const threshX = $derived(xPos(threshold));

	const activeBin = $derived(
		hoveredIdx !== null && hoveredIdx >= 0 && hoveredIdx < bins.length
			? bins[hoveredIdx]
			: null,
	);

	// Monotone cubic Hermite spline so smoothed frequency curve never dips below Y=0
	const curvePaths = $derived.by(() => {
		if (bins.length === 0) return { line: "", area: "", points: [] as { cx: number; cy: number; idx: number }[] };
		const pts = bins.map((b, idx) => ({
			cx: xPos((b.from + b.to) / 2),
			cy: yPos(b.count),
			x: (b.from + b.to) / 2,
			y: b.count,
			idx,
		}));

		const allPts = [
			{ cx: xPos(0), cy: BASE_Y, x: 0, y: 0 },
			...pts,
			{ cx: xPos(100), cy: BASE_Y, x: 100, y: 0 },
		];

		const n = allPts.length;
		const slopes = new Array<number>(n).fill(0);
		const tangents = new Array<number>(n).fill(0);

		for (let i = 0; i < n - 1; i++) {
			const dx = allPts[i + 1].cx - allPts[i].cx;
			slopes[i] = dx > 0 ? (allPts[i + 1].cy - allPts[i].cy) / dx : 0;
		}
		for (let i = 1; i < n - 1; i++) {
			if (slopes[i - 1] * slopes[i] <= 0) {
				tangents[i] = 0;
			} else {
				tangents[i] = (slopes[i - 1] + slopes[i]) / 2;
			}
		}
		tangents[0] = slopes[0];
		tangents[n - 1] = slopes[n - 2];

		for (let i = 0; i < n - 1; i++) {
			if (Math.abs(slopes[i]) < 1e-6) {
				tangents[i] = 0;
				tangents[i + 1] = 0;
			} else {
				const a = tangents[i] / slopes[i];
				const b = tangents[i + 1] / slopes[i];
				const h = Math.hypot(a, b);
				if (h > 3) {
					const t = 3 / h;
					tangents[i] = t * a * slopes[i];
					tangents[i + 1] = t * b * slopes[i];
				}
			}
		}

		let line = `M ${allPts[0].cx.toFixed(2)} ${allPts[0].cy.toFixed(2)}`;
		for (let i = 0; i < n - 1; i++) {
			const dx = allPts[i + 1].cx - allPts[i].cx;
			const c1x = allPts[i].cx + dx / 3;
			const c1y = Math.min(BASE_Y, Math.max(PAD_T, allPts[i].cy + (tangents[i] * dx) / 3));
			const c2x = allPts[i + 1].cx - dx / 3;
			const c2y = Math.min(BASE_Y, Math.max(PAD_T, allPts[i + 1].cy - (tangents[i + 1] * dx) / 3));
			line += ` C ${c1x.toFixed(2)} ${c1y.toFixed(2)}, ${c2x.toFixed(2)} ${c2y.toFixed(2)}, ${allPts[i + 1].cx.toFixed(2)} ${allPts[i + 1].cy.toFixed(2)}`;
		}

		const area = `${line} L ${allPts[n - 1].cx.toFixed(2)} ${BASE_Y.toFixed(2)} L ${allPts[0].cx.toFixed(2)} ${BASE_Y.toFixed(2)} Z`;
		return {
			line,
			area,
			points: pts.map((p) => ({ cx: p.cx, cy: p.cy, idx: p.idx })),
		};
	});

	function binIsBelowThreshold(bin: PercentageBin): boolean {
		return (bin.from + bin.to) / 2 < threshold;
	}
</script>

<div class="space-y-1.5">
	<!-- Readout / Marker Legend Strip -->
	<div class="flex flex-wrap items-center justify-between gap-2 min-h-5 px-0.5 text-[12px]">
		{#if activeBin}
			<div class="flex flex-wrap items-center gap-2 font-bold text-ink">
				<span class="font-mono-num">{activeBin.label}</span>
				<span class="text-ink-muted">·</span>
				<span class="font-mono-num">
					{activeBin.count} {activeBin.count === 1 ? "student" : "students"} ({activeBin.sharePercent}%)
				</span>
				{#if hoveredIdx === viewerBinIdx}
					<span
						class="px-1.5 py-0.5 rounded-md border border-edge bg-surface-muted text-[10.5px] font-extrabold text-ink"
					>
						Includes you
					</span>
				{/if}
			</div>
		{:else}
			<span class="text-[11.5px] font-semibold text-ink-subtle">
				{yAxisLabel} vs Attendance %
			</span>
		{/if}

		<div class="flex flex-wrap items-center gap-2.5 text-[11px] font-bold text-ink-muted shrink-0">
			{#if classAverage !== null}
				<span class="inline-flex items-center gap-1 font-mono-num">
					<span class="w-2.5 border-t-[1.5px] border-dotted border-ink-subtle inline-block"></span>
					Avg {classAverage.toFixed(1)}%
				</span>
			{/if}
			<span class="inline-flex items-center gap-1 font-mono-num text-absent-text">
				<span class="w-2.5 border-t-[1.5px] border-dashed border-absent-fill inline-block"></span>
				Goal {threshold}%
			</span>
			{#if viewerPercentage !== null}
				<span class="inline-flex items-center gap-1 font-mono-num text-ink">
					<span class="w-2 h-2 rounded-full bg-ink border border-edge inline-block"></span>
					You {viewerPercentage.toFixed(1)}%
				</span>
			{/if}
		</div>
	</div>

	<div class="paper-card-sm p-2.5 sm:p-3 bg-surface">
		<svg
			viewBox="0 0 {W} {H}"
			class="w-full h-auto overflow-visible select-none"
			role="img"
			aria-label="Distribution of students across attendance percentages"
		>
			<!-- Horizontal Y-Axis Gridlines -->
			{#each yTicks as tick}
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
					x={PAD_L - 7}
					y={ty + 3.5}
					text-anchor="end"
					class="fill-ink-subtle text-[10.5px] font-mono-num"
				>
					{tick}
				</text>
			{/each}

			<!-- Y-axis baseline -->
			<line
				x1={PAD_L}
				y1={PAD_T}
				x2={PAD_L}
				y2={BASE_Y}
				stroke="var(--t-chart-grid)"
				stroke-width="1"
			/>

			<!-- X-axis ticks (0%, 25%, 50%, 75%, 100%) -->
			{#each [0, 25, 50, 75, 100] as tickPct}
				{@const tx = xPos(tickPct)}
				<line
					x1={tx}
					y1={BASE_Y}
					x2={tx}
					y2={BASE_Y + 4}
					stroke="var(--t-chart-grid)"
					stroke-width="1"
				/>
				<text
					x={tx}
					y={H - 6}
					text-anchor={tickPct === 0 ? "start" : tickPct === 100 ? "end" : "middle"}
					class="fill-ink-secondary text-[10.5px] font-mono-num"
				>
					{tickPct}%
				</text>
			{/each}

			<!-- Bars or Smooth Curve -->
			{#if mode === "bars"}
				{@const gap = bins.length > 10 ? 2.5 : 5.5}
				{#each bins as bin, idx}
					{@const x0 = xPos(bin.from)}
					{@const x1 = xPos(bin.to)}
					{@const slotW = x1 - x0}
					{@const barW = Math.max(4, slotW - gap)}
					{@const bx = x0 + (slotW - barW) / 2}
					{@const by = yPos(bin.count)}
					{@const bh = Math.max(0, BASE_Y - by)}
					{@const belowGoal = binIsBelowThreshold(bin)}
					{@const isHovered = hoveredIdx === idx}
					{@const hasViewer = idx === viewerBinIdx}

					{#if isHovered}
						<rect
							x={x0}
							y={PAD_T}
							width={slotW}
							height={PLOT_H}
							fill="var(--t-surface-subtle-hover)"
							rx="3"
						/>
					{/if}

					{#if bin.count > 0}
						<rect
							x={bx}
							y={by}
							width={barW}
							height={bh}
							rx="3"
							fill={belowGoal ? "var(--t-absent-fill)" : accentColor}
							fill-opacity={isHovered || hasViewer ? 1 : 0.85}
							stroke={hasViewer || isHovered ? "var(--t-border-strong)" : "var(--t-border-subtle)"}
							stroke-width={hasViewer || isHovered ? 1.6 : 1}
						/>
					{/if}

					<!-- Full-column hover/tap target -->
					<rect
						x={x0}
						y={PAD_T}
						width={slotW}
						height={PLOT_H}
						fill="transparent"
						class="cursor-pointer"
						role="presentation"
						onmouseenter={() => (hoveredIdx = idx)}
						onmouseleave={() => {
							if (hoveredIdx === idx) hoveredIdx = null;
						}}
						onclick={() => (hoveredIdx = hoveredIdx === idx ? null : idx)}
					/>
				{/each}
			{:else}
				{#if curvePaths.area}
					<path
						d={curvePaths.area}
						fill={accentColor}
						fill-opacity="0.32"
					/>
					<path
						d={curvePaths.line}
						fill="none"
						stroke="var(--t-chart-actual-line)"
						stroke-width="2.25"
						stroke-linejoin="round"
						stroke-linecap="round"
					/>
				{/if}

				{#each bins as bin, idx}
					{@const x0 = xPos(bin.from)}
					{@const x1 = xPos(bin.to)}
					{@const pt = curvePaths.points[idx]}
					{@const isHovered = hoveredIdx === idx}
					{#if pt && (bin.count > 0 || isHovered)}
						<circle
							cx={pt.cx}
							cy={pt.cy}
							r={isHovered ? 5 : 3.2}
							fill={binIsBelowThreshold(bin) ? "var(--t-absent-fill)" : accentColor}
							stroke="var(--t-chart-point-stroke)"
							stroke-width="1.5"
							class="pointer-events-none"
						/>
					{/if}
					<rect
						x={x0}
						y={PAD_T}
						width={x1 - x0}
						height={PLOT_H}
						fill="transparent"
						class="cursor-pointer"
						role="presentation"
						onmouseenter={() => (hoveredIdx = idx)}
						onmouseleave={() => {
							if (hoveredIdx === idx) hoveredIdx = null;
						}}
						onclick={() => (hoveredIdx = hoveredIdx === idx ? null : idx)}
					/>
				{/each}
			{/if}

			<!-- Class Average Reference Line -->
			{#if classAverage !== null}
				{@const avgX = xPos(classAverage)}
				<line
					x1={avgX}
					y1={PAD_T}
					x2={avgX}
					y2={BASE_Y}
					stroke="var(--t-ink-subtle)"
					stroke-width="1.5"
					stroke-dasharray="2 3"
					class="pointer-events-none"
				/>
			{/if}

			<!-- Threshold Goal Reference Line -->
			<line
				x1={threshX}
				y1={PAD_T - 2}
				x2={threshX}
				y2={BASE_Y}
				stroke="var(--t-chart-threshold-line)"
				stroke-width="1.75"
				stroke-dasharray="4 3"
				class="pointer-events-none"
			/>

			<!-- Viewer Position Marker ("You") -->
			{#if viewerPercentage !== null}
				{@const youX = xPos(viewerPercentage)}
				<line
					x1={youX}
					y1={PAD_T - 3}
					x2={youX}
					y2={BASE_Y}
					stroke="var(--t-ink-primary)"
					stroke-width="1.75"
					class="pointer-events-none"
				/>
				<circle
					cx={youX}
					cy={PAD_T - 4}
					r="4"
					fill="var(--t-ink-primary)"
					stroke="var(--t-surface-primary)"
					stroke-width="1.5"
					class="pointer-events-none"
				/>
			{/if}
		</svg>
	</div>
</div>
