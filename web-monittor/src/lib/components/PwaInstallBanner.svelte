<script lang="ts">
	import { slide } from "svelte/transition";
	import { Download, X } from "lucide-svelte";
	import MonittorLogo from "./MonittorLogo.svelte";
	import {
		dismissPwaInstallBanner,
		pwaInstallState,
		triggerPwaInstall,
	} from "$lib/pwa/installPromptStore";

	const PLAY_STORE_URL =
		"https://play.google.com/store/apps/details?id=com.monittor.app";
</script>

{#if $pwaInstallState.bannerVisible}
	<!-- {#if true} -->
	<div
		transition:slide={{ duration: 180 }}
		class="relative mb-4 sm:mb-5 paper-card-sm bg-surface-raised p-3 sm:px-4 sm:py-3 flex flex-col gap-2"
		role="region"
		aria-label="Install Monittor app"
	>
		<div
			class="flex flex-col md:flex-row md:items-center md:justify-between gap-2.5 md:gap-3"
		>
			<div class="flex items-center gap-2.5 min-w-0 pr-8 md:pr-0">
				<div class="w-9 h-9 flex items-center justify-center shrink-0">
					<MonittorLogo variant="mascot" class="w-7 h-7" />
				</div>
				<div class="min-w-0">
					<p
						class="text-[13.5px] font-extrabold text-ink leading-tight"
					>
						Install Monittor app
					</p>
				</div>
			</div>

			<div class="flex flex-wrap items-center gap-1.5 md:shrink-0">
				<a
					href={PLAY_STORE_URL}
					target="_blank"
					rel="noopener noreferrer"
					class="paper-btn px-3 py-1.5 rounded-xl bg-present hover:bg-present-hover text-[13px] leading-5 font-extrabold text-ink inline-flex items-center gap-1.5"
					aria-label="Get Monittor for Android on Google Play"
				>
					<svg
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="2"
						stroke-linecap="round"
						stroke-linejoin="round"
						class="w-3.5 h-3.5 shrink-0"
						aria-hidden="true"
					>
						<path
							d="M5 3.4a1 1 0 0 1 1.5-.86l14 8.08a1.6 1.6 0 0 1 0 2.76l-14 8.08A1 1 0 0 1 5 20.6Z"
						/>
						<path d="m5.5 3.2 10.4 11.75" />
						<path d="m5.5 20.8 10.4-11.75" />
					</svg>
					<span>Android</span>
				</a>

				<button
					type="button"
					onclick={() => void triggerPwaInstall()}
					disabled={$pwaInstallState.installing}
					class="paper-btn px-3 py-1.5 rounded-xl bg-surface hover:bg-surface-subtle-hover text-[13px] leading-5 font-extrabold text-ink inline-flex items-center gap-1.5 disabled:opacity-50"
					title={$pwaInstallState.canPromptInstall
						? "Install Monittor on iOS & Desktop"
						: "How to install Monittor on iOS & Desktop"}
					aria-label={$pwaInstallState.canPromptInstall
						? "Install Monittor on iOS and Desktop"
						: "How to install Monittor on iOS and Desktop"}
				>
					<Download class="w-3.5 h-3.5 shrink-0" />
					<span>iOS &amp; Desktop</span>
				</button>

				<button
					type="button"
					onclick={dismissPwaInstallBanner}
					class="absolute top-3.5 right-3 md:static p-1.5 rounded-lg text-ink-subtle hover:text-ink-hover hover:bg-surface-subtle-hover transition-colors"
					aria-label="Dismiss"
					title="Dismiss"
				>
					<X class="w-4 h-4" />
				</button>
			</div>
		</div>

		{#if $pwaInstallState.manualHint}
			<p
				class="text-xs font-semibold text-ink-secondary bg-surface-muted border border-edge-subtle rounded-lg px-2.5 py-1.5"
			>
				{$pwaInstallState.manualHint}
			</p>
		{/if}
	</div>
{/if}
