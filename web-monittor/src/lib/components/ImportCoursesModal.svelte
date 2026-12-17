<script lang="ts">
	import { Check, CircleAlert, Copy, Pencil, Upload, X } from "lucide-svelte";
	import { fade, scale } from "svelte/transition";
	import { cubicOut } from "svelte/easing";
	import type { CourseIconKey } from "$lib/utils/constants";
	import { getThemedCourseColor } from "$lib/utils/constants";
	import { resolvedTheme } from "$lib/stores/preferences";
	import {
		TIMETABLE_IMPORT_PROMPT,
		applyImportedCourseNames,
		parseCourseImport,
		type CourseImportResult,
	} from "$lib/utils/courseImport";
	import type { RawCourseDTO } from "$lib/types";
	import { stripLeadingWhitespace } from "$lib/utils/inputGuards";
	import { modalExitTransition, modalSwipeClose } from "$lib/utils/modalSwipeClose";
	import { lockScroll } from "$lib/utils/scrollLock";
	import CourseIcon from "./CourseIcon.svelte";

	let {
		semesterId,
		semesterName,
		defaultThreshold = 75,
		defaultOdIsPresent = false,
		onClose,
		onImport,
	}: {
		semesterId: string;
		semesterName: string;
		defaultThreshold?: number;
		defaultOdIsPresent?: boolean;
		onClose: () => void;
		onImport: (courses: RawCourseDTO[]) => void;
	} = $props();

	let input = $state("");
	let copied = $state(false);
	let promptEl = $state<HTMLTextAreaElement | null>(null);
	let editedNames = $state<Record<string, string>>({});

	const parsed = $derived.by<{
		result: CourseImportResult | null;
		error: string | null;
	}>(() => {
		if (!input.trim()) return { result: null, error: null };
		try {
			return {
				result: parseCourseImport(input, {
					semesterId,
					defaultThreshold,
					defaultOdIsPresent,
				}),
				error: null,
			};
		} catch (cause) {
			return {
				result: null,
				error:
					cause instanceof Error
						? cause.message
						: "Could not parse import text.",
			};
		}
	});

	const resolved = $derived.by(() => {
		if (!parsed.result) return null;
		return applyImportedCourseNames(parsed.result.courses, editedNames);
	});

	const hasBlankNames = $derived((resolved?.blankCourseIds.length ?? 0) > 0);

	async function copyPrompt() {
		try {
			await navigator.clipboard.writeText(TIMETABLE_IMPORT_PROMPT);
		} catch {
			promptEl?.focus();
			promptEl?.select();
		}
		copied = true;
		setTimeout(() => (copied = false), 1600);
	}

	function handleImport() {
		if (!resolved || resolved.courses.length === 0 || hasBlankNames) return;
		onImport(resolved.courses);
		onClose();
	}
</script>

<svelte:window
	onkeydown={(e) => {
		if (e.key === "Escape") onClose();
	}}
/>

<div
	use:lockScroll
	transition:fade={{ duration: 160 }}
	class="course-modal-backdrop fixed inset-0 z-50 bg-backdrop backdrop-blur-[1px] flex items-center justify-center p-4 overflow-y-auto overscroll-contain"
	onclick={(e) => {
		if (e.target === e.currentTarget) onClose();
	}}
	onkeydown={(e) => {
		if (e.key === "Escape") onClose();
	}}
	role="dialog"
	aria-modal="true"
	tabindex="-1"
