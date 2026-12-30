<script lang="ts">
	import { Lock, RefreshCw, Users, Zap } from "lucide-svelte";

	let {
		hasOwnedSemester = false,
		onJoinClick,
	}: {
		hasOwnedSemester?: boolean;
		onJoinClick: () => void;
	} = $props();

	const points = [
		{
			icon: Zap,
			title: "One setup for the whole class",
			body: "Share a 6-character code so nobody has to re-enter courses or timings.",
		},
		{
			icon: RefreshCw,
			title: "No cancellation guesswork",
			body: "Cancelled classes sync for everyone instead of getting lost in chats.",
		},
		{
			icon: Lock,
			title: "Your attendance stays yours",
			body: "Marks, notes, colors, thresholds, and hidden courses remain private.",
		},
		{
			icon: Users,
			title: "Shared upkeep & class stats",
			body: "Let course admins update slots and view anonymous class distribution.",
		},
	];
</script>

<div
	class="rounded-2xl border border-dashed border-edge-subtle bg-surface-muted p-4 sm:p-5 space-y-4"
>
	<div class="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-4">
		<div class="space-y-1.5 min-w-0">
			<p class="text-[11px] font-extrabold uppercase tracking-widest text-ink-subtle">
				Shared Semesters
			</p>
			<h3 class="text-[15px] sm:text-base font-extrabold tracking-tight text-ink leading-snug">
				One timetable, everyone in sync.
			</h3>
			<p class="text-[12.5px] text-ink-muted leading-relaxed">
				Build the schedule once and share a code. Everyone keeps their own attendance without the back-and-forth.
			</p>
		</div>

		<svg
			viewBox="0 0 228 108"
			class="w-48 sm:w-52 h-auto shrink-0 self-center sm:self-auto"
			aria-hidden="true"
		>
			<!-- Subtle stacked card behind the timetable -->
			<rect
				x="10"
				y="18"
				width="84"
				height="72"
				rx="10"
				fill="var(--t-empty-sheet-back)"
				stroke="var(--t-border-subtle)"
				stroke-width="1.25"
			/>
			<!-- Main shared timetable card -->
			<rect
				x="16"
				y="12"
				width="84"
				height="72"
				rx="10"
				fill="var(--t-surface-primary)"
				stroke="var(--t-border-strong)"
				stroke-width="1.5"
			/>
			<!-- Header bar -->
			<rect
				x="25"
				y="22"
				width="28"
				height="6"
				rx="3"
				fill="var(--t-ink-primary)"
				opacity="0.78"
			/>
			<circle cx="87" cy="25" r="3" fill="var(--t-present-fill)" stroke="var(--t-border-strong)" stroke-width="1" />
			<!-- Timetable slots grid -->
			<rect x="25" y="36" width="18" height="10" rx="3" fill="var(--t-present-fill)" stroke="var(--t-border-subtle)" stroke-width="1" />
			<rect x="47" y="36" width="22" height="10" rx="3" fill="var(--t-info-fill)" stroke="var(--t-border-subtle)" stroke-width="1" />
			<rect x="73" y="36" width="18" height="10" rx="3" fill="var(--t-surface-empty-cell)" stroke="var(--t-border-subtle)" stroke-width="1" stroke-dasharray="2 2" />

			<rect x="25" y="51" width="26" height="10" rx="3" fill="var(--t-od-fill)" stroke="var(--t-border-subtle)" stroke-width="1" />
			<rect x="55" y="51" width="15" height="10" rx="3" fill="var(--t-present-fill)" stroke="var(--t-border-subtle)" stroke-width="1" />
			<rect x="74" y="51" width="17" height="10" rx="3" fill="var(--t-info-fill)" stroke="var(--t-border-subtle)" stroke-width="1" />

			<rect x="25" y="66" width="16" height="10" rx="3" fill="var(--t-surface-empty-cell)" stroke="var(--t-border-subtle)" stroke-width="1" stroke-dasharray="2 2" />
			<rect x="45" y="66" width="24" height="10" rx="3" fill="var(--t-present-fill)" stroke="var(--t-border-subtle)" stroke-width="1" />
			<rect x="73" y="66" width="18" height="10" rx="3" fill="var(--t-od-fill)" stroke="var(--t-border-subtle)" stroke-width="1" />

			<!-- Subtle dashed sync paths fanning out to classmates -->
			<path
				d="M 100 48 C 124 48, 128 21, 152 21"
				fill="none"
				stroke="var(--t-border-hover)"
				stroke-width="1.4"
				stroke-dasharray="3.5 3.5"
				stroke-linecap="round"
			/>
			<path
				d="M 100 48 C 124 48, 128 53, 152 53"
				fill="none"
				stroke="var(--t-border-hover)"
				stroke-width="1.4"
				stroke-dasharray="3.5 3.5"
				stroke-linecap="round"
			/>
			<path
				d="M 100 48 C 124 48, 128 85, 152 85"
				fill="none"
				stroke="var(--t-border-hover)"
				stroke-width="1.4"
				stroke-dasharray="3.5 3.5"
				stroke-linecap="round"
			/>

			<!-- Minimal share-code node on the connector -->
			<rect
				x="108"
				y="40"
				width="28"
				height="16"
				rx="8"
				fill="var(--t-surface-raised)"
				stroke="var(--t-border-strong)"
				stroke-width="1.25"
			/>
			<circle cx="115.5" cy="48" r="1.4" fill="var(--t-ink-secondary)" />
			<circle cx="122" cy="48" r="1.4" fill="var(--t-ink-secondary)" />
			<circle cx="128.5" cy="48" r="1.4" fill="var(--t-ink-secondary)" />

			<!-- Classmate node 1 (present) -->
			<rect
				x="152"
				y="8"
				width="66"
				height="26"
				rx="9"
				fill="var(--t-surface-primary)"
				stroke="var(--t-border-strong)"
				stroke-width="1.35"
			/>
			<circle cx="166" cy="21" r="7.5" fill="var(--t-present-subtle)" stroke="var(--t-present-border)" stroke-width="1" />
			<circle cx="166" cy="18.7" r="2.2" fill="var(--t-ink-secondary)" />
			<path d="M 161.8 25.5 C 162.6 22.8, 169.4 22.8, 170.2 25.5" fill="none" stroke="var(--t-ink-secondary)" stroke-width="1.4" stroke-linecap="round" />
			<rect x="179" y="16" width="21" height="4" rx="2" fill="var(--t-surface-track)" />
			<rect x="179" y="23" width="14" height="3.5" rx="1.75" fill="var(--t-present-fill)" />
			<path d="M 205.5 21.5 l 2.2 2.2 l 4.2 -4.8" fill="none" stroke="var(--t-present-text)" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />

			<!-- Classmate node 2 (info) -->
			<rect
				x="152"
				y="40"
				width="66"
				height="26"
				rx="9"
				fill="var(--t-surface-primary)"
				stroke="var(--t-border-strong)"
				stroke-width="1.35"
			/>
			<circle cx="166" cy="53" r="7.5" fill="var(--t-info-subtle)" stroke="var(--t-border-subtle)" stroke-width="1" />
			<circle cx="166" cy="50.7" r="2.2" fill="var(--t-ink-secondary)" />
			<path d="M 161.8 57.5 C 162.6 54.8, 169.4 54.8, 170.2 57.5" fill="none" stroke="var(--t-ink-secondary)" stroke-width="1.4" stroke-linecap="round" />
			<rect x="179" y="48" width="24" height="4" rx="2" fill="var(--t-surface-track)" />
			<rect x="179" y="55" width="18" height="3.5" rx="1.75" fill="var(--t-info-fill)" />
			<circle cx="209" cy="53" r="2.5" fill="var(--t-info-text)" opacity="0.7" />

			<!-- Classmate node 3 (od) -->
			<rect
				x="152"
				y="72"
				width="66"
				height="26"
				rx="9"
				fill="var(--t-surface-primary)"
				stroke="var(--t-border-strong)"
				stroke-width="1.35"
			/>
			<circle cx="166" cy="85" r="7.5" fill="var(--t-od-subtle)" stroke="var(--t-border-subtle)" stroke-width="1" />
			<circle cx="166" cy="82.7" r="2.2" fill="var(--t-ink-secondary)" />
			<path d="M 161.8 89.5 C 162.6 86.8, 169.4 86.8, 170.2 89.5" fill="none" stroke="var(--t-ink-secondary)" stroke-width="1.4" stroke-linecap="round" />
			<rect x="179" y="80" width="18" height="4" rx="2" fill="var(--t-surface-track)" />
			<rect x="179" y="87" width="22" height="3.5" rx="1.75" fill="var(--t-od-fill)" />
			<circle cx="209" cy="85" r="2.5" fill="var(--t-od-text)" opacity="0.75" />
		</svg>
	</div>

	<div class="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-2.5 pt-3 border-t border-dashed border-edge-subtle">
		{#each points as point}
			{@const Icon = point.icon}
			<div class="flex items-start gap-2.5">
				<span
					class="w-6 h-6 rounded-lg bg-surface border border-edge-subtle flex items-center justify-center text-ink-secondary shrink-0 mt-0.5"
				>
					<Icon class="w-3.5 h-3.5" />
				</span>
				<div class="min-w-0">
					<p class="text-[12.5px] font-extrabold text-ink leading-snug">
						{point.title}
					</p>
					<p class="text-[12px] text-ink-muted leading-snug mt-0.5">
						{point.body}
					</p>
				</div>
			</div>
		{/each}
	</div>

	<div class="flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-0.5">
		<button
			type="button"
			onclick={onJoinClick}
			class="paper-btn px-3 py-1.5 rounded-xl bg-surface hover:bg-surface-subtle-hover text-[12.5px] font-extrabold text-ink"
		>
			Join with code
		</button>
		{#if hasOwnedSemester}
			<p class="text-[12px] text-ink-subtle">
				or expand any semester above to share it
			</p>
		{/if}
	</div>
</div>
