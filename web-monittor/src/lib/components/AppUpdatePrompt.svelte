<script lang="ts">
	import { onDestroy, onMount } from "svelte";
	import { updated } from "$app/state";
	import { fade, scale } from "svelte/transition";
	import { cubicOut } from "svelte/easing";
	import { RefreshCw, X } from "lucide-svelte";
	import {
		createAppUpdateChecker,
		reloadForAppUpdate,
	} from "$lib/pwa/appUpdateChecker";
	import { isNativeAndroid } from "$lib/mobile/platform";
	import {
		modalExitTransition,
		modalSwipeClose,
	} from "$lib/utils/modalSwipeClose";
	import { portal } from "$lib/utils/portal";
	import { lockScroll } from "$lib/utils/scrollLock";

	const DEFAULT_BAR_HEIGHT_PX = 34;

	let updateAvailable = $state(false);
	let dismissed = $state(false);
	let refreshing = $state(false);
	let barHeight = $state(0);

	const showPopup = $derived(updateAvailable && !dismissed);
	const showTopBar = $derived(updateAvailable && dismissed);

	function dismissPopup() {
		if (refreshing) return;
		dismissed = true;
	}

	async function handleRefresh() {
		if (refreshing) return;
		refreshing = true;
		await reloadForAppUpdate();
	}

	function clearRootOffset() {
		if (typeof document === "undefined") return;
		document.documentElement.removeAttribute("data-update-bar");
		document.documentElement.style.removeProperty("--app-update-bar-h");
	}

	$effect(() => {
		if (typeof document === "undefined") return;
		const root = document.documentElement;
		if (showTopBar) {
			const effectiveHeight =
				barHeight > 0 ? barHeight : DEFAULT_BAR_HEIGHT_PX;
			root.setAttribute("data-update-bar", "1");
			root.style.setProperty(
				"--app-update-bar-h",
				`${effectiveHeight}px`,
			);
		} else {
			clearRootOffset();
		}
	});

	$effect(() => {
		if (updated.current) {
			updateAvailable = true;
		}
	});

	onMount(() => {
		if (isNativeAndroid()) return;
		const checker = createAppUpdateChecker({
			checkForUpdate: () => updated.check(),
			onUpdateAvailable: () => {
				updateAvailable = true;
			},
		});
		checker.start();
		return () => checker.stop();
	});

	onDestroy(clearRootOffset);
</script>

<svelte:window
	onkeydown={(e) => {
		if (showPopup && e.key === "Escape") {
			e.stopImmediatePropagation();
			dismissPopup();
		}
	}}
/>

