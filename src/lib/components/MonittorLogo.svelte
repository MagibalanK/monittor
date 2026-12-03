<script lang="ts">
	import {
		FULL_LOGO_EYES,
		FULL_LOGO_HEIGHT,
		FULL_LOGO_PATHS,
		FULL_LOGO_VIEWBOX,
		FULL_LOGO_WIDTH,
		MASCOT_EYES,
		MASCOT_HEIGHT,
		MASCOT_PATH,
		MASCOT_VIEWBOX,
		MASCOT_WIDTH,
	} from "$lib/branding/monittorBrand";

	let {
		variant = "full",
		class: className = "",
		ariaHidden = true,
		label = "Monittor",
	}: {
		variant?: "full" | "mascot";
		class?: string;
		ariaHidden?: boolean;
		label?: string;
	} = $props();

	const isFull = $derived(variant === "full");
	const paths = $derived(isFull ? FULL_LOGO_PATHS : [MASCOT_PATH]);
	const eyes = $derived(isFull ? FULL_LOGO_EYES : MASCOT_EYES);
</script>

<svg
	xmlns="http://www.w3.org/2000/svg"
	width={isFull ? FULL_LOGO_WIDTH : MASCOT_WIDTH}
	height={isFull ? FULL_LOGO_HEIGHT : MASCOT_HEIGHT}
	viewBox={isFull ? FULL_LOGO_VIEWBOX : MASCOT_VIEWBOX}
	style="aspect-ratio: {isFull
		? `${FULL_LOGO_WIDTH} / ${FULL_LOGO_HEIGHT}`
		: `${MASCOT_WIDTH} / ${MASCOT_HEIGHT}`};"
	class="monittor-brand select-none shrink-0 {className}"
	aria-hidden={ariaHidden ? "true" : undefined}
	role={ariaHidden ? undefined : "img"}
	aria-label={ariaHidden ? undefined : label}
>
	{#each paths as pathData}
		<path class="monittor-brand-fill" d={pathData} />
	{/each}
	{#each eyes as eye}
		<circle class="monittor-brand-fill" cx={eye.cx} cy={eye.cy} r={eye.r} />
	{/each}
</svg>

<style>
	.monittor-brand {
		display: block;
	}

	.monittor-brand-fill {
		fill: #25d366;
		transition: fill 150ms ease;
	}

	:global(html.dark) .monittor-brand-fill {
		fill: #1daa64;
	}
</style>
