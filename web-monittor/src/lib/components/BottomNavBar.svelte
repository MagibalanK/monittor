<script lang="ts">
	import {
		BarChart3,
		CalendarDays,
		GraduationCap,
		Home,
		Settings,
	} from "lucide-svelte";
	import type { MobileNavTab } from "$lib/stores/layoutMode";

	let {
		activeTab,
		showStats = false,
		onSelect,
	}: {
		activeTab: MobileNavTab;
		showStats?: boolean;
		onSelect: (tab: MobileNavTab) => void;
	} = $props();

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
</script>

<nav
	aria-label="Main navigation"
	data-bottom-nav
	class="bottom-nav-shell fixed left-1/2 -translate-x-1/2 z-40 w-[calc(100vw-3.5rem)] max-w-md"
>
	<div
		class="bottom-nav-pill w-full flex items-center gap-1 p-1.5 rounded-full bg-surface-raised/95 backdrop-blur-md"
	>
		{#each tabs as tab (tab.id)}
			{@const Icon = tab.icon}
			{@const isActive = activeTab === tab.id}
			<button
				type="button"
				onclick={() => onSelect(tab.id)}
				aria-label={tab.label}
				title={tab.label}
				aria-current={isActive ? "page" : undefined}
				class="bottom-nav-item relative flex-1 flex items-center justify-center h-12 sm:h-[52px] rounded-full transition-colors duration-150 {isActive
					? 'bg-present-soft text-present-ink'
					: 'text-ink-muted hover:text-ink-hover hover:bg-surface-subtle-hover'}"
			>
				<Icon
					class="{tab.iconClass ?? 'w-[22px] h-[22px]'} shrink-0"
					strokeWidth={(isActive ? 2.4 : 2) * (tab.strokeScale ?? 1)}
				/>
			</button>
		{/each}
	</div>
</nav>

<style>
	.bottom-nav-shell {
		bottom: calc(0.75rem + env(safe-area-inset-bottom, 0px));
	}

	.bottom-nav-pill {
		box-shadow:
			0 10px 28px color-mix(in srgb, var(--t-border-shadow) 22%, transparent),
			0 2px 6px color-mix(in srgb, var(--t-border-shadow) 14%, transparent);
	}
</style>
