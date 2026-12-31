<script lang="ts">
	import type { CourseDTO } from "$lib/types";
	import { formatTimeShort, summarizeCourseScheduleDays } from "$lib/utils/dates";

	type ScheduleLike = Pick<
		CourseDTO["schedules"][number],
		"scheduleType" | "day"
	> & {
		startTime?: string | null;
		endTime?: string | null;
	};

	let {
		schedules,
		showEmpty = false,
		showTimings = false,
	}: {
		schedules: readonly ScheduleLike[];
		showEmpty?: boolean;
		showTimings?: boolean;
	} = $props();

	const daySummaries = $derived(summarizeCourseScheduleDays(schedules));

	function getDayTimings(day: string): string[] {
		return schedules
			.filter(
				(s) =>
					s.scheduleType === "REPEATING" &&
					s.day === day &&
					(s.startTime || s.endTime),
			)
			.sort((a, b) => (a.startTime ?? "").localeCompare(b.startTime ?? ""))
			.map((s) => {
				if (s.startTime && s.endTime) {
					return `${formatTimeShort(s.startTime)}–${formatTimeShort(s.endTime)}`;
				}
				if (s.startTime) return formatTimeShort(s.startTime);
				return `until ${formatTimeShort(s.endTime)}`;
			});
	}
</script>

{#if daySummaries.length > 0}
	<span class="inline-flex flex-wrap items-center gap-1.5 min-w-0">
		{#each daySummaries as entry (entry.day)}
			{@const timings = showTimings ? getDayTimings(entry.day) : []}
			<span class="inline-flex items-center gap-0.5 shrink-0 max-w-full">
				<span
					class="inline-flex flex-wrap items-center gap-x-1 gap-y-0.5 px-1.5 py-0.5 rounded-full border border-edge-subtle bg-surface-subtle text-[11px] font-bold leading-none text-ink-secondary"
				>
					<span>{entry.label}</span>
					{#if timings.length > 0}
						<span class="font-mono-num font-semibold text-ink-muted">
							· {timings.join(", ")}
						</span>
					{/if}
				</span>
				{#if entry.count > 1 && timings.length < entry.count}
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
