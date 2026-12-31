<script lang="ts">
	import { onDestroy } from "svelte";
	import {
		BarChart3,
		CalendarDays,
		GraduationCap,
		Home,
		Settings,
	} from "lucide-svelte";
	import type { MobileNavTab } from "$lib/stores/layoutMode";
	import {
		computeBlobGeometry,
		createBlobState,
		formatBlobStyle,
		retargetBlobState,
		stepBlobState,
		type BlobEdgeState,
		type BlobGeometry,
	} from "./tabBlobPhysics";

	let {
		activeTab,
		showStats = false,
		orientation = "horizontal",
		onSelect,
	}: {
		activeTab: MobileNavTab;
		showStats?: boolean;
		orientation?: "horizontal" | "vertical";
		onSelect: (tab: MobileNavTab) => void;
	} = $props();

	const isVertical = $derived(orientation === "vertical");

	const tabs = $derived.by(() => {
		const list: {
			id: MobileNavTab;
			label: string;
			icon: typeof Home;
			iconClass?: string;
			strokeScale?: number;
		}[] = [
			{ id: "home", label: "Home", icon: Home },
			{ id: "timetable", label: "Timetable", icon: CalendarDays },
		];
		if (showStats) {
			list.push({ id: "stats", label: "Stats", icon: BarChart3 });
		}
		list.push(
			{ id: "settings", label: "Settings", icon: Settings },
			{
				id: "semesters",
				label: "Semesters",
				icon: GraduationCap,
				iconClass: "w-[25px] h-[25px]",
				strokeScale: 22 / 25,
			},
		);
		return list;
	});

	const activeIndex = $derived(
		Math.max(
			0,
			tabs.findIndex((tab) => tab.id === activeTab),
		),
	);

	let animatedGeometry = $state<BlobGeometry | null>(null);
	const renderedGeometry = $derived(
		animatedGeometry ??
			computeBlobGeometry(createBlobState(activeIndex), tabs.length),
	);
	const blobStyle = $derived(
		formatBlobStyle(renderedGeometry, tabs.length, orientation),
	);

	let initialized = false;
	let prevTabCount = 0;
	let blobState: BlobEdgeState = createBlobState(0);
	let rafId: number | null = null;
	let lastFrameMs = 0;

	function prefersReducedMotion(): boolean {
		return (
			typeof window !== "undefined" &&
			typeof window.matchMedia === "function" &&
			window.matchMedia("(prefers-reduced-motion: reduce)").matches
		);
	}

	function stopLoop() {
		if (rafId !== null && typeof cancelAnimationFrame === "function") {
			cancelAnimationFrame(rafId);
		}
		rafId = null;
		lastFrameMs = 0;
	}

	function tick(now: number) {
		if (lastFrameMs === 0) {
			lastFrameMs = now;
		}
		const dtSeconds = Math.max(0, (now - lastFrameMs) / 1000);
		lastFrameMs = now;

		const { state: nextState, settled } = stepBlobState(blobState, dtSeconds);
		blobState = nextState;

		if (settled) {
			animatedGeometry = null;
			rafId = null;
			lastFrameMs = 0;
			return;
		}

		animatedGeometry = computeBlobGeometry(blobState, prevTabCount);
		rafId = requestAnimationFrame(tick);
	}

	function startLoop() {
		if (rafId !== null || typeof requestAnimationFrame !== "function") {
			return;
		}
		lastFrameMs = 0;
		rafId = requestAnimationFrame(tick);
	}

	$effect.pre(() => {
		const targetIndex = activeIndex;
		const count = tabs.length;

		if (!initialized) {
			initialized = true;
			prevTabCount = count;
			blobState = createBlobState(targetIndex);
			return;
		}

		if (count !== prevTabCount) {
			stopLoop();
			prevTabCount = count;
			blobState = createBlobState(targetIndex);
			animatedGeometry = null;
			return;
		}

		if (targetIndex === blobState.target) {
			return;
		}

		if (prefersReducedMotion()) {
			stopLoop();
			blobState = createBlobState(targetIndex);
			animatedGeometry = null;
			return;
		}

		blobState = retargetBlobState(blobState, targetIndex);
		animatedGeometry = computeBlobGeometry(blobState, count);
		startLoop();
	});

	onDestroy(stopLoop);
</script>

<nav
	aria-label="Main navigation"
	data-bottom-nav
	class={isVertical
		? "side-nav-shell fixed left-4 -translate-y-1/2 z-40"
		: "bottom-nav-shell fixed left-1/2 -translate-x-1/2 z-40 w-[calc(100vw-3.5rem)] max-w-md"}
