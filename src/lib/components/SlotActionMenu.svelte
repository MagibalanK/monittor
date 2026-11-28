<script lang="ts">
	import { untrack } from "svelte";
	import {
		Ban,
		CalendarArrowUp,
		Check,
		Eraser,
		Sparkles,
		Sprout,
		Trash2,
		X,
	} from "lucide-svelte";
	import type { CalendarSlotItem } from "$lib/types";
	import type { AttendanceStatus } from "$lib/utils/calculations";
	import { isValidIsoDate } from "$lib/utils/dates";
	import { computeAnchoredPosition, portal } from "$lib/utils/portal";

	let {
		slot,
		anchorEl,
		onClose,
		onMark,
		onUnmark,
		onReschedule,
		onDeleteComp,
	}: {
		slot: CalendarSlotItem;
		anchorEl: HTMLElement | null;
		onClose: () => void;
		onMark: (slot: CalendarSlotItem, status: AttendanceStatus) => void;
		onUnmark: (slot: CalendarSlotItem) => void;
		onReschedule?: (slot: CalendarSlotItem, targetDate: string) => void;
		onDeleteComp?: (scheduleId: string) => void;
	} = $props();

	let rescheduleOpen = $state(false);
	let rescheduleDate = $state("");
	let armed = $state(false);

	const hasUnmark = $derived(slot.status !== "NO_DATA");
	const hasReschedule = $derived(
		Boolean(onReschedule && slot.scheduleType === "REPEATING"),
	);
	const hasDeleteComp = $derived(
		Boolean(onDeleteComp && slot.scheduleType === "AD_HOC"),
	);
	const totalButtons = $derived(
		4 + (hasUnmark ? 1 : 0) + (hasReschedule || hasDeleteComp ? 1 : 0),
	);

	const unmarkIdx = 4;
	const extraIdx = $derived(hasUnmark ? 5 : 4);

	function calcPos() {
		const count =
			4 +
			(slot.status !== "NO_DATA" ? 1 : 0) +
			(Boolean(onReschedule && slot.scheduleType === "REPEATING") ||
			Boolean(onDeleteComp && slot.scheduleType === "AD_HOC")
				? 1
				: 0);
		const estimatedHeight = count * 38 + (rescheduleOpen ? 82 : 0);
		return computeAnchoredPosition(anchorEl, 176, estimatedHeight);
	}

	let pos = $state(untrack(() => calcPos()));

	function refreshPosition() {
		const estimatedHeight = totalButtons * 38 + (rescheduleOpen ? 82 : 0);
		pos = computeAnchoredPosition(anchorEl, 176, estimatedHeight);
	}

	function staggerOf(topDownIndex: number): number {
		return topDownIndex;
	}

	$effect(() => {
		const timer = setTimeout(() => {
			armed = true;
		}, 60);
		return () => clearTimeout(timer);
	});

	$effect(() => {
		void anchorEl;
		void rescheduleOpen;
		void totalButtons;
		refreshPosition();
	});

	function triggerMark(status: AttendanceStatus) {
		const targetSlot = slot;
		onClose();
		onMark(targetSlot, status);
	}

	function triggerUnmark() {
		const targetSlot = slot;
		onClose();
		onUnmark(targetSlot);
	}

	function submitReschedule(e: SubmitEvent) {
		e.preventDefault();
		if (
			!onReschedule ||
			!isValidIsoDate(rescheduleDate) ||
			rescheduleDate === slot.date
		) {
			return;
		}
		const targetSlot = slot;
		const targetDate = rescheduleDate;
		onClose();
		onReschedule(targetSlot, targetDate);
	}

	function triggerDeleteComp() {
		if (!onDeleteComp) return;
		const scheduleId = slot.scheduleId;
		onClose();
		onDeleteComp(scheduleId);
	}
</script>

<svelte:window
	onresize={refreshPosition}
	onkeydown={(e) => {
		if (e.key === "Escape") {
			e.stopPropagation();
			onClose();
		}
	}}
/>

<div
	use:portal
	class="fixed inset-0 z-[9995] {armed
		? 'pointer-events-auto'
		: 'pointer-events-none'}"
	role="presentation"