{#if showTopBar}
	<div
		class="shrink-0"
		style="height: var(--app-update-bar-h, {DEFAULT_BAR_HEIGHT_PX}px);"
		aria-hidden="true"
	></div>
	<div
		bind:offsetHeight={barHeight}
		class="update-top-bar fixed top-0 inset-x-0 z-[45] bg-present text-present-ink border-b border-edge"
		role="status"
		aria-live="polite"
	>
		<div
			class="w-full min-h-[34px] px-3 py-1 flex items-center justify-center gap-2.5 text-[12.5px] font-extrabold leading-none"
		>
			<span class="truncate">New update available</span>
			<button
				type="button"
				disabled={refreshing}
				onclick={() => void handleRefresh()}
				class="px-2.5 py-1 rounded-lg bg-surface hover:bg-surface-subtle-hover text-ink border border-edge text-[12px] font-extrabold inline-flex items-center gap-1 shrink-0 transition-colors cursor-pointer disabled:opacity-60"
			>
				<RefreshCw class="w-3 h-3" aria-hidden="true" />
				<span>{refreshing ? "Refreshing..." : "Refresh"}</span>
			</button>
		</div>
	</div>
{/if}

{#if showPopup}
	<div
		use:portal
		use:lockScroll
		transition:fade={{ duration: 160 }}
		class="modal-backdrop fixed inset-0 z-[10005] bg-backdrop backdrop-blur-[1px] flex items-center justify-center pt-16 overflow-y-auto overscroll-contain"
		onclick={(e) => {
			if (e.target === e.currentTarget) dismissPopup();
		}}
		role="presentation"
	>
		<div
			use:modalSwipeClose={{
				onClose: dismissPopup,
				enabled: !refreshing,
			}}
			in:scale={{
				start: 0.94,
				duration: 200,
				opacity: 0,
				easing: cubicOut,
			}}
			out:modalExitTransition
			class="paper-card relative w-full max-w-[340px] bg-surface-raised overflow-visible"
			role="dialog"
			aria-modal="true"
			tabindex="-1"
			aria-labelledby="app-update-title"
		>
			<button
				type="button"
				disabled={refreshing}
				onclick={dismissPopup}
				class="absolute top-2.5 right-2.5 z-10 p-1.5 rounded-lg text-ink-muted hover:text-ink-hover hover:bg-surface/70 transition-colors cursor-pointer disabled:opacity-50"
				aria-label="Dismiss update prompt"
			>
				<X class="w-4 h-4" />
			</button>

			<!-- Tinted sky header band matching Monittor's paper card style -->
			<div
				data-modal-titlebar
				class="update-sky-band relative h-[94px] rounded-t-[calc(1rem-1.5px)] border-b border-dashed border-edge-subtle"
			>
				<!-- Clipped clouds and subtle paper accents -->
				<div
					class="absolute inset-0 overflow-hidden rounded-t-[calc(1rem-1.5px)] pointer-events-none select-none"
					aria-hidden="true"
				>
					<svg
						viewBox="0 0 340 94"
						class="w-full h-full"
						fill="none"
						preserveAspectRatio="xMidYMax slice"
					>
						<!-- Left cloud -->
						<path
							d="M -6 72 C -6 62 4 56 14 58 C 19 46 37 44 45 55 C 54 54 62 60 63 70 C 69 72 72 78 72 86 H -6 Z"
							fill="var(--t-surface-primary)"
							stroke="var(--t-empty-slot-stroke)"
							stroke-width="1.25"
						/>
						<!-- Right cloud -->
						<path
							d="M 252 86 C 254 76 264 71 273 74 C 280 61 301 58 312 69 C 322 65 335 71 338 82 L 346 86 Z"
							fill="var(--t-surface-primary)"
							stroke="var(--t-empty-slot-stroke)"
							stroke-width="1.25"
						/>
						<!-- Subtle sparkle dots -->
						<circle
							cx="86"
							cy="28"
							r="2.2"
							fill="var(--t-empty-slot-stroke)"
						/>
						<circle
							cx="256"
							cy="24"
							r="2.5"
							fill="var(--t-empty-slot-stroke)"
						/>
						<path
							d="M 284 40 V 48 M 280 44 H 288"
							stroke="var(--t-empty-slot-stroke)"
							stroke-width="1.5"
							stroke-linecap="round"
						/>
						<path
							d="M 52 34 V 40 M 49 37 H 55"
							stroke="var(--t-empty-slot-stroke)"
							stroke-width="1.4"
							stroke-linecap="round"
						/>
					</svg>
				</div>

				<!-- Vector rocket breaking out above the card edge -->
				<svg
					viewBox="0 0 180 145"
					class="absolute left-1/2 -translate-x-1/2 -top-[58px] w-[166px] h-auto pointer-events-none select-none"
					fill="none"
					aria-hidden="true"
				>
					<defs>
						<clipPath id="update-rocket-body-clip">
							<path
								d="M 0 -46 C 18 -30, 22 -2, 18 24 L -18 24 C -22 -2, -18 -30, 0 -46 Z"
							/>
						</clipPath>
					</defs>

					<!-- Smoke puffs drifting down-left from the engine -->
					<g stroke="var(--t-border-card)" stroke-width="1.5">
						<circle
							cx="46"
							cy="118"
							r="3"
							fill="var(--t-surface-primary)"
						/>
						<circle
							cx="76"
							cy="134"
							r="2.6"
							fill="var(--t-empty-sheet-back)"
						/>
						<circle
							cx="52"
							cy="135"
							r="2.2"
							fill="var(--t-surface-primary)"
						/>
						<path
							d="M 79 86 A 9 9 0 0 1 88 97 A 11 11 0 0 1 78 112 A 8 8 0 0 1 71 128 A 7.5 7.5 0 0 1 56 128 A 8.5 8.5 0 0 1 56 113 A 11.5 11.5 0 0 1 67 98 A 9 9 0 0 1 79 86 Z"
							fill="var(--t-surface-primary)"
							stroke-linejoin="round"
						/>
						<path
							d="M 61 118 A 7 7 0 0 1 70 112"
							fill="none"
							stroke="var(--t-empty-slot-stroke)"
							stroke-width="1.4"
							stroke-linecap="round"
						/>
						<path
							d="M 71 102 A 6 6 0 0 1 78 98"
							fill="none"
							stroke="var(--t-empty-slot-stroke)"
							stroke-width="1.4"
							stroke-linecap="round"
						/>
					</g>

					<!-- Tilted rocket matching Monittor's empty-state paper-craft vector style -->
					<g transform="translate(102 58) rotate(32)">
						<!-- Exhaust flame -->
						<path
							d="M -7 31 C -8 40, -3 45, 0 47 C 3 45, 8 40, 7 31 Z"
							fill="var(--t-od-fill)"
							stroke="var(--t-border-button)"
							stroke-width="1.6"
							stroke-linejoin="round"
						/>

						<!-- Left & right fins -->
						<path
							d="M -18 8 C -29 12, -35 20, -36 28 C -29 27, -23 26, -17 24 Z"
							fill="var(--t-update-rocket-fin)"
							stroke="var(--t-border-button)"
							stroke-width="1.75"
							stroke-linejoin="round"
						/>
						<path
							d="M 18 8 C 29 12, 35 20, 36 28 C 29 27, 23 26, 17 24 Z"
							fill="var(--t-update-rocket-fin)"
							stroke="var(--t-border-button)"
							stroke-width="1.75"
							stroke-linejoin="round"
						/>

						<!-- Engine collar -->
						<path
							d="M -12 23 H 12 L 15 31 H -15 Z"
							fill="var(--t-empty-binder)"
							stroke="var(--t-border-button)"
							stroke-width="1.75"
							stroke-linejoin="round"
						/>

						<!-- Main rocket body (clipped for paper shade + nose cone band) -->
						<g clip-path="url(#update-rocket-body-clip)">
							<rect
								x="-24"
								y="-48"
								width="48"
								height="76"
								fill="var(--t-surface-primary)"
							/>
							<rect
								x="-24"
								y="-48"
								width="17"
								height="76"
								fill="var(--t-empty-sheet-back)"
							/>
							<rect
								x="-24"
								y="-48"
								width="48"
								height="27"
								fill="var(--t-update-rocket-tip)"
							/>
							<path
								d="M -21 -23 Q 0 -17 21 -23"
								fill="none"
								stroke="var(--t-border-button)"
								stroke-width="1.75"
							/>
						</g>
						<path
							d="M 0 -46 C 18 -30, 22 -2, 18 24 L -18 24 C -22 -2, -18 -30, 0 -46 Z"
							fill="none"
							stroke="var(--t-border-button)"
							stroke-width="1.75"
							stroke-linejoin="round"
						/>

						<!-- Stacked porthole windows -->
						<circle
							cx="0"
							cy="-5"
							r="8.5"
							fill="var(--t-od-fill)"
							stroke="var(--t-border-button)"
							stroke-width="1.75"
						/>
						<circle
							cx="0"
							cy="-5"
							r="5.2"
							fill="var(--t-info-fill)"
							stroke="var(--t-border-button)"
							stroke-width="1.5"
						/>
						<circle
							cx="-1.8"
							cy="-6.8"
							r="1.3"
							fill="var(--t-surface-primary)"
						/>

						<circle
							cx="0"
							cy="11.5"
							r="5.6"
							fill="var(--t-od-fill)"
							stroke="var(--t-border-button)"
							stroke-width="1.6"
						/>
						<circle
							cx="0"
							cy="11.5"
							r="3.2"
							fill="var(--t-info-fill)"
							stroke="var(--t-border-button)"
							stroke-width="1.4"
						/>
					</g>
				</svg>
			</div>

			<!-- Centered content -->
			<div class="px-6 pt-5 pb-6 text-center">
				<h2
					id="app-update-title"
					class="text-lg font-extrabold text-ink tracking-tight leading-tight"
				>
					Update available!
				</h2>
				<p
					class="text-[13px] text-ink-muted mt-2 leading-relaxed max-w-[260px] mx-auto"
				>
					Please refresh to update to the latest version
				</p>

				<div class="mt-5 flex flex-col items-center gap-2">
					<button
						type="button"
						disabled={refreshing}
						onclick={() => void handleRefresh()}
						class="paper-btn w-full max-w-[210px] py-2.5 px-5 rounded-xl bg-present hover:bg-present-hover text-sm font-extrabold text-present-ink inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
					>
						<RefreshCw class="w-4 h-4" aria-hidden="true" />
						<span>{refreshing ? "Refreshing..." : "Refresh App"}</span>
					</button>
					<button
						type="button"
						disabled={refreshing}
						onclick={dismissPopup}
						class="px-3 py-1 rounded-lg text-[13px] font-bold text-ink-muted hover:text-ink-hover transition-colors cursor-pointer disabled:opacity-50"
					>
						Dismiss
					</button>
				</div>
			</div>
		</div>
	</div>
{/if}

<style>
	.update-top-bar {
		padding-top: env(safe-area-inset-top, 0px);
	}

	.update-sky-band {
		background-color: var(--t-update-sky-bg);
	}
</style>
