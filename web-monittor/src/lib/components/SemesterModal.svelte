<script lang="ts">
	import { untrack } from "svelte";
	import { fade, scale, slide } from "svelte/transition";
	import { cubicOut } from "svelte/easing";
	import {
		Check,
		ChevronDown,
		Copy,
		Eye,
		EyeOff,
		Globe,
		LogOut,
		Pencil,
		Plus,
		RefreshCw,
		Share2,
		Trash2,
		UserPlus,
		Users,
		X,
	} from "lucide-svelte";
	import type { SemesterDTO, SemesterSharingDetailsDTO } from "$lib/types";
	import {
		addDaysIso,
		formatDateDDMMYYYY,
		getTodayIso,
		isValidIsoDate,
	} from "$lib/utils/dates";
	import { focusOnMount } from "$lib/utils/focus";
	import { stripLeadingWhitespace } from "$lib/utils/inputGuards";
	import {
		modalExitTransition,
		modalSwipeClose,
	} from "$lib/utils/modalSwipeClose";
	import { portal } from "$lib/utils/portal";
	import { lockScroll } from "$lib/utils/scrollLock";
	import {
		isSemesterOwner,
		isValidShareCode,
		normalizeShareCode,
	} from "$lib/utils/sharedSemester";
	import {
		createSemesterController,
		getOrderedAdminEntries,
		resolveDeleteTransfer,
		toggleCourseSelection as toggleSelection,
		validateSemesterDates,
	} from "./semesterController";
	import DateInput from "./DateInput.svelte";
	import SharedSemesterPitch from "./SharedSemesterPitch.svelte";

	const DEFAULT_SEMESTER_DURATION_DAYS = 180;

	let {
		semesters,
		activeSemester,
		todayIso = getTodayIso(),
		initialShowCreate = false,
		initialAddMode = "create",
		embedded = false,
		openAddRequest = null,
		onClose,
		onCreate,
		onJoin,
		onUpdate,
		onActivate,
		onDelete,
		onDuplicate,
		onShareStateChange,
		onToggleCourseHidden,
	}: {
		semesters: SemesterDTO[];
		activeSemester: SemesterDTO | null;
		todayIso?: string;
		initialShowCreate?: boolean;
		initialAddMode?: "create" | "join";
		embedded?: boolean;
		openAddRequest?: { seq: number; mode: "create" | "join" } | null;
		onClose?: () => void;
		onCreate: (payload: {
			name: string;
			startDate: string;
			endDate: string;
		}) => void;
		onJoin: (code: string) => Promise<void>;
		onUpdate: (
			id: string,
			payload: { name: string; startDate: string; endDate: string },
		) => void;
		onActivate: (id: string) => void;
		onDelete: (id: string, transferToUserId?: string) => Promise<void> | void;
		onDuplicate: (id: string) => Promise<void>;
		onShareStateChange: (
			semesterId: string,
			patch: Partial<SemesterDTO>,
		) => void;
		onToggleCourseHidden: (
			semesterId: string,
			courseId: string,
			hidden: boolean,
		) => Promise<void>;
	} = $props();

	function defaultStartDate() {
		return todayIso || getTodayIso();
	}

	function defaultEndDate(startIso: string) {
		return addDaysIso(startIso, DEFAULT_SEMESTER_DURATION_DAYS);
	}

	let showCreateForm = $state(untrack(() => initialShowCreate));
	let addMode = $state<"create" | "join">(untrack(() => initialAddMode));
	let newName = $state("");
	let newStart = $state(untrack(() => defaultStartDate()));
	let newEnd = $state(untrack(() => defaultEndDate(defaultStartDate())));
	let joinCode = $state("");
	let joining = $state(false);

	let expandedId = $state<string | null>(null);
	let detailsBySem = $state<Record<string, SemesterSharingDetailsDTO>>({});
	let loadingDetailsId = $state<string | null>(null);

	let editingId = $state<string | null>(null);
	let editName = $state("");
	let editStart = $state("");
	let editEnd = $state("");

	let confirmDeleteId = $state<string | null>(null);
	let confirmShareId = $state<string | null>(null);
	let membersModalSemId = $state<string | null>(null);
	let transferTargetUserId = $state("");
	let deletingId = $state<string | null>(null);
	let duplicatingId = $state<string | null>(null);
	let sharingBusyId = $state<string | null>(null);
	let copiedSemId = $state<string | null>(null);
	let togglingCourseId = $state<string | null>(null);
	let expandedCoursesSemId = $state<string | null>(null);
	let expandedAdminsSemId = $state<string | null>(null);
	let lastHandledAddSeq = 0;

	$effect(() => {
		if (!openAddRequest || openAddRequest.seq === lastHandledAddSeq) return;
		lastHandledAddSeq = openAddRequest.seq;
		showCreateForm = true;
		addMode = openAddRequest.mode;
		errorMessage = null;
	});

	const confirmShareSem = $derived(
		confirmShareId
			? (semesters.find((s) => s.id === confirmShareId) ?? null)
			: null,
	);
	const membersModalSem = $derived(
		membersModalSemId
			? (semesters.find((s) => s.id === membersModalSemId) ?? null)
			: null,
	);
	let confirmRemoveAdmin = $state<{
		semId: string;
		userId: string;
		label: string;
	} | null>(null);
	const hasChildModal = $derived(
		Boolean(confirmShareSem || membersModalSem || confirmRemoveAdmin),
	);
	const hasSharedSemester = $derived(
		semesters.some((s) => Boolean(s.isShared)),
	);
	const hasOwnedSemester = $derived(
		semesters.some((s) => isSemesterOwner(s)),
	);

	let addingAdminForSemId = $state<string | null>(null);
	let adminEmail = $state("");
	let adminSelectedCourseIds = $state<string[]>([]);
	let adminBusy = $state(false);

	let editingAdminUserId = $state<string | null>(null);
	let editAdminCourseIds = $state<string[]>([]);

	let errorMessage = $state<string | null>(null);

	const controller = untrack(() =>
		createSemesterController({
			onShareStateChange,
			onToggleCourseHidden,
			onDetailsChange: (next) => {
				detailsBySem = next;
			},
		}),
	);

	function openMembersModal(semId: string) {
		membersModalSemId = semId;
		if (!detailsBySem[semId]?.members) {
			void loadDetails(semId, true);
		}
	}

	function openCreateForm() {
		const start = defaultStartDate();
		newStart = start;
		newEnd = defaultEndDate(start);
		addMode = "create";
		joinCode = "";
		showCreateForm = true;
		confirmDeleteId = null;
		confirmShareId = null;
		errorMessage = null;
	}

	async function loadDetails(semId: string, force = false) {
		loadingDetailsId = semId;
		try {
			await controller.loadDetails(semId, force);
		} catch (err) {
			errorMessage =
				err instanceof Error
					? err.message
					: "Failed to load semester details.";
		} finally {
			if (loadingDetailsId === semId) loadingDetailsId = null;
		}
	}

	function toggleExpand(semId: string) {
		errorMessage = null;
		confirmDeleteId = null;
		confirmShareId = null;
		membersModalSemId = null;
		expandedCoursesSemId = null;
		expandedAdminsSemId = null;
		addingAdminForSemId = null;
		editingAdminUserId = null;
		confirmRemoveAdmin = null;
		if (expandedId === semId) {
			expandedId = null;
			editingId = null;
			return;
		}
		expandedId = semId;
		editingId = null;
		void loadDetails(semId, true);
	}

	function startEdit(sem: SemesterDTO) {
		editingId = sem.id;
		editName = sem.name;
		editStart = sem.startDate;
		editEnd = sem.endDate;
		confirmDeleteId = null;
		confirmShareId = null;
		errorMessage = null;
	}

	function handleCreate(e: SubmitEvent) {
		e.preventDefault();
		if (!newName.trim()) return;
		const validated = validateSemesterDates(newName, newStart, newEnd);
		if (!validated.ok) {
			errorMessage = validated.error;
			return;
		}
		errorMessage = null;
		onCreate(validated.payload);
		const start = defaultStartDate();
		newName = "";
		newStart = start;
		newEnd = defaultEndDate(start);
		showCreateForm = false;
	}

	async function handleJoin(e: SubmitEvent) {
		e.preventDefault();
		const normalized = normalizeShareCode(joinCode);
		if (!isValidShareCode(normalized)) {
			errorMessage = "Enter a valid 6-character code.";
			return;
		}
		errorMessage = null;
		joining = true;
		try {
			await onJoin(normalized);
			joinCode = "";
			showCreateForm = false;
		} catch (err) {
			errorMessage =
				err instanceof Error ? err.message : "Failed to join semester.";
		} finally {
			joining = false;
		}
	}

	function handleEdit(e: SubmitEvent) {
		e.preventDefault();
		if (!editingId || !editName.trim()) return;
		const validated = validateSemesterDates(editName, editStart, editEnd);
		if (!validated.ok) {
			errorMessage = validated.error;
			return;
		}
		errorMessage = null;
		onUpdate(editingId, validated.payload);
		editingId = null;
	}

	function requestDelete(sem: SemesterDTO) {
		errorMessage = null;
		const transfer = resolveDeleteTransfer(sem, detailsBySem[sem.id]);
		if (!transfer.ok) {
			errorMessage = transfer.error;
			return;
		}
		transferTargetUserId = transfer.defaultTransferUserId;
		confirmDeleteId = sem.id;
	}

	async function handleDeleteConfirmed(sem: SemesterDTO) {
		const transfer = resolveDeleteTransfer(sem, detailsBySem[sem.id]);
		if (!transfer.ok) {
			errorMessage = transfer.error;
			return;
		}
		if (transfer.needsTransfer && !transferTargetUserId) return;

		deletingId = sem.id;
		errorMessage = null;
		try {
			await onDelete(
				sem.id,
				transfer.needsTransfer ? transferTargetUserId : undefined,
			);
			confirmDeleteId = null;
			if (expandedId === sem.id) expandedId = null;
		} catch (err) {
			errorMessage =
				err instanceof Error
					? err.message
					: "Failed to remove semester.";
		} finally {
			deletingId = null;
		}
	}

	async function handleShare(semId: string) {
		sharingBusyId = semId;
		errorMessage = null;
		try {
			await controller.share(semId);
		} catch (err) {
			errorMessage =
				err instanceof Error
					? err.message
					: "Failed to share semester.";
		} finally {
			sharingBusyId = null;
			if (confirmShareId === semId) confirmShareId = null;
		}
	}

	async function handleRegenerateCode(semId: string) {
		sharingBusyId = semId;
		errorMessage = null;
		try {
			await controller.regenerateCode(semId);
		} catch (err) {
			errorMessage =
				err instanceof Error
					? err.message
					: "Failed to regenerate code.";
		} finally {
			sharingBusyId = null;
		}
	}

	async function copyCode(semId: string, code: string) {
		try {
			await navigator.clipboard.writeText(code);
			copiedSemId = semId;
			setTimeout(() => {
				if (copiedSemId === semId) copiedSemId = null;
			}, 1500);
		} catch {
			// Ignore clipboard failures
		}
	}

	async function handleDuplicate(semId: string) {
		duplicatingId = semId;
		errorMessage = null;
		try {
			await onDuplicate(semId);
		} catch (err) {
			errorMessage =
				err instanceof Error
					? err.message
					: "Failed to duplicate semester.";
		} finally {
			duplicatingId = null;
		}
	}

	function openAddAdmin(semId: string) {
		errorMessage = null;
		expandedAdminsSemId = semId;
		editingAdminUserId = null;
		addingAdminForSemId = semId;
		adminEmail = "";
		adminSelectedCourseIds = (detailsBySem[semId]?.courses ?? []).map(
			(c) => c.id,
		);
	}

	async function submitAddAdmin(e: SubmitEvent, semId: string) {
		e.preventDefault();
		if (!adminEmail.trim()) return;
		adminBusy = true;
		errorMessage = null;
		try {
			await controller.addAdmin(semId, adminEmail, adminSelectedCourseIds);
			addingAdminForSemId = null;
			adminEmail = "";
		} catch (err) {
			errorMessage =
				err instanceof Error ? err.message : "Failed to add admin.";
		} finally {
			adminBusy = false;
		}
	}

	async function saveAdminCourses(semId: string, userId: string) {
		adminBusy = true;
		errorMessage = null;
		try {
			await controller.updateAdminCourses(semId, userId, editAdminCourseIds);
			editingAdminUserId = null;
		} catch (err) {
			errorMessage =
				err instanceof Error
					? err.message
					: "Failed to update admin courses.";
		} finally {
			adminBusy = false;
		}
	}

	async function handleRemoveAdmin(semId: string, userId: string) {
		adminBusy = true;
		errorMessage = null;
		try {
			await controller.removeAdmin(semId, userId);
			if (editingAdminUserId === userId) editingAdminUserId = null;
		} catch (err) {
			errorMessage =
				err instanceof Error ? err.message : "Failed to remove admin.";
		} finally {
			adminBusy = false;
			confirmRemoveAdmin = null;
		}
	}

	async function handleToggleHidden(
		semId: string,
		courseId: string,
		nextHidden: boolean,
	) {
		togglingCourseId = courseId;
		errorMessage = null;
		try {
			await controller.toggleCourseHidden(semId, courseId, nextHidden);
		} catch (err) {
			errorMessage =
				err instanceof Error
					? err.message
					: "Failed to update course visibility.";
		} finally {
			togglingCourseId = null;
		}
	}
