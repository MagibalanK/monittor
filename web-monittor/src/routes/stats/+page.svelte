<script lang="ts">
	import { goto } from "$app/navigation";
	import {
		AlertCircle,
		ArrowLeft,
		BarChart3,
		BookOpen,
		Eye,
		EyeOff,
		Globe,
		RotateCcw,
		Users,
	} from "lucide-svelte";
	import { ApiError, fetchMobileStatsApi } from "$lib/api/client";
	import CourseIcon from "$lib/components/CourseIcon.svelte";
	import SharedDistributionChart from "$lib/components/SharedDistributionChart.svelte";
	import { clearMobileSessionToken } from "$lib/mobile/platform";
	import { resolvedTheme } from "$lib/stores/preferences";
	import { getThemedCourseColor } from "$lib/utils/constants";
	import { formatDateDDMMYYYY } from "$lib/utils/dates";
	import type {
		SharedSemesterStatsDTO,
		SharedSemesterSummaryOption,
		SubjectStatsDTO,
	} from "$lib/utils/sharedStats";
	import type { PageData } from "./$types";

	type StatsStreamPayload = {
		sharedSemesters: SharedSemesterSummaryOption[];
		selectedSemesterId: string | null;
		stats: SharedSemesterStatsDTO | null;
	};
	type StatsPageData = PageData & {
		statsPromise?: Promise<StatsStreamPayload>;
	};

	let { data }: { data: StatsPageData } = $props();

	type ChartStyleOption = "bars5" | "bars10" | "curve5";

	let chartStyle = $state<ChartStyleOption>("bars5");
	let selectedSubjectId = $state<string | null>(null);
	let showHiddenSubjects = $state(false);
	let resolvedPayload = $state<StatsStreamPayload | null>(null);
	let cachedSharedSemesters = $state<SharedSemesterSummaryOption[]>([]);
	let loading = $state(false);
	let loadError = $state<string | null>(null);
	let requestSeq = 0;

	async function consumeStatsPromise(
		promise: Promise<StatsStreamPayload>,
		seq: number,
	) {
		try {
			const payload = await promise;
			if (seq !== requestSeq) return;
			resolvedPayload = payload;
			cachedSharedSemesters = payload.sharedSemesters;
			loadError = null;
			loading = false;
		} catch (err) {
			if (seq !== requestSeq) return;
			if (err instanceof ApiError && err.status === 401) {
				clearMobileSessionToken();
				await goto("/login", { replaceState: true });
				return;
			}
			loadError =
				err instanceof Error && err.message
					? err.message
					: "Unable to load shared semester stats. Please try again.";
			loading = false;
		}
	}

	$effect(() => {
		const promise = data.statsPromise;
		if (!promise) {
			requestSeq += 1;
			loading = false;
			loadError = null;
			resolvedPayload = null;
			return;
		}
		const seq = ++requestSeq;
		loading = true;
		loadError = null;
		resolvedPayload = null;
		void consumeStatsPromise(promise, seq);
		return () => {
			if (seq === requestSeq) {
				requestSeq += 1;
			}
		};
	});

	function retryLoad() {
		const targetSemesterId = selectedSemesterId;
		const seq = ++requestSeq;
		loading = true;
		loadError = null;
		resolvedPayload = null;
		void consumeStatsPromise(fetchMobileStatsApi(targetSemesterId), seq);
	}

	const isDark = $derived($resolvedTheme === "dark");
	const isLoading = $derived(
		Boolean(data.statsPromise) && (loading || (!resolvedPayload && !loadError)),
	);
	const activePayload = $derived(data.statsPromise ? resolvedPayload : data);
	const stats = $derived(activePayload?.stats ?? null);
	const sharedSemesters = $derived(
		activePayload?.sharedSemesters ??
			(cachedSharedSemesters.length > 0
				? cachedSharedSemesters
				: data.sharedSemesters),
	);
	const selectedSemesterId = $derived(
		activePayload?.selectedSemesterId ?? data.selectedSemesterId,
	);

	const chartMode = $derived<"bars" | "curve">(
		chartStyle === "curve5" ? "curve" : "bars",
	);

	const hiddenCount = $derived(
		stats ? stats.subjects.filter((s) => s.viewerHidden).length : 0,
	);

	const selectableSubjects = $derived.by(() => {
		if (!stats) return [];
		return stats.subjects.filter((s) => showHiddenSubjects || !s.viewerHidden);
	});

	const selectedSubject = $derived.by(() => {
		if (selectableSubjects.length === 0) return null;
		return (
			selectableSubjects.find((s) => s.courseId === selectedSubjectId) ??
			selectableSubjects[0]
		);
	});

	const markMixPercents = $derived.by(() => {
		if (!stats) {
			return { total: 0, attended: 0, od: 0, absent: 0, cancelled: 0 };
		}
		const s = stats.overview.statusTotals;
		const total = s.attended + s.od + s.absent + s.cancelled;
		if (total === 0) {
			return { total: 0, attended: 0, od: 0, absent: 0, cancelled: 0 };
		}
		return {
			total,
			attended: (s.attended / total) * 100,
			od: (s.od / total) * 100,
			absent: (s.absent / total) * 100,
			cancelled: (s.cancelled / total) * 100,
		};
	});

	async function handleSelectSemester(e: Event) {
		const nextId = (e.currentTarget as HTMLSelectElement).value;
		if (!nextId) return;
		await goto(`/stats?semester=${encodeURIComponent(nextId)}`, {
			keepFocus: true,
		});
	}

	function formatDelta(delta: number | null): string {
		if (delta === null) return "";
		const sign = delta > 0 ? "+" : "";
		return `${sign}${delta.toFixed(1)}% vs avg`;
	}

	function subjectSharePercents(subject: SubjectStatsDTO) {
		const s = subject.statusTotals;
		const total = s.attended + s.od + s.absent + s.cancelled;
		if (total === 0) {
			return { total: 0, attended: 0, od: 0, absent: 0, cancelled: 0 };
		}
		return {
			total,
			attended: (s.attended / total) * 100,
			od: (s.od / total) * 100,
			absent: (s.absent / total) * 100,
			cancelled: (s.cancelled / total) * 100,
		};
	}

	function selectAndScrollToSubject(courseId: string) {
		const target = stats?.subjects.find((s) => s.courseId === courseId);
		if (target?.viewerHidden) {
			showHiddenSubjects = true;
		}
		selectedSubjectId = courseId;
		if (typeof document === "undefined") return;
		const el = document.getElementById("subject-stats-section");
		el?.scrollIntoView({ behavior: "smooth", block: "start" });
	}
