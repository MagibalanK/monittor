<script lang="ts">
	import { untrack } from "svelte";
	import { fade, scale } from "svelte/transition";
	import { cubicOut } from "svelte/easing";
	import { Pencil, Plus, Trash2, X } from "lucide-svelte";
	import type { SemesterDTO } from "$lib/types";
	import { addDaysIso, formatDateDDMMYYYY, getTodayIso, isValidIsoDate } from "$lib/utils/dates";
	import { focusOnMount } from "$lib/utils/focus";
	import { stripLeadingWhitespace } from "$lib/utils/inputGuards";
	import { modalExitTransition, modalSwipeClose } from "$lib/utils/modalSwipeClose";
	import { lockScroll } from "$lib/utils/scrollLock";

	const DEFAULT_SEMESTER_DURATION_DAYS = 180;

	let {
		semesters,
		activeSemester,
		todayIso = getTodayIso(),
		initialShowCreate = false,
		onClose,
		onCreate,
		onUpdate,
		onActivate,
		onDelete,
	}: {
		semesters: SemesterDTO[];
		activeSemester: SemesterDTO | null;
		todayIso?: string;
		initialShowCreate?: boolean;
		onClose: () => void;
		onCreate: (payload: {
			name: string;
			startDate: string;
			endDate: string;
		}) => void;
		onUpdate: (
			id: string,
			payload: { name: string; startDate: string; endDate: string },
		) => void;
		onActivate: (id: string) => void;
		onDelete: (id: string) => void;
	} = $props();

	function defaultStartDate() {
		return todayIso || getTodayIso();
	}

	function defaultEndDate(startIso: string) {
		return addDaysIso(startIso, DEFAULT_SEMESTER_DURATION_DAYS);
	}

	let showCreateForm = $state(untrack(() => initialShowCreate));
	let newName = $state("");
	let newStart = $state(untrack(() => defaultStartDate()));
	let newEnd = $state(untrack(() => defaultEndDate(defaultStartDate())));

	function openCreateForm() {
		const start = defaultStartDate();
		newStart = start;
		newEnd = defaultEndDate(start);
		showCreateForm = true;
		confirmDeleteId = null;
		errorMessage = null;
	}
	let editingId = $state<string | null>(null);
	let editName = $state("");
	let editStart = $state("");
	let editEnd = $state("");

	let confirmDeleteId = $state<string | null>(null);
	let errorMessage = $state<string | null>(null);

	function startEdit(sem: SemesterDTO) {
		editingId = sem.id;
		editName = sem.name;
		editStart = sem.startDate;
		editEnd = sem.endDate;
		confirmDeleteId = null;
	}

	function handleCreate(e: SubmitEvent) {
		e.preventDefault();
		if (
			!newName.trim() ||
			!isValidIsoDate(newStart) ||
			!isValidIsoDate(newEnd)
		) {
			return;
		}
		if (newEnd < newStart) {
			errorMessage = "End date must be on or after start date.";
			return;
		}
		errorMessage = null;
		onCreate({
			name: newName.trim(),
			startDate: newStart,
			endDate: newEnd,
		});
		const start = defaultStartDate();
		newName = "";
		newStart = start;
		newEnd = defaultEndDate(start);
		showCreateForm = false;
	}

	function handleEdit(e: SubmitEvent) {
		e.preventDefault();
		if (
			!editingId ||
			!editName.trim() ||
			!isValidIsoDate(editStart) ||
			!isValidIsoDate(editEnd)
		) {
			return;
		}
		if (editEnd < editStart) {
			errorMessage = "End date must be on or after start date.";
			return;
		}
		errorMessage = null;
		onUpdate(editingId, {
			name: editName.trim(),
			startDate: editStart,
			endDate: editEnd,
		});
		editingId = null;
	}

	function handleDeleteConfirmed(id: string) {
		confirmDeleteId = null;
		onDelete(id);
	}
</script>

<svelte:window
	onkeydown={(e) => {
		if (e.key === "Escape") {
			if (confirmDeleteId) {
				confirmDeleteId = null;
				return;
			}
			onClose();
		}
	}}
/>

