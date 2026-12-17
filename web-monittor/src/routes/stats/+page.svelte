<script lang="ts">
	import { goto } from "$app/navigation";
	import { ArrowLeft } from "lucide-svelte";
	import { ApiError, fetchMobileStatsApi } from "$lib/api/client";
	import SharedStatsPanel from "$lib/components/SharedStatsPanel.svelte";
	import { clearMobileSessionToken } from "$lib/mobile/platform";
	import { formatDateDDMMYYYY } from "$lib/utils/dates";
	import type {
		SharedSemesterStatsDTO,
		SharedSemesterSummaryOption,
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

	async function handleSelectSemester(e: Event) {
		const nextId = (e.currentTarget as HTMLSelectElement).value;
		if (!nextId) return;
		await goto(`/stats?semester=${encodeURIComponent(nextId)}`, {
			keepFocus: true,
		});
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
		<SharedStatsPanel {isLoading} {loadError} {stats} onRetry={retryLoad} />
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
