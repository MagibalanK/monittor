<script lang="ts">
	import { slide } from "svelte/transition";
	import { CalendarCheck2, Download, X } from "lucide-svelte";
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
		class="paper-card-sm bg-[#FFFDF8] p-3 sm:px-4 sm:py-3 flex flex-col gap-2"
		role="region"
		aria-label="Install Monittor web app"
	>
		<div class="flex items-center justify-between gap-3">
			<div class="flex items-center gap-2.5 min-w-0">
				<div
					class="w-9 h-9 rounded-xl bg-[#86EFAC] border-[1.5px] border-gray-800 flex items-center justify-center shrink-0"
				>
					<CalendarCheck2 class="w-4 h-4 text-gray-900" />
				</div>
				<div class="min-w-0">
					<p
						class="text-xs font-extrabold text-gray-900 leading-tight"
					>
						Install Monittor app
					</p>
					<p class="text-[11px] text-gray-600 leading-snug mt-0.5">
						Add to your home screen for quick access.
					</p>
				</div>
			</div>

			<div class="flex items-center gap-1.5 shrink-0">
				<button
					type="button"
					onclick={() => void triggerPwaInstall()}
					disabled={$pwaInstallState.installing}
					class="paper-btn px-3 py-1.5 rounded-xl bg-[#86EFAC] hover:bg-[#4ade80] text-xs font-extrabold text-gray-900 inline-flex items-center gap-1.5 disabled:opacity-50"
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
					class="p-1.5 rounded-lg text-gray-500 hover:text-gray-900 hover:bg-gray-100 transition-colors"
					aria-label="Remind me tomorrow"
					title="Remind me tomorrow"
				>
					<X class="w-4 h-4" />
				</button>
			</div>
		</div>

		{#if $pwaInstallState.manualHint}
			<p
				class="text-[11px] font-semibold text-gray-700 bg-[#FAF6EE] border border-gray-300 rounded-lg px-2.5 py-1.5"
			>
				{$pwaInstallState.manualHint}
			</p>
		{/if}
	</div>
{/if}