>
	<div
		class="bottom-nav-pill p-1.5 bg-surface-raised/95 backdrop-blur-md {isVertical
			? 'vertical rounded-[2rem] overflow-hidden'
			: 'w-full rounded-full'}"
	>
		<div
			class="relative flex gap-1 {isVertical
				? 'w-full flex-col items-stretch'
				: 'w-full items-center'}"
		>
			<div
				aria-hidden="true"
				data-bottom-nav-blob
				class="bottom-nav-blob pointer-events-none absolute z-0 rounded-full bg-present-soft {isVertical
					? 'vertical inset-x-0'
					: 'inset-y-0'}"
				style={blobStyle}
			></div>
			{#each tabs as tab (tab.id)}
				{@const Icon = tab.icon}
				{@const isActive = activeTab === tab.id}
				<button
					type="button"
					onclick={() => onSelect(tab.id)}
					aria-label={tab.label}
					title={isVertical ? undefined : tab.label}
					aria-current={isActive ? "page" : undefined}
					class="bottom-nav-item relative z-10 {isVertical
						? 'w-full h-[52px] justify-start'
						: 'flex-1 h-12 sm:h-[52px] justify-center'} flex items-center rounded-full transition-colors duration-200 {isActive
						? 'text-present-ink'
						: 'text-ink-muted hover:text-ink-hover hover:bg-surface-subtle-hover'}"
				>
					<span
						class="bottom-nav-icon {isVertical
							? 'w-[52px] h-[52px] shrink-0'
							: ''} inline-flex items-center justify-center transition-transform duration-200 ease-out {isActive
							? 'scale-[1.06]'
							: 'scale-100'}"
					>
						<Icon
							class="{tab.iconClass ?? 'w-[22px] h-[22px]'} shrink-0"
							strokeWidth={(isActive ? 2.4 : 2) * (tab.strokeScale ?? 1)}
						/>
					</span>
					{#if isVertical}
						<span
							class="side-nav-label -ml-0.5 pr-4 text-[13.5px] whitespace-nowrap select-none pointer-events-none {isActive
								? 'font-extrabold'
								: 'font-bold'}"
						>
							{tab.label}
						</span>
					{/if}
				</button>
			{/each}
		</div>
	</div>
</nav>

<style>
	.bottom-nav-shell {
		bottom: calc(0.75rem + env(safe-area-inset-bottom, 0px));
	}

	.side-nav-shell {
		top: calc(50% + 1.75rem);
	}

	.bottom-nav-pill {
		box-shadow:
			0 10px 28px color-mix(in srgb, var(--t-border-shadow) 22%, transparent),
			0 2px 6px color-mix(in srgb, var(--t-border-shadow) 14%, transparent);
	}

	:global(html.dark:not(.dark-midnight):not(.dark-obsidian)) .bottom-nav-pill {
		background-color: color-mix(in srgb, var(--t-surface-subtle) 95%, transparent);
		box-shadow:
			0 0 0 1px color-mix(in srgb, var(--t-border-subtle) 65%, transparent),
			0 12px 28px rgba(0, 0, 0, 0.45),
			0 2px 8px rgba(0, 0, 0, 0.3);
	}

	.bottom-nav-pill.vertical {
		width: 4rem;
		transition: width 220ms cubic-bezier(0.22, 1, 0.36, 1);
	}

	.side-nav-shell:hover .bottom-nav-pill.vertical,
	.side-nav-shell:has(:focus-visible) .bottom-nav-pill.vertical {
		width: 11.25rem;
	}

	.side-nav-label {
		opacity: 0;
		transform: translateX(-4px);
		transition:
			opacity 120ms ease,
			transform 160ms ease;
	}

	.side-nav-shell:hover .side-nav-label,
	.side-nav-shell:has(:focus-visible) .side-nav-label {
		opacity: 1;
		transform: translateX(0);
		transition:
			opacity 180ms ease 50ms,
			transform 220ms cubic-bezier(0.22, 1, 0.36, 1) 40ms;
	}

	.bottom-nav-blob {
		transform-origin: center center;
		will-change: left, right, transform;
	}

	.bottom-nav-blob.vertical {
		will-change: top, bottom, transform;
	}

	@media (prefers-reduced-motion: reduce) {
		.bottom-nav-icon,
		.bottom-nav-pill.vertical,
		.side-nav-label {
			transition: none;
		}
	}
</style>
