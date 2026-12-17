<script lang="ts">
	import { AlertTriangle, RefreshCw } from "lucide-svelte";
	import { saveStatus } from "$lib/stores/saveStatus";

	let { liftForBottomNav = false }: { liftForBottomNav?: boolean } = $props();

	let visible = $state(false);
	let hasActivity = false;
	let hideTimer: ReturnType<typeof setTimeout> | null = null;

	function clearHideTimer() {
		if (hideTimer !== null) {
			clearTimeout(hideTimer);
			hideTimer = null;
		}
	}

	$effect(() => {
		const currentStatus = $saveStatus.status;
		clearHideTimer();

		if (currentStatus === "saving" || currentStatus === "error") {
			hasActivity = true;
			visible = true;
			return;
		}

		if (currentStatus === "saved" && hasActivity) {
			visible = true;
			hideTimer = setTimeout(() => {
				visible = false;
				hideTimer = null;
			}, 1000);
		}

		return () => clearHideTimer();
	});
</script>

<div
	class="fixed z-60 transition-opacity duration-300 {visible
		? 'opacity-100'
		: 'opacity-0'} {$saveStatus.status === 'error' && visible
		? 'pointer-events-auto'
		: 'pointer-events-none'}"
	style="bottom: calc({liftForBottomNav ? '5rem' : '0.375rem'} + env(safe-area-inset-bottom, 0px)); right: calc(0.625rem + env(safe-area-inset-right, 0px));"
	aria-live="polite"
>
	{#if $saveStatus.status === "error"}
		<div
			class="paper-card max-w-xs sm:max-w-sm bg-absent-soft border-absent-border p-3.5 space-y-2.5"
			role="alert"
		>
			<div class="flex items-start gap-2.5">
				<AlertTriangle class="w-4 h-4 text-absent-strong shrink-0 mt-0.5" />
				<div class="min-w-0">
					<p class="text-sm font-extrabold text-absent-ink">
						Failed to save
					</p>
					<p class="text-[12.5px] text-absent-strong mt-0.5 wrap-break">
						{$saveStatus.errorMessage}
					</p>
					<p class="text-[12.5px] font-bold text-absent-ink mt-1">
						Please refresh the page
					</p>
				</div>
			</div>
			<div class="flex justify-end">
				<button
					type="button"
					onclick={() => window.location.reload()}
					class="paper-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-surface hover:bg-absent-subtle text-[13px] font-extrabold text-ink"
				>
					<RefreshCw class="w-3.5 h-3.5" /> Refresh
				</button>
			</div>
		</div>
	{:else if $saveStatus.status === "saving"}
		<span
			class="inline-flex items-baseline text-[13px] font-bold text-ink-muted select-none"
		>
			<span>Saving</span><span class="save-dots" aria-hidden="true"
				><span>.</span><span>.</span><span>.</span></span
			>
		</span>
	{:else}
		<span class="text-[13px] font-bold text-present-text select-none">Saved</span
		>
	{/if}
</div>

<style>
	.save-dots {
		display: inline-flex;
		margin-left: 1px;
	}

	.save-dots span {
		display: inline-block;
		animation: save-dot-bounce 1s ease-in-out infinite;
	}

	.save-dots span:nth-child(2) {
		animation-delay: 0.16s;
	}

	.save-dots span:nth-child(3) {
		animation-delay: 0.32s;
	}

	@keyframes save-dot-bounce {
		0%,
		60%,
		100% {
			transform: translateY(0);
			opacity: 0.55;
		}
		30% {
			transform: translateY(-3.5px);
			opacity: 1;
		}
	}
</style>
