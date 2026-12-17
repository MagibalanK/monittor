<script lang="ts">
	import { untrack } from "svelte";
	import { cubicOut } from "svelte/easing";
	import { fade, scale } from "svelte/transition";
	import { CircleAlert, TriangleAlert, X } from "lucide-svelte";
	import type {
		AttendanceRecordDTO,
		RawCourseDTO,
		SemesterDTO,
		SharedCancellationDTO,
	} from "$lib/types";
	import { isValidIsoDate } from "$lib/utils/dates";
	import {
		computeHolidayRangePlan,
		type HolidayTarget,
	} from "$lib/utils/holidays";
	import {
		canEditCourseShared,
		visibleCourses,
	} from "$lib/utils/sharedSemester";
	import { modalExitTransition, modalSwipeClose } from "$lib/utils/modalSwipeClose";
	import { portal } from "$lib/utils/portal";
	import { lockScroll } from "$lib/utils/scrollLock";
	import DateInput from "./DateInput.svelte";

	let {
		activeSemester,
		rawCourses,
		records,
		sharedCancellations = [],
		excludeWeekends,
		todayIso,
		onApply,
		onClose,
	}: {
		activeSemester: SemesterDTO;
		rawCourses: readonly RawCourseDTO[];
		records: readonly AttendanceRecordDTO[];
		sharedCancellations?: readonly SharedCancellationDTO[];
		excludeWeekends: boolean;
		todayIso: string;
		onApply: (payload: {
			startDate: string;
			endDate: string;
			targets: HolidayTarget[];
		}) => void;
		onClose: () => void;
	} = $props();

	function defaultHolidayDate(): string {
		if (todayIso < activeSemester.startDate) return activeSemester.startDate;
		if (todayIso > activeSemester.endDate) return activeSemester.endDate;
		return todayIso;
	}

	const initialDate = untrack(() => defaultHolidayDate());
	let startDate = $state(initialDate);
	let endDate = $state(initialDate);
	let preserveExisting = $state(true);
	let deselectedCourseIds = $state<Set<string>>(new Set());

	const eligibleCourses = $derived.by(() => {
		const visible = visibleCourses(rawCourses);
		return activeSemester.isShared
			? visible.filter((course) => canEditCourseShared(activeSemester, course))
			: visible;
	});

	const selectedCourseIds = $derived(
		new Set(
			eligibleCourses
				.filter((course) => !deselectedCourseIds.has(course.id))
				.map((course) => course.id),
		),
	);

	function toggleCourse(courseId: string) {
		const next = new Set(deselectedCourseIds);
		if (next.has(courseId)) next.delete(courseId);
		else next.add(courseId);
		deselectedCourseIds = next;
	}

	const plan = $derived(
		computeHolidayRangePlan({
			startDate,
			endDate,
			rawCourses,
			records,
			sharedCancellations,
			excludeWeekends,
			selectedCourseIds,
		}),
	);

	const targetsToApply = $derived.by(() => {
		if (!plan.valid || selectedCourseIds.size === 0) return [];
		return !activeSemester.isShared && preserveExisting
			? plan.targets.filter((t) => t.before === null)
			: plan.targets;
	});

	function handleSubmit(e: SubmitEvent) {
		e.preventDefault();
		if (!plan.valid) return;

		onApply({
			startDate,
			endDate,
			targets: targetsToApply,
		});
		onClose();
	}
</script>

<svelte:window
	onkeydown={(e) => {
		if (e.key === "Escape") {
			e.stopImmediatePropagation();
			onClose();
		}
	}}
/>

<div
	use:portal
	use:lockScroll
	transition:fade={{ duration: 150 }}
	class="modal-backdrop fixed inset-0 z-[10000] bg-backdrop backdrop-blur-[1px] flex items-center justify-center overflow-hidden overscroll-contain"
	onclick={(e) => {
		if (e.target === e.currentTarget) onClose();
	}}
	role="presentation"