<div
	use:lockScroll
	transition:fade={{ duration: 160 }}
	class="fixed inset-0 z-50 bg-backdrop backdrop-blur-[1px] flex items-center justify-center p-4 overflow-y-auto overscroll-contain"
	onclick={(e) => {
		if (e.target === e.currentTarget) onClose();
		else if (confirmDeleteId) confirmDeleteId = null;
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
		class="paper-card w-full max-w-xl bg-surface-raised p-5 sm:p-6 space-y-5"
	>
		<div
			data-modal-titlebar
			class="flex items-center justify-between gap-2 pb-3 border-b border-dashed border-edge-subtle"
		>
			<div class="flex items-center gap-2">
				<h2 class="text-lg font-extrabold text-ink">Semesters</h2>
			</div>
			<button
				type="button"
				onclick={onClose}
				class="paper-btn p-1.5 rounded-xl bg-surface hover:bg-surface-subtle-hover"
				aria-label="Close Semesters"
			>
				<X class="w-4 h-4" />
			</button>
		</div>

		{#if errorMessage}
			<div
				class="p-3 rounded-xl bg-absent-subtle border border-absent-border text-[13px] font-bold text-absent-ink"
			>
				{errorMessage}
			</div>
		{/if}

		<div class="space-y-2.5 max-h-64 overflow-y-auto pr-1">
			{#if semesters.length === 0}
				<p class="text-[13px] text-ink-subtle text-center py-3">
					Add your first semester below!
				</p>
			{:else}
				{#snippet semesterRow(sem: SemesterDTO, isActive: boolean)}
					<div>
						<div class="flex items-center gap-2">
							<p
								class="text-sm font-extrabold {isActive
									? 'text-present-text'
									: 'text-ink'}"
							>
								{sem.name}
							</p>
							{#if isActive}
								<span
									class="text-[11.5px] font-extrabold px-2 py-0.5 rounded-full bg-surface text-ink border border-edge"
								>
									Active
								</span>
							{/if}
						</div>
						<p
							class="text-[12.5px] font-mono-num text-ink-muted mt-0.5"
						>
							{formatDateDDMMYYYY(sem.startDate)} → {formatDateDDMMYYYY(sem.endDate)}
						</p>
					</div>

					<div class="flex items-center gap-1.5">
						{#if confirmDeleteId === sem.id}
							<button
								type="button"
								onclick={(e) => {
									e.stopPropagation();
									handleDeleteConfirmed(sem.id);
								}}
								class="paper-btn px-2.5 py-1 rounded-lg bg-absent hover:bg-absent-hover text-[12.5px] font-extrabold text-absent-ink whitespace-nowrap"
							>
								Confirm delete?
							</button>
						{:else}
							<button
								type="button"
								onclick={(e) => {
									e.stopPropagation();
									startEdit(sem);
								}}
								class="p-1.5 rounded-lg hover:bg-surface-hover border border-transparent hover:border-edge-hover text-ink-secondary"
								title="Rename or edit dates"
							>
								<Pencil class="w-3.5 h-3.5" />
							</button>
							<button
								type="button"
								onclick={(e) => {
									e.stopPropagation();
									confirmDeleteId = sem.id;
								}}
								class="p-1.5 rounded-lg hover:bg-surface-hover border border-transparent hover:border-edge-hover text-ink-secondary"
								title="Delete semester"
							>
								<Trash2 class="w-3.5 h-3.5" />
							</button>
						{/if}
					</div>
				{/snippet}

				{#each semesters as sem (sem.id)}
					{@const isActive = activeSemester?.id === sem.id}
					<div
						class="paper-card-sm overflow-hidden bg-surface-muted"
					>
						{#if editingId === sem.id}
							<form onsubmit={handleEdit} class="p-3 space-y-2">
								<input
									type="text"
									value={editName}
									oninput={(e) => {
										const next = stripLeadingWhitespace(
											e.currentTarget.value,
										);
										if (next !== e.currentTarget.value) {
											e.currentTarget.value = next;
										}
										editName = next;
									}}
									onblur={() => {
										editName = editName.trim();
									}}
									maxlength={60}
									required
									class="w-full px-2.5 py-1.5 rounded-lg border border-edge bg-surface text-[13px] font-bold"
								/>
								<div class="grid grid-cols-2 gap-2">
									<input
										type="date"
										bind:value={editStart}
										min="1970-01-01"
										max="2100-12-31"
										required
										class="px-2 py-1 rounded-lg border border-edge bg-surface text-[13px] font-mono-num"
									/>
									<input
										type="date"
										bind:value={editEnd}
										min="1970-01-01"
										max="2100-12-31"
										required
										class="px-2 py-1 rounded-lg border border-edge bg-surface text-[13px] font-mono-num"
									/>
								</div>
								<div class="flex justify-end gap-2">
									<button
										type="button"
										onclick={() => (editingId = null)}
										class="px-2.5 py-1 rounded-lg text-[13px] font-bold text-ink-muted"
									>
										Cancel
									</button>
									<button
										type="submit"
										class="paper-btn px-3 py-1 rounded-lg bg-present text-[13px] font-extrabold"
									>
										Save
									</button>
								</div>
							</form>
						{:else if isActive}
							<div
								class="p-3 flex flex-wrap items-center justify-between gap-2"
							>
								{@render semesterRow(sem, isActive)}
							</div>
						{:else}
							<div
								role="button"
								tabindex="0"
								onclick={() => {
									if (confirmDeleteId === sem.id) {
										confirmDeleteId = null;
										return;
									}
									confirmDeleteId = null;
									onActivate(sem.id);
								}}
								onkeydown={(e) => {
									if (e.key === "Enter" || e.key === " ") {
										e.preventDefault();
										if (confirmDeleteId === sem.id) {
											confirmDeleteId = null;
											return;
										}
										confirmDeleteId = null;
										onActivate(sem.id);
									}
								}}
								class="p-3 flex flex-wrap items-center justify-between gap-2 cursor-pointer transition-colors hover:bg-surface-subtle-hover"
								title="Click to set {sem.name} as active"
							>
								{@render semesterRow(sem, isActive)}
							</div>
						{/if}
					</div>
				{/each}
			{/if}
		</div>

		<div class="pt-1">
			{#if !showCreateForm}
				<div class="flex items-center justify-between gap-2">
					<button
						type="button"
						onclick={openCreateForm}
						class="paper-btn px-3.5 py-2 rounded-xl bg-surface hover:bg-surface-subtle-hover text-[13px] font-extrabold text-ink inline-flex items-center gap-1.5"
					>
						<Plus class="w-3.5 h-3.5" /> Add Sem
					</button>
					<button
						type="button"
						onclick={onClose}
						class="paper-btn px-4 py-2 rounded-xl bg-present text-[13px] font-extrabold text-ink"
					>
						Done
					</button>
				</div>
			{:else}
				<form onsubmit={handleCreate} class="space-y-3">
					<div class="flex items-center justify-between">
						<p
							class="text-[13px] font-extrabold uppercase tracking-wider text-ink-secondary"
						>
							Add New Semester
						</p>
						<button
							type="button"
							onclick={() => {
								showCreateForm = false;
								errorMessage = null;
							}}
							class="text-[13px] font-bold text-ink-muted hover:text-ink-hover"
						>
							Cancel
						</button>
					</div>
					<div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
						<input
							type="text"
							value={newName}
							oninput={(e) => {
								const next = stripLeadingWhitespace(
									e.currentTarget.value,
								);
								if (next !== e.currentTarget.value) {
									e.currentTarget.value = next;
								}
								newName = next;
							}}
							onblur={() => {
								newName = newName.trim();
							}}
							maxlength={60}
							use:focusOnMount
							placeholder="e.g. Odd Sem 2026"
							required
							class="sm:col-span-3 px-3 py-2 rounded-xl border-[1.5px] border-edge bg-surface text-[13px] font-bold"
						/>
						<div>
							<label
								for="sem-start"
								class="block text-[11.5px] font-bold text-ink-muted mb-1"
							>
								Start Date
							</label>
							<input
								id="sem-start"
								type="date"
								bind:value={newStart}
								min="1970-01-01"
								max="2100-12-31"
								required
								class="w-full px-2.5 py-1.5 rounded-xl border-[1.5px] border-edge bg-surface text-[13px] font-mono-num"
							/>
						</div>
						<div>
							<label
								for="sem-end"
								class="block text-[11.5px] font-bold text-ink-muted mb-1"
							>
								End Date
							</label>
							<input
								id="sem-end"
								type="date"
								bind:value={newEnd}
								min="1970-01-01"
								max="2100-12-31"
								required
								class="w-full px-2.5 py-1.5 rounded-xl border-[1.5px] border-edge bg-surface text-[13px] font-mono-num"
							/>
						</div>
						<div class="flex items-end">
							<button
								type="submit"
								class="paper-btn w-full py-2 px-3 rounded-xl bg-present text-[13px] font-extrabold text-ink inline-flex items-center justify-center gap-1"
							>
								<Plus class="w-3.5 h-3.5" /> Add
							</button>
						</div>
					</div>
				</form>
			{/if}
		</div>
	</div>
</div>
