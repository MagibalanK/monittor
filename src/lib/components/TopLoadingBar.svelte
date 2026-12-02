<script lang="ts">
	import { navigating } from '$app/state';
	import { onDestroy, untrack } from 'svelte';
	import { activeExternalLoads, nextLoadingProgress } from './topLoadingBar';

	let active = $state(false);
	let visible = $state(false);
	let fading = $state(false);
	let progress = $state(0);

	let trickleTimer: ReturnType<typeof setInterval> | null = null;
	let fadeTimer: ReturnType<typeof setTimeout> | null = null;
	let hideTimer: ReturnType<typeof setTimeout> | null = null;
	let rafId: number | null = null;

	function clearTimers() {
		if (trickleTimer !== null) {
			clearInterval(trickleTimer);
			trickleTimer = null;
		}
		if (fadeTimer !== null) {
			clearTimeout(fadeTimer);
			fadeTimer = null;
		}
		if (hideTimer !== null) {
			clearTimeout(hideTimer);
			hideTimer = null;
		}
		if (rafId !== null && typeof cancelAnimationFrame === 'function') {
			cancelAnimationFrame(rafId);
			rafId = null;
		}
	}

	function startLoading() {
		clearTimers();
		active = true;
		visible = true;
		fading = false;
		progress = 10;

		if (typeof requestAnimationFrame === 'function') {
			rafId = requestAnimationFrame(() => {
				rafId = null;
				if (active) progress = 24;
			});
		} else {
			progress = 24;
		}

		trickleTimer = setInterval(() => {
			progress = nextLoadingProgress(progress);
		}, 140);
	}

	function finishLoading() {
		clearTimers();
		active = false;
		progress = 100;

		fadeTimer = setTimeout(() => {
			fadeTimer = null;
			fading = true;
			hideTimer = setTimeout(() => {
				hideTimer = null;
				visible = false;
				fading = false;
				progress = 0;
			}, 200);
		}, 160);
	}

	$effect(() => {
		const isBusy = navigating.to !== null || $activeExternalLoads > 0;
		untrack(() => {
			if (isBusy) {
				if (!active) startLoading();
			} else if (active) {
				finishLoading();
			}
		});
	});

	onDestroy(clearTimers);
</script>

{#if visible}
	<div
		class="top-loading-track fixed inset-x-0 z-[100] pointer-events-none transition-opacity duration-200 {fading
			? 'opacity-0'
			: 'opacity-100'}"
		role="progressbar"
		aria-valuemin={0}
		aria-valuemax={100}
		aria-valuenow={Math.round(progress)}
		aria-label="Loading page"
	>
		<div class="top-loading-bar h-full" style="width: {progress}%;"></div>
	</div>
{/if}

<style>
	.top-loading-track {
		top: env(safe-area-inset-top, 0px);
		height: 3px;
		background-color: rgba(134, 239, 172, 0.25);
	}

	:global(html.dark) .top-loading-track {
		background-color: rgba(43, 94, 71, 0.35);
	}

	.top-loading-bar {
		background-color: #4ade80;
		box-shadow: 0 0 6px rgba(74, 222, 128, 0.35);
		transition: width 160ms cubic-bezier(0.22, 1, 0.36, 1);
	}

	:global(html.dark) .top-loading-bar {
		background-color: #6ee7b7;
		box-shadow: 0 0 6px rgba(110, 231, 183, 0.3);
	}

	@media (prefers-reduced-motion: reduce) {
		.top-loading-bar {
			transition: none;
		}
	}
</style>