>
	<div
		use:modalSwipeClose={{ onClose }}
		in:scale={{
			start: 0.94,
			duration: 180,
			opacity: 0,
			easing: cubicOut,
		}}
		out:modalExitTransition={{ duration: 180 }}
		class="modal-card paper-card w-full max-w-md bg-surface-raised p-5"
		role="dialog"
		aria-modal="true"
		tabindex="-1"
		aria-labelledby="add-holidays-title"
	>
		<form onsubmit={handleSubmit} class="space-y-4">
		<div
			data-modal-titlebar
			class="flex items-start justify-between gap-3 pb-3 border-b border-dashed border-edge-subtle"
		>
			<div class="min-w-0">
				<h2
					id="add-holidays-title"
					class="text-base font-extrabold text-ink leading-tight"
				>
					Add Holidays
				</h2>
				<p class="text-[12.5px] font-medium text-ink-muted mt-0.5">
					Mark your classes during holidays as cancelled
				</p>
			</div>
			<button
				type="button"
				onclick={onClose}
				class="paper-btn p-1.5 rounded-xl bg-surface hover:bg-surface-subtle-hover shrink-0"
				aria-label="Close Add Holidays"
			>
				<X class="w-4 h-4" />
			</button>
		</div>

		<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
			<div>
				<label
					for="holiday-start-date"
					class="block text-xs font-bold text-ink-secondary mb-1"
				>
					From Date
				</label>
				<DateInput
					id="holiday-start-date"
					bind:value={startDate}
					min="1970-01-01"
					max="2100-12-31"
					required
					{todayIso}
					highlightStart={startDate}
					highlightEnd={endDate}
				/>
			</div>
			<div>
				<label
					for="holiday-end-date"
					class="block text-xs font-bold text-ink-secondary mb-1"
				>
					To Date
				</label>
				<DateInput
					id="holiday-end-date"
					bind:value={endDate}
					min={isValidIsoDate(startDate) ? startDate : "1970-01-01"}
					max="2100-12-31"
					required
					{todayIso}
					highlightStart={startDate}
					highlightEnd={endDate}
				/>
			</div>
		</div>

		{#if !plan.valid}
			{#if plan.reason === "invalid_date"}
				<div
					class="rounded-xl border border-edge-subtle bg-surface-muted p-3 text-[12.5px] font-bold text-ink-muted"
				>
					Enter valid dates in dd-mm-yyyy format.
				</div>
			{:else if plan.reason === "end_before_start"}
				<div
					class="flex items-start gap-2 p-3 rounded-xl bg-absent-subtle border border-absent-border text-[13px] font-bold text-absent-ink"
					role="alert"
				>
					<CircleAlert class="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
					<span>End date must be on or after start date.</span>
				</div>
			{:else if plan.reason === "range_too_large"}
				<div
					class="flex items-start gap-2 p-3 rounded-xl bg-absent-subtle border border-absent-border text-[13px] font-bold text-absent-ink"
					role="alert"
				>
					<CircleAlert class="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
					<span>Holiday range cannot exceed {plan.maxDays} days.</span>
				</div>
			{/if}
		{/if}

		{#if eligibleCourses.length > 0}
			<div class="space-y-1.5">
				<span class="block text-[13px] font-extrabold text-ink-strong">
					Subjects
				</span>
				<div class="space-y-1.5 max-h-40 overflow-y-auto pr-0.5">
					{#each eligibleCourses as course (course.id)}
						{@const checked = !deselectedCourseIds.has(course.id)}
						<label
							class="w-full flex items-center gap-2.5 px-3 py-1.5 rounded-xl border-[1.5px] border-edge bg-surface-muted cursor-pointer select-none"
						>
							<input
								type="checkbox"
								{checked}
								onchange={() => toggleCourse(course.id)}
								class="w-4 h-4 accent-present-accent shrink-0"
							/>
							<span class="text-[13px] font-bold text-ink truncate">
								{course.name}
							</span>
						</label>
					{/each}
				</div>
			</div>
		{/if}

		{#if !activeSemester.isShared}
			<label
				class="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl border-[1.5px] border-edge bg-surface-muted cursor-pointer select-none"
			>
				<input
					type="checkbox"
					bind:checked={preserveExisting}
					class="w-4 h-4 accent-present-accent"
				/>
				<span class="text-[13px] font-extrabold text-ink">
					Preserve existing data
				</span>
			</label>

			{#if !preserveExisting}
				<div
					class="flex items-start gap-2.5 p-3 rounded-xl bg-warning-bg border border-warning-border text-[12.5px] font-semibold text-od-strong"
					role="alert"
				>
					<TriangleAlert class="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
					<span>Existing records will be overwritten if any.</span>
				</div>
			{/if}
		{/if}

		<div class="flex items-center justify-end gap-2 pt-1">
			<button
				type="button"
				onclick={onClose}
				class="paper-btn px-3.5 py-2 rounded-xl bg-surface hover:bg-surface-muted-hover text-[13px] font-bold text-ink-strong"
			>
				Cancel
			</button>
			<button
				type="submit"
				disabled={!plan.valid || selectedCourseIds.size === 0}
				class="paper-btn px-4 py-2 rounded-xl bg-present hover:bg-present-hover text-[13px] font-extrabold text-present-ink disabled:opacity-40 disabled:cursor-not-allowed"
			>
				Mark Holidays
			</button>
		</div>
		</form>
	</div>
</div>
