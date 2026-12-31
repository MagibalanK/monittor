<script lang="ts">
	import { tick } from "svelte";
	import { fade, scale } from "svelte/transition";
	import { cubicOut } from "svelte/easing";
	import { Copy, Plus, Trash2, X } from "lucide-svelte";
	import type { CourseDTO } from "$lib/types";
	import type { DayOfWeek } from "$lib/utils/calculations";
	import { COURSE_ICON_KEYS, PASTEL_SWATCHES, getThemedCourseColor } from "$lib/utils/constants";
	import { resolvedTheme } from "$lib/stores/preferences";
	import { DAY_LABELS, DAYS_ORDER } from "$lib/utils/dates";
	import { focusOnMount } from "$lib/utils/focus";
	import {
		applyGuardedNumericInput,
		commitNumericDraft,
		handleGuardedNumericKeyDown,
		stripLeadingWhitespace,
		type NumericGuardOptions,
	} from "$lib/utils/inputGuards";
	import { portal } from "$lib/utils/portal";
	import { lockScroll } from "$lib/utils/scrollLock";
	import CourseIcon from "./CourseIcon.svelte";

	interface EditableSlot {
		id?: string;
		day: DayOfWeek;
		startTime: string;
		endTime: string;
	}

	let {
		course = null,
		defaultThreshold = 75,
		defaultOdIsPresent = false,
		personalMode = false,
		canDelete = true,
		onClose,
		onSave,
		onDelete,
		onResetPersonal,
	}: {
		course?: CourseDTO | null;
		defaultThreshold?: number;
		defaultOdIsPresent?: boolean;
		personalMode?: boolean;
		canDelete?: boolean;
		onClose: () => void;
		onSave: (payload: {
			id?: string;
			name: string;
			description?: string | null;
			color: string;
			iconSvg: string;
			threshold: number;
			odIsPresent: boolean;
			schedules: {
				id?: string;
				day: DayOfWeek;
				startTime?: string | null;
				endTime?: string | null;
			}[];
		}) => void;
		onDelete?: (courseId: string) => void;
		onResetPersonal?: (courseId: string) => void;
	} = $props();

	let name = $state("");
	let description = $state("");
	let color = $state(PASTEL_SWATCHES[0].hex);
	let iconSvg = $state<string>("book-open");
	let threshold = $state(75);
	let thresholdText = $state("75");
	let odIsPresent = $state(false);
	let schedules = $state<EditableSlot[]>([
		{ day: "MON", startTime: "08:30", endTime: "09:20" },
	]);
	let errorMessage = $state<string | null>(null);
	let confirmDelete = $state(false);
	let bodyEl = $state<HTMLDivElement | null>(null);

	const thresholdGuardOptions = $derived<NumericGuardOptions>({
		min: 1,
		max: 100,
		allowDecimal: true,
		maxDecimals: 2,
		fallback: course?.threshold ?? defaultThreshold,
	});

	$effect(() => {
		if (course) {
			name = course.name;
			description = course.description ?? "";
			color = course.color;
			iconSvg = course.iconSvg || "book-open";
			threshold = course.threshold;
			thresholdText = String(course.threshold);
			odIsPresent = course.odIsPresent;
			schedules = course.schedules
				.filter((s) => s.scheduleType === "REPEATING" && s.day)
				.map((s) => ({
					id: s.id,
					day: s.day as DayOfWeek,
					startTime: s.startTime ? s.startTime.slice(0, 5) : "",
					endTime: s.endTime ? s.endTime.slice(0, 5) : "",
				}));
		} else {
			name = "";
			description = "";
			color = PASTEL_SWATCHES[0].hex;
			iconSvg = "book-open";
			threshold = defaultThreshold;
			thresholdText = String(defaultThreshold);
			odIsPresent = defaultOdIsPresent;
			schedules = [{ day: "MON", startTime: "08:30", endTime: "09:20" }];
		}
		errorMessage = null;
		confirmDelete = false;
	});

	async function addScheduleRow() {
		const lastSlot = schedules.at(-1);
		schedules = [
			...schedules,
			lastSlot
				? {
						day: lastSlot.day,
						startTime: lastSlot.startTime,
						endTime: lastSlot.endTime,
					}
				: { day: "MON", startTime: "08:30", endTime: "09:20" },
		];
		await tick();
		bodyEl?.scrollTo({
			top: bodyEl.scrollHeight,
			behavior: "smooth",
		});
	}

	async function cloneScheduleRow(index: number) {
		const source = schedules[index];
		if (!source) return;
		const copy: EditableSlot = {
			day: source.day,
			startTime: source.startTime,
			endTime: source.endTime,
		};
		schedules = [
			...schedules.slice(0, index + 1),
			copy,
			...schedules.slice(index + 1),
		];
		if (index === schedules.length - 2) {
			await tick();
			bodyEl?.scrollTo({
				top: bodyEl.scrollHeight,
				behavior: "smooth",
			});
		}
	}

	function removeScheduleRow(index: number) {
		schedules = schedules.filter((_, i) => i !== index);
	}

	function handleSubmit(e: SubmitEvent) {
		e.preventDefault();
		const trimmedName = name.trim();
		if (!trimmedName) {
			errorMessage = "Please enter a course name.";
			return;
		}
		if (
			!personalMode &&
			schedules.some(
				(s) => s.startTime && s.endTime && s.endTime < s.startTime,
			)
		) {
			errorMessage = "End time cannot be before start time.";
			return;
		}
		const committedThreshold = commitNumericDraft(
			thresholdText,
			thresholdGuardOptions,
		);
		threshold = committedThreshold;
		thresholdText = String(committedThreshold);
		errorMessage = null;
		onSave({
			id: course?.id,
			name: trimmedName,
			...(!personalMode
				? { description: description.trim() || null }
				: {}),
			color,
			iconSvg,
			threshold: committedThreshold,
			odIsPresent,
			schedules: schedules.map((s) => ({
				id: s.id,
				day: s.day,
				startTime: s.startTime || null,
				endTime: s.endTime || null,
			})),
		});
		onClose();
	}

	function handleDelete() {
		if (!course || !onDelete) return;
		confirmDelete = false;
		onDelete(course.id);
		onClose();
	}

	function handleResetPersonal() {
		if (!course || !onResetPersonal) return;
		onResetPersonal(course.id);
		onClose();
	}
