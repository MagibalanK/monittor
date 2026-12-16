<script lang="ts">
	import '../app.css';
	import { onMount } from 'svelte';
	import AppUpdatePrompt from '$lib/components/AppUpdatePrompt.svelte';
	import TopLoadingBar from '$lib/components/TopLoadingBar.svelte';
	import { initNativeBackButton, syncNativeStatusBar } from '$lib/mobile/nativeChrome';
	import { isNativeAndroid } from '$lib/mobile/platform';
	import { fromUserRow } from '$lib/preferences';
	import { clientPreferences } from '$lib/preferences/client';
	import { initPwaListeners } from '$lib/pwa/installPromptStore';
	import { darkPalette, resolvedTheme } from '$lib/stores/preferences';
	import { buildThemeCss } from '$lib/theme';
	import type { AuthUser } from '$lib/types';
	import type { Snippet } from 'svelte';

	let {
		children,
		data
	}: {
		children: Snippet;
		data: { user: AuthUser | null };
	} = $props();

	onMount(() => {
		if (isNativeAndroid()) {
			return initNativeBackButton();
		}
		initPwaListeners();
	});

	$effect(() => {
		clientPreferences.hydrate(data.user);
	});

	$effect(() => {
		void syncNativeStatusBar($resolvedTheme, $darkPalette);
	});

	$effect(() => {
		if (typeof document === 'undefined') return;
		let styleEl = document.getElementById('monittor-theme');
		if (!styleEl) {
			styleEl = document.createElement('style');
			styleEl.id = 'monittor-theme';
			document.head.appendChild(styleEl);
		}
		styleEl.textContent = buildThemeCss();
	});
</script>

<svelte:head>
	{#if data.user}
		<meta name="monittor-prefs" content={JSON.stringify(fromUserRow(data.user))} />
	{/if}
</svelte:head>

{#if !isNativeAndroid()}
	<AppUpdatePrompt />
{/if}
<TopLoadingBar />

{@render children()}
