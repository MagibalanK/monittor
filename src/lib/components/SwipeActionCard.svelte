<script lang="ts">
	import { spring } from 'svelte/motion';
	import { ArrowDown, ArrowUp, Check, MoreHorizontal, X } from 'lucide-svelte';
	import { isDesktopHover } from '$lib/stores/inputMode';
	import { themeMode } from '$lib/stores/preferences';
	import type { CalendarSlotItem, SlotDisplayStatus } from '$lib/types';
	import type { AttendanceStatus } from '$lib/utils/calculations';
	import { getThemedCourseColor } from '$lib/utils/constants';
	import { formatTimeShort } from '$lib/utils/dates';
	import CourseIcon from './CourseIcon.svelte';
	import SlotActionMenu from './SlotActionMenu.svelte';

	let {
		slot,
		compact = false,
		onMark,
		onUnmark,
		onReschedule,
		onDeleteComp
	}: {
		slot: CalendarSlotItem;
		compact?: boolean;
		onMark: (slot: CalendarSlotItem, status: AttendanceStatus) => void;
		onUnmark: (slot: CalendarSlotItem) => void;
		onReschedule?: (slot: CalendarSlotItem, targetDate: string) => void;
		onDeleteComp?: (scheduleId: string) => void;
	} = $props();

	let cardEl = $state<HTMLElement | null>(null);
	let menuOpen = $state(false);

	const offsetY = spring(0, { stiffness: 0.28, damping: 0.65 });
	let pointerStartX = 0;
	let pointerStartY = 0;
	let isTracking = false;
	let didDrag = false;
	let swipeIntent = $state<'ATTENDED' | 'ABSENT' | null>(null);

	const SWIPE_THRESHOLD = 36;

	function statusBadge(status: SlotDisplayStatus) {
		switch (status) {
			case 'ATTENDED':
				return { label: 'Present', bg: 'bg-[#86EFAC]', text: 'text-emerald-950' };
			case 'ABSENT':
				return { label: 'Absent', bg: 'bg-[#FDA4AF]', text: 'text-rose-950' };
			case 'OD':
				return { label: 'On Duty', bg: 'bg-[#FDE047]', text: 'text-amber-950' };
			case 'CANCELLED':
				return { label: 'Cancelled', bg: 'bg-gray-200', text: 'text-gray-700' };
			default:
				return { label: 'No Data', bg: 'bg-white', text: 'text-gray-600' };
		}
	}

	const badge = $derived(statusBadge(slot.status));

	function handlePointerDown(e: PointerEvent) {
		if ($isDesktopHover || e.pointerType !== 'touch' || menuOpen) return;
		isTracking = true;
		didDrag = false;
		pointerStartX = e.clientX;
		pointerStartY = e.clientY;
		swipeIntent = null;
	}

	function handlePointerMove(e: PointerEvent) {
		if (!isTracking) return;
		const dx = e.clientX - pointerStartX;
		const dy = e.clientY - pointerStartY;

		if (!didDrag && Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy)) {
			isTracking = false;
			offsetY.set(0);
			swipeIntent = null;
			return;
		}

		if (Math.abs(dy) > 12) {
			didDrag = true;
			const clamped = Math.max(-64, Math.min(64, dy));
			offsetY.set(clamped, { hard: true });
			if (clamped <= -SWIPE_THRESHOLD) {
				swipeIntent = 'ATTENDED';
			} else if (clamped >= SWIPE_THRESHOLD) {
				swipeIntent = 'ABSENT';
			} else {
				swipeIntent = null;
			}
		}
	}

	function handlePointerUp() {
		if (!isTracking) return;
		isTracking = false;
		const intent = swipeIntent;
		swipeIntent = null;
		offsetY.set(0);

		if (intent) {
			onMark(slot, intent);
		} else if (!didDrag) {
			menuOpen = !menuOpen;
		}
	}

	function handlePointerCancel() {
		isTracking = false;
		swipeIntent = null;
		offsetY.set(0);
	}
</script>

