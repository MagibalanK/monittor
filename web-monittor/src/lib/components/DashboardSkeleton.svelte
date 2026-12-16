<div class="space-y-5 animate-pulse" aria-busy="true" aria-label="Loading dashboard">
	<!-- Today's Classes Skeleton -->
	<section class="space-y-2.5">
		<div class="flex items-center justify-between gap-2 px-0.5">
			<div class="space-y-1.5">
				<div class="h-5 w-36 rounded-lg bg-surface-track"></div>
				<div class="h-3 w-28 rounded-md bg-surface-track"></div>
			</div>
			<div class="h-7 w-24 rounded-xl bg-surface-track"></div>
		</div>

		<div class="flex flex-wrap items-stretch gap-2">
			{#each [1, 2, 3] as item (item)}
				<div class="paper-card-sm bg-surface p-3 w-40 sm:w-44 space-y-2">
					<div class="flex items-center gap-2">
						<div class="w-6 h-6 rounded-lg bg-surface-track shrink-0"></div>
						<div class="h-3.5 w-20 rounded bg-surface-track"></div>
					</div>
					<div class="flex items-center justify-between gap-2">
						<div class="h-3 w-14 rounded bg-surface-subtle-hover"></div>
						<div class="h-3 w-10 rounded bg-surface-subtle-hover"></div>
					</div>
				</div>
			{/each}
		</div>
	</section>

	<!-- Overview / Donut Skeleton -->
	<section class="paper-card bg-surface p-4 sm:p-6 space-y-4">
		<div class="flex items-center justify-between gap-2">
			<div class="h-5 w-28 rounded-lg bg-surface-track"></div>
			<div class="h-7 w-24 rounded-xl bg-surface-track"></div>
		</div>

		<div class="flex flex-col md:flex-row items-center justify-center gap-6 md:gap-10 py-2">
			<div
				class="w-[220px] h-[220px] sm:w-[250px] sm:h-[250px] rounded-full border-[26px] border-surface-track flex flex-col items-center justify-center gap-2 shrink-0"
			>
				<div class="h-3 w-14 rounded bg-surface-track"></div>
				<div class="h-7 w-20 rounded-lg bg-surface-track"></div>
			</div>

			<div class="w-full max-w-sm space-y-2">
				{#each [1, 2, 3, 4] as row (row)}
					<div class="paper-card-sm bg-surface-raised px-3 py-2 flex items-center justify-between gap-3">
						<div class="flex items-center gap-2.5 min-w-0">
							<div class="w-4 h-4 rounded-md bg-surface-track shrink-0"></div>
							<div class="h-3.5 w-28 rounded bg-surface-track"></div>
						</div>
						<div class="h-3.5 w-16 rounded bg-surface-subtle-hover shrink-0"></div>
					</div>
				{/each}
			</div>
		</div>
	</section>

	<!-- Timetable Matrix Skeleton -->
	<section class="space-y-2.5">
		<div class="flex items-center justify-between gap-2 px-0.5">
			<div class="space-y-1.5">
				<div class="h-5 w-28 rounded-lg bg-surface-track"></div>
				<div class="h-3 w-40 rounded-md bg-surface-track"></div>
			</div>
			<div class="flex items-center gap-2">
				<div class="h-8 w-28 rounded-xl bg-surface-track"></div>
				<div class="h-8 w-24 rounded-xl bg-surface-track"></div>
			</div>
		</div>

		<div class="paper-card bg-surface p-3 sm:p-4 space-y-2 overflow-hidden">
			<div class="grid grid-cols-6 gap-2">
				{#each [1, 2, 3, 4, 5, 6] as col (col)}
					<div class="h-8 rounded-lg bg-surface-warm"></div>
				{/each}
			</div>
			{#each [1, 2, 3] as row (row)}
				<div class="grid grid-cols-6 gap-2">
					<div class="h-11 rounded-xl bg-surface-muted"></div>
					{#each [1, 2, 3, 4, 5] as cell (cell)}
						<div class="h-11 rounded-xl bg-surface-subtle-hover"></div>
					{/each}
				</div>
			{/each}
		</div>
	</section>
</div>