>
	<button
		type="button"
		onclick={onClose}
		class="fixed inset-0 w-full h-full bg-transparent cursor-default"
		aria-label="Dismiss attendance options"
	></button>

	<div
		class="fixed z-[9999] w-30 flex {pos.placedAbove
			? 'flex-col-reverse'
			: 'flex-col'} items-stretch gap-1.5"
		style="left: {pos.left}px; top: {pos.top}px;"
		role="dialog"
		aria-modal="true"
		aria-label="Attendance actions for {slot.courseName}"
	>
		<button
			type="button"
			onclick={() => triggerMark("ATTENDED")}
			style="--stagger: {staggerOf(0)};"
			class="{pos.placedAbove
				? 'menu-item-anim-up'
				: 'menu-item-anim-down'} paper-btn w-full flex items-center justify-start gap-2 px-3 py-1.5 rounded-xl bg-[#86EFAC] hover:bg-[#4ade80] text-xs font-extrabold text-emerald-950"
		>
			<Check class="w-3.5 h-3.5 shrink-0" />
			<span>Present</span>
		</button>

		<button
			type="button"
			onclick={() => triggerMark("ABSENT")}
			style="--stagger: {staggerOf(1)};"
			class="{pos.placedAbove
				? 'menu-item-anim-up'
				: 'menu-item-anim-down'} paper-btn w-full flex items-center justify-start gap-2 px-3 py-1.5 rounded-xl bg-[#FDA4AF] hover:bg-[#fb7185] text-xs font-extrabold text-rose-950"
		>
			<X class="w-3.5 h-3.5 shrink-0" />
			<span>Absent</span>
		</button>

		<button
			type="button"
			onclick={() => triggerMark("OD")}
			style="--stagger: {staggerOf(2)};"
			class="{pos.placedAbove
				? 'menu-item-anim-up'
				: 'menu-item-anim-down'} paper-btn w-full flex items-center justify-start gap-2 px-3 py-1.5 rounded-xl bg-white hover:bg-gray-100 text-xs font-extrabold text-gray-900"
		>
			<Sprout class="w-3.5 h-3.5 shrink-0" />
			<span>OD</span>
		</button>

		<button
			type="button"
			onclick={() => triggerMark("CANCELLED")}
			style="--stagger: {staggerOf(3)};"
			class="{pos.placedAbove
				? 'menu-item-anim-up'
				: 'menu-item-anim-down'} paper-btn w-full flex items-center justify-start gap-2 px-3 py-1.5 rounded-xl bg-white hover:bg-gray-100 text-xs font-extrabold text-gray-900"
		>
			<Ban class="w-3.5 h-3.5 shrink-0" />
			<span>Cancelled</span>
		</button>

		{#if hasUnmark}
			<button
				type="button"
				onclick={triggerUnmark}
				style="--stagger: {staggerOf(unmarkIdx)};"
				class="{pos.placedAbove
					? 'menu-item-anim-up'
					: 'menu-item-anim-down'} paper-btn w-full flex items-center justify-start gap-2 px-3 py-1.5 rounded-xl bg-white hover:bg-gray-100 text-xs font-extrabold text-gray-900"
			>
				<Eraser class="w-3.5 h-3.5 shrink-0" />
				<span>Unmark</span>
			</button>
		{/if}

		{#if hasReschedule}
			<button
				type="button"
				onclick={() => {
					rescheduleOpen = !rescheduleOpen;
					rescheduleDate = slot.date;
				}}
				style="--stagger: {staggerOf(extraIdx)};"
				class="{pos.placedAbove
					? 'menu-item-anim-up'
					: 'menu-item-anim-down'} paper-btn w-full flex items-center justify-start gap-2 px-3 py-1.5 rounded-xl bg-white hover:bg-gray-100 text-xs font-extrabold text-gray-900"
			>
				<CalendarArrowUp class="w-3.5 h-3.5 shrink-0" />
				<span>Reschedule</span>
			</button>

			{#if rescheduleOpen}
				<form
					onsubmit={submitReschedule}
					class="paper-card-sm p-2 bg-white space-y-1.5"
				>
					<input
						type="date"
						bind:value={rescheduleDate}
						min="1970-01-01"
						max="2100-12-31"
						required
						class="w-full px-2 py-1 text-[11px] rounded-lg border border-gray-800 bg-white font-mono-num"
					/>
					<button
						type="submit"
						disabled={!isValidIsoDate(rescheduleDate) ||
							rescheduleDate === slot.date}
						class="paper-btn w-full py-1 rounded-lg bg-white hover:bg-gray-100 text-[11px] font-extrabold text-gray-900 disabled:opacity-40"
					>
						Cancel &amp; Move
					</button>
				</form>
			{/if}
		{/if}

		{#if hasDeleteComp}
			<button
				type="button"
				onclick={triggerDeleteComp}
				style="--stagger: {staggerOf(extraIdx)};"
				class="{pos.placedAbove
					? 'menu-item-anim-up'
					: 'menu-item-anim-down'} paper-btn w-full flex items-center justify-start gap-2 px-3 py-1.5 rounded-xl bg-white hover:bg-gray-100 text-xs font-extrabold text-gray-900"
			>
				<Trash2 class="w-3.5 h-3.5 shrink-0" />
				<span>Delete</span>
			</button>
		{/if}
	</div>
</div>

<style>
	@keyframes popStackDown {
		0% {
			opacity: 0;
			transform: translateY(-6px);
		}
		100% {
			opacity: 1;
			transform: translateY(0);
		}
	}

	@keyframes popStackUp {
		0% {
			opacity: 0;
			transform: translateY(6px);
		}
		100% {
			opacity: 1;
			transform: translateY(0);
		}
	}

	.menu-item-anim-down {
		animation: popStackDown 200ms ease-in-out both;
		animation-delay: calc(var(--stagger, 0) * 18ms);
	}

	.menu-item-anim-up {
		animation: popStackUp 120ms ease-in-out both;
		animation-delay: calc(var(--stagger, 0) * 18ms);
	}
</style>