</script>

<svelte:window
	onkeydown={(e) => {
		if (e.key === "Escape") {
			if (membersModalSemId) {
				e.stopImmediatePropagation();
				membersModalSemId = null;
				return;
			}
			if (confirmShareId) {
				e.stopImmediatePropagation();
				if (!sharingBusyId) confirmShareId = null;
				return;
			}
			if (confirmRemoveAdmin) {
				e.stopImmediatePropagation();
				if (!adminBusy) confirmRemoveAdmin = null;
				return;
			}
			if (confirmDeleteId) {
				confirmDeleteId = null;
				return;
			}
			if (!embedded) onClose?.();
		}
	}}
/>

{#snippet semestersBody()}
	{#if errorMessage}
		<div
			class="shrink-0 p-3 rounded-xl bg-absent-subtle border border-absent-border text-[13px] font-bold text-absent-ink"
			role="alert"
		>
			{errorMessage}
		</div>
	{/if}

	<div class="{embedded ? 'space-y-2.5' : 'flex-1 min-h-0 space-y-2.5 overflow-y-auto overscroll-contain pr-1'}">
			{#if semesters.length === 0}
				<p class="text-[13px] text-ink-subtle text-center py-3">
					Add or join a semester below!
				</p>
			{:else}
				{#each semesters as sem (sem.id)}
					{@const isActive = activeSemester?.id === sem.id}
					{@const isExpanded = expandedId === sem.id}
					{@const semOwner = isSemesterOwner(sem)}
					{@const details = detailsBySem[sem.id]}
					{@const semAdmin = Boolean(details?.isAdmin ?? sem.isAdmin)}
					{@const canViewAdminDetails = semOwner || semAdmin}
					{@const effectiveShareCode =
						details?.shareCode ?? sem.shareCode ?? null}
					{@const effectiveMemberCount =
						details?.memberCount ?? sem.memberCount ?? 1}

					<div class="paper-card-sm overflow-hidden bg-surface-muted">
						<div
							role="button"
							tabindex="0"
							onclick={() => toggleExpand(sem.id)}
							onkeydown={(e) => {
								if (e.key === "Enter" || e.key === " ") {
									e.preventDefault();
									toggleExpand(sem.id);
								}
							}}
							class="p-3 flex items-center justify-between gap-2 cursor-pointer transition-colors hover:bg-surface-subtle-hover"
							title={isExpanded ? "Collapse details" : "Expand details"}
						>
							<div class="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 min-w-0">
								<div class="flex items-center gap-2 min-w-0">
									{#if sem.isShared}
										<Globe
											class="w-3.5 h-3.5 text-ink-secondary shrink-0"
											aria-label="Shared semester"
										/>
									{/if}
									<p
										class="text-sm font-extrabold truncate {isActive
											? 'text-present-text'
											: 'text-ink'}"
									>
										{sem.name}
									</p>
								</div>

								{#if isExpanded && editingId !== sem.id}
									<span class="text-[12px] font-mono-num text-ink-muted shrink-0">
										{formatDateDDMMYYYY(sem.startDate)} → {formatDateDDMMYYYY(sem.endDate)}
									</span>
								{/if}
							</div>

							<button
								type="button"
								onclick={(e) => {
									e.stopPropagation();
									toggleExpand(sem.id);
								}}
								class="p-1.5 rounded-lg hover:bg-surface-hover border border-transparent hover:border-edge-hover text-ink-secondary shrink-0"
								aria-label={isExpanded
									? `Collapse ${sem.name}`
									: `Expand ${sem.name}`}
								aria-expanded={isExpanded}
							>
								<ChevronDown
									class="w-4 h-4 transition-transform duration-150 {isExpanded
										? 'rotate-180'
										: ''}"
								/>
							</button>
						</div>

						{#if isExpanded}
							<div
								transition:slide|local={{ duration: 160 }}
								class="border-t border-dashed border-edge-subtle bg-surface p-3 space-y-3"
							>
								{#if editingId === sem.id}
									<form
										onsubmit={handleEdit}
										class="space-y-2"
									>
										<input
											type="text"
											value={editName}
											oninput={(e) => {
												const next =
													stripLeadingWhitespace(
														e.currentTarget.value,
													);
												if (
													next !==
													e.currentTarget.value
												) {
													e.currentTarget.value =
														next;
												}
												editName = next;
											}}
											onblur={() => {
												editName = editName.trim();
											}}
											maxlength={60}
											required
											class="w-full px-2.5 py-1.5 rounded-lg border border-edge bg-surface-muted text-[13px] font-bold"
										/>
										<div
											class="grid grid-cols-1 min-[420px]:grid-cols-2 gap-2"
										>
											<DateInput
												bind:value={editStart}
												min="1970-01-01"
												max="2100-12-31"
												required
												{todayIso}
												ariaLabel="Semester start date"
												inputClass="px-2 py-1 rounded-lg border border-edge bg-surface-muted text-[13px]"
											/>
											<DateInput
												bind:value={editEnd}
												min={isValidIsoDate(editStart)
													? editStart
													: "1970-01-01"}
												max="2100-12-31"
												required
												{todayIso}
												ariaLabel="Semester end date"
												inputClass="px-2 py-1 rounded-lg border border-edge bg-surface-muted text-[13px]"
											/>
										</div>
										<div class="flex justify-end gap-2">
											<button
												type="button"
												onclick={() =>
													(editingId = null)}
												class="px-2.5 py-1 rounded-lg text-[13px] font-bold text-ink-muted"
											>
												Cancel
											</button>
											<button
												type="submit"
												class="paper-btn px-3 py-1 rounded-lg bg-present text-[13px] font-extrabold text-present-ink"
											>
												Save
											</button>
										</div>
									</form>
								{:else}
									<!-- Shared Code & Usage Count -->
									{#if sem.isShared}
										<div
											class="flex flex-wrap items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-surface-muted border border-edge-subtle"
										>
											<div
												class="flex items-center gap-1.5"
											>
												{#if effectiveShareCode}
													<span
														class="text-[13px] font-mono-num font-extrabold tracking-widest text-ink"
													>
														{effectiveShareCode}
													</span>
													<button
														type="button"
														onclick={() =>
															copyCode(
																sem.id,
																effectiveShareCode,
															)}
														class="p-1 rounded-md hover:bg-surface-hover text-ink-secondary"
														title="Copy code"
														aria-label="Copy share code"
													>
														{#if copiedSemId === sem.id}
															<Check
																class="w-3.5 h-3.5 text-present-text"
															/>
														{:else}
															<Copy
																class="w-3.5 h-3.5"
															/>
														{/if}
													</button>
												{/if}
												{#if semOwner}
													<button
														type="button"
														disabled={sharingBusyId ===
															sem.id}
														onclick={() =>
															handleRegenerateCode(
																sem.id,
															)}
														class="p-1 rounded-md hover:bg-surface-hover text-ink-secondary disabled:opacity-50"
														title="Regenerate code"
														aria-label="Regenerate share code"
													>
														<RefreshCw
															class="w-3.5 h-3.5"
														/>
													</button>
												{/if}
											</div>

											<div class="flex items-center gap-1.5">
												<button
													type="button"
													onclick={() =>
														openMembersModal(sem.id)}
													class="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[12.5px] font-bold font-mono-num text-ink-secondary hover:text-ink hover:bg-surface-hover transition-colors cursor-pointer"
													title="View members"
													aria-label="View {effectiveMemberCount} members"
												>
													<Users class="w-3.5 h-3.5" />
													<span>{effectiveMemberCount}</span>
												</button>
											</div>
										</div>
									{/if}

									<!-- Courses (hide/unhide) -->
									{@const coursesExpanded =
										expandedCoursesSemId === sem.id}
									<div class="space-y-1.5">
										<button
											type="button"
											onclick={() =>
												(expandedCoursesSemId =
													coursesExpanded
														? null
														: sem.id)}
											aria-expanded={coursesExpanded}
											class="w-full flex items-center justify-between gap-2 text-[11.5px] font-extrabold uppercase tracking-wider text-ink-muted hover:text-ink transition-colors cursor-pointer"
										>
											<span>Courses</span>
											<ChevronDown
												class="w-3.5 h-3.5 shrink-0 transition-transform duration-150 {coursesExpanded
													? 'rotate-180'
													: ''}"
											/>
										</button>
										{#if coursesExpanded}
											<div transition:slide={{ duration: 150 }}>
												{#if loadingDetailsId === sem.id && !details}
													<p
														class="text-[12.5px] text-ink-subtle"
													>
														Loading...
													</p>
												{:else if (details?.courses ?? []).length === 0}
													<p
														class="text-[12.5px] text-ink-subtle"
													>
														No courses
													</p>
												{:else}
													<div class="space-y-1">
														{#each details?.courses ?? [] as c (c.id)}
															<div
																class="flex items-center justify-between gap-2 px-2 py-1 rounded-lg bg-surface-muted/70"
															>
																<div
																	class="flex items-center gap-2 min-w-0"
																>
																	<span
																		class="w-2.5 h-2.5 rounded-full border border-edge shrink-0 {c.hidden
																			? 'opacity-40'
																			: ''}"
																		style="background-color: {c.color};"
																	></span>
																	<span
																		class="text-[13px] font-bold truncate {c.hidden
																			? 'line-through text-ink-subtle'
																			: 'text-ink'}"
																	>
																		{c.name}
																	</span>
																</div>
																<button
																	type="button"
																	disabled={togglingCourseId ===
																		c.id}
																	onclick={() =>
																		handleToggleHidden(
																			sem.id,
																			c.id,
																			!c.hidden,
																		)}
																	class="p-1 rounded-md hover:bg-surface-hover text-ink-secondary disabled:opacity-50 shrink-0"
																	title={c.hidden
																		? "Show course"
																		: "Hide course"}
																	aria-label={c.hidden
																		? `Show ${c.name}`
																		: `Hide ${c.name}`}
																>
																	{#if c.hidden}
																		<EyeOff
																			class="w-3.5 h-3.5 text-ink-subtle"
																		/>
																	{:else}
																		<Eye
																			class="w-3.5 h-3.5"
																		/>
																	{/if}
																</button>
															</div>
														{/each}
													</div>
												{/if}
											</div>
										{/if}
									</div>

									<!-- Admins (shared only) -->
									{#if sem.isShared}
										{@const adminsExpanded =
											expandedAdminsSemId === sem.id}
										{@const adminEntries =
											getOrderedAdminEntries(
												details,
												semOwner,
												semAdmin,
											)}
										<div class="space-y-1.5 pt-0.5">
											<button
												type="button"
												onclick={() =>
													(expandedAdminsSemId =
														adminsExpanded
															? null
															: sem.id)}
												aria-expanded={adminsExpanded}
												class="w-full flex items-center justify-between gap-2 text-[11.5px] font-extrabold uppercase tracking-wider text-ink-muted hover:text-ink transition-colors cursor-pointer"
											>
												<span>Admins</span>
												<ChevronDown
													class="w-3.5 h-3.5 shrink-0 transition-transform duration-150 {adminsExpanded
														? 'rotate-180'
														: ''}"
												/>
											</button>

											{#if adminsExpanded}
												<div
													transition:slide={{
														duration: 150,
													}}
													class="space-y-1.5"
												>
													{#if semOwner && addingAdminForSemId !== sem.id}
														<div
															class="flex justify-end"
														>
															<button
																type="button"
																onclick={() =>
																	openAddAdmin(
																		sem.id,
																	)}
																class="text-[12px] font-extrabold text-ink-secondary hover:text-ink-hover inline-flex items-center gap-1"
															>
																<UserPlus
																	class="w-3 h-3"
																/>
																<span>Add</span>
															</button>
														</div>
													{/if}

											{#if semOwner && addingAdminForSemId === sem.id}
												<form
													onsubmit={(e) =>
														submitAddAdmin(
															e,
															sem.id,
														)}
													class="p-2.5 rounded-xl bg-surface-muted border border-edge-subtle space-y-2"
												>
													<input
														type="email"
														bind:value={adminEmail}
														placeholder="Email"
														required
														class="w-full px-2.5 py-1.5 rounded-lg border border-edge bg-surface text-[13px] font-semibold"
													/>
													{#if (details?.courses ?? []).length > 0}
														<div
															class="flex flex-wrap gap-1.5"
														>
															{#each details?.courses ?? [] as c (c.id)}
																<label
																	class="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border border-edge bg-surface text-[12px] font-bold text-ink cursor-pointer select-none"
																>
																	<input
																		type="checkbox"
																		checked={adminSelectedCourseIds.includes(
																			c.id,
																		)}
																		onchange={() =>
																			(adminSelectedCourseIds =
																				toggleSelection(
																					adminSelectedCourseIds,
																					c.id,
																				))}
																		class="w-3.5 h-3.5 accent-present-accent"
																	/>
																	<span
																		class="truncate max-w-32"
																	>
																		{c.name}
																	</span>
																</label>
															{/each}
														</div>
													{/if}
													<div
														class="flex justify-end gap-2"
													>
														<button
															type="button"
															onclick={() =>
																(addingAdminForSemId =
																	null)}
															class="px-2 py-1 rounded-lg text-[12px] font-bold text-ink-muted"
														>
															Cancel
														</button>
														<button
															type="submit"
															disabled={adminBusy}
															class="paper-btn px-2.5 py-1 rounded-lg bg-present text-[12px] font-extrabold text-present-ink disabled:opacity-50"
														>
															Add
														</button>
													</div>
												</form>
											{/if}

											{#if adminEntries.length === 0}
												<p
													class="text-[12.5px] text-ink-subtle"
												>
													None
												</p>
											{:else}
												<div class="space-y-1.5">
													{#each adminEntries as entry (entry.kind === "owner" ? "owner" : entry.admin.userId)}
														{#if entry.kind === "owner"}
															<div
																class="p-2 rounded-xl bg-surface-muted/70 flex items-center justify-between gap-2"
															>
																<div
																	class="min-w-0"
																>
																	<p
																		class="text-[12.5px] font-bold text-ink truncate"
																	>
																		{entry
																			.owner
																			.name ||
																			entry
																				.owner
																				.email}
																	</p>
																	{#if entry.owner.name}
																		<p
																			class="text-[11.5px] text-ink-muted truncate"
																		>
																			{entry
																				.owner
																				.email}
																		</p>
																	{/if}
																</div>
																{#if canViewAdminDetails}
																	<span
																		class="text-[11px] font-extrabold px-2 py-0.5 rounded-full bg-surface text-ink border border-edge shrink-0"
																	>
																		Owner
																	</span>
																{/if}
															</div>
														{:else}
															{@const admin =
																entry.admin}
															<div
																class="p-2 rounded-xl bg-surface-muted/70 space-y-1.5"
															>
																<div
																	class="flex items-center justify-between gap-2"
																>
																	<div
																		class="min-w-0"
																	>
																		<p
																			class="text-[12.5px] font-bold text-ink truncate"
																		>
																			{admin.name ||
																				admin.email}
																		</p>
																		{#if admin.name}
																			<p
																				class="text-[11.5px] text-ink-muted truncate"
																			>
																				{admin.email}
																			</p>
																		{/if}
																	</div>
																	{#if canViewAdminDetails}
																		<div
																			class="flex items-center gap-1 shrink-0"
																		>
																			<span
																				class="text-[11.5px] font-mono-num text-ink-muted mr-1"
																			>
																				{admin
																					.allowedCourseIds
																					.length}/{(
																					details?.courses ??
																					[]
																				)
																					.length}
																			</span>
																			{#if semOwner}
																				<button
																					type="button"
																					onclick={() => {
																						if (
																							editingAdminUserId ===
																							admin.userId
																						) {
																							editingAdminUserId =
																								null;
																						} else {
																							editingAdminUserId =
																								admin.userId;
																							editAdminCourseIds =
																								[
																									...admin.allowedCourseIds,
																								];
																						}
																					}}
																					class="p-1 rounded-md hover:bg-surface-hover text-ink-secondary"
																					title="Edit allowed courses"
																					aria-label="Edit allowed courses"
																				>
																					<Pencil
																						class="w-3 h-3"
																					/>
																				</button>
																				<button
																					type="button"
																					disabled={adminBusy}
																					onclick={() => {
																						confirmRemoveAdmin = {
																							semId: sem.id,
																							userId: admin.userId,
																							label:
																								admin.name ||
																								admin.email,
																						};
																					}}
																					class="p-1 rounded-md hover:bg-surface-hover text-ink-secondary disabled:opacity-50"
																					title="Remove admin"
																					aria-label="Remove admin"
																				>
																					<X
																						class="w-3 h-3"
																					/>
																				</button>
																			{/if}
																		</div>
																	{/if}
																</div>

																{#if semOwner && editingAdminUserId === admin.userId}
																	<div
																		class="pt-1 border-t border-dashed border-edge-subtle space-y-2"
																	>
																		<div
																			class="flex flex-wrap gap-1.5"
																		>
																			{#each details?.courses ?? [] as c (c.id)}
																				<label
																					class="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border border-edge bg-surface text-[12px] font-bold text-ink cursor-pointer select-none"
																				>
																					<input
																						type="checkbox"
																						checked={editAdminCourseIds.includes(
																							c.id,
																						)}
																						onchange={() =>
																							(editAdminCourseIds =
																								toggleSelection(
																									editAdminCourseIds,
																									c.id,
																								))}
																						class="w-3.5 h-3.5 accent-present-accent"
																					/>
																					<span
																						class="truncate max-w-32"
																					>
																						{c.name}
																					</span>
																				</label>
																			{/each}
																		</div>
																		<div
																			class="flex justify-end gap-2"
																		>
																			<button
																				type="button"
																				onclick={() =>
																					(editingAdminUserId =
																						null)}
																				class="px-2 py-1 rounded-lg text-[12px] font-bold text-ink-muted"
																			>
																				Cancel
																			</button>
																			<button
																				type="button"
																				disabled={adminBusy}
																				onclick={() =>
																					saveAdminCourses(
																						sem.id,
																						admin.userId,
																					)}
																				class="paper-btn px-2.5 py-1 rounded-lg bg-present text-[12px] font-extrabold text-present-ink disabled:opacity-50"
																			>
																				Save
																			</button>
																		</div>
																	</div>
																{/if}
															</div>
														{/if}
													{/each}
												</div>
											{/if}
												</div>
											{/if}
										</div>
									{/if}

									{#if confirmDeleteId === sem.id}
										{@const needsTransfer =
											semOwner &&
											Boolean(sem.isShared) &&
											effectiveMemberCount > 1}
										<div
											class="p-2.5 rounded-xl bg-absent-subtle border border-absent-border space-y-2"
										>
											{#if needsTransfer}
												<div
													class="flex flex-wrap items-center gap-2"
												>
													<select
														bind:value={
															transferTargetUserId
														}
														aria-label="Transfer ownership to admin"
														class="flex-1 min-w-0 px-2.5 py-1 rounded-lg border border-edge bg-surface text-[12.5px] font-bold text-ink"
													>
														{#each details?.admins ?? [] as admin (admin.userId)}
															<option
																value={admin.userId}
															>
																{admin.name
																	? `${admin.name} (${admin.email})`
																	: admin.email}
															</option>
														{/each}
													</select>
												</div>
											{/if}
											<div
												class="flex items-center justify-end gap-2"
											>
												<button
													type="button"
													onclick={() =>
														(confirmDeleteId = null)}
													class="px-2.5 py-1 rounded-lg text-[12.5px] font-bold text-ink-muted"
												>
													Cancel
												</button>
												<button
													type="button"
													disabled={deletingId === sem.id}
													onclick={() =>
														handleDeleteConfirmed(sem)}
													class="paper-btn px-2.5 py-1 rounded-lg bg-absent hover:bg-absent-hover text-[12.5px] font-extrabold text-absent-ink disabled:opacity-50"
												>
													{#if needsTransfer}
														Transfer &amp; Delete
													{:else if semOwner}
														Confirm delete
													{:else}
														Confirm leave
													{/if}
												</button>
											</div>
										</div>
									{/if}

									<div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-dashed border-edge-subtle">
										<div class="flex flex-wrap items-center gap-1">
											{#if semOwner}
												<button
													type="button"
													onclick={() => startEdit(sem)}
													class="p-1.5 rounded-lg hover:bg-surface-subtle-hover text-ink-secondary"
													title="Edit semester"
													aria-label="Edit semester"
												>
													<Pencil class="w-3.5 h-3.5" />
												</button>

												{#if !sem.isShared}
													<button
														type="button"
														disabled={sharingBusyId === sem.id}
														onclick={() => {
															confirmDeleteId = null;
															errorMessage = null;
															confirmShareId = sem.id;
														}}
														class="px-2 py-1 rounded-lg hover:bg-surface-subtle-hover text-[12px] font-bold text-ink-secondary inline-flex items-center gap-1 disabled:opacity-50"
														title="Share semester"
													>
														<Share2 class="w-3.5 h-3.5" />
														<span>Share</span>
													</button>
												{/if}
											{/if}

											<button
												type="button"
												disabled={duplicatingId === sem.id}
												onclick={() => handleDuplicate(sem.id)}
												class="p-1.5 rounded-lg hover:bg-surface-subtle-hover text-ink-secondary disabled:opacity-50"
												title="Duplicate semester"
												aria-label="Duplicate semester"
											>
												<Copy class="w-3.5 h-3.5" />
											</button>

											{#if confirmDeleteId !== sem.id}
												<button
													type="button"
													onclick={() => requestDelete(sem)}
													class="p-1.5 rounded-lg hover:bg-surface-subtle-hover text-ink-secondary"
													title={semOwner ? "Delete semester" : "Leave semester"}
													aria-label={semOwner ? "Delete semester" : "Leave semester"}
												>
													{#if semOwner}
														<Trash2 class="w-3.5 h-3.5" />
													{:else}
														<LogOut class="w-3.5 h-3.5" />
													{/if}
												</button>
											{/if}
										</div>

										<button
											type="button"
											disabled={isActive}
											onclick={() => {
												confirmDeleteId = null;
												onActivate(sem.id);
											}}
											class="paper-btn px-3 py-1.5 rounded-xl text-[12.5px] font-extrabold transition-colors shrink-0 {isActive
												? 'bg-surface-track text-ink-subtle opacity-55 cursor-not-allowed'
												: 'bg-present hover:bg-present-hover text-present-ink'}"
										>
											{isActive ? "Selected" : "Select"}
										</button>
									</div>
								{/if}
							</div>
						{/if}
					</div>
				{/each}
			{/if}

			{#if !embedded && !hasSharedSemester && !showCreateForm}
				<div class="pt-1.5">
					{@render sharedSemesterPitch()}
				</div>
			{/if}
		</div>

		<div class="shrink-0 pt-1">
			{#if !showCreateForm}
				<div class="flex items-center justify-between gap-2">
					<button
						type="button"
						onclick={openCreateForm}
						class="paper-btn px-3.5 py-2 rounded-xl bg-surface hover:bg-surface-subtle-hover text-[13px] font-extrabold text-ink inline-flex items-center gap-1.5"
					>
						<Plus class="w-3.5 h-3.5" /> Add Sem
					</button>
					{#if !embedded}
						<button
							type="button"
							onclick={() => onClose?.()}
							class="paper-btn px-4 py-2 rounded-xl bg-present text-[13px] font-extrabold text-ink"
						>
							Done
						</button>
					{/if}
				</div>
			{:else}
				<div class="space-y-3 pt-1 border-t border-dashed border-edge-subtle">
					<div class="flex items-center justify-between gap-2">
						<div
							class="inline-flex rounded-xl border-[1.5px] border-edge bg-surface overflow-hidden shrink-0 text-[12.5px] font-extrabold"
						>
							<button
								type="button"
								aria-pressed={addMode === "create"}
								onclick={() => {
									addMode = "create";
									errorMessage = null;
								}}
								class="px-3 py-1 transition-colors cursor-pointer {addMode ===
								'create'
									? 'bg-present text-present-ink'
									: 'text-ink-muted hover:bg-surface-subtle hover:text-ink'}"
							>
								Create
							</button>
							<button
								type="button"
								aria-pressed={addMode === "join"}
								onclick={() => {
									addMode = "join";
									errorMessage = null;
								}}
								class="px-3 py-1 border-l border-edge transition-colors cursor-pointer {addMode ===
								'join'
									? 'bg-present text-present-ink'
									: 'text-ink-muted hover:bg-surface-subtle hover:text-ink'}"
							>
								Join
							</button>
						</div>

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

					{#if addMode === "create"}
						<form onsubmit={handleCreate} class="space-y-2.5">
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
									<DateInput
										id="sem-start"
										bind:value={newStart}
										min="1970-01-01"
										max="2100-12-31"
										required
										{todayIso}
									/>
								</div>
								<div>
									<label
										for="sem-end"
										class="block text-[11.5px] font-bold text-ink-muted mb-1"
									>
										End Date
									</label>
									<DateInput
										id="sem-end"
										bind:value={newEnd}
										min={isValidIsoDate(newStart)
											? newStart
											: "1970-01-01"}
										max="2100-12-31"
										required
										{todayIso}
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
					{:else}
						<form
							onsubmit={handleJoin}
							class="flex items-center gap-2"
						>
							<input
								type="text"
								value={joinCode}
								oninput={(e) => {
									const next = normalizeShareCode(
										e.currentTarget.value,
									).slice(0, 6);
									if (next !== e.currentTarget.value) {
										e.currentTarget.value = next;
									}
									joinCode = next;
								}}
								maxlength={6}
								use:focusOnMount
								placeholder="6-char code"
								required
								class="flex-1 px-3 py-2 rounded-xl border-[1.5px] border-edge bg-surface text-[13px] font-mono-num font-extrabold tracking-widest uppercase"
							/>
							<button
								type="submit"
								disabled={joining ||
									!isValidShareCode(joinCode)}
								class="paper-btn py-2 px-4 rounded-xl bg-present text-[13px] font-extrabold text-ink disabled:opacity-40"
							>
								{joining ? "Joining..." : "Join"}
							</button>
						</form>
					{/if}
				</div>
			{/if}
		</div>
	{#if embedded && !hasSharedSemester && !showCreateForm}
		<div class="pt-3">
			{@render sharedSemesterPitch()}
		</div>
	{/if}
{/snippet}

{#snippet sharedSemesterPitch()}
	<SharedSemesterPitch
		{hasOwnedSemester}
		onJoinClick={() => {
			const start = defaultStartDate();
			newStart = start;
			newEnd = defaultEndDate(start);
			addMode = "join";
			joinCode = "";
			showCreateForm = true;
			confirmDeleteId = null;
			confirmShareId = null;
			errorMessage = null;
		}}
	/>
{/snippet}

{#if embedded}
	<section class="space-y-4 w-full max-w-xl mx-auto">
		<div class="flex items-center justify-between gap-2 px-0.5">
			<h2 class="text-lg font-extrabold tracking-tight text-ink leading-tight">
				Semesters
			</h2>
		</div>
		{@render semestersBody()}
	</section>
{:else}
	<div
		use:portal
		use:lockScroll
		transition:fade={{ duration: 160 }}
		class="modal-backdrop modal-backdrop-full fixed inset-0 z-[10000] bg-backdrop backdrop-blur-[1px] flex items-center justify-center overflow-hidden overscroll-contain"
		onclick={(e) => {
			if (e.target === e.currentTarget && !hasChildModal) onClose?.();
		}}
		onkeydown={(e) => {
			if (e.key === "Escape" && !hasChildModal) onClose?.();
		}}
		role="dialog"
		aria-modal="true"
		tabindex="-1"
	>
		<div
			use:modalSwipeClose={{ onClose: () => onClose?.(), enabled: !hasChildModal }}
			in:scale={{
				start: 0.94,
				duration: 200,
				opacity: 0,
				easing: cubicOut,
			}}
			out:modalExitTransition
			class="modal-card modal-card-full paper-card w-full max-w-xl bg-surface-raised p-5 sm:p-6 gap-4 overflow-hidden"
		>
			<div
				data-modal-titlebar
				class="shrink-0 flex items-center justify-between gap-2 pb-3 border-b border-dashed border-edge-subtle"
			>
				<h2 class="text-lg font-extrabold text-ink">Semesters</h2>
				<button
					type="button"
					onclick={() => onClose?.()}
					class="paper-btn p-1.5 rounded-xl bg-surface hover:bg-surface-subtle-hover"
					aria-label="Close Semesters"
				>
					<X class="w-4 h-4" />
				</button>
			</div>

			{@render semestersBody()}
		</div>
	</div>
{/if}

{#if confirmShareSem}
	{@const isSharing = sharingBusyId === confirmShareSem.id}
	<div
		use:portal
		use:lockScroll
		transition:fade={{ duration: 160 }}
		class="modal-backdrop fixed inset-0 z-[10005] bg-backdrop backdrop-blur-[1px] flex items-center justify-center overflow-hidden overscroll-contain"
		onclick={(e) => {
			if (e.target === e.currentTarget && !isSharing) {
				confirmShareId = null;
			}
		}}
		role="presentation"
	>
		<div
			use:modalSwipeClose={{
				onClose: () => {
					if (!isSharing) confirmShareId = null;
				},
			}}
			in:scale={{
				start: 0.94,
				duration: 200,
				opacity: 0,
				easing: cubicOut,
			}}
			out:modalExitTransition
			class="modal-card paper-card w-full max-w-sm bg-surface-raised p-5 space-y-4"
			role="dialog"
			aria-modal="true"
			tabindex="-1"
			aria-labelledby="confirm-share-title"
		>
			<div
				data-modal-titlebar
				class="flex items-start justify-between gap-3"
			>
				<div class="min-w-0">
					<h3
						id="confirm-share-title"
						class="text-base font-extrabold text-ink leading-tight"
					>
						Share "{confirmShareSem.name}"?
					</h3>
					<p class="text-[13px] text-ink-muted mt-1.5 leading-relaxed">
						Anyone with the code can join. Once shared, this cannot
						be undone.
					</p>
				</div>
				<button
					type="button"
					disabled={isSharing}
					onclick={() => (confirmShareId = null)}
					class="p-1 rounded-lg text-ink-subtle hover:text-ink-hover hover:bg-surface-subtle-hover shrink-0 disabled:opacity-50"
					aria-label="Close share confirmation"
				>
					<X class="w-4 h-4" />
				</button>
			</div>

			<div class="flex items-center justify-end gap-2 pt-1">
				<button
					type="button"
					disabled={isSharing}
					onclick={() => (confirmShareId = null)}
					class="paper-btn px-3.5 py-2 rounded-xl bg-surface hover:bg-surface-muted-hover text-[13px] font-bold text-ink-strong disabled:opacity-50"
				>
					Cancel
				</button>
				<button
					type="button"
					disabled={isSharing}
					onclick={() => handleShare(confirmShareSem.id)}
					class="paper-btn px-4 py-2 rounded-xl bg-present hover:bg-present-hover text-[13px] font-extrabold text-present-ink disabled:opacity-50"
				>
					{isSharing ? "Sharing..." : "Share"}
				</button>
			</div>
		</div>
	</div>
{/if}

{#if confirmRemoveAdmin}
	<div
		use:portal
		use:lockScroll
		transition:fade={{ duration: 160 }}
		class="modal-backdrop fixed inset-0 z-[10005] bg-backdrop backdrop-blur-[1px] flex items-center justify-center overflow-hidden overscroll-contain"
		onclick={(e) => {
			if (e.target === e.currentTarget && !adminBusy) {
				confirmRemoveAdmin = null;
			}
		}}
		role="presentation"
	>
		<div
			use:modalSwipeClose={{
				onClose: () => {
					if (!adminBusy) confirmRemoveAdmin = null;
				},
			}}
			in:scale={{
				start: 0.94,
				duration: 200,
				opacity: 0,
				easing: cubicOut,
			}}
			out:modalExitTransition
			class="modal-card paper-card w-full max-w-sm bg-surface-raised p-5 space-y-4"
			role="dialog"
			aria-modal="true"
			tabindex="-1"
			aria-labelledby="confirm-remove-admin-title"
		>
			<div
				data-modal-titlebar
				class="flex items-start justify-between gap-3"
			>
				<div class="min-w-0">
					<h3
						id="confirm-remove-admin-title"
						class="text-base font-extrabold text-ink leading-tight break-words"
					>
						Remove {confirmRemoveAdmin.label}?
					</h3>
					<p class="text-[13px] text-ink-muted mt-1.5 leading-relaxed">
						They will lose admin access to this semester.
					</p>
				</div>
				<button
					type="button"
					disabled={adminBusy}
					onclick={() => (confirmRemoveAdmin = null)}
					class="p-1 rounded-lg text-ink-subtle hover:text-ink-hover hover:bg-surface-subtle-hover shrink-0 disabled:opacity-50"
					aria-label="Close remove admin confirmation"
				>
					<X class="w-4 h-4" />
				</button>
			</div>

			<div class="flex items-center justify-end gap-2 pt-1">
				<button
					type="button"
					disabled={adminBusy}
					onclick={() => (confirmRemoveAdmin = null)}
					class="paper-btn px-3.5 py-2 rounded-xl bg-surface hover:bg-surface-muted-hover text-[13px] font-bold text-ink-strong disabled:opacity-50"
				>
					Cancel
				</button>
				<button
					type="button"
					disabled={adminBusy}
					onclick={() => {
						if (!confirmRemoveAdmin) return;
						void handleRemoveAdmin(
							confirmRemoveAdmin.semId,
							confirmRemoveAdmin.userId,
						);
					}}
					class="paper-btn px-4 py-2 rounded-xl bg-absent hover:bg-absent-hover text-[13px] font-extrabold text-absent-ink disabled:opacity-50"
				>
					{adminBusy ? "Removing..." : "Remove"}
				</button>
			</div>
		</div>
	</div>
{/if}

{#if membersModalSem}
	{@const modalDetails = detailsBySem[membersModalSem.id]}
	{@const modalMembers = modalDetails?.members ?? []}
	{@const modalMemberCount =
		modalDetails?.memberCount ?? membersModalSem.memberCount ?? 1}
	<div
		use:portal
		use:lockScroll
		transition:fade={{ duration: 160 }}
		class="modal-backdrop fixed inset-0 z-[10005] bg-backdrop backdrop-blur-[1px] flex items-center justify-center overflow-hidden overscroll-contain"
		onclick={(e) => {
			if (e.target === e.currentTarget) {
				membersModalSemId = null;
			}
		}}
		role="presentation"
	>
		<div
			use:modalSwipeClose={{
				onClose: () => {
					membersModalSemId = null;
				},
			}}
			in:scale={{
				start: 0.94,
				duration: 200,
				opacity: 0,
				easing: cubicOut,
			}}
			out:modalExitTransition
			class="modal-card paper-card w-full max-w-sm bg-surface-raised p-5 gap-3 overflow-hidden"
			role="dialog"
			aria-modal="true"
			tabindex="-1"
			aria-labelledby="semester-members-title"
		>
			<div
				data-modal-titlebar
				class="shrink-0 flex items-center justify-between gap-2 pb-2.5 border-b border-dashed border-edge-subtle"
			>
				<div class="flex items-center gap-2 min-w-0">
					<h3
						id="semester-members-title"
						class="text-base font-extrabold text-ink truncate"
					>
						Members
					</h3>
					<span
						class="text-[11px] font-extrabold font-mono-num px-2 py-0.5 rounded-full bg-surface-muted text-ink-muted border border-edge-subtle shrink-0"
					>
						{modalMemberCount}
					</span>
				</div>
				<button
					type="button"
					onclick={() => (membersModalSemId = null)}
					class="paper-btn p-1.5 rounded-xl bg-surface hover:bg-surface-subtle-hover shrink-0"
					aria-label="Close Members"
				>
					<X class="w-4 h-4" />
				</button>
			</div>

			<div
				class="flex-1 min-h-0 max-h-[55vh] overflow-y-auto pr-1 space-y-1.5"
			>
				{#if loadingDetailsId === membersModalSem.id && modalMembers.length === 0}
					<p class="text-[13px] text-ink-subtle text-center py-4">
						Loading...
					</p>
				{:else if modalMembers.length === 0}
					<p class="text-[13px] text-ink-subtle text-center py-4">
						No members
					</p>
				{:else}
					{#each modalMembers as member (member.userId)}
						<div
							class="p-2.5 rounded-xl bg-surface-muted/70 flex items-center justify-between gap-2"
						>
							<div class="min-w-0">
								<p
									class="text-[12.5px] font-bold text-ink truncate"
								>
									{member.name || member.email}
								</p>
								{#if member.name}
									<p
										class="text-[11.5px] text-ink-muted truncate"
									>
										{member.email}
									</p>
								{/if}
							</div>
							{#if member.role === "OWNER" || member.role === "ADMIN"}
								<span
									class="text-[11px] font-extrabold px-2 py-0.5 rounded-full bg-surface text-ink border border-edge shrink-0"
								>
									Admin
								</span>
							{/if}
						</div>
					{/each}
				{/if}
			</div>
		</div>
	</div>
{/if}
