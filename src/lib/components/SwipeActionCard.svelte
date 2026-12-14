<script lang="ts">
	import { onDestroy } from 'svelte';
	import { ArrowDown, ArrowUp, MoreVertical, StickyNote } from 'lucide-svelte';
	import { isDesktopHover } from '$lib/stores/inputMode';
	import { resolvedTheme } from '$lib/stores/preferences';
	import type { CalendarSlotItem, SlotDisplayStatus } from '$lib/types';
	import type { AttendanceStatus } from '$lib/utils/calculations';
	import { getThemedCourseColor } from '$lib/utils/constants';
	import { formatTimeShort } from '$lib/utils/dates';
	import CourseIcon from './CourseIcon.svelte';
	import SlotActionMenu from './SlotActionMenu.svelte';
	import { createPopupClickGuard } from './timetablePopupDismiss';

	let {
		slot,
		compact = false,
		swipeEnabled = false,
		allowCancel = true,
		attendanceLocked = false,
		onMark,
		onUnmark,
		onReschedule,
		onDeleteComp,
		onSaveNote,
		onUndoActivity
	}: {
		slot: CalendarSlotItem;
		compact?: boolean;
		swipeEnabled?: boolean;
		allowCancel?: boolean;
		attendanceLocked?: boolean;
		onMark: (slot: CalendarSlotItem, status: AttendanceStatus) => void;
		onUnmark: (slot: CalendarSlotItem) => void;
		onReschedule?: (slot: CalendarSlotItem, targetDate: string) => void;
		onDeleteComp?: (scheduleId: string) => void;
		onSaveNote?: (slot: CalendarSlotItem, note: string) => void;
		onUndoActivity?: (activityId: string) => boolean | void;
	} = $props();

	let cardEl = $state<HTMLElement | null>(null);
	let menuOpen = $state(false);
	let menuOpenOnDown = false;
	const popupClickGuard = createPopupClickGuard();
	onDestroy(() => popupClickGuard.clear());

	let dragY = $state(0);
	let isDragging = $state(false);
	let pointerStartX = 0;
	let pointerStartY = 0;
	let pointerBaseY = 0;
	let isTracking = false;
	let didDrag = false;
	let touchHandledThisInteraction = false;
	let swipeIntent = $state<'ATTENDED' | 'ABSENT' | null>(null);

	const DRAG_LOCK_PX = 8;
	const SWIPE_THRESHOLD = 36;
	const MAX_DRAG_PX = 64;

	function statusText(status: SlotDisplayStatus) {
		switch (status) {
			case 'ATTENDED':
				return { label: 'Present', color: 'text-present-text' };
			case 'ABSENT':
				return { label: 'Absent', color: 'text-absent-text' };
			case 'OD':
				return { label: 'On Duty', color: 'text-od-text' };
			case 'CANCELLED':
				return { label: 'Cancelled', color: 'text-ink-muted' };
			default:
				return { label: 'No Data', color: 'text-ink-subtle' };
		}
	}

	const statusDisplay = $derived(statusText(slot.status));
	const hasNote = $derived(Boolean(slot.note && slot.note.trim().length > 0));
	const cardSurfaceClass = $derived(
		`paper-card-sm relative overflow-hidden group ${compact ? 'px-2.5 py-2' : 'p-3'} ${slot.status === 'CANCELLED' ? 'striped-cancelled opacity-85' : 'bg-surface'} ${menuOpen ? 'ring-2 ring-ink-ring ring-offset-1 ring-offset-surface-raised' : ''}`,
	);

	function readCurrentTranslateY(el: HTMLElement | null): number {
		if (!el || typeof window === 'undefined') return 0;
		const transform = window.getComputedStyle(el).transform;
		if (!transform || transform === 'none') return 0;
		return new DOMMatrixReadOnly(transform).m42;
	}

	function intentForOffset(y: number): 'ATTENDED' | 'ABSENT' | null {
		if (y <= -SWIPE_THRESHOLD) return 'ATTENDED';
		if (y >= SWIPE_THRESHOLD) return 'ABSENT';
		return null;
	}

	function hasAnyOpenActionMenu(): boolean {
		if (menuOpen) return true;
		if (
			typeof document !== 'undefined' &&
			document.querySelector('[data-slot-action-menu], [data-day-action-menu]')
		) {
			return true;
		}
		return false;
	}

	function resetSwipe() {
		isTracking = false;
		isDragging = false;
		didDrag = false;
		swipeIntent = null;
		dragY = 0;
	}

	$effect(() => {
		if (!swipeEnabled || $isDesktopHover) {
			resetSwipe();
		}
	});

	function trySetPointerCapture(e: PointerEvent) {
		try {
			(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		} catch {
			// Ignore capture errors on synthetic or detached events
		}
	}

	function handlePointerDown(e: PointerEvent) {
		const hadMenu = hasAnyOpenActionMenu();
		popupClickGuard.onPointerDown(hadMenu);
		if (!swipeEnabled || $isDesktopHover || e.pointerType !== 'touch' || hadMenu || attendanceLocked) {
			touchHandledThisInteraction = false;
			return;
		}
		touchHandledThisInteraction = true;
		const currentY = readCurrentTranslateY(e.currentTarget as HTMLElement);
		isTracking = true;
		isDragging = true;
		didDrag = Math.abs(currentY) > 4;
		dragY = currentY;
		pointerStartX = e.clientX;
		pointerStartY = e.clientY;
		pointerBaseY = currentY;
		swipeIntent = intentForOffset(currentY);
		if (didDrag) {
			trySetPointerCapture(e);
		}
	}

	function handlePointerMove(e: PointerEvent) {
		if (!isTracking) return;
		const dx = e.clientX - pointerStartX;
		const dy = e.clientY - pointerStartY;

		if (!didDrag) {
			if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) {
				resetSwipe();
				return;
			}
			if (Math.abs(dy) <= DRAG_LOCK_PX) {
				return;
			}
			didDrag = true;
			// Anchor from the deadzone edge so drag starts smoothly at ~0px without a jump.
			pointerBaseY = dy > 0 ? -DRAG_LOCK_PX : DRAG_LOCK_PX;
			trySetPointerCapture(e);
		}

		// Once dragging starts, track every pixel continuously through zero so
		// reversing direction (up <-> down) never freezes in a deadzone or jumps.
		const clamped = Math.max(-MAX_DRAG_PX, Math.min(MAX_DRAG_PX, pointerBaseY + dy));
		dragY = clamped;
		swipeIntent = intentForOffset(clamped);
	}

	function handlePointerUp(e: PointerEvent) {
		if (!isTracking) {
			popupClickGuard.onPointerEnd();
			return;
		}
		const el = e.currentTarget as HTMLElement;
		try {
			if (el.hasPointerCapture?.(e.pointerId)) {
				el.releasePointerCapture(e.pointerId);
			}
		} catch {
			// Ignore capture release errors
		}
		const intent = swipeIntent;
		const dragged = didDrag;
		resetSwipe();

		if (intent) {
			popupClickGuard.consumeSuppressedClick();
			onMark(slot, intent);
		} else if (!dragged && !popupClickGuard.consumeSuppressedClick()) {
			menuOpen = !menuOpen;
		}
	}

	function handlePointerCancel() {
		touchHandledThisInteraction = false;
		popupClickGuard.onPointerEnd();
		resetSwipe();
	}

	function handleCardClick() {
		if (touchHandledThisInteraction) {
			touchHandledThisInteraction = false;
			return;
		}
		if (popupClickGuard.consumeSuppressedClick()) return;
		menuOpen = !menuOpen;
	}
