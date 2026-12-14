<script lang="ts">
	import { onDestroy, tick, untrack } from "svelte";
	import { cubicOut } from "svelte/easing";
	import { scale } from "svelte/transition";
	import { Calendar, ChevronLeft, ChevronRight } from "lucide-svelte";
	import {
		formatDateDDMMYYYY,
		getCalendarMonthGrid,
		getTodayIso,
		isValidIsoDate,
		MONTH_FULL_LABELS,
		parseDateDDMMYYYY,
	} from "$lib/utils/dates";
	import {
		createAnchoredPopup,
		dismissOnOutside,
		portal,
	} from "$lib/utils/portal";

	const POPUP_WIDTH = 272;
	const POPUP_EST_HEIGHT = 296;
	const WEEKDAY_HEADERS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"] as const;

	let {
		id,
		value = $bindable(""),
		min = "1970-01-01",
		max = "2100-12-31",
		required = false,
		disabled = false,
		placeholder = "dd-mm-yyyy",
		inputClass = "",
		ariaLabel,
		highlightStart,
		highlightEnd,
		todayIso,
		onChange,
	}: {
		id?: string;
		value?: string;
		min?: string;
		max?: string;
		required?: boolean;
		disabled?: boolean;
		placeholder?: string;
		inputClass?: string;
		ariaLabel?: string;
		highlightStart?: string;
		highlightEnd?: string;
		todayIso?: string;
		onChange?: (iso: string) => void;
	} = $props();

	let displayValue = $state(
		untrack(() => (isValidIsoDate(value) ? formatDateDDMMYYYY(value) : "")),
	);
	let lastSyncedIso = untrack(() => value);
	let dirtyInvalid = $state(false);

	let wrapperEl = $state<HTMLDivElement | null>(null);
	let calendarEl = $state<HTMLDivElement | null>(null);
	let calendarOpen = $state(false);
	let calendarHeight = $state(0);
	let pos = $state({ left: 12, top: 12, placedAbove: false });
	const popup = createAnchoredPopup(
		{ anchorEl: null, popupWidth: POPUP_WIDTH, height: POPUP_EST_HEIGHT, lockSide: false },
		(next) => {
			pos = next;
		},
	);

	const effectiveTodayIso = $derived(
		todayIso && isValidIsoDate(todayIso) ? todayIso : getTodayIso(),
	);

	function anchorMonthFromIso(iso: string): { year: number; month0: number } {
		const fallback = isValidIsoDate(iso) ? iso : effectiveTodayIso;
		return {
			year: Number(fallback.slice(0, 4)),
			month0: Number(fallback.slice(5, 7)) - 1,
		};
	}

	const initialMonth = untrack(() => anchorMonthFromIso(value));
	let viewYear = $state(initialMonth.year);
	let viewMonth0 = $state(initialMonth.month0);

	$effect(() => {
		if (value !== lastSyncedIso) {
			lastSyncedIso = value;
			displayValue = isValidIsoDate(value) ? formatDateDDMMYYYY(value) : "";
			dirtyInvalid = false;
			if (isValidIsoDate(value)) {
				const next = anchorMonthFromIso(value);
				viewYear = next.year;
				viewMonth0 = next.month0;
			}
		}
	});

	const cells = $derived(getCalendarMonthGrid(viewYear, viewMonth0));

	const rangeHighlight = $derived.by(() => {
		if (
			!highlightStart ||
			!highlightEnd ||
			!isValidIsoDate(highlightStart) ||
			!isValidIsoDate(highlightEnd) ||
			highlightEnd < highlightStart
		) {
			return null;
		}
		return { start: highlightStart, end: highlightEnd };
	});

	function isDateDisabled(iso: string): boolean {
		if (min && isValidIsoDate(min) && iso < min) return true;
		if (max && isValidIsoDate(max) && iso > max) return true;
		return false;
	}

	function refreshPosition() {
		const height = calendarHeight > 0 ? calendarHeight : POPUP_EST_HEIGHT;
		popup.setSpec({
			anchorEl: wrapperEl,
			popupWidth: POPUP_WIDTH,
			height,
			lockSide: false,
		});
		popup.refresh(false);
	}

	function openCalendar() {
		if (disabled) return;
		const anchor = anchorMonthFromIso(value);
		viewYear = anchor.year;
		viewMonth0 = anchor.month0;
		refreshPosition();
		calendarOpen = true;
		void tick().then(refreshPosition);
	}

	function toggleCalendar() {
		if (calendarOpen) {
			calendarOpen = false;
		} else {
			openCalendar();
		}
	}

	function stepMonth(delta: number) {
		const next = new Date(Date.UTC(viewYear, viewMonth0 + delta, 1));
		const nextYear = next.getUTCFullYear();
		if (nextYear < 1970 || nextYear > 2100) return;
		viewYear = nextYear;
		viewMonth0 = next.getUTCMonth();
	}

	function selectDate(iso: string) {
		if (isDateDisabled(iso)) return;
		lastSyncedIso = iso;
		value = iso;
		displayValue = formatDateDDMMYYYY(iso);
		dirtyInvalid = false;
		calendarOpen = false;
		onChange?.(iso);
	}

	function handleTextInput(e: Event & { currentTarget: HTMLInputElement }) {
		const raw = e.currentTarget.value;
		displayValue = raw;
		const parsed = parseDateDDMMYYYY(raw);
		if (parsed) {
			dirtyInvalid = false;
			lastSyncedIso = parsed;
			value = parsed;
			const next = anchorMonthFromIso(parsed);
			viewYear = next.year;
			viewMonth0 = next.month0;
			onChange?.(parsed);
		} else {
			dirtyInvalid = false;
			lastSyncedIso = "";
			value = "";
		}
	}

	function handleTextBlur() {
		const parsed = parseDateDDMMYYYY(displayValue);
		if (parsed) {
			displayValue = formatDateDDMMYYYY(parsed);
			dirtyInvalid = false;
		} else {
			dirtyInvalid = displayValue.trim().length > 0;
		}
	}

	function handleJumpToday() {
		if (!isDateDisabled(effectiveTodayIso)) {
			selectDate(effectiveTodayIso);
		} else {
			const next = anchorMonthFromIso(effectiveTodayIso);
			viewYear = next.year;
			viewMonth0 = next.month0;
		}
	}
	function handleCaptureKeydown(e: KeyboardEvent) {
		if (!calendarOpen || e.key !== "Escape") return;
		e.preventDefault();
		e.stopPropagation();
		e.stopImmediatePropagation();
		calendarOpen = false;
	}

	let escapeListening = false;
	function syncEscapeListener(enable: boolean) {
		if (typeof window === "undefined") return;
		if (enable && !escapeListening) {
			escapeListening = true;
			window.addEventListener("keydown", handleCaptureKeydown, true);
		} else if (!enable && escapeListening) {
			escapeListening = false;
			window.removeEventListener("keydown", handleCaptureKeydown, true);
		}
	}

	$effect(() => {
		syncEscapeListener(calendarOpen);
	});

	onDestroy(() => {
		syncEscapeListener(false);
	});
