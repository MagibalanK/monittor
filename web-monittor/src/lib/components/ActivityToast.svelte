<script lang="ts">
	import { activityToast } from '$lib/stores/activityToast';

	let { liftForBottomNav = false }: { liftForBottomNav?: boolean } = $props();

	const HIDE_DELAY_MS = 2500;

	let visible = $state(false);
	let hideTimer: ReturnType<typeof setTimeout> | null = null;

	$effect(() => {
		const current = $activityToast;
		if (hideTimer !== null) {
			clearTimeout(hideTimer);
			hideTimer = null;
		}

		if (!current) {
			visible = false;
			return;
		}

		visible = true;
		const timer = setTimeout(() => {
			visible = false;
			hideTimer = null;
		}, HIDE_DELAY_MS);
		hideTimer = timer;

		return () => {
			clearTimeout(timer);
			if (hideTimer === timer) hideTimer = null;
		};
	});
</script>

<div
	class="activity-toast fixed left-1/2 -translate-x-1/2 z-[56] w-max max-w-[calc(100vw-2rem)] transition-opacity duration-200 {visible
		? 'opacity-100'
		: 'opacity-0'} pointer-events-none"
	class:lifted={liftForBottomNav}
	aria-live="polite"
	role="status"
>
	{#if visible && $activityToast}
		<div
			class="paper-card paper-btn toast-shadow bg-surface-raised px-4 py-2.5 text-[13.5px] font-extrabold text-ink"
		>
			{$activityToast.message}
		</div>
	{/if}
</div>

<style>
	.activity-toast {
		bottom: calc(5rem + env(safe-area-inset-bottom, 0px));
	}

	@media (min-width: 720px) {
		.activity-toast {
			bottom: calc(1.5rem + env(safe-area-inset-bottom, 0px));
		}
	}

	.activity-toast.lifted {
		bottom: calc(5.5rem + env(safe-area-inset-bottom, 0px));
	}
</style>