</script>

<svelte:window
	onkeydown={(e) => {
		if (e.key === "Escape") {
			if (confirmDelete) {
				confirmDelete = false;
			} else {
				onClose();
			}
		}
	}}
/>

<div
	use:portal
	use:lockScroll
	transition:fade={{ duration: 160 }}
	class="modal-backdrop modal-backdrop-full fixed inset-0 z-[10000] bg-backdrop backdrop-blur-[1px] flex items-center justify-center overflow-hidden overscroll-contain"
	onclick={(e) => {
		if (e.target === e.currentTarget && !confirmDelete) onClose();
	}}
	onkeydown={(e) => {
		if (e.key === "Escape" && !confirmDelete) onClose();
	}}
	role="dialog"
	aria-modal="true"
	tabindex="-1"
>
	<form
		onsubmit={handleSubmit}
		transition:scale={{ start: 0.94, duration: 200, opacity: 0, easing: cubicOut }}
		class="modal-card modal-card-full paper-card w-full max-w-lg bg-surface-raised p-5 sm:p-6 gap-4 overflow-hidden"
	>
		<div
			data-modal-titlebar
			class="shrink-0 flex items-center justify-between gap-3 pb-3 border-b border-dashed border-edge-subtle"
		>
			<h2 class="text-xl font-semibold tracking-tight text-ink">
				{personalMode
					? "Customize Course"
					: course
						? "Edit Course & Schedule"
						: "Add New Course"}
			</h2>
			<button
				type="button"
				onclick={onClose}
				class="paper-btn p-1.5 rounded-xl bg-surface hover:bg-surface-subtle-hover"
				aria-label="Close course modal"
			>
				<X class="w-4 h-4" />
			</button>
		</div>

		<div
			bind:this={bodyEl}
			class="flex-1 min-h-0 overflow-y-auto overscroll-contain -mx-1.5 px-1.5 pt-0.5 pb-1 space-y-4"
		>
		{#if errorMessage}
			<div
				class="p-3 rounded-xl bg-absent-subtle border border-absent-border text-[13px] font-bold text-absent-ink"
			>
				{errorMessage}
			</div>
		{/if}

		<div>
			<label
				for="course-name"
				class="block text-[13px] font-extrabold text-ink-strong mb-1"
			>
				Course Name
			</label>
			<input
				id="course-name"
				type="text"
				value={name}
				oninput={(e) => {
					const next = stripLeadingWhitespace(e.currentTarget.value);
					if (next !== e.currentTarget.value) {
						e.currentTarget.value = next;
					}
					name = next;
				}}
				onblur={() => {
					name = name.trim();
				}}
				maxlength={60}
				use:focusOnMount={!course}
				placeholder="e.g. CS301 Operating Systems"
				required
				class="w-full px-3 py-2 rounded-xl border-[1.5px] border-edge bg-surface text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-focus-halo"
			/>
		</div>

		{#if !personalMode}
			<div>
				<label
					for="course-description"
					class="block text-[13px] font-extrabold text-ink-strong mb-1"
				>
					Description
					<span class="font-semibold text-ink-subtle">(optional)</span>
				</label>
				<input
					id="course-description"
					type="text"
					value={description}
					oninput={(e) => {
						const next = stripLeadingWhitespace(
							e.currentTarget.value,
						);
						if (next !== e.currentTarget.value) {
							e.currentTarget.value = next;
						}
						description = next;
					}}
					onblur={() => {
						description = description.trim();
					}}
					maxlength={160}
					placeholder="e.g. Probability and Operations Research (MAIR31)"
					class="w-full px-3 py-2 rounded-xl border-[1.5px] border-edge bg-surface text-sm font-medium focus:outline-none focus:ring-2 focus:ring-focus-halo"
				/>
			</div>
		{/if}

		<div>
			<span class="block text-[13px] font-extrabold text-ink-strong mb-1.5"
				>Pastel Card Color</span
			>
			<div class="flex flex-wrap items-center gap-2">
				{#each PASTEL_SWATCHES as swatch}
					<button
						type="button"
						onclick={() => (color = swatch.hex)}
						class="w-8 h-8 rounded-xl border-[1.5px] border-edge {color.toLowerCase() ===
						swatch.hex.toLowerCase()
							? 'ring-2 ring-ink-ring ring-offset-2 ring-offset-surface-raised'
							: ''}"
						style="background-color: {getThemedCourseColor(
							swatch.hex,
							$resolvedTheme === 'dark',
						)};"
						title={swatch.name}
						aria-label={swatch.name}
					></button>
				{/each}
			</div>
		</div>

		<div>
			<span class="block text-[13px] font-extrabold text-ink-strong mb-1.5"
				>Course Icon</span
			>
			<div class="flex flex-wrap gap-1.5">
				{#each COURSE_ICON_KEYS as key}
					<button
						type="button"
						onclick={() => (iconSvg = key)}
						class="w-9 h-9 rounded-xl border-[1.5px] border-edge flex items-center justify-center transition-colors {iconSvg ===
						key
							? 'ring-2 ring-ink-ring ring-offset-1 ring-offset-surface-raised'
							: 'bg-surface opacity-70 hover:opacity-100'}"
						style={iconSvg === key
							? `background-color: ${getThemedCourseColor(color, $resolvedTheme === 'dark')};`
							: ""}
						aria-label="Icon {key}"
					>
						<CourseIcon name={key} class="w-4 h-4 text-ink" />
					</button>
				{/each}
			</div>
		</div>

		<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
			<div>
				<label
					for="course-threshold"
					class="block text-[13px] font-extrabold text-ink-strong mb-1"
				>
					Required Threshold (%)
				</label>
				<input
					id="course-threshold"
					type="text"
					inputmode="decimal"
					value={thresholdText}
					onkeydown={(e) =>
						handleGuardedNumericKeyDown(
							e,
							thresholdGuardOptions,
							(next) => {
								threshold = next;
								thresholdText = String(next);
							},
							0.5,
						)}
					oninput={(e) => {
						const next = applyGuardedNumericInput(
							e.currentTarget,
							thresholdText,
							thresholdGuardOptions,
						);
						thresholdText = next;
						if (next !== "" && Number(next) >= 1) {
							threshold = Number(next);
						}
					}}
					onblur={() => {
						const next = commitNumericDraft(
							thresholdText,
							thresholdGuardOptions,
						);
						threshold = next;
						thresholdText = String(next);
					}}
					class="w-full px-3 py-2 rounded-xl border-[1.5px] border-edge bg-surface text-sm font-mono-num font-bold"
				/>
			</div>

			<div class="flex items-end">
				<label
					class="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl border-[1.5px] border-edge bg-surface-muted cursor-pointer"
				>
					<input
						type="checkbox"
						bind:checked={odIsPresent}
						class="w-4 h-4 accent-present-accent"
					/>
					<span class="text-[13px] font-extrabold text-ink"
						>Count OD as Present</span
					>
				</label>
			</div>
		</div>

		{#if !personalMode}
			<div class="space-y-2">
				<div class="flex items-center justify-between">
					<span class="text-[13px] font-extrabold text-ink-strong"
						>Weekly Repeating Classes</span
					>
					<button
						type="button"
						onclick={addScheduleRow}
						class="paper-btn px-2.5 py-1 rounded-lg bg-surface hover:bg-surface-subtle-hover text-ink text-xs font-extrabold inline-flex items-center gap-1"
					>
						<Plus class="w-3 h-3" /> Add Slot
					</button>
				</div>

				{#if schedules.length === 0}
					<p class="text-xs text-ink-subtle italic">
						No weekly repeating slots
					</p>
				{:else}
					<div class="space-y-2">
						{#each schedules as slot, idx (slot)}
							<div
								class="flex flex-wrap min-[460px]:flex-nowrap items-center gap-2 p-2 rounded-xl border border-edge-subtle bg-surface-muted"
							>
								<select
									bind:value={slot.day}
									class="order-1 px-2 py-1.5 rounded-lg border border-edge bg-surface text-[13px] font-bold"
								>
									{#each DAYS_ORDER as d}
										<option value={d}
											>{DAY_LABELS[d]}</option
										>
									{/each}
								</select>
								<div
									class="order-3 min-[460px]:order-2 max-[459px]:w-full flex items-center gap-2"
								>
									<input
										type="time"
										bind:value={slot.startTime}
										title="Start time (optional)"
										class="px-2 py-1.5 rounded-lg border border-edge bg-surface text-[13px] font-mono-num"
									/>
									<span class="text-[13px] text-ink-subtle">to</span>
									<input
										type="time"
										bind:value={slot.endTime}
										title="End time (optional)"
										class="px-2 py-1.5 rounded-lg border border-edge bg-surface text-[13px] font-mono-num"
									/>
								</div>
								<div
									class="order-2 min-[460px]:order-3 ml-auto flex items-center gap-1"
								>
									<button
										type="button"
										onclick={() => cloneScheduleRow(idx)}
										class="p-1.5 rounded-lg hover:bg-surface-hover text-ink-secondary"
										title="Clone slot"
										aria-label="Clone slot"
									>
										<Copy class="w-3.5 h-3.5" />
									</button>
									<button
										type="button"
										onclick={() => removeScheduleRow(idx)}
										class="p-1.5 rounded-lg hover:bg-surface-hover text-ink-secondary"
										title="Remove slot"
										aria-label="Remove slot"
									>
										<Trash2 class="w-3.5 h-3.5" />
									</button>
								</div>
							</div>
						{/each}
					</div>
				{/if}
			</div>
		{/if}

		</div>

		<div
			class="shrink-0 pt-3 border-t border-dashed border-edge-subtle flex flex-wrap items-center justify-between gap-2"
		>
			{#if personalMode}
				{#if course?.isCustomized && onResetPersonal}
					<button
						type="button"
						onclick={handleResetPersonal}
						class="paper-btn px-3 py-2 rounded-xl bg-surface hover:bg-surface-subtle-hover text-[13px] font-bold text-ink-secondary"
					>
						Reset
					</button>
				{:else}
					<span></span>
				{/if}
			{:else if course && canDelete && onDelete}
				<button
					type="button"
					onclick={() => (confirmDelete = true)}
					class="px-3 py-2 rounded-xl border border-absent-border-soft text-[13px] font-bold text-absent-text hover:bg-absent-subtle inline-flex items-center gap-1"
				>
					<Trash2 class="w-3.5 h-3.5" /> Delete Course
				</button>
			{:else}
				<span></span>
			{/if}

			<div class="flex items-center gap-2 ml-auto">
				<button
					type="button"
					onclick={onClose}
					class="paper-btn px-3.5 py-2 rounded-xl bg-surface text-[13px] font-bold"
				>
					Cancel
				</button>
				<button
					type="submit"
					class="paper-btn px-4 py-2 rounded-xl bg-present text-[13px] font-extrabold text-ink"
				>
					{course ? "Save Changes" : "Create Course"}
				</button>
			</div>
		</div>
	</form>
</div>

{#if confirmDelete && course && canDelete && onDelete}
	<div
		use:portal
		use:lockScroll
		transition:fade={{ duration: 160 }}
		class="modal-backdrop fixed inset-0 z-[10005] bg-backdrop backdrop-blur-[1px] flex items-center justify-center overflow-hidden overscroll-contain"
		onclick={(e) => {
			if (e.target === e.currentTarget) confirmDelete = false;
		}}
		role="presentation"
	>
		<div
			transition:scale={{
				start: 0.94,
				duration: 200,
				opacity: 0,
				easing: cubicOut,
			}}
			class="modal-card paper-card w-full max-w-sm bg-surface-raised p-5 space-y-4"
			role="dialog"
			aria-modal="true"
			tabindex="-1"
			aria-labelledby="delete-course-title"
		>
			<div
				data-modal-titlebar
				class="flex items-start justify-between gap-3"
			>
				<div class="min-w-0">
					<h3
						id="delete-course-title"
						class="text-lg font-semibold text-ink leading-tight"
					>
						Delete course?
					</h3>
					<p class="text-[13px] text-ink-muted mt-1.5 leading-relaxed">
						This will remove
						<span class="font-bold text-ink-strong break-words"
							>{course.name}</span
						>
						along with its schedule, attendance records, and notes.
					</p>
				</div>
				<button
					type="button"
					onclick={() => (confirmDelete = false)}
					class="p-1 rounded-lg text-ink-subtle hover:text-ink-hover hover:bg-surface-subtle-hover shrink-0"
					aria-label="Close delete course dialog"
				>
					<X class="w-4 h-4" />
				</button>
			</div>

			<div class="flex items-center justify-end gap-2 pt-1">
				<button
					type="button"
					onclick={() => (confirmDelete = false)}
					class="paper-btn px-3.5 py-2 rounded-xl bg-surface hover:bg-surface-muted-hover text-[13px] font-bold text-ink-strong"
				>
					Cancel
				</button>
				<button
					type="button"
					onclick={handleDelete}
					class="paper-btn px-4 py-2 rounded-xl bg-absent hover:bg-absent-hover text-[13px] font-extrabold text-absent-ink"
				>
					Delete
				</button>
			</div>
		</div>
	</div>
{/if}