</script>

<svelte:head>
	<title>
		{stats ? `${stats.semester.name} Stats • Monittor` : "Shared Stats • Monittor"}
	</title>
</svelte:head>

<div class="min-h-screen bg-canvas text-ink flex flex-col">
	<header class="page-header border-b border-edge-subtle bg-surface-raised sticky z-30">
		<div
			class="w-full max-w-6xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3"
		>
			<div class="flex items-center gap-3 min-w-0">
				<a
					href="/"
					class="paper-btn p-2 rounded-xl bg-surface hover:bg-surface-subtle-hover text-ink inline-flex items-center gap-1.5 text-[13px] font-extrabold shrink-0"
					title="Back to Dashboard"
				>
					<ArrowLeft class="w-3.5 h-3.5" />
					<span class="hidden sm:inline">Dashboard</span>
				</a>
				<div class="min-w-0">
					<h1 class="text-base sm:text-lg font-extrabold text-ink truncate">
						{stats ? stats.semester.name : "Shared Stats"}
					</h1>
					{#if stats}
						<p class="text-xs text-ink-muted font-mono-num truncate">
							{formatDateDDMMYYYY(stats.semester.startDate)} → {formatDateDDMMYYYY(stats.semester.endDate)}
						</p>
					{:else if isLoading}
						<div class="h-3 w-36 mt-1 rounded-full bg-surface-muted animate-pulse"></div>
					{/if}
				</div>
			</div>

			{#if sharedSemesters.length > 1 && selectedSemesterId}
				<div class="flex items-center gap-2 shrink-0 ml-auto">
					<select
						value={selectedSemesterId}
						onchange={handleSelectSemester}
						aria-label="Select shared semester"
						class="px-2.5 py-1.5 rounded-xl border-[1.5px] border-edge bg-surface text-[12.5px] font-bold text-ink max-w-44"
					>
						{#each sharedSemesters as sem (sem.id)}
							<option value={sem.id}>
								{sem.name} ({sem.memberCount})
							</option>
						{/each}
					</select>
				</div>
			{/if}
		</div>
	</header>

	<main class="w-full max-w-6xl mx-auto px-4 sm:px-6 py-5 space-y-5 flex-1">
		{#if isLoading}
			<div class="space-y-5" aria-busy="true" aria-live="polite">
				<span class="sr-only">Loading shared semester stats…</span>

				<section class="space-y-2.5">
					<div class="h-6 w-28 rounded-lg bg-surface-muted animate-pulse mx-0.5"></div>
					<div class="grid grid-cols-2 sm:grid-cols-3 gap-3">
						<div class="paper-card-sm p-3.5 bg-surface-raised space-y-2.5">
							<div class="h-3.5 w-20 rounded bg-surface-muted animate-pulse"></div>
							<div class="h-7 w-14 rounded-lg bg-surface-muted animate-pulse"></div>
							<div class="h-3 w-28 rounded bg-surface-muted animate-pulse"></div>
						</div>
						<div class="paper-card-sm p-3.5 bg-surface-raised space-y-2.5">
							<div class="h-3.5 w-20 rounded bg-surface-muted animate-pulse"></div>
							<div class="h-7 w-20 rounded-lg bg-surface-muted animate-pulse"></div>
							<div class="h-3 w-32 rounded bg-surface-muted animate-pulse"></div>
						</div>
						<div class="paper-card-sm p-3.5 bg-surface-raised col-span-2 sm:col-span-1 space-y-2.5">
							<div class="h-3.5 w-28 rounded bg-surface-muted animate-pulse"></div>
							<div class="h-7 w-16 rounded-lg bg-surface-muted animate-pulse"></div>
							<div class="h-3 w-36 rounded bg-surface-muted animate-pulse"></div>
						</div>
					</div>
				</section>

				<section class="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
					<div class="lg:col-span-7 paper-card bg-surface-raised p-4 sm:p-5 space-y-4">
						<div class="h-4 w-44 rounded bg-surface-muted animate-pulse"></div>
						<div class="h-44 rounded-xl bg-surface-muted animate-pulse"></div>
						<div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
							{#each [0, 1, 2, 3] as idx (idx)}
								<div class="h-14 rounded-xl bg-surface-muted animate-pulse"></div>
							{/each}
						</div>
					</div>
					<div class="lg:col-span-5 paper-card bg-surface-raised p-4 sm:p-5 space-y-3">
						<div class="h-4 w-36 rounded bg-surface-muted animate-pulse"></div>
						{#each [0, 1, 2, 3, 4] as idx (idx)}
							<div class="h-5 rounded-full bg-surface-muted animate-pulse"></div>
						{/each}
						<div class="h-10 rounded-xl bg-surface-muted animate-pulse mt-2"></div>
					</div>
				</section>

				<section class="paper-card bg-surface-raised p-4 sm:p-5 space-y-3">
					<div class="h-5 w-40 rounded-lg bg-surface-muted animate-pulse"></div>
					<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
						<div class="h-24 rounded-xl bg-surface-muted animate-pulse"></div>
						<div class="h-24 rounded-xl bg-surface-muted animate-pulse"></div>
					</div>
				</section>
			</div>
		{:else if loadError}
			<section class="paper-card bg-surface-raised p-8 sm:p-10 text-center space-y-3 max-w-lg mx-auto mt-6">
				<div
					class="w-12 h-12 mx-auto rounded-2xl border-[1.5px] border-edge bg-absent-subtle/60 flex items-center justify-center"
				>
					<AlertCircle class="w-6 h-6 text-absent-text" />
				</div>
				<div class="space-y-1">
					<h2 class="text-base font-extrabold text-ink">Couldn't Load Stats</h2>
					<p class="text-[13px] text-ink-muted leading-relaxed">
						{loadError}
					</p>
				</div>
				<div class="pt-1 flex flex-wrap items-center justify-center gap-2">
					<button
						type="button"
						onclick={retryLoad}
						class="paper-btn inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-present text-[13px] font-extrabold text-present-ink"
					>
						<RotateCcw class="w-3.5 h-3.5" />
						<span>Try Again</span>
					</button>
					<a
						href="/"
						class="paper-btn inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-surface hover:bg-surface-subtle-hover text-[13px] font-extrabold text-ink"
					>
						<ArrowLeft class="w-3.5 h-3.5" />
						<span>Dashboard</span>
					</a>
				</div>
			</section>
		{:else if !stats}
			<section class="paper-card bg-surface-raised p-8 sm:p-10 text-center space-y-3 max-w-lg mx-auto mt-6">
				<div
					class="w-12 h-12 mx-auto rounded-2xl border-[1.5px] border-edge bg-surface-muted flex items-center justify-center"
				>
					<Globe class="w-6 h-6 text-ink-strong" />
				</div>
				<div class="space-y-1">
					<h2 class="text-base font-extrabold text-ink">No Shared Semesters Yet</h2>
					<p class="text-[13px] text-ink-muted leading-relaxed">
						Stats appear once you share one of your semesters or join a classmate's shared semester using a 6-character code.
					</p>
				</div>
				<div class="pt-1">
					<a
						href="/"
						class="paper-btn inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-present text-[13px] font-extrabold text-present-ink"
					>
						<ArrowLeft class="w-3.5 h-3.5" />
						<span>Back to Dashboard</span>
					</a>
				</div>
			</section>
		{:else}
			{@const overview = stats.overview}

			<!-- Cohort KPI Strip -->
			<section class="space-y-2.5">
				<h2 class="text-lg sm:text-xl font-extrabold tracking-tight text-ink leading-tight px-0.5">
					Statistics
				</h2>

				<div class="grid grid-cols-2 sm:grid-cols-3 gap-3">
					<div class="paper-card-sm p-3.5 bg-surface-raised">
						<div class="flex items-center justify-between text-ink-subtle">
							<span class="text-xs font-bold uppercase tracking-wider">Members</span>
							<Users class="w-4 h-4" />
						</div>
						<p class="text-2xl font-extrabold font-mono-num text-ink mt-1">
							{overview.totalMemberCount}
						</p>
						<p class="text-xs text-ink-muted mt-0.5">
							{overview.activeMemberCount} active • {stats.semester.viewerRole === "OWNER" ? "Owner" : stats.semester.viewerRole === "ADMIN" ? "Admin" : "Member"}
						</p>
					</div>

					<div class="paper-card-sm p-3.5 bg-surface-raised">
						<div class="flex items-center justify-between text-ink-subtle">
							<span class="text-xs font-bold uppercase tracking-wider">Class Avg</span>
							<BarChart3 class="w-4 h-4" />
						</div>
						<p class="text-2xl font-extrabold font-mono-num text-ink mt-1">
							{overview.activeMemberCount > 0 ? `${overview.classAverage.toFixed(1)}%` : "—"}
						</p>
						<p class="text-xs text-ink-muted mt-0.5 font-mono-num">
							{#if overview.viewer.percentage !== null}
								You {overview.viewer.percentage.toFixed(1)}% ({formatDelta(overview.viewer.deltaFromAvg)})
							{:else if overview.activeMemberCount > 0}
								Median {overview.classMedian.toFixed(1)}%
							{:else}
								No marks logged yet
							{/if}
						</p>
					</div>

					<div class="paper-card-sm p-3.5 bg-surface-raised col-span-2 sm:col-span-1">
						<div class="flex items-center justify-between text-ink-subtle">
							<span class="text-xs font-bold uppercase tracking-wider">Safe Across All</span>
							<BookOpen class="w-4 h-4" />
						</div>
						<p class="text-2xl font-extrabold font-mono-num text-ink mt-1">
							{overview.allCoursesSafeCount}
							<span class="text-[13px] font-semibold text-ink-subtle">
								/ {overview.activeMemberCount}
							</span>
						</p>
						<p class="text-xs text-ink-muted mt-0.5">
							{#if overview.activeMemberCount > 0}
								{Math.round((overview.allCoursesSafeCount / overview.activeMemberCount) * 100)}% meeting every goal
							{:else}
								Waiting for activity
							{/if}
						</p>
					</div>
				</div>
			</section>

			<!-- Cohort Distribution + Weekday / Marks Insights -->
			<section class="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
				<!-- Overall Number vs Percentage Distribution -->
				<div class="lg:col-span-7 paper-card bg-surface-raised p-4 sm:p-5 flex flex-col justify-between gap-3">
					<div class="flex flex-wrap items-center justify-between gap-2">
						<div>
							<h2 class="text-sm font-extrabold text-ink">
								Overall Class Distribution
							</h2>
						</div>
					</div>

					{#if overview.activeMemberCount === 0}
						<div
							class="h-44 flex items-center justify-center rounded-xl border border-dashed border-edge-subtle bg-surface-muted text-[13px] font-bold text-ink-subtle"
						>
							No classes have been marked in this semester yet.
						</div>
					{:else}
						<SharedDistributionChart
							bins={chartStyle === "bars10" ? overview.bins10 : overview.bins5}
							mode={chartMode}
							accentColor="var(--t-info-fill)"
							threshold={overview.overallGoalThreshold}
							classAverage={overview.classAverage}
							viewerPercentage={overview.viewer.percentage}
						/>
					{/if}

					<!-- Attendance Brackets -->
					<div class="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-0.5">
						<div class="p-2 rounded-xl border border-edge-subtle bg-surface-muted">
							<p class="text-[11px] font-bold text-ink-subtle uppercase">90%+ Club</p>
							<p class="text-sm font-extrabold font-mono-num text-present-text">
								{overview.brackets.high90Plus}
								<span class="text-[11px] font-semibold text-ink-muted">peers</span>
							</p>
						</div>
						<div class="p-2 rounded-xl border border-edge-subtle bg-surface-muted">
							<p class="text-[11px] font-bold text-ink-subtle uppercase">{overview.overallGoalThreshold}–90%</p>
							<p class="text-sm font-extrabold font-mono-num text-ink">
								{overview.brackets.steadyGoalTo90}
								<span class="text-[11px] font-semibold text-ink-muted">peers</span>
							</p>
						</div>
						<div class="p-2 rounded-xl border border-edge-subtle bg-surface-muted">
							<p class="text-[11px] font-bold text-ink-subtle uppercase">Near Cutoff</p>
							<p class="text-sm font-extrabold font-mono-num text-od-text">
								{overview.brackets.nearEdge}
								<span class="text-[11px] font-semibold text-ink-muted">within 5%</span>
							</p>
						</div>
						<div class="p-2 rounded-xl border border-edge-subtle bg-absent-subtle/60">
							<p class="text-[11px] font-bold text-ink-muted uppercase">&lt; {overview.overallGoalThreshold}%</p>
							<p class="text-sm font-extrabold font-mono-num text-absent-text">
								{overview.brackets.belowGoal}
								<span class="text-[11px] font-semibold text-ink-muted">at risk</span>
							</p>
						</div>
					</div>
				</div>

				<!-- Weekday Rhythm + Mark Breakdown + Subject Extremes -->
				<div class="lg:col-span-5 paper-card bg-surface-raised p-4 sm:p-5 flex flex-col justify-between gap-4">
					<div class="space-y-2.5">
						<div class="flex items-center justify-between gap-2">
							<h2 class="text-sm font-extrabold text-ink">Weekday Attendance</h2>
							<span class="text-[11.5px] font-semibold text-ink-subtle">Cohort avg by day</span>
						</div>

						{#if overview.weekdayBreakdown.length === 0}
							<p class="text-[12.5px] text-ink-subtle py-4 text-center rounded-xl border border-dashed border-edge-subtle bg-surface-muted">
								No weekday attendance recorded yet.
							</p>
						{:else}
							<div class="space-y-1.5">
								{#each overview.weekdayBreakdown as dayRow (dayRow.day)}
									{@const isBest = overview.bestDay?.day === dayRow.day}
									{@const isWorst = overview.worstDay?.day === dayRow.day}
									<div class="flex items-center gap-2 text-xs">
										<span class="w-8 font-extrabold text-ink-secondary shrink-0">
											{dayRow.label}
										</span>
										<div class="flex-1 h-3 rounded-full bg-surface-track border border-edge-subtle overflow-hidden">
											<div
												class="h-full rounded-full transition-[width] duration-300 {isWorst
													? 'bg-absent'
													: isBest
														? 'bg-present'
														: 'bg-info'}"
												style="width: {dayRow.percentage}%;"
											></div>
										</div>
										<span class="w-11 text-right font-mono-num font-bold text-ink shrink-0">
											{dayRow.percentage.toFixed(0)}%
										</span>
										<span class="w-12 text-right font-mono-num text-[11px] text-ink-subtle shrink-0">
											({dayRow.conducted})
										</span>
									</div>
								{/each}
							</div>
						{/if}
					</div>

					<!-- Aggregate Mark Split -->
					<div class="space-y-2 pt-2 border-t border-dashed border-edge-subtle">
						<div class="flex items-center justify-between text-xs">
							<span class="font-extrabold text-ink">All Marks Breakdown</span>
							<span class="font-mono-num text-ink-muted">{markMixPercents.total} total</span>
						</div>
						{#if markMixPercents.total > 0}
							<div class="h-3 w-full rounded-full bg-surface-track border border-edge-subtle overflow-hidden flex">
								{#if markMixPercents.attended > 0}
									<div
										class="h-full bg-present"
										style="width: {markMixPercents.attended}%;"
										title="Present: {overview.statusTotals.attended}"
									></div>
								{/if}
								{#if markMixPercents.od > 0}
									<div
										class="h-full bg-od"
										style="width: {markMixPercents.od}%;"
										title="On Duty: {overview.statusTotals.od}"
									></div>
								{/if}
								{#if markMixPercents.absent > 0}
									<div
										class="h-full bg-absent"
										style="width: {markMixPercents.absent}%;"
										title="Absent: {overview.statusTotals.absent}"
									></div>
								{/if}
								{#if markMixPercents.cancelled > 0}
									<div
										class="h-full striped-cancelled"
										style="width: {markMixPercents.cancelled}%;"
										title="Cancelled: {overview.statusTotals.cancelled}"
									></div>
								{/if}
							</div>
							<div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-bold text-ink-muted">
								<span class="inline-flex items-center gap-1">
									<span class="w-2 h-2 rounded-full bg-present border border-edge"></span>
									Present {markMixPercents.attended.toFixed(0)}%
								</span>
								{#if overview.statusTotals.od > 0}
									<span class="inline-flex items-center gap-1">
										<span class="w-2 h-2 rounded-full bg-od border border-edge"></span>
										OD {markMixPercents.od.toFixed(0)}%
									</span>
								{/if}
								<span class="inline-flex items-center gap-1">
									<span class="w-2 h-2 rounded-full bg-absent border border-edge"></span>
									Absent {markMixPercents.absent.toFixed(0)}%
								</span>
								{#if overview.statusTotals.cancelled > 0}
									<span class="inline-flex items-center gap-1">
										<span class="w-2 h-2 rounded-full striped-cancelled border border-edge"></span>
										Cancelled {markMixPercents.cancelled.toFixed(0)}%
									</span>
								{/if}
							</div>
						{/if}
					</div>

					<!-- Subject Highlights -->
					{#if overview.highestSubject || overview.lowestSubject}
						<div class="grid grid-cols-2 gap-2 pt-2 border-t border-dashed border-edge-subtle">
							{#if overview.highestSubject}
								<button
									type="button"
									onclick={() => selectAndScrollToSubject(overview.highestSubject!.courseId)}
									class="p-2 rounded-xl border border-edge-subtle bg-present-subtle/60 hover:bg-present-subtle text-left transition-colors cursor-pointer"
								>
									<p class="text-[10.5px] font-extrabold uppercase text-present-text">
										Highest Avg
									</p>
									<p class="text-xs font-extrabold text-ink truncate mt-0.5">
										{overview.highestSubject.name}
									</p>
									<p class="text-[11.5px] font-mono-num font-bold text-ink-secondary">
										{overview.highestSubject.average.toFixed(1)}%
									</p>
								</button>
							{/if}
							{#if overview.lowestSubject}
								<button
									type="button"
									onclick={() => selectAndScrollToSubject(overview.lowestSubject!.courseId)}
									class="p-2 rounded-xl border border-edge-subtle bg-absent-subtle/60 hover:bg-absent-subtle text-left transition-colors cursor-pointer"
								>
									<p class="text-[10.5px] font-extrabold uppercase text-absent-text">
										Lowest Avg
									</p>
									<p class="text-xs font-extrabold text-ink truncate mt-0.5">
										{overview.lowestSubject.name}
									</p>
									<p class="text-[11.5px] font-mono-num font-bold text-ink-secondary">
										{overview.lowestSubject.average.toFixed(1)}%
									</p>
								</button>
							{/if}
						</div>
					{/if}
				</div>
			</section>

			<!-- Per-Subject Selectable Number vs Percentage Section -->
			<section id="subject-stats-section" class="space-y-3 scroll-mt-20">
				<div class="flex flex-wrap items-center justify-between gap-2.5 px-0.5">
					<div>
						<h2 class="text-lg font-extrabold tracking-tight text-ink">
							Subject Stats
						</h2>
						<p class="text-xs text-ink-muted">
							Select a subject to inspect its student distribution & breakdown
						</p>
					</div>

					<div class="flex flex-wrap items-center gap-2">
						<!-- Chart Resolution / Style Toggle -->
						<div
							class="inline-flex items-center rounded-xl border-[1.5px] border-edge bg-surface overflow-hidden text-[12px] font-extrabold"
							role="group"
							aria-label="Chart display mode"
						>
							<button
								type="button"
								onclick={() => (chartStyle = "bars5")}
								class="px-2.5 py-1.5 border-r border-edge transition-colors {chartStyle ===
								'bars5'
									? 'bg-surface-muted text-ink'
									: 'text-ink-muted hover:text-ink hover:bg-surface-subtle-hover'}"
							>
								5% Bars
							</button>
							<button
								type="button"
								onclick={() => (chartStyle = "bars10")}
								class="px-2.5 py-1.5 border-r border-edge transition-colors {chartStyle ===
								'bars10'
									? 'bg-surface-muted text-ink'
									: 'text-ink-muted hover:text-ink hover:bg-surface-subtle-hover'}"
							>
								10% Bars
							</button>
							<button
								type="button"
								onclick={() => (chartStyle = "curve5")}
								class="px-2.5 py-1.5 transition-colors {chartStyle === 'curve5'
									? 'bg-surface-muted text-ink'
									: 'text-ink-muted hover:text-ink hover:bg-surface-subtle-hover'}"
							>
								Curve
							</button>
						</div>

						{#if hiddenCount > 0}
							<button
								type="button"
								onclick={() => (showHiddenSubjects = !showHiddenSubjects)}
								class="paper-btn px-2.5 py-1.5 rounded-xl bg-surface hover:bg-surface-subtle-hover text-[12px] font-bold text-ink-secondary inline-flex items-center gap-1"
							>
								{#if showHiddenSubjects}
									<Eye class="w-3.5 h-3.5" />
									<span>Showing hidden ({hiddenCount})</span>
								{:else}
									<EyeOff class="w-3.5 h-3.5" />
									<span>Show hidden ({hiddenCount})</span>
								{/if}
							</button>
						{/if}
					</div>
				</div>

				{#if selectableSubjects.length === 0}
					<div class="paper-card bg-surface-raised p-8 text-center space-y-2">
						<p class="text-sm font-extrabold text-ink">No subjects available</p>
						<p class="text-[13px] text-ink-muted">
							{#if hiddenCount > 0 && !showHiddenSubjects}
								Your courses in this semester are hidden — toggle "Show hidden" above to view them.
							{:else}
								No courses have been added to this shared semester yet.
							{/if}
						</p>
					</div>
				{:else}
					<!-- Selectable Subject Pills -->
					<div
						class="flex flex-wrap items-center gap-2"
						role="group"
						aria-label="Select subject"
					>
						{#each selectableSubjects as subj (subj.courseId)}
							{@const pillColor = getThemedCourseColor(subj.color, isDark)}
							{@const isSelected = selectedSubject?.courseId === subj.courseId}
							<button
								type="button"
								aria-pressed={isSelected}
								onclick={() => (selectedSubjectId = subj.courseId)}
								class="paper-btn px-3 py-1.5 rounded-xl inline-flex items-center gap-2 text-[12.5px] font-extrabold transition-colors cursor-pointer {isSelected
									? 'bg-surface-muted text-ink ring-2 ring-focus-halo'
									: 'bg-surface hover:bg-surface-subtle-hover text-ink-secondary'}"
							>
								<span
									class="w-3 h-3 rounded-full border border-edge shrink-0"
									style="background-color: {pillColor};"
								></span>
								<span class="truncate max-w-44">{subj.name}</span>
								<span class="font-mono-num text-[11px] font-bold text-ink-muted">
									{subj.activeStudentCount > 0 ? `${subj.average.toFixed(0)}%` : "—"}
								</span>
							</button>
						{/each}
					</div>

					<!-- Selected Subject Detail Card -->
					{#if selectedSubject}
						{@const subject = selectedSubject}
						{@const courseColor = getThemedCourseColor(subject.color, isDark)}
						{@const shareMix = subjectSharePercents(subject)}
						{@const activeSafePct =
							subject.activeStudentCount > 0
								? Math.round(
										(subject.aboveThresholdCount / subject.activeStudentCount) * 100,
									)
								: 0}
						<article
							id="subject-card-{subject.courseId}"
							class="paper-card bg-surface-raised p-4 sm:p-5 space-y-4"
						>
							<!-- Subject Card Header -->
							<div class="flex items-start justify-between gap-3 pb-3 border-b border-dashed border-edge-subtle">
								<div class="flex items-start gap-3 min-w-0 flex-1">
									<span
										class="w-10 h-10 rounded-xl border-[1.5px] border-edge flex items-center justify-center shrink-0 mt-0.5"
										style="background-color: {courseColor};"
									>
										<CourseIcon
											name={subject.iconSvg}
											class="w-4.5 h-4.5 text-ink"
										/>
									</span>
									<div class="min-w-0">
										<div class="flex flex-wrap items-center gap-2">
											<h3 class="text-base sm:text-lg font-extrabold text-ink truncate">
												{subject.name}
											</h3>
											{#if subject.viewerHidden}
												<span class="px-1.5 py-0.5 rounded-md border border-edge-subtle bg-surface-muted text-[11px] font-bold text-ink-subtle">
													Hidden
												</span>
											{/if}
										</div>
										<p class="text-xs text-ink-muted font-mono-num">
											{subject.activeStudentCount} active
											{#if subject.inactiveCount > 0}
												• {subject.inactiveCount} inactive
											{/if}
											{#if subject.sharedCancellationCount > 0}
												• {subject.sharedCancellationCount} cancelled
											{/if}
										</p>
									</div>
								</div>

								<!-- Viewer Standing Pill -->
								{#if subject.viewer.percentage !== null}
									{@const viewerMeets = subject.viewer.percentage >= subject.viewerThreshold - 1e-9}
									<div class="text-right shrink-0">
										<span
											class="inline-flex items-center px-2.5 py-1 rounded-lg border border-edge text-xs font-mono-num font-extrabold {viewerMeets
												? 'bg-present text-present-ink'
												: 'bg-absent text-absent-ink'}"
										>
											You {subject.viewer.percentage.toFixed(1)}%
										</span>
										<p class="text-[11px] font-bold mt-0.5 text-ink-muted">
											{#if subject.viewer.beatsPercent !== null}
												Ahead of {subject.viewer.beatsPercent}% •
											{/if}
											{#if subject.viewer.bunks}
												<span class={subject.viewer.bunks.type === "bunks_left"
													? "text-present-text"
													: "text-absent-text"}>
													{#if subject.viewer.bunks.type === "bunks_left"}
														{subject.viewer.bunks.count} bunk{subject.viewer.bunks.count === 1 ? "" : "s"} left
													{:else if subject.viewer.bunks.impossible}
														Cannot reach {subject.viewerThreshold}%
													{:else}
														Recover {subject.viewer.bunks.count}
													{/if}
												</span>
											{/if}
										</p>
									</div>
								{:else}
									<span class="px-2.5 py-1 rounded-lg border border-edge-subtle bg-surface-muted text-xs font-bold text-ink-subtle shrink-0">
										No marks
									</span>
								{/if}
							</div>

							<!-- Two-Column Body: Number vs Percentage Graph + Cohort Stats -->
							<div class="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
								<div class="lg:col-span-7 flex flex-col justify-between gap-3">
									<!-- Quick Metrics Row -->
									<div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
										<div class="p-2.5 rounded-xl border border-edge-subtle bg-surface-muted">
											<p class="text-[10.5px] font-bold uppercase text-ink-subtle">Class Avg</p>
											<p class="text-base font-extrabold font-mono-num text-ink">
												{subject.activeStudentCount > 0 ? `${subject.average.toFixed(1)}%` : "—"}
											</p>
										</div>
										<div class="p-2.5 rounded-xl border border-edge-subtle bg-surface-muted">
											<p class="text-[10.5px] font-bold uppercase text-ink-subtle">Median</p>
											<p class="text-base font-extrabold font-mono-num text-ink">
												{subject.activeStudentCount > 0 ? `${subject.median.toFixed(1)}%` : "—"}
											</p>
										</div>
										<div class="p-2.5 rounded-xl border border-edge-subtle bg-surface-muted">
											<p class="text-[10.5px] font-bold uppercase text-ink-subtle">Range</p>
											<p class="text-base font-extrabold font-mono-num text-ink truncate">
												{subject.activeStudentCount > 0
													? `${subject.minPercentage.toFixed(0)}–${subject.maxPercentage.toFixed(0)}%`
													: "—"}
											</p>
										</div>
										<div class="p-2.5 rounded-xl border border-edge-subtle bg-surface-muted">
											<p class="text-[10.5px] font-bold uppercase text-ink-subtle">Above Goal</p>
											<p class="text-base font-extrabold font-mono-num text-ink">
												{subject.aboveThresholdCount}/{subject.activeStudentCount}
												<span class="text-[11px] font-semibold text-ink-muted">
													({activeSafePct}%)
												</span>
											</p>
										</div>
									</div>

									<!-- Number vs Percentage Graph -->
									{#if subject.activeStudentCount === 0}
										<div
											class="h-44 flex items-center justify-center rounded-xl border border-dashed border-edge-subtle bg-surface-muted text-[13px] font-bold text-ink-subtle"
										>
											No student marks logged for this subject yet.
										</div>
									{:else}
										<SharedDistributionChart
											bins={chartStyle === "bars10" ? subject.bins10 : subject.bins5}
											mode={chartMode}
											accentColor={courseColor}
											threshold={subject.sharedThreshold}
											classAverage={subject.average}
											viewerPercentage={subject.viewer.percentage}
										/>
									{/if}
								</div>

								<!-- Subject Breakdown Panel -->
								<div class="lg:col-span-5 paper-card-sm p-3.5 bg-surface-muted flex flex-col justify-between gap-3">
									<!-- Bunk Standing Across Cohort -->
									<div class="space-y-2">
										<p class="text-xs font-extrabold text-ink">Peer Standing</p>
										{#if subject.activeStudentCount === 0}
											<p class="text-xs text-ink-subtle">No peer data yet.</p>
										{:else}
											<div class="grid grid-cols-3 gap-2">
												<div class="p-2 rounded-xl border border-edge-subtle bg-present-subtle/60">
													<p class="text-[10.5px] font-bold uppercase text-present-text">Comfy (2+)</p>
													<p class="text-sm font-extrabold font-mono-num text-ink mt-0.5">
														{subject.bunksSummary.comfortableCount}
													</p>
												</div>
												<div class="p-2 rounded-xl border border-edge-subtle bg-surface">
													<p class="text-[10.5px] font-bold uppercase text-od-text">Tight (0–1)</p>
													<p class="text-sm font-extrabold font-mono-num text-ink mt-0.5">
														{subject.bunksSummary.borderlineCount}
													</p>
												</div>
												<div class="p-2 rounded-xl border border-edge-subtle bg-absent-subtle/60">
													<p class="text-[10.5px] font-bold uppercase text-absent-text">Recover</p>
													<p class="text-sm font-extrabold font-mono-num text-ink mt-0.5">
														{subject.bunksSummary.recoveryCount}
													</p>
												</div>
											</div>
										{/if}
									</div>

									<!-- Status Marks Mix -->
									<div class="space-y-1.5 pt-2 border-t border-dashed border-edge-subtle">
										<div class="flex items-center justify-between text-xs">
											<span class="font-extrabold text-ink">Logged Marks</span>
											<span class="font-mono-num text-ink-muted">
												{subject.avgConducted} avg conducted/peer
											</span>
										</div>
										{#if shareMix.total > 0}
											<div class="h-2.5 w-full rounded-full bg-surface-track border border-edge-subtle overflow-hidden flex">
												{#if shareMix.attended > 0}
													<div class="h-full bg-present" style="width: {shareMix.attended}%;" title="Present: {subject.statusTotals.attended}"></div>
												{/if}
												{#if shareMix.od > 0}
													<div class="h-full bg-od" style="width: {shareMix.od}%;" title="OD: {subject.statusTotals.od}"></div>
												{/if}
												{#if shareMix.absent > 0}
													<div class="h-full bg-absent" style="width: {shareMix.absent}%;" title="Absent: {subject.statusTotals.absent}"></div>
												{/if}
												{#if shareMix.cancelled > 0}
													<div class="h-full striped-cancelled" style="width: {shareMix.cancelled}%;" title="Cancelled: {subject.statusTotals.cancelled}"></div>
												{/if}
											</div>
											<div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-bold text-ink-muted font-mono-num">
												<span>P: {subject.statusTotals.attended}</span>
												{#if subject.statusTotals.od > 0}
													<span>OD: {subject.statusTotals.od}</span>
												{/if}
												<span>A: {subject.statusTotals.absent}</span>
												{#if subject.statusTotals.cancelled > 0}
													<span>Canc: {subject.statusTotals.cancelled}</span>
												{/if}
											</div>
										{:else}
											<p class="text-xs text-ink-subtle">No marks logged yet.</p>
										{/if}
									</div>

									<!-- Additional Facts: Spread, Schedule & Best/Lowest Days -->
									<div class="space-y-1.5 pt-2 border-t border-dashed border-edge-subtle text-xs">
										<div class="flex items-center justify-between">
											<span class="text-ink-muted font-semibold">Consistency (Std Dev)</span>
											<span class="font-mono-num font-bold text-ink">
												{subject.activeStudentCount > 0 ? `σ ${subject.stdDev.toFixed(1)}%` : "—"}
											</span>
										</div>
										<div class="flex items-center justify-between">
											<span class="text-ink-muted font-semibold">Weekly Slots</span>
											<span class="font-mono-num font-bold text-ink">
												{subject.repeatingSlotCount} repeating{#if subject.adHocSlotCount > 0} + {subject.adHocSlotCount} comp{/if}
											</span>
										</div>
										{#if subject.bestDay && subject.worstDay}
											<div class="flex items-center justify-between">
												<span class="text-ink-muted font-semibold">Best vs Lowest Day</span>
												<span class="font-mono-num font-bold text-ink">
													{subject.bestDay.label} {subject.bestDay.percentage.toFixed(0)}% / {subject.worstDay.label} {subject.worstDay.percentage.toFixed(0)}%
												</span>
											</div>
										{/if}
										{#if subject.viewer.percentage !== null && subject.viewer.deltaFromAvg !== null}
											<div class="flex items-center justify-between">
												<span class="text-ink-muted font-semibold">Your Margin vs Avg</span>
												<span class="font-mono-num font-bold {subject.viewer.deltaFromAvg >= 0
													? 'text-present-text'
													: 'text-absent-text'}">
													{formatDelta(subject.viewer.deltaFromAvg)}
												</span>
											</div>
										{/if}
									</div>
								</div>
							</div>
						</article>
					{/if}
				{/if}
			</section>
		{/if}
	</main>
</div>

<style>
	.page-header {
		top: var(--app-update-bar-h, 0px);
		padding-top: env(safe-area-inset-top, 0px);
	}

	:global(:root[data-update-bar="1"]) .page-header {
		padding-top: 0px;
	}
</style>
