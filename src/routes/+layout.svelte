<script lang="ts">
	import '../app.css';
	import favicon from '$lib/assets/favicon.svg';
	import { fromUserRow } from '$lib/preferences';
	import { clientPreferences } from '$lib/preferences/client';
	import type { AuthUser } from '$lib/types';
	import type { Snippet } from 'svelte';

	let {
		children,
		data
	}: {
		children: Snippet;
		data: { user: AuthUser | null };
	} = $props();

	$effect(() => {
		clientPreferences.hydrate(data.user);
	});
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
	{#if data.user}
		<meta name="monittor-prefs" content={JSON.stringify(fromUserRow(data.user))} />
	{/if}
</svelte:head>

{@render children()}