<div bind:this={cardEl} class="relative select-none" data-slot-card="{slot.scheduleId}:{slot.date}">
	{#if !$isDesktopHover && swipeIntent === 'ATTENDED'}
		<div
			class="absolute -top-7 left-1/2 -translate-x-1/2 z-30 px-2.5 py-0.5 rounded-full bg-[#86EFAC] border border-gray-800 text-[10px] font-extrabold text-emerald-950 flex items-center gap-1 whitespace-nowrap"
		>
			<ArrowUp class="w-3 h-3" /> Present
		</div>
	{:else if !$isDesktopHover && swipeIntent === 'ABSENT'}
		<div
			class="absolute -bottom-7 left-1/2 -translate-x-1/2 z-30 px-2.5 py-0.5 rounded-full bg-[#FDA4AF] border border-gray-800 text-[10px] font-extrabold text-rose-950 flex items-center gap-1 whitespace-nowrap"
		>
			<ArrowDown class="w-3 h-3" /> Absent
		</div>
	{/if}

	<div
		role={$isDesktopHover ? undefined : 'button'}
		tabindex={$isDesktopHover ? undefined : 0}
		onpointerdown={handlePointerDown}
		onpointermove={handlePointerMove}
		onpointerup={handlePointerUp}
		onpointercancel={handlePointerCancel}
		onkeydown={(e) => {
			if (!$isDesktopHover && (e.key === 'Enter' || e.key === ' ')) {
				e.preventDefault();
				menuOpen = !menuOpen;
			}
		}}
		style={$isDesktopHover ? undefined : `transform: translateY(${$offsetY}px); touch-action: pan-x;`}
		class="paper-card-sm relative overflow-hidden group transition-colors {compact ? 'px-2.5 py-2' : 'p-3'} {slot.status === 'CANCELLED' ? 'striped-cancelled opacity-85' : 'bg-white'} {!$isDesktopHover ? 'cursor-pointer hover:bg-[#FFFBEB]' : ''}"
	>
		<div class="space-y-1.5 min-w-0">
			<!-- Row 1: Course Icon + Course Name + Start Time (or inline (comp) if no time) -->
			<div class="flex items-center gap-2 min-w-0">
				<span
					class="{compact ? 'w-6 h-6' : 'w-7 h-7'} rounded-lg border border-gray-800 flex items-center justify-center shrink-0"
					style="background-color: {getThemedCourseColor(slot.courseColor, $themeMode === 'dark')};"
				>
					<CourseIcon name={slot.courseIcon} class="{compact ? 'w-3 h-3' : 'w-3.5 h-3.5'} text-gray-900" />
				</span>

				<div class="flex items-baseline justify-between gap-1.5 min-w-0 flex-1">
					<div class="flex items-baseline gap-1 min-w-0">
						<p
							class="text-xs font-extrabold text-gray-900 truncate {slot.status === 'CANCELLED' ? 'line-through' : ''}"
						>
							{slot.courseName}
						</p>
						{#if !slot.startTime && slot.scheduleType === 'AD_HOC'}
							<span class="shrink-0 text-[10px] font-bold text-amber-800">(comp)</span>
						{/if}
					</div>

					{#if slot.startTime}
						<span class="shrink-0 text-[10px] text-gray-600 font-mono-num font-semibold">
							{formatTimeShort(slot.startTime)}
						</span>
					{/if}
				</div>
			</div>

			<!-- Row 2: Mark Status below Course Name (+ (comp) just below Start Time) -->
			<div class="flex items-center justify-between gap-2">
				<span
					class="inline-block text-[10px] font-extrabold px-2 py-0.5 rounded-full border border-gray-800 {badge.bg} {badge.text}"
				>
					{badge.label}
				</span>

				{#if slot.startTime && slot.scheduleType === 'AD_HOC'}
					<span class="shrink-0 text-[10px] font-bold text-amber-800">(comp)</span>
				{/if}
			</div>
		</div>

		{#if $isDesktopHover}
			<!-- Non-touch hover 3-way split: Present | Absent | Other -->
			<div
				class="absolute inset-0 grid grid-cols-3 opacity-0 group-hover:opacity-100 pointer-events-none group-hover:pointer-events-auto transition-opacity duration-150"
			>
				<button
					type="button"
					onclick={() => onMark(slot, 'ATTENDED')}
					class="flex flex-col items-center justify-center gap-0.5 bg-[#86EFAC]/95 hover:bg-[#4ade80] text-emerald-950 font-extrabold text-[10px] cursor-pointer"
					title="Mark Present"
					aria-label="Mark {slot.courseName} Present"
				>
					<Check class="w-3.5 h-3.5" />
					<span>Present</span>
				</button>
				<button
					type="button"
					onclick={() => onMark(slot, 'ABSENT')}
					class="flex flex-col items-center justify-center gap-0.5 bg-[#FDA4AF]/95 hover:bg-[#fb7185] text-rose-950 border-x border-gray-800/40 font-extrabold text-[10px] cursor-pointer"
					title="Mark Absent"
					aria-label="Mark {slot.courseName} Absent"
				>
					<X class="w-3.5 h-3.5" />
					<span>Absent</span>
				</button>
				<button
					type="button"
					onclick={() => (menuOpen = true)}
					class="flex flex-col items-center justify-center gap-0.5 bg-[#FFFDF8]/95 hover:bg-[#FEF08A] text-gray-900 font-extrabold text-[10px] cursor-pointer"
					title="Other options"
					aria-label="More options for {slot.courseName}"
				>
					<MoreHorizontal class="w-3.5 h-3.5" />
					<span>Other</span>
				</button>
			</div>
		{/if}
	</div>

	{#if menuOpen}
		<SlotActionMenu
			{slot}
			anchorEl={cardEl}
			onClose={() => (menuOpen = false)}
			{onMark}
			{onUnmark}
			{onReschedule}
			{onDeleteComp}
		/>
	{/if}
</div>