</script>

<div bind:this={wrapperEl} class="relative w-full">
	<input
		{id}
		type="text"
		inputmode="numeric"
		autocomplete="off"
		{required}
		{disabled}
		{placeholder}
		aria-label={ariaLabel}
		aria-invalid={dirtyInvalid ? "true" : undefined}
		value={displayValue}
		oninput={handleTextInput}
		onblur={handleTextBlur}
		class="w-full pr-8 font-mono-num {dirtyInvalid
			? 'border-absent-border!'
			: ''} {inputClass ||
			'px-2.5 py-1.5 rounded-xl border-[1.5px] border-edge bg-surface text-[13px] text-ink'}"
	/>
	<button
		type="button"
		{disabled}
		onclick={toggleCalendar}
		class="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 rounded-lg text-ink-muted hover:text-ink hover:bg-surface-subtle-hover transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
		aria-label="Choose date from calendar"
		aria-expanded={calendarOpen}
		tabindex={-1}
	>
		<Calendar class="w-3.5 h-3.5" aria-hidden="true" />
	</button>
</div>

{#if calendarOpen}
	<div
		bind:this={calendarEl}
		bind:offsetHeight={calendarHeight}
		use:portal
		use:dismissOnOutside={{
			allowInside: () => calendarEl,
			shouldDismiss: (target) =>
				!(wrapperEl && target instanceof Node && wrapperEl.contains(target)),
			onDismiss: () => (calendarOpen = false),
			onScroll: refreshPosition,
			onResize: refreshPosition,
		}}
		transition:scale={{
			start: 0.96,
			duration: 130,
			opacity: 0,
			easing: cubicOut,
		}}
		class="paper-card fixed z-[10010] bg-surface-raised p-3 space-y-2.5 shadow-lg"
		style="left: {pos.left}px; top: {pos.top}px; width: {POPUP_WIDTH}px;"
		role="dialog"
		aria-label="Calendar picker"
	>
		<div class="flex items-center justify-between gap-1">
			<button
				type="button"
				onclick={() => stepMonth(-1)}
				class="p-1.5 rounded-lg hover:bg-surface-subtle-hover text-ink-strong transition-colors"
				aria-label="Previous month"
			>
				<ChevronLeft class="w-4 h-4" />
			</button>
			<p class="text-[13px] font-extrabold text-ink select-none">
				{MONTH_FULL_LABELS[viewMonth0]} {viewYear}
			</p>
			<button
				type="button"
				onclick={() => stepMonth(1)}
				class="p-1.5 rounded-lg hover:bg-surface-subtle-hover text-ink-strong transition-colors"
				aria-label="Next month"
			>
				<ChevronRight class="w-4 h-4" />
			</button>
		</div>

		<div class="grid grid-cols-7 gap-0.5 text-center">
			{#each WEEKDAY_HEADERS as weekday}
				<span
					class="text-[11px] font-extrabold uppercase tracking-wide text-ink-muted py-1 select-none"
				>
					{weekday}
				</span>
			{/each}
			{#each cells as cell (cell.iso)}
				{@const cellDisabled = isDateDisabled(cell.iso)}
				{@const isSelected = cell.iso === value}
				{@const isRangeEndpoint =
					rangeHighlight &&
					(cell.iso === rangeHighlight.start ||
						cell.iso === rangeHighlight.end)}
				{@const isInRange =
					rangeHighlight &&
					cell.iso > rangeHighlight.start &&
					cell.iso < rangeHighlight.end}
				{@const isToday = cell.iso === effectiveTodayIso}
				<button
					type="button"
					disabled={cellDisabled}
					onclick={() => selectDate(cell.iso)}
					aria-label={formatDateDDMMYYYY(cell.iso)}
					aria-pressed={isSelected}
					class="h-8 rounded-lg text-[12.5px] font-mono-num transition-colors flex items-center justify-center {isSelected ||
					isRangeEndpoint
						? 'bg-present text-present-ink font-extrabold border border-edge'
						: isInRange
							? 'bg-present-soft text-ink font-bold'
							: isToday
								? 'bg-surface-warm text-ink font-extrabold border border-edge-subtle'
								: cell.inCurrentMonth
									? 'text-ink hover:bg-surface-subtle-hover font-semibold'
									: 'text-ink-faint hover:bg-surface-subtle-hover'} disabled:opacity-30 disabled:cursor-not-allowed"
				>
					{cell.day}
				</button>
			{/each}
		</div>

		<div class="flex items-center justify-between pt-1 border-t border-dashed border-edge-subtle">
			<span class="text-[11.5px] font-mono-num font-bold text-ink-muted">
				{isValidIsoDate(value) ? formatDateDDMMYYYY(value) : "dd-mm-yyyy"}
			</span>
			<button
				type="button"
				onclick={handleJumpToday}
				class="px-2 py-1 rounded-lg text-[11.5px] font-extrabold text-ink-strong hover:bg-surface-subtle-hover transition-colors"
			>
				Today
			</button>
		</div>
	</div>
{/if}
