<script lang="ts">
	import { userPreferences } from "$lib/stores/preferences";

	let {
		showBottomNav = false,
	}: {
		showBottomNav?: boolean;
	} = $props();

	const isDetailedDefault = $derived(
		$userPreferences.launchOverviewView === "detailed",
	);
</script>

<div
	class="space-y-5 animate-pulse {showBottomNav
		? 'pb-[calc(5.75rem+env(safe-area-inset-bottom,0px))]'
		: 'pb-6'}"
	aria-busy="true"
	aria-label="Loading dashboard"
>
	<!-- Today's Classes Skeleton -->
	<section class="space-y-2.5">
		<div class="flex flex-wrap items-center justify-between gap-2 px-0.5">
			<div class="space-y-1.5">
				<div class="h-6 w-36 rounded-lg bg-surface-track"></div>
				<div class="h-3.5 w-24 rounded-md bg-surface-muted"></div>
			</div>
			<div class="flex items-center gap-1.5 px-2.5 py-1.5 shrink-0">
				<div class="h-3.5 w-16 rounded-md bg-surface-muted"></div>
				<div class="w-3.5 h-3.5 rounded bg-surface-muted"></div>
			</div>
		</div>

		<div class="flex flex-wrap items-stretch gap-2">
			{#each [1, 2, 3, 4] as item (item)}
				<div class="paper-card-sm bg-surface-raised px-3 py-2.5 space-y-1.5">
					<div class="flex items-center gap-2">
						<div class="w-6 h-6 rounded-lg bg-surface-track shrink-0"></div>
						<div class="h-3.5 w-14 rounded bg-surface-track"></div>
						<div class="h-3 w-10 rounded bg-surface-muted"></div>
					</div>
					<div class="h-3 w-16 rounded bg-surface-muted"></div>
				</div>
			{/each}
		</div>
	</section>

	<!-- Attendance Overview Skeleton (borderless, matches current layout) -->
	<section class="space-y-2.5">
		<div class="flex items-center justify-between gap-3 px-0.5">
			<div class="h-6 w-48 rounded-lg bg-surface-track"></div>
			<div class="h-8 w-24 rounded-xl border-[1.5px] border-edge-subtle bg-surface-raised shrink-0"></div>
		</div>

		{#if isDetailedDefault}
			<div class="mb-4 pb-3 border-b border-dashed border-edge-subtle flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
				<div class="space-y-1.5">
					<div class="h-3 w-28 rounded bg-surface-muted"></div>
					<div class="flex items-baseline gap-2">
						<div class="h-8 w-20 rounded-lg bg-surface-track"></div>
						<div class="h-3.5 w-24 rounded bg-surface-muted"></div>
					</div>
				</div>
				<div class="flex flex-wrap items-center gap-x-6 sm:gap-x-8 md:gap-x-10">
					{#each [1, 2, 3] as stat (stat)}
						<div class="space-y-1.5">
							<div class="h-2.5 w-14 rounded bg-surface-muted"></div>
							<div class="h-6 w-8 rounded-md bg-surface-track"></div>
						</div>
					{/each}
				</div>
			</div>

			<div class="grid grid-cols-1 md:grid-cols-2 gap-4 w-full max-w-md md:max-w-[57rem] mx-auto">
				{#each [1, 2, 3, 4] as card (card)}
					<div class="paper-card-sm bg-surface-raised p-3.5 sm:p-4 space-y-2.5">
						<div class="flex items-center justify-between gap-2">
							<div class="flex items-center gap-2 min-w-0">
								<div class="w-7 h-7 rounded-lg bg-surface-track shrink-0"></div>
								<div class="h-3.5 w-14 rounded bg-surface-track"></div>
								<div class="h-5 w-12 rounded-md bg-surface-muted"></div>
							</div>
							<div class="h-3.5 w-12 rounded bg-surface-muted shrink-0"></div>
						</div>
						<div class="h-3 w-full rounded-full bg-surface-track"></div>
					</div>
				{/each}
			</div>
		{:else}
			<div class="flex flex-col md:flex-row items-center justify-center gap-3 md:gap-10 py-2">
				<div class="flex items-center justify-center gap-4 sm:gap-6 shrink-0">
					<div
						class="w-[200px] h-[200px] min-[430px]:w-[228px] min-[430px]:h-[228px] sm:w-[260px] sm:h-[260px] rounded-full border-[24px] sm:border-[28px] border-surface-track flex flex-col items-center justify-center gap-1.5 shrink-0"
					>
						<div class="h-3 w-14 rounded bg-surface-muted"></div>
						<div class="h-7 w-20 rounded-lg bg-surface-track"></div>
						<div class="h-3 w-12 rounded bg-surface-muted"></div>
					</div>

					<div class="flex flex-col gap-3 sm:gap-3.5 shrink-0">
						{#each [1, 2, 3] as stat (stat)}
							<div class="space-y-1">
								<div class="h-2.5 w-14 rounded bg-surface-muted"></div>
								<div class="h-6 w-7 rounded-md bg-surface-track"></div>
							</div>
						{/each}
					</div>
				</div>

				<div class="w-full max-w-md space-y-2">
					{#each [1, 2, 3, 4] as row (row)}
						<div class="paper-card-sm bg-surface-raised relative overflow-hidden px-3 pt-2 pb-2.5 flex items-center justify-between gap-2">
							<div class="flex items-center gap-2 min-w-0">
								<div class="w-3.5 h-3.5 rounded-md bg-surface-track shrink-0"></div>
								<div class="h-3.5 w-12 rounded bg-surface-track"></div>
								<div class="h-3 w-24 rounded bg-surface-muted"></div>
							</div>
							<div class="h-3.5 w-9 rounded bg-surface-track shrink-0"></div>
							<div class="absolute inset-x-0 bottom-0 h-1 bg-surface-track"></div>
						</div>
					{/each}
				</div>
			</div>
		{/if}
	</section>
</div>

<!-- Tab Navigation Pill Skeleton (mobile bottom / desktop left rail) -->
<div
	aria-hidden="true"
	class="fixed z-40 pointer-events-none animate-pulse {showBottomNav
		? 'left-1/2 -translate-x-1/2 bottom-[calc(0.75rem+env(safe-area-inset-bottom,0px))] w-[calc(100vw-3.5rem)] max-w-md'
		: 'left-4 top-[calc(50%+1.75rem)] -translate-y-1/2'}"
>
	<div
		class="p-1.5 bg-surface-raised/95 border border-edge-subtle backdrop-blur-md {showBottomNav
			? 'w-full rounded-full flex items-center gap-1'
			: 'w-16 rounded-[2rem] flex flex-col items-center gap-1'}"
	>
		{#each [1, 2, 3, 4] as navItem (navItem)}
			<div
				class="{showBottomNav
					? 'flex-1 h-12 sm:h-[52px]'
					: 'w-[52px] h-[52px]'} rounded-full flex items-center justify-center {navItem === 1
					? 'bg-present-soft'
					: ''}"
			>
				<div class="w-5 h-5 rounded-md bg-surface-track"></div>
			</div>
		{/each}
	</div>
</div>
