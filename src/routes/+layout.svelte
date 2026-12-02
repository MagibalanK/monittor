<script lang="ts">
	import '../app.css';
	import { onMount } from 'svelte';
	import TopLoadingBar from '$lib/components/TopLoadingBar.svelte';
	import { fromUserRow } from '$lib/preferences';
	import { clientPreferences } from '$lib/preferences/client';
	import { initPwaListeners } from '$lib/pwa/installPromptStore';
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
		initPwaListeners();
	});

	$effect(() => {
		clientPreferences.hydrate(data.user);
	});
</script>

<svelte:head>
	{#if data.user}
		<meta name="monittor-prefs" content={JSON.stringify(fromUserRow(data.user))} />
	{/if}
</svelte:head>

<TopLoadingBar />

{@render children()}