>
	<div
		use:modalSwipeClose={{ onClose }}
		in:scale={{
			start: 0.94,
			duration: 200,
			opacity: 0,
			easing: cubicOut,
		}}
		out:modalExitTransition
		class="course-modal-card paper-card w-full max-w-2xl bg-surface-raised p-5 sm:p-6 space-y-4"
	>
		<div
			data-modal-titlebar
			class="flex items-center justify-between gap-3 pb-3 border-b border-dashed border-edge-subtle"
		>
			<div>
				<h2 class="text-lg font-extrabold text-ink">
					Import Courses
				</h2>
			</div>
			<button
				type="button"
				onclick={onClose}
				class="paper-btn p-1.5 rounded-xl bg-surface hover:bg-surface-subtle-hover"
				aria-label="Close import modal"
			>
				<X class="w-4 h-4" />
			</button>
		</div>

		<div class="rounded-xl border border-edge-subtle bg-surface-muted p-3">
			<p class="text-[13px] font-extrabold text-ink">Instructions:</p>

			<div class="mt-3 space-y-2.5">
				<ol
					class="list-decimal pl-5 space-y-1 text-[12.5px] text-ink-secondary font-semibold"
				>
					<li>
						Upload a clear photo/screenshot of your timetable to any
						AI chat (ChatGPT, Gemini, Claude, etc.).
					</li>
					<li>
						Copy the prompt below and send it as the message with
						that photo.
					</li>
					<li>
						Use the <strong>Copy</strong> button on the AI's code block
						and paste it below and press Import.
					</li>
				</ol>

				<div class="flex items-center justify-between gap-2">
					<span
						class="text-[11.5px] font-extrabold uppercase tracking-wide text-ink-subtle"
					>
						Prompt:
					</span>
					<button
						type="button"
						onclick={copyPrompt}
						class="paper-btn inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-surface hover:bg-surface-subtle-hover text-[12.5px] font-extrabold text-ink"
					>
						{#if copied}
							<Check class="w-3 h-3" /> Copied!
						{:else}
							<Copy class="w-3 h-3" /> Copy prompt
						{/if}
					</button>
				</div>
				<textarea
					bind:this={promptEl}
					readonly
					rows="5"
					value={TIMETABLE_IMPORT_PROMPT}
					class="w-full px-3 py-2 rounded-xl border-[1.5px] border-edge-subtle bg-surface text-[12.5px] leading-relaxed text-ink-secondary font-mono resize-y"
					aria-label="Prompt to copy"></textarea>
			</div>
		</div>

		<div>
			<label
				for="import-json"
				class="block text-[13px] font-extrabold text-ink-strong mb-1"
			>
				Paste the AI's JSON
			</label>
			<textarea
				id="import-json"
				bind:value={input}
				oninput={() => {
					editedNames = {};
				}}
				rows="8"
				placeholder={'{ "courses": [ { "name": "POR", "description": "Probability and Operations Research (MAIR31)", "schedules": [ { "day": "MON", "startTime": "09:20", "endTime": "10:10" } ] } ] }'}
				class="w-full px-3 py-2 rounded-xl border-[1.5px] border-edge bg-surface text-[13px] font-mono focus:outline-none focus:ring-2 focus:ring-focus-halo resize-y"
			></textarea>
		</div>

		{#if parsed.error}
			<div
				class="flex items-start gap-2 p-3 rounded-xl bg-absent-subtle border border-absent-border text-[13px] font-bold text-absent-ink"
			>
				<CircleAlert class="w-4 h-4 shrink-0 mt-0.5" />
				<span>{parsed.error}</span>
			</div>
		{:else if parsed.result}
			{#if parsed.result.warnings.length > 0}
				<div
					class="p-3 rounded-xl bg-warning-bg border border-warning-border text-[12.5px] text-od-strong"
				>
					<p class="font-extrabold mb-1">
						A few things were skipped:
					</p>
					<ul class="list-disc pl-4 space-y-0.5">
						{#each parsed.result.warnings as warning}
							<li>{warning}</li>
						{/each}
					</ul>
				</div>
			{/if}

			<div class="space-y-1.5">
				<div class="flex items-center justify-between gap-2">
					<span class="text-[13px] font-extrabold text-ink-strong">
						Preview · {parsed.result.courses.length}
						{parsed.result.courses.length === 1
							? "course"
							: "courses"}
					</span>
					<span class="text-[11.5px] font-semibold text-ink-subtle">
						Click a name to edit
					</span>
				</div>
				<div class="max-h-52 overflow-y-auto space-y-1.5 p-0.5 pr-1">
					{#each parsed.result.courses as course, idx (course.id)}
						{@const draftName = Object.hasOwn(
							editedNames,
							course.id,
						)
							? editedNames[course.id]
							: course.name}
						{@const isBlank = !draftName.trim()}
						<div
							class="flex items-center gap-2.5 p-2 rounded-xl border {isBlank
								? 'border-absent-border bg-absent-subtle'
								: 'border-edge-subtle bg-surface'}"
						>
							<span
								class="w-8 h-8 rounded-lg border-[1.5px] border-edge flex items-center justify-center shrink-0"
								style="background-color: {getThemedCourseColor(
									course.color,
									$resolvedTheme === 'dark',
								)};"
							>
								<CourseIcon
									name={course.iconSvg as CourseIconKey}
									class="w-4 h-4 text-ink"
								/>
							</span>
							<div class="flex-1 min-w-0 space-y-1">
								<div class="relative">
									<input
										type="text"
										value={draftName}
										maxlength={60}
										oninput={(e) => {
											const next = stripLeadingWhitespace(
												e.currentTarget.value,
											);
											if (next !== e.currentTarget.value) {
												e.currentTarget.value = next;
											}
											editedNames[course.id] = next;
										}}
										onkeydown={(e) => {
											if (e.key === "Enter") {
												e.currentTarget.blur();
											}
										}}
										placeholder="Course name"
										aria-label="Course {idx + 1} name"
										aria-invalid={isBlank}
										class="w-full pl-2 pr-7 py-1 rounded-lg border text-[13px] font-extrabold text-ink focus:outline-none focus:ring-2 transition-colors {isBlank
											? 'border-absent-border bg-surface focus:ring-absent-halo'
											: 'border-edge-subtle bg-surface-muted hover:border-edge-hover focus:ring-focus-halo'}"
									/>
									<Pencil
										class="w-3 h-3 text-ink-faint pointer-events-none absolute right-2 top-1/2 -translate-y-1/2"
										aria-hidden="true"
									/>
								</div>
								{#if course.description}
									<p
										class="text-[11.5px] font-medium text-ink-muted truncate px-1"
										title={course.description}
									>
										{course.description}
									</p>
								{/if}
							</div>
							<span
								class="text-[11.5px] font-bold text-ink-subtle shrink-0"
							>
								{course.schedules.length === 0
									? "No timings"
									: `${course.schedules.length} slot${course.schedules.length === 1 ? "" : "s"}`}
							</span>
						</div>
					{/each}
				</div>
				{#if hasBlankNames}
					<p class="text-[12.5px] font-bold text-absent-text">
						Every course needs a name before importing.
					</p>
				{/if}
			</div>
		{/if}

		<div
			class="pt-3 border-t border-dashed border-edge-subtle flex flex-wrap items-center justify-end gap-2"
		>
			<button
				type="button"
				onclick={onClose}
				class="paper-btn px-3.5 py-2 rounded-xl bg-surface text-[13px] font-bold"
			>
				Cancel
			</button>
			<button
				type="button"
				disabled={!resolved ||
					resolved.courses.length === 0 ||
					hasBlankNames}
				onclick={handleImport}
				class="paper-btn px-4 py-2 rounded-xl bg-info text-[13px] font-extrabold text-ink inline-flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
			>
				<Upload class="w-3.5 h-3.5" /> Import Courses
			</button>
		</div>
	</div>
</div>

<style>
	@media (max-width: 549px) {
		.course-modal-backdrop {
			padding-left: 0;
			padding-right: 0;
		}

		.course-modal-card {
			max-width: 100%;
			border-radius: 0;
			border-left-width: 0;
			border-right-width: 0;
		}
	}

	@media (max-height: 749px) {
		.course-modal-backdrop {
			padding-top: 0;
			padding-bottom: 0;
			align-items: stretch;
			overflow: hidden;
		}

		.course-modal-card {
			height: 100dvh;
			max-height: 100dvh;
			overflow-y: auto;
			border-radius: 0;
			border-top-width: 0;
			border-bottom-width: 0;
			padding-top: calc(1.25rem + env(safe-area-inset-top, 0px));
			padding-bottom: calc(1.25rem + env(safe-area-inset-bottom, 0px));
		}
	}

	@media (max-height: 749px) and (min-width: 640px) {
		.course-modal-card {
			padding-top: calc(1.5rem + env(safe-area-inset-top, 0px));
			padding-bottom: calc(1.5rem + env(safe-area-inset-bottom, 0px));
		}
	}
</style>