</script>

<div bind:this={cardEl} class="relative select-none" data-slot-card="{slot.scheduleId}:{slot.date}">
	{#if swipeEnabled && !$isDesktopHover && swipeIntent === 'ATTENDED'}
		<div
			class="pointer-events-none absolute -top-7 left-1/2 -translate-x-1/2 z-30 px-2.5 py-0.5 rounded-full bg-present border border-edge text-xs font-extrabold text-present-ink flex items-center gap-1 whitespace-nowrap"
		>
			<ArrowUp class="w-3 h-3" /> Present
		</div>
	{:else if swipeEnabled && !$isDesktopHover && swipeIntent === 'ABSENT'}
		<div
			class="pointer-events-none absolute -bottom-7 left-1/2 -translate-x-1/2 z-30 px-2.5 py-0.5 rounded-full bg-absent border border-edge text-xs font-extrabold text-absent-ink flex items-center gap-1 whitespace-nowrap"
		>
			<ArrowDown class="w-3 h-3" /> Absent
		</div>
	{/if}

	{#snippet cardBody()}
		<div class="space-y-1.5 min-w-0">
			<!-- Row 1: Course Icon + Course Name + Start Time (or inline (comp) if no time) -->
			<div class="flex items-center gap-2 min-w-0">
				<span
					class="{compact ? 'w-6 h-6' : 'w-7 h-7'} rounded-lg border border-edge flex items-center justify-center shrink-0"
					style="background-color: {getThemedCourseColor(slot.courseColor, $resolvedTheme === 'dark')};"
				>
					<CourseIcon name={slot.courseIcon} class="{compact ? 'w-3 h-3' : 'w-3.5 h-3.5'} text-ink" />
				</span>

				<div class="flex items-baseline justify-between gap-1.5 min-w-0 flex-1">
					<div class="flex items-baseline gap-1 min-w-0">
						<p
							class="text-[13.5px] font-extrabold text-ink truncate {slot.status === 'CANCELLED' ? 'line-through' : ''}"
						>
							{slot.courseName}
						</p>
						{#if !slot.startTime && slot.scheduleType === 'AD_HOC'}
							<span class="shrink-0 text-[11.5px] font-bold text-ink-muted">(comp)</span>
						{/if}
					</div>

					{#if slot.startTime}
						<span class="shrink-0 text-[11.5px] text-ink-muted font-mono-num font-semibold">
							{formatTimeShort(slot.startTime)}
						</span>
					{/if}
				</div>
			</div>

			<!-- Row 2: Mark Status below Course Name (+ (comp) / note indicator at bottom right) -->
			<div class="flex items-center justify-between gap-2">
				<span
					class="text-[12.5px] font-extrabold leading-tight {statusDisplay.color}"
				>
					{statusDisplay.label}
				</span>

				{#if (slot.startTime && slot.scheduleType === 'AD_HOC') || hasNote}
					<div class="flex items-center gap-1 shrink-0">
						{#if slot.startTime && slot.scheduleType === 'AD_HOC'}
							<span class="text-[11.5px] font-bold text-ink-muted">(comp)</span>
						{/if}
						{#if hasNote}
							<span title="Has note" class="inline-flex items-center">
								<StickyNote class="w-3 h-3 text-ink-secondary" aria-hidden="true" />
							</span>
						{/if}
					</div>
				{/if}
			</div>
		</div>
	{/snippet}

	{#if $isDesktopHover}
		<div class="{cardSurfaceClass} transition-colors">
			{@render cardBody()}

			<!-- Non-touch hover 3-way split: P | A | Other -->
			<div
				class="absolute inset-0 grid grid-cols-3 opacity-0 group-hover:opacity-100 pointer-events-none group-hover:pointer-events-auto transition-opacity duration-150"
			>
				<button
					type="button"
					disabled={attendanceLocked}
					onclick={() => onMark(slot, 'ATTENDED')}
					class="flex items-center justify-center bg-present hover:bg-present-hover text-present-ink font-extrabold text-base leading-none cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
					title="Mark Present"
					aria-label="Mark {slot.courseName} Present"
				>
					P
				</button>
				<button
					type="button"
					disabled={attendanceLocked}
					onclick={() => onMark(slot, 'ABSENT')}
					class="flex items-center justify-center bg-absent hover:bg-absent-hover text-absent-ink border-x border-edge-soft font-extrabold text-base leading-none cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
					title="Mark Absent"
					aria-label="Mark {slot.courseName} Absent"
				>
					A
				</button>
				<button
					type="button"
					onpointerdown={() => (menuOpenOnDown = menuOpen)}
					onclick={() => (menuOpen = !menuOpenOnDown)}
					class="flex items-center justify-center bg-surface-raised hover:bg-od-highlight text-ink cursor-pointer"
					title="Other options"
					aria-label="More options for {slot.courseName}"
				>
					<MoreVertical class="w-4 h-4" />
				</button>
			</div>
		</div>
	{:else}
		<div
			role="button"
			tabindex="0"
			onpointerdown={handlePointerDown}
			onpointermove={handlePointerMove}
			onpointerup={handlePointerUp}
			onpointercancel={handlePointerCancel}
			onclick={handleCardClick}
			onkeydown={(e) => {
				popupClickGuard.onKeyDown(e.key);
				if (e.key === 'Enter' || e.key === ' ') {
					e.preventDefault();
					touchHandledThisInteraction = false;
					menuOpen = !menuOpen;
				}
			}}
			style={swipeEnabled
				? `transform: translate3d(0, ${dragY}px, 0); touch-action: pan-x; will-change: transform; transition: ${isDragging ? 'background-color 150ms ease' : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1), background-color 150ms ease'};`
				: undefined}
			class="{cardSurfaceClass} cursor-pointer transition-colors hover:bg-surface-muted-hover"
		>
			{@render cardBody()}
		</div>
	{/if}

	{#if menuOpen}
		<SlotActionMenu
			{slot}
			{allowCancel}
			{attendanceLocked}
			anchorEl={cardEl}
			onClose={() => (menuOpen = false)}
			{onMark}
			{onUnmark}
			{onReschedule}
			{onDeleteComp}
			{onSaveNote}
			{onUndoActivity}
		/>
	{/if}
</div>
