<script lang="ts">
	import { slide } from "svelte/transition";
	import { Download, X } from "lucide-svelte";
	import MonittorLogo from "./MonittorLogo.svelte";
	import {
		dismissPwaInstallBanner,
		pwaInstallState,
		triggerPwaInstall,
	} from "$lib/pwa/installPromptStore";
</script>

{#if $pwaInstallState.bannerVisible}
	<!-- {#if true} -->
	<div
		transition:slide={{ duration: 180 }}
		class="paper-card-sm bg-surface-raised p-3 sm:px-4 sm:py-3 flex flex-col gap-2"
		role="region"
		aria-label="Install Monittor web app"
	>
		<div class="flex items-center justify-between gap-3">
			<div class="flex items-center gap-2.5 min-w-0">
				<div class="w-9 h-9 flex items-center justify-center shrink-0">
					<MonittorLogo variant="mascot" class="w-7 h-7" />
				</div>
				<div class="min-w-0">
					<p
						class="text-[13.5px] font-extrabold text-ink leading-tight"
					>
						Install Monittor app
					</p>
					<p class="text-xs text-ink-muted leading-snug mt-0.5">
						Add to your home screen for quick access.
					</p>
				</div>
			</div>

			<div class="flex items-center gap-1.5 shrink-0">
				<button
					type="button"
					onclick={() => void triggerPwaInstall()}
					disabled={$pwaInstallState.installing}
					class="paper-btn px-3 py-1.5 rounded-xl bg-present hover:bg-present-hover text-[13px] font-extrabold text-ink inline-flex items-center gap-1.5 disabled:opacity-50"
				>
					<Download class="w-3.5 h-3.5" />
					<span
						>{$pwaInstallState.canPromptInstall
							? "Install"
							: "How to install"}</span
					>
				</button>

				<button
					type="button"
					onclick={dismissPwaInstallBanner}
					class="p-1.5 rounded-lg text-ink-subtle hover:text-ink-hover hover:bg-surface-subtle-hover transition-colors"
					aria-label="Remind me tomorrow"
					title="Remind me tomorrow"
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
