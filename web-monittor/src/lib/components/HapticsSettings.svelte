<script lang="ts">
	import { fade, scale } from "svelte/transition";
	import { cubicOut } from "svelte/easing";
	import ToggleSwitch from "./ToggleSwitch.svelte";
	import {
		DEFAULT_HAPTIC_DURATION_MS,
		MAX_HAPTIC_DURATION_MS,
		MIN_HAPTIC_DURATION_MS,
		clampHapticDurationMs,
		hapticsPreferences,
		triggerHaptic,
		updateHapticsPreferences,
	} from "$lib/mobile/haptics";
	import { portal } from "$lib/utils/portal";
	import { lockScroll } from "$lib/utils/scrollLock";

	let {
		onModalOpenChange,
	}: {
		onModalOpenChange?: (open: boolean) => void;
	} = $props();

	let showStrengthModal = $state(false);
	let draftDurationMs = $state(DEFAULT_HAPTIC_DURATION_MS);
	let lastPreviewAt = 0;

	const sliderPercent = $derived(
		((draftDurationMs - MIN_HAPTIC_DURATION_MS) /
			(MAX_HAPTIC_DURATION_MS - MIN_HAPTIC_DURATION_MS)) *
			100,
	);

	function setModalOpen(open: boolean) {
		showStrengthModal = open;
		onModalOpenChange?.(open);
	}

	function openStrengthModal() {
		if (!$hapticsPreferences.enabled) return;
		draftDurationMs = $hapticsPreferences.durationMs;
		setModalOpen(true);
	}

	function closeStrengthModal() {
		setModalOpen(false);
	}

	function handleToggle(next: boolean) {
		updateHapticsPreferences({ enabled: next });
		if (next) {
			triggerHaptic($hapticsPreferences.durationMs);
		}
	}

	function handleSliderInput(e: Event & { currentTarget: HTMLInputElement }) {
		const next = clampHapticDurationMs(e.currentTarget.value);
		draftDurationMs = next;
		const now = Date.now();
		if (now - lastPreviewAt >= 140) {
			lastPreviewAt = now;
			triggerHaptic(next);
		}
	}

	function handleSliderCommit() {
		lastPreviewAt = Date.now();
		triggerHaptic(draftDurationMs);
	}

	function handleResetDefault() {
		draftDurationMs = DEFAULT_HAPTIC_DURATION_MS;
		lastPreviewAt = Date.now();
		triggerHaptic(DEFAULT_HAPTIC_DURATION_MS);
	}

	function handleConfirm() {
		updateHapticsPreferences({ durationMs: draftDurationMs });
		closeStrengthModal();
	}
</script>

<div class="paper-card-sm bg-surface-muted overflow-hidden">
	<label
		class="p-3.5 flex items-center justify-between gap-3 cursor-pointer"
	>
		<div>
			<p class="text-[13.5px] font-extrabold text-ink">
				Attendance haptics
			</p>
		</div>
		<ToggleSwitch
			checked={$hapticsPreferences.enabled}
			onChange={handleToggle}
			ariaLabel="Attendance haptics"
		/>
	</label>

	<button
		type="button"
		disabled={!$hapticsPreferences.enabled}
		onclick={openStrengthModal}
		class="w-full px-3.5 py-3 border-t border-dashed border-edge-subtle flex items-center justify-between gap-3 text-left transition-colors {$hapticsPreferences.enabled
			? 'hover:bg-surface-muted-hover cursor-pointer'
			: 'opacity-45 cursor-not-allowed'}"
	>
		<span class="text-[13.5px] font-extrabold text-ink">Vibration strength</span>
		<span class="text-[12.5px] font-mono-num text-ink-muted shrink-0">
			{$hapticsPreferences.durationMs} ms
		</span>
	</button>
</div>

{#if showStrengthModal}
	<div
		use:portal
		use:lockScroll
		transition:fade={{ duration: 160 }}
		class="modal-backdrop fixed inset-0 z-[10005] bg-backdrop backdrop-blur-[1px] flex items-center justify-center overflow-hidden overscroll-contain"
		onclick={(e) => {
			if (e.target === e.currentTarget) closeStrengthModal();
		}}
		onkeydown={(e) => {
			if (e.key === "Escape") {
				e.stopPropagation();
				closeStrengthModal();
			}
		}}
		role="dialog"
		aria-modal="true"
		tabindex="-1"
		aria-labelledby="haptic-strength-title"
	>
		<div
			transition:scale={{
				start: 0.94,
				duration: 200,
				opacity: 0,
				easing: cubicOut,
			}}
			class="modal-card paper-card w-full max-w-sm bg-surface-raised p-5 space-y-5"
		>
			<h3
				id="haptic-strength-title"
				class="text-base font-extrabold text-ink leading-tight"
			>
				Vibration strength
			</h3>

			<div class="space-y-4">
				<p
					class="text-center text-sm font-mono-num font-bold text-ink-secondary"
				>
					{draftDurationMs} ms
				</p>

				<div class="relative h-10 flex items-center select-none">
					{#if sliderPercent > 3}
						<div
							aria-hidden="true"
							class="pointer-events-none absolute left-0 h-5 rounded-l-full rounded-r-[4px] bg-present border border-edge"
							style="width: max(0px, calc({sliderPercent}% - 6px));"
						></div>
					{/if}

					{#if sliderPercent < 97}
						<div
							aria-hidden="true"
							class="pointer-events-none absolute right-0 h-5 rounded-r-full rounded-l-[4px] bg-surface-track border border-edge-subtle"
							style="left: min(100%, calc({sliderPercent}% + 6px));"
						>
							{#if sliderPercent < 90}
								<span
									class="absolute right-2 top-1/2 -translate-y-1/2 size-1.5 rounded-full bg-ink-subtle"
								></span>
							{/if}
						</div>
					{/if}

					<input
						type="range"
						min={MIN_HAPTIC_DURATION_MS}
						max={MAX_HAPTIC_DURATION_MS}
						step="1"
						value={draftDurationMs}
						oninput={handleSliderInput}
						onchange={handleSliderCommit}
						aria-label="Vibration strength in milliseconds"
						class="peer absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
					/>

					<div
						aria-hidden="true"
						class="pointer-events-none absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-1.5 h-8 rounded-full bg-ink peer-focus-visible:ring-2 peer-focus-visible:ring-ink-ring peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-surface-raised"
						style="left: {sliderPercent}%;"
					></div>
				</div>
			</div>

			<div class="flex items-center justify-between gap-2 pt-1">
				<button
					type="button"
					onclick={handleResetDefault}
					class="px-3 py-1.5 rounded-xl text-[13px] font-extrabold text-ink-secondary hover:bg-surface-subtle-hover transition-colors"
				>
					Default
				</button>

				<div class="flex items-center gap-1.5">
					<button
						type="button"
						onclick={closeStrengthModal}
						class="px-3 py-1.5 rounded-xl text-[13px] font-extrabold text-ink-secondary hover:bg-surface-subtle-hover transition-colors"
					>
						Cancel
					</button>
					<button
						type="button"
						onclick={handleConfirm}
						class="paper-btn px-4 py-1.5 rounded-xl bg-present hover:bg-present-hover text-[13px] font-extrabold text-ink"
					>
						OK
					</button>
				</div>
			</div>
		</div>
	</div>
{/if}
