<script lang="ts">
	import type { Snippet } from "svelte";
	import { tick, untrack } from "svelte";
	import {
		createAnchoredPopup,
		dismissOnOutside,
		portal,
	} from "$lib/utils/portal";

	/** Shared anchored floating-menu shell handling viewport placement, portal, Escape, and outside dismiss. */
	let {
		anchorEl,
		menuWidth,
		estimatedHeight,
		widthClass,
		zClass = "z-[9999]",
		ariaLabel,
		dataSlotMenu = false,
		dataDayMenu = false,
		ignoreOutsideEl = null,
		enabled = true,
		refreshKey = "",
		onClose,
		children,
	}: {
		anchorEl: HTMLElement | null;
		menuWidth: number;
		estimatedHeight: number;
		widthClass: string;
		zClass?: string;
		ariaLabel: string;
		dataSlotMenu?: boolean;
		dataDayMenu?: boolean;
		ignoreOutsideEl?: HTMLElement | null;
		enabled?: boolean;
		refreshKey?: string | number | boolean;
		onClose: () => void;
		children: Snippet<[{ placedAbove: boolean }]>;
	} = $props();

	let menuHeight = $state(0);

	let pos = $state({ left: 12, top: 12, placedAbove: false });
	const popup = untrack(() => {
		const controller = createAnchoredPopup(
			{
				anchorEl,
				popupWidth: menuWidth,
				height: estimatedHeight,
			},
			(next) => {
				pos = next;
			},
		);
		pos = controller.position;
		return controller;
	});

	$effect(() => {
		const height = menuHeight > 0 ? menuHeight : estimatedHeight;
		popup.setSpec({ anchorEl, popupWidth: menuWidth, height });
		void refreshKey;
		void tick().then(() => {
			popup.refresh(true);
		});
	});
</script>

<svelte:window
	onkeydown={(e) => {
		if (enabled && e.key === "Escape") {
			e.stopPropagation();
			e.stopImmediatePropagation();
			onClose();
		}
	}}
/>

<div
	bind:offsetHeight={menuHeight}
	use:portal
	use:dismissOnOutside={{
		enabled,
		shouldDismiss: (target) =>
			!(
				ignoreOutsideEl &&
				target instanceof Node &&
				ignoreOutsideEl.contains(target)
			),
		onDismiss: onClose,
		onScroll: () => popup.follow(),
		onResize: () => popup.refresh(false),
	}}
	data-slot-action-menu={dataSlotMenu ? "" : undefined}
	data-day-action-menu={dataDayMenu ? "" : undefined}
	class="fixed {zClass} {widthClass} flex {pos.placedAbove
		? 'flex-col-reverse'
		: 'flex-col'} items-stretch gap-1.5 pointer-events-none"
	style="left: {pos.left}px; top: {pos.top}px;"
	role="dialog"
	aria-label={ariaLabel}
>
	{@render children({ placedAbove: pos.placedAbove })}
</div>
