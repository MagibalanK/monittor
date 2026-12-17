<script lang="ts">
	import type { CourseDTO } from "$lib/types";
	import { summarizeCourseScheduleDays } from "$lib/utils/dates";

	let {
		schedules,
		showEmpty = false,
	}: {
		schedules: readonly Pick<
			CourseDTO["schedules"][number],
			"scheduleType" | "day"
		>[];
		showEmpty?: boolean;
	} = $props();

	const daySummaries = $derived(summarizeCourseScheduleDays(schedules));
</script>

{#if daySummaries.length > 0}
	<span class="inline-flex flex-wrap items-center gap-1.5 min-w-0">
		{#each daySummaries as entry (entry.day)}
			<span class="inline-flex items-center gap-0.5 shrink-0">
				<span
					class="inline-flex items-center px-1.5 py-0.5 rounded-full border border-edge-subtle bg-surface-subtle text-[11px] font-bold leading-none text-ink-secondary"
				>
					{entry.label}
				</span>
				{#if entry.count > 1}
					<span
						class="text-[11px] font-mono-num font-bold leading-none text-ink-muted"
					>
						x{entry.count}
					</span>
				{/if}
			</span>
		{/each}
	</span>
{:else if showEmpty}
	<span class="text-[13px] text-ink-muted">No repeating slots configured</span>
{/if}
