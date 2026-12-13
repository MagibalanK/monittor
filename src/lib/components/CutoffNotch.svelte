<script lang="ts">
	import { RotateCcw } from "lucide-svelte";
	import { cubicOut } from "svelte/easing";
	import { fly } from "svelte/transition";
	import { formatShortDate } from "$lib/utils/dates";

	let {
		cutoffDate,
		onReset,
		onJump,
	}: {
		cutoffDate: string;
		onReset: () => void;
		onJump?: (dateIso: string) => void;
	} = $props();

	const formattedDate = $derived(formatShortDate(cutoffDate));
</script>

{#snippet notchEar(isRight: boolean)}
	<svg
		width="28"
		height="36"
		viewBox="0 0 28 36"
		class="shrink-0 block overflow-visible {isRight
			? 'cutoff-ear-right'
			: ''}"
		aria-hidden="true"
	>
		<path
			d="M 0 -1 L 29 -1 L 29 36 L 28 35.25 C 14 35.25, 13 0.75, 0 0.75 Z"
			fill="var(--notch-bg)"
		/>
		<path
			d="M 0 0.75 C 13 0.75, 14 35.25, 28 35.25"
			fill="none"
			stroke="var(--notch-border)"
			stroke-width="1.5"
		/>
	</svg>
{/snippet}

<div
	transition:fly={{ y: -40, duration: 200, opacity: 1, easing: cubicOut }}
	class="cutoff-notch-root w-full flex items-start pointer-events-none select-none"
>
	<div class="cutoff-notch-edge flex-1" aria-hidden="true"></div>

	<div class="pointer-events-auto inline-flex items-stretch shrink-0">
		{@render notchEar(false)}

		<div
			class="cutoff-notch-body relative h-[36px] inline-flex items-center gap-1.5 px-1.5"
		>
			{#if onJump}
				<button
					type="button"
					onclick={() => onJump(cutoffDate)}
					class="cutoff-notch-btn px-2 py-1 rounded-lg text-[13px] font-extrabold font-mono-num cursor-pointer inline-flex items-center whitespace-nowrap"
					title="Jump to week of {formattedDate}"
				>
					Until {formattedDate}
				</button>
			{:else}
				<span
					class="px-2 py-1 text-[13px] font-extrabold font-mono-num inline-flex items-center whitespace-nowrap"
				>
					Until {formattedDate}
				</span>
			{/if}

			<span class="cutoff-notch-sep h-3.5 w-px shrink-0" aria-hidden="true"
			></span>

			<button
				type="button"
				onclick={onReset}
				class="cutoff-notch-btn px-2 py-1 rounded-lg text-[13px] font-extrabold cursor-pointer inline-flex items-center gap-1 whitespace-nowrap"
				title="Reset date cutoff"
				aria-label="Reset date cutoff"
			>
				<RotateCcw class="w-3.5 h-3.5 shrink-0" />
				<span>Reset</span>
			</button>
		</div>

		{@render notchEar(true)}
	</div>

	<div class="cutoff-notch-edge flex-1" aria-hidden="true"></div>
</div>

<style>
	.cutoff-notch-root {
		--notch-bg: var(--t-canvas-bg);
		--notch-border: var(--t-border-card);
		--notch-ink: var(--t-ink-primary);
		--notch-sep: var(--t-ink-faint);
		--notch-hover: var(--t-surface-subtle-hover);
		color: var(--notch-ink);
	}

	.cutoff-notch-edge {
		height: 1.5px;
		background-color: var(--notch-border);
	}

	.cutoff-notch-body {
		background-color: var(--notch-bg);
		border-bottom: 1.5px solid var(--notch-border);
	}

	/* Seamless top bridge covering any subpixel DPR gap with the header bar above */
	.cutoff-notch-body::before {
		content: "";
		position: absolute;
		left: 0;
		right: 0;
		top: -1px;
		height: 2px;
		background-color: var(--notch-bg);
		pointer-events: none;
	}

	.cutoff-notch-sep {
		background-color: var(--notch-sep);
		opacity: 0.7;
	}

	.cutoff-notch-btn {
		color: var(--notch-ink);
		transition: background-color 120ms ease;
	}

	.cutoff-notch-btn:hover {
		background-color: var(--notch-hover);
	}

	.cutoff-ear-right {
		transform: scaleX(-1);
	}

	@media (prefers-reduced-motion: reduce) {
		.cutoff-notch-btn {
			transition: none;
		}
	}
</style>
