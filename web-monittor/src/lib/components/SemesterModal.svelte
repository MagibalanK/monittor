<script lang="ts">
	import { untrack } from "svelte";
	import { fade, scale, slide } from "svelte/transition";
	import { cubicOut } from "svelte/easing";
	import {
		Check,
		Copy,
		Eye,
		EyeOff,
		Globe,
		Lock,
		MoreVertical,
		Plus,
		RefreshCw,
		Search,
		Users,
		X,
		Zap,
	} from "lucide-svelte";
	import type {
		RawCourseDTO,
		SemesterDTO,
		SemesterSharingDetailsDTO,
	} from "$lib/types";
	import {
		addDaysIso,
		formatDateDDMMYYYY,
		getTodayIso,
		isValidIsoDate,
	} from "$lib/utils/dates";
	import { focusOnMount } from "$lib/utils/focus";
	import { stripLeadingWhitespace } from "$lib/utils/inputGuards";
	import { portal } from "$lib/utils/portal";
	import { lockScroll } from "$lib/utils/scrollLock";
	import {
		isSemesterOwner,
		isValidShareCode,
		normalizeShareCode,
	} from "$lib/utils/sharedSemester";
	import {
		createSemesterController,
		getOrderedMemberEntries,
		resolveDeleteTransfer,
		toggleCourseSelection as toggleSelection,
		validateSemesterDates,
		type MemberListEntry,
	} from "./semesterController";
	import AnchoredActionMenu from "./AnchoredActionMenu.svelte";
	import DateInput from "./DateInput.svelte";
	import SharedSemesterArtwork from "./SharedSemesterArtwork.svelte";

	const DEFAULT_SEMESTER_DURATION_DAYS = 180;

	let {
		semesters,
		activeSemester,
		courses,
		active = true,
		todayIso = getTodayIso(),
		initialAddMode = "create",
		openAddRequest = null,
		switchRequestSeq = 0,
		menuRequest = null,
		onActionMenuOpenChange,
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
		courses?: RawCourseDTO[];
		active?: boolean;
		todayIso?: string;
		initialAddMode?: "create" | "join";
		openAddRequest?: { seq: number; mode: "create" | "join" } | null;
		switchRequestSeq?: number;
		menuRequest?: { seq: number; anchorEl: HTMLElement | null } | null;
		onActionMenuOpenChange?: (open: boolean) => void;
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

	let showCreateForm = $state(false);
	let showSwitchModal = $state(false);
	let addMode = $state<"create" | "join">(untrack(() => initialAddMode));
	let newName = $state("");
	let newStart = $state(untrack(() => defaultStartDate()));
	let newEnd = $state(untrack(() => defaultEndDate(defaultStartDate())));
	let joinCode = $state("");
	let joining = $state(false);

	let detailsBySem = $state<Record<string, SemesterSharingDetailsDTO>>({});
	let loadingDetailsId = $state<string | null>(null);

	let editingId = $state<string | null>(null);
	let editName = $state("");
	let editStart = $state("");
	let editEnd = $state("");

	let confirmDeleteId = $state<string | null>(null);
	let confirmDuplicateId = $state<string | null>(null);
	let confirmShareId = $state<string | null>(null);
	let actionMenuSemId = $state<string | null>(null);
	let actionMenuAnchorEl = $state<HTMLElement | null>(null);
	let joinCodeMenuSemId = $state<string | null>(null);
	let joinCodeMenuAnchorEl = $state<HTMLElement | null>(null);
	let memberSearchOpen = $state(false);
	let memberSearchQuery = $state("");
	let memberMenuState = $state<{
		semId: string;
		member: MemberListEntry;
		anchorEl: HTMLElement;
	} | null>(null);
	let adminCoursesModal = $state<{
		mode: "add" | "edit";
		semId: string;
		userId: string;
		email: string;
		label: string;
		courseIds: string[];
		error: string | null;
	} | null>(null);
	let transferTargetUserId = $state("");
	let deletingId = $state<string | null>(null);
	let duplicatingId = $state<string | null>(null);
	let sharingBusyId = $state<string | null>(null);
	let copiedSemId = $state<string | null>(null);
	let togglingCourseId = $state<string | null>(null);
	let lastHandledAddSeq = 0;
	let lastHandledSwitchSeq = 0;
	let lastHandledMenuSeq = 0;

	$effect(() => {
		if (!openAddRequest || openAddRequest.seq === lastHandledAddSeq) return;
		lastHandledAddSeq = openAddRequest.seq;
		showCreateForm = true;
		addMode = openAddRequest.mode;
		errorMessage = null;
	});

	$effect(() => {
		if (!switchRequestSeq || switchRequestSeq === lastHandledSwitchSeq)
			return;
		lastHandledSwitchSeq = switchRequestSeq;
		actionMenuSemId = null;
		actionMenuAnchorEl = null;
		showSwitchModal = true;
	});

	$effect(() => {
		if (!menuRequest || menuRequest.seq === lastHandledMenuSeq) return;
		lastHandledMenuSeq = menuRequest.seq;
		const target = currentSem;
		if (!target) return;
		if (actionMenuSemId === target.id) {
			actionMenuSemId = null;
			actionMenuAnchorEl = null;
		} else {
			actionMenuAnchorEl = menuRequest.anchorEl;
			actionMenuSemId = target.id;
		}
	});

	$effect(() => {
		onActionMenuOpenChange?.(Boolean(actionMenuSemId));
	});

	const confirmShareSem = $derived(
		confirmShareId
			? (semesters.find((s) => s.id === confirmShareId) ?? null)
			: null,
	);
	const confirmDeleteSem = $derived(
		confirmDeleteId
			? (semesters.find((s) => s.id === confirmDeleteId) ?? null)
			: null,
	);
	const confirmDuplicateSem = $derived(
		confirmDuplicateId
			? (semesters.find((s) => s.id === confirmDuplicateId) ?? null)
			: null,
	);
	const actionMenuSem = $derived(
		actionMenuSemId
			? (semesters.find((s) => s.id === actionMenuSemId) ?? null)
			: null,
	);
	const joinCodeMenuSem = $derived(
		joinCodeMenuSemId
			? (semesters.find((s) => s.id === joinCodeMenuSemId) ?? null)
			: null,
	);
	let confirmRemoveAdmin = $state<{
		semId: string;
		userId: string;
		label: string;
	} | null>(null);
	const currentSem = $derived(activeSemester ?? semesters[0] ?? null);
	let lastActiveSemId = "";
	let wasEmbeddedActive = false;

	function getSemesterCourses(
		semId: string,
		details: SemesterSharingDetailsDTO | undefined,
	) {
		if (activeSemester?.id === semId && courses !== undefined) {
			return courses
				.filter((c) => c.semesterId === semId)
				.map((c) => ({
					id: c.id,
					name: c.name,
					color: c.color,
					iconSvg: c.iconSvg,
					hidden: Boolean(c.hidden),
				}));
		}
		return details?.courses ?? [];
	}

	$effect(() => {
		if (!currentSem) {
			lastActiveSemId = "";
			wasEmbeddedActive = false;
			return;
		}
		const semChanged = currentSem.id !== lastActiveSemId;
		if (semChanged) {
			lastActiveSemId = currentSem.id;
			editingId = null;
			actionMenuSemId = null;
			actionMenuAnchorEl = null;
			joinCodeMenuSemId = null;
			joinCodeMenuAnchorEl = null;
			memberSearchOpen = false;
			memberSearchQuery = "";
			memberMenuState = null;
			adminCoursesModal = null;
			confirmDeleteId = null;
			confirmDuplicateId = null;
			confirmShareId = null;
			confirmRemoveAdmin = null;
		}
		const becameActive = active && !wasEmbeddedActive;
		wasEmbeddedActive = active;
		if (active && (semChanged || becameActive)) {
			errorMessage = null;
			void loadDetails(currentSem.id, true);
		}
	});

	let adminBusy = $state(false);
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

	function openCreateForm() {
		const start = defaultStartDate();
		newStart = start;
		newEnd = defaultEndDate(start);
		addMode = "create";
		joinCode = "";
		showSwitchModal = false;
		showCreateForm = true;
		confirmDeleteId = null;
		confirmDuplicateId = null;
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

	function startEdit(sem: SemesterDTO) {
		editingId = sem.id;
		editName = sem.name;
		editStart = sem.startDate;
		editEnd = sem.endDate;
		confirmDeleteId = null;
		confirmDuplicateId = null;
		confirmShareId = null;
		actionMenuSemId = null;
		actionMenuAnchorEl = null;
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
			confirmDeleteId = null;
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
		} catch (err) {
			errorMessage =
				err instanceof Error
					? err.message
					: "Failed to remove semester.";
		} finally {
			deletingId = null;
			if (confirmDeleteId === sem.id) confirmDeleteId = null;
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

	async function handleToggleShareLock(semId: string, locked: boolean) {
		sharingBusyId = semId;
		errorMessage = null;
		try {
			await controller.setShareCodeLocked(semId, locked);
		} catch (err) {
			errorMessage =
				err instanceof Error
					? err.message
					: locked
						? "Failed to lock semester joining."
						: "Failed to unlock semester joining.";
		} finally {
			sharingBusyId = null;
		}
	}

	function openAdminCoursesModal(
		mode: "add" | "edit",
		semId: string,
		member: MemberListEntry,
	) {
		const semCourses = getSemesterCourses(semId, detailsBySem[semId]);
		adminCoursesModal = {
			mode,
			semId,
			userId: member.userId,
			email: member.email,
			label: member.name || member.email,
			courseIds:
				mode === "add"
					? semCourses.map((c) => c.id)
					: [...member.allowedCourseIds],
			error: null,
		};
	}

	async function submitAdminCoursesModal(e: SubmitEvent) {
		e.preventDefault();
		if (!adminCoursesModal) return;
		const target = adminCoursesModal;
		adminBusy = true;
		adminCoursesModal = { ...target, error: null };
		try {
			if (target.mode === "add") {
				await controller.addAdmin(
					target.semId,
					target.email,
					target.courseIds,
				);
			} else {
				await controller.updateAdminCourses(
					target.semId,
					target.userId,
					target.courseIds,
				);
			}
			adminCoursesModal = null;
		} catch (err) {
			if (adminCoursesModal) {
				adminCoursesModal = {
					...adminCoursesModal,
					error:
						err instanceof Error
							? err.message
							: target.mode === "add"
								? "Failed to add admin."
								: "Failed to update admin subjects.",
				};
			}
		} finally {
			adminBusy = false;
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
			if (confirmDuplicateId === semId) confirmDuplicateId = null;
		}
	}

	async function handleRemoveAdmin(semId: string, userId: string) {
		adminBusy = true;
		errorMessage = null;
		try {
			await controller.removeAdmin(semId, userId);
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
			if (adminCoursesModal) {
				e.stopImmediatePropagation();
				if (!adminBusy) adminCoursesModal = null;
				return;
			}
			if (memberMenuState) {
				e.stopImmediatePropagation();
				memberMenuState = null;
				return;
			}
			if (joinCodeMenuSemId) {
				e.stopImmediatePropagation();
				joinCodeMenuSemId = null;
				joinCodeMenuAnchorEl = null;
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
			if (actionMenuSemId) {
				e.stopImmediatePropagation();
				actionMenuSemId = null;
				actionMenuAnchorEl = null;
				return;
			}
			if (confirmDuplicateId) {
				e.stopImmediatePropagation();
				if (!duplicatingId) confirmDuplicateId = null;
				return;
			}
			if (confirmDeleteId) {
				e.stopImmediatePropagation();
				if (!deletingId) confirmDeleteId = null;
				return;
			}
			if (showSwitchModal) {
				e.stopImmediatePropagation();
				showSwitchModal = false;
				return;
			}
			if (showCreateForm) {
				e.stopImmediatePropagation();
				showCreateForm = false;
				errorMessage = null;
				return;
			}
			if (memberSearchOpen) {
				e.stopImmediatePropagation();
				memberSearchOpen = false;
				memberSearchQuery = "";
				return;
			}
		}
	}}
/>

{#snippet semesterEditForm()}
	<form onsubmit={handleEdit} class="space-y-2.5">
		<input
			type="text"
			value={editName}
			oninput={(e) => {
				const next = stripLeadingWhitespace(e.currentTarget.value);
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
			class="w-full px-3 py-2 rounded-xl border-[1.5px] border-edge bg-surface-muted text-[13.5px] font-bold"
		/>
		<div class="grid grid-cols-1 min-[420px]:grid-cols-2 gap-2">
			<DateInput
				bind:value={editStart}
				min="1970-01-01"
				max="2100-12-31"
				required
				{todayIso}
				ariaLabel="Semester start date"
				inputClass="px-2.5 py-1.5 rounded-xl border border-edge bg-surface-muted text-[13px]"
			/>
			<DateInput
				bind:value={editEnd}
				min={isValidIsoDate(editStart) ? editStart : "1970-01-01"}
				max="2100-12-31"
				required
				{todayIso}
				ariaLabel="Semester end date"
				inputClass="px-2.5 py-1.5 rounded-xl border border-edge bg-surface-muted text-[13px]"
			/>
		</div>
		<div class="flex justify-end gap-2">
			<button
				type="button"
				onclick={() => (editingId = null)}
				class="px-3 py-1.5 rounded-xl text-[13px] font-bold text-ink-muted hover:bg-surface-subtle-hover"
			>
				Cancel
			</button>
			<button
				type="submit"
				class="paper-btn px-3.5 py-1.5 rounded-xl bg-present text-[13px] font-extrabold text-present-ink"
			>
				Save
			</button>
		</div>
	</form>
{/snippet}

{#snippet semesterCoursesContent(
	sem: SemesterDTO,
	details: SemesterSharingDetailsDTO | undefined,
	semCourses: ReturnType<typeof getSemesterCourses>,
)}
	{#if loadingDetailsId === sem.id && !details && semCourses.length === 0}
		<p class="text-[12.5px] text-ink-subtle">Loading...</p>
	{:else if semCourses.length === 0}
		<p class="text-[12.5px] text-ink-subtle">No courses</p>
	{:else}
		<div class="flex flex-wrap gap-1.5">
			{#each semCourses as c (c.id)}
				<button
					type="button"
					disabled={togglingCourseId === c.id}
					onclick={() => handleToggleHidden(sem.id, c.id, !c.hidden)}
					aria-pressed={!c.hidden}
					title={c.hidden ? "Show course" : "Hide course"}
					aria-label={c.hidden ? `Show ${c.name}` : `Hide ${c.name}`}
					class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[12px] font-bold transition-colors cursor-pointer disabled:opacity-50 {c.hidden
						? 'border-dashed border-edge-subtle bg-surface-muted text-ink-subtle hover:text-ink'
						: 'border-edge bg-surface hover:bg-surface-subtle-hover text-ink'}"
				>
					<span
						class="w-2.5 h-2.5 rounded-full border border-edge shrink-0 {c.hidden
							? 'opacity-40'
							: ''}"
						style="background-color: {c.color};"
					></span>
					<span class="truncate max-w-36 {c.hidden ? 'line-through' : ''}">
						{c.name}
					</span>
					{#if c.hidden}
						<EyeOff class="w-3 h-3 shrink-0 text-ink-subtle" />
					{:else}
						<Eye class="w-3 h-3 shrink-0 text-ink-secondary" />
					{/if}
				</button>
			{/each}
		</div>
	{/if}
{/snippet}

{#snippet addSemesterForms()}
	{#if addMode === "create"}
		<form onsubmit={handleCreate} class="space-y-2.5">
			<div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
				<input
					type="text"
					value={newName}
					oninput={(e) => {
						const next = stripLeadingWhitespace(e.currentTarget.value);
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
						min={isValidIsoDate(newStart) ? newStart : "1970-01-01"}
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
		<form onsubmit={handleJoin} class="flex items-center gap-2">
			<input
				type="text"
				value={joinCode}
				oninput={(e) => {
					const next = normalizeShareCode(e.currentTarget.value).slice(0, 6);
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
				disabled={joining || !isValidShareCode(joinCode)}
				class="paper-btn py-2 px-4 rounded-xl bg-present text-[13px] font-extrabold text-ink disabled:opacity-40"
			>
				{joining ? "Joining..." : "Join"}
			</button>
		</form>
	{/if}
{/snippet}

	<section class="space-y-5 w-full max-w-2xl mx-auto">
		{#if errorMessage && !showCreateForm}
			<div
				class="p-3 rounded-xl bg-absent-subtle border border-absent-border text-[13px] font-bold text-absent-ink"
				role="alert"
			>
				{errorMessage}
			</div>
		{/if}

		{#if !currentSem}
			<div class="py-6 text-center space-y-3">
				<div class="space-y-1">
					<h2 class="text-lg font-semibold text-ink">
						No semesters yet
					</h2>
					<p class="text-[13px] text-ink-muted">
						Create a semester or join one with a 6-character code.
					</p>
				</div>
				<div class="flex flex-wrap items-center justify-center gap-2 pt-1">
					<button
						type="button"
						onclick={openCreateForm}
						class="paper-btn px-4 py-2 rounded-xl bg-present text-[13px] font-extrabold text-present-ink inline-flex items-center gap-1.5"
					>
						<Plus class="w-3.5 h-3.5" /> Add Sem
					</button>
					<button
						type="button"
						onclick={() => {
							const start = defaultStartDate();
							newStart = start;
							newEnd = defaultEndDate(start);
							addMode = "join";
							joinCode = "";
							showCreateForm = true;
							errorMessage = null;
						}}
						class="paper-btn px-4 py-2 rounded-xl bg-surface hover:bg-surface-subtle-hover text-[13px] font-extrabold text-ink"
					>
						Join with code
					</button>
				</div>
			</div>
		{:else}
			{@const sem = currentSem}
			{@const semOwner = isSemesterOwner(sem)}
			{@const details = detailsBySem[sem.id]}
			{@const semCourses = getSemesterCourses(sem.id, details)}
			{@const semAdmin = Boolean(details?.isAdmin ?? sem.isAdmin)}
			{@const canViewAdminDetails = semOwner || semAdmin}
			{@const effectiveShareCode = details?.shareCode ?? sem.shareCode ?? null}
			{@const effectiveShareCodeLocked = Boolean(
				details?.shareCodeLocked ?? sem.shareCodeLocked,
			)}
			{@const effectiveMemberCount = details?.memberCount ?? sem.memberCount ?? 1}
			{@const orderedMembers = getOrderedMemberEntries(
				details,
				semOwner,
				semAdmin,
			)}
			{@const trimmedMemberQuery = memberSearchQuery.trim().toLowerCase()}
			{@const filteredMembers = trimmedMemberQuery
				? orderedMembers.filter(
						(m) =>
							(m.name ?? "").toLowerCase().includes(trimmedMemberQuery) ||
							m.email.toLowerCase().includes(trimmedMemberQuery),
					)
				: orderedMembers}

			{#if editingId === sem.id}
				<div class="pb-4 border-b border-dashed border-edge-subtle">
					{@render semesterEditForm()}
				</div>
			{/if}

			<!-- Courses Section (first, no container, always expanded) -->
			<div class="space-y-2.5">
				<div class="space-y-0.5 px-0.5">
					<div class="flex items-center gap-2">
						<h3 class="text-sm font-extrabold text-ink">Courses</h3>
						{#if details?.courses || semCourses.length > 0}
							<span
								class="text-[11px] font-extrabold font-mono-num px-2 py-0.5 rounded-full bg-surface-muted text-ink-muted border border-edge-subtle"
							>
								{semCourses.length}
							</span>
						{/if}
					</div>
					<p class="text-[12.5px] text-ink-muted leading-snug">
						{sem.isShared
							? "Tap a course to hide or show it on your dashboard without affecting others."
							: "Tap a course to hide or show it on your dashboard and charts."}
					</p>
				</div>
				{@render semesterCoursesContent(sem, details, semCourses)}
			</div>

			<!-- Join Code Section (shared only) -->
			{#if sem.isShared}
				<div
					class="pt-4 border-t border-dashed border-edge-subtle flex items-center justify-between gap-3 px-0.5"
				>
					<div class="min-w-0 space-y-1">
						<div class="flex items-center gap-2">
							<span
								class="text-xs font-bold uppercase tracking-wider text-ink-subtle"
							>
								Join Code
							</span>
							{#if effectiveShareCodeLocked}
								<span
									class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-surface-muted border border-edge-subtle text-[10.5px] font-bold text-ink-muted"
								>
									<Lock class="w-2.5 h-2.5" />
									Locked
								</span>
							{/if}
						</div>

						{#if effectiveShareCode}
							<button
								type="button"
								onclick={() => copyCode(sem.id, effectiveShareCode)}
								class="group inline-flex items-center gap-2 rounded-lg py-0.5 -ml-1 px-1 hover:bg-surface-hover transition-colors cursor-pointer"
								title={copiedSemId === sem.id
									? "Copied"
									: "Click to copy code"}
								aria-label="Copy join code {effectiveShareCode}"
							>
								<span
									class="text-lg font-extrabold font-mono-num tracking-widest leading-tight {effectiveShareCodeLocked
										? 'text-ink-muted'
										: 'text-ink'}"
								>
									{effectiveShareCode}
								</span>
								{#if copiedSemId === sem.id}
									<Check class="w-4 h-4 text-present-text shrink-0" />
								{:else}
									<Copy
										class="w-3.5 h-3.5 text-ink-secondary group-hover:text-ink shrink-0"
									/>
								{/if}
							</button>
						{:else}
							<p class="text-lg font-extrabold font-mono-num tracking-widest text-ink-muted leading-tight">
								—
							</p>
						{/if}
					</div>

					{#if semOwner}
						<button
							type="button"
							disabled={sharingBusyId === sem.id}
							onclick={(e) => {
								memberMenuState = null;
								actionMenuSemId = null;
								actionMenuAnchorEl = null;
								if (joinCodeMenuSemId === sem.id) {
									joinCodeMenuSemId = null;
									joinCodeMenuAnchorEl = null;
								} else {
									joinCodeMenuAnchorEl = e.currentTarget;
									joinCodeMenuSemId = sem.id;
								}
							}}
							class="paper-btn w-8 h-8 rounded-xl bg-surface hover:bg-surface-subtle-hover text-ink flex items-center justify-center shrink-0 disabled:opacity-50"
							title="Join code options"
							aria-label="Join code options"
							aria-haspopup="menu"
							aria-expanded={joinCodeMenuSemId === sem.id}
						>
							<MoreVertical class="w-4 h-4" />
						</button>
					{/if}
				</div>
			{/if}

			<!-- Members Section (shared only, no container, always expanded) -->
			{#if sem.isShared}
				<div class="space-y-2.5 pt-4 border-t border-dashed border-edge-subtle">
					<div class="flex items-center justify-between gap-2 px-0.5">
						<div class="flex items-center gap-2">
							<h3 class="text-sm font-extrabold text-ink">Members</h3>
							<span
								class="text-[11px] font-extrabold font-mono-num px-2 py-0.5 rounded-full bg-surface-muted text-ink-muted border border-edge-subtle"
							>
								{effectiveMemberCount}
							</span>
						</div>
						<button
							type="button"
							onclick={() => {
								if (memberSearchOpen) {
									memberSearchOpen = false;
									memberSearchQuery = "";
								} else {
									memberSearchOpen = true;
								}
							}}
							class="paper-btn w-8 h-8 rounded-xl flex items-center justify-center shrink-0 transition-colors {memberSearchOpen
								? 'bg-surface-hover text-ink'
								: 'bg-surface hover:bg-surface-subtle-hover text-ink'}"
							title={memberSearchOpen ? "Close search" : "Search members"}
							aria-label={memberSearchOpen ? "Close member search" : "Search members"}
							aria-pressed={memberSearchOpen}
						>
							{#if memberSearchOpen}
								<X class="w-4 h-4" />
							{:else}
								<Search class="w-4 h-4" />
							{/if}
						</button>
					</div>

					{#if memberSearchOpen}
						<div transition:slide={{ duration: 150 }} class="relative">
							<Search
								class="w-3.5 h-3.5 text-ink-subtle absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
							/>
							<input
								type="text"
								bind:value={memberSearchQuery}
								use:focusOnMount
								placeholder="Search members..."
								aria-label="Search members"
								class="w-full pl-8.5 pr-8 py-1.5 rounded-xl border border-edge bg-surface text-[13px] font-semibold text-ink placeholder:text-ink-subtle"
							/>
							{#if memberSearchQuery}
								<button
									type="button"
									onclick={() => (memberSearchQuery = "")}
									class="p-1 rounded-md text-ink-subtle hover:text-ink hover:bg-surface-hover absolute right-1.5 top-1/2 -translate-y-1/2"
									aria-label="Clear member search"
								>
									<X class="w-3.5 h-3.5" />
								</button>
							{/if}
						</div>
					{/if}

					{#if loadingDetailsId === sem.id && !details}
						<p class="text-[12.5px] text-ink-subtle px-0.5">Loading...</p>
					{:else if filteredMembers.length === 0}
						<p class="text-[12.5px] text-ink-subtle px-0.5">
							{trimmedMemberQuery ? "No matching members" : "No members"}
						</p>
					{:else}
						<div class="space-y-1.5">
							{#each filteredMembers as member (member.userId)}
								{@const showOwnerTag =
									member.role === "OWNER" && canViewAdminDetails}
								{@const showAdminTag =
									member.role === "ADMIN" ||
									(member.role === "OWNER" && !canViewAdminDetails)}
								<div
									class="p-2.5 rounded-xl bg-surface-muted/70 flex items-center justify-between gap-2"
								>
									<div class="min-w-0">
										<p class="text-[12.5px] font-bold text-ink truncate">
											{member.name || member.email}
										</p>
										{#if member.name}
											<p class="text-[11.5px] text-ink-muted truncate">
												{member.email}
											</p>
										{/if}
									</div>

									<div class="flex items-center gap-1.5 shrink-0">
										{#if member.role === "ADMIN" && canViewAdminDetails}
											<span class="text-[11.5px] font-mono-num text-ink-muted">
												{member.allowedCourseIds.length}/{semCourses.length}
											</span>
										{/if}
										{#if showOwnerTag}
											<span
												class="text-[11px] font-extrabold px-2 py-0.5 rounded-full bg-surface text-ink border border-edge shrink-0"
											>
												Owner
											</span>
										{:else if showAdminTag}
											<span
												class="text-[11px] font-extrabold px-2 py-0.5 rounded-full bg-surface text-ink border border-edge shrink-0"
											>
												Admin
											</span>
										{/if}
										{#if semOwner && member.role !== "OWNER"}
											<button
												type="button"
												onclick={(e) => {
													joinCodeMenuSemId = null;
													joinCodeMenuAnchorEl = null;
													actionMenuSemId = null;
													actionMenuAnchorEl = null;
													if (
														memberMenuState?.member.userId ===
															member.userId &&
														memberMenuState.semId === sem.id
													) {
														memberMenuState = null;
													} else {
														memberMenuState = {
															semId: sem.id,
															member,
															anchorEl: e.currentTarget,
														};
													}
												}}
												class="p-1.5 rounded-lg text-ink-secondary hover:text-ink hover:bg-surface-hover transition-colors cursor-pointer"
												title="Member options"
												aria-label="Options for {member.name || member.email}"
												aria-haspopup="menu"
												aria-expanded={memberMenuState?.member.userId ===
													member.userId &&
													memberMenuState.semId === sem.id}
											>
												<MoreVertical class="w-4 h-4" />
											</button>
										{/if}
									</div>
								</div>
							{/each}
						</div>
					{/if}
				</div>
			{/if}

			{#if semOwner && !sem.isShared}
				<div class="pt-2">
					<button
						type="button"
						disabled={sharingBusyId === sem.id}
						onclick={() => {
							confirmDeleteId = null;
							confirmDuplicateId = null;
							errorMessage = null;
							confirmShareId = sem.id;
						}}
						class="paper-btn w-full py-3 px-4 rounded-xl bg-surface hover:bg-surface-subtle-hover text-sm font-extrabold text-ink inline-flex items-center justify-center gap-2 disabled:opacity-50"
					>
						<Globe class="w-4 h-4" />
						<span>Make Shared</span>
					</button>
				</div>
			{/if}
		{/if}
	</section>

	{#if showSwitchModal}
		<div
			use:portal
			use:lockScroll
			transition:fade={{ duration: 160 }}
			class="modal-backdrop fixed inset-0 z-[10005] bg-backdrop backdrop-blur-[1px] flex items-center justify-center overflow-hidden overscroll-contain"
			onclick={(e) => {
				if (e.target === e.currentTarget) showSwitchModal = false;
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
				class="modal-card paper-card w-full max-w-sm bg-surface-raised p-5 gap-3 overflow-hidden"
				role="dialog"
				aria-modal="true"
				tabindex="-1"
				aria-labelledby="switch-semester-title"
			>
				<div
					data-modal-titlebar
					class="shrink-0 flex items-center justify-between gap-2 pb-2.5 border-b border-dashed border-edge-subtle"
				>
					<h3
						id="switch-semester-title"
						class="text-lg font-semibold text-ink truncate"
					>
						Switch Semester
					</h3>
					<button
						type="button"
						onclick={() => (showSwitchModal = false)}
						class="paper-btn p-1.5 rounded-xl bg-surface hover:bg-surface-subtle-hover shrink-0"
						aria-label="Close Switch Semester"
					>
						<X class="w-4 h-4" />
					</button>
				</div>

				<div class="flex-1 min-h-0 max-h-[55vh] overflow-y-auto pr-0.5 space-y-1.5">
					{#each semesters as s (s.id)}
						{@const isSelected = currentSem?.id === s.id}
						<button
							type="button"
							onclick={() => {
								showSwitchModal = false;
								if (!isSelected) {
									onActivate(s.id);
								}
							}}
							aria-pressed={isSelected}
							class="w-full p-2.5 rounded-xl border text-left flex items-center justify-between gap-2 transition-colors cursor-pointer {isSelected
								? 'bg-present-soft border-present-border text-ink'
								: 'bg-surface-muted/70 border-edge-subtle hover:bg-surface-hover text-ink'}"
						>
							<div class="min-w-0">
								<div class="flex items-center gap-1.5 min-w-0">
									{#if s.isShared}
										<Globe
											class="w-3.5 h-3.5 text-ink-secondary shrink-0"
											aria-label="Shared semester"
										/>
									{/if}
									<p class="text-[13.5px] font-bold truncate">
										{s.name}
									</p>
								</div>
								<p class="text-[11.5px] font-mono-num text-ink-muted mt-0.5">
									{formatDateDDMMYYYY(s.startDate)} → {formatDateDDMMYYYY(s.endDate)}
								</p>
							</div>
							<div class="flex items-center gap-1.5 shrink-0">
								{#if s.isShared && s.memberCount}
									<span class="inline-flex items-center gap-0.5 text-[11px] font-mono-num font-bold text-ink-muted">
										<Users class="w-3 h-3" />
										{s.memberCount}
									</span>
								{/if}
								{#if isSelected}
									<Check class="w-4 h-4 text-present-text shrink-0" strokeWidth={2.5} />
								{/if}
							</div>
						</button>
					{/each}
				</div>

				<div class="shrink-0 pt-2.5 border-t border-dashed border-edge-subtle">
					<button
						type="button"
						onclick={openCreateForm}
						class="paper-btn w-full py-2 px-3 rounded-xl bg-surface hover:bg-surface-subtle-hover text-[13px] font-extrabold text-ink inline-flex items-center justify-center gap-1.5"
					>
						<Plus class="w-3.5 h-3.5" /> Add or Join Semester
					</button>
				</div>
			</div>
		</div>
	{/if}

	{#if showCreateForm}
		<div
			use:portal
			use:lockScroll
			transition:fade={{ duration: 160 }}
			class="modal-backdrop fixed inset-0 z-[10005] bg-backdrop backdrop-blur-[1px] flex items-center justify-center overflow-hidden overscroll-contain"
			onclick={(e) => {
				if (e.target === e.currentTarget) {
					showCreateForm = false;
					errorMessage = null;
				}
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
				class="modal-card paper-card w-full max-w-md bg-surface-raised p-5 space-y-3.5"
				role="dialog"
				aria-modal="true"
				tabindex="-1"
				aria-labelledby="add-semester-title"
			>
				<div
					data-modal-titlebar
					class="flex items-center justify-between gap-2 pb-2.5 border-b border-dashed border-edge-subtle"
				>
					<h3
						id="add-semester-title"
						class="text-lg font-semibold text-ink"
					>
						Add Semester
					</h3>
					<button
						type="button"
						onclick={() => {
							showCreateForm = false;
							errorMessage = null;
						}}
						class="paper-btn p-1.5 rounded-xl bg-surface hover:bg-surface-subtle-hover shrink-0"
						aria-label="Close Add Semester"
					>
						<X class="w-4 h-4" />
					</button>
				</div>

				{#if errorMessage}
					<div
						class="p-2.5 rounded-xl bg-absent-subtle border border-absent-border text-[12.5px] font-bold text-absent-ink"
						role="alert"
					>
						{errorMessage}
					</div>
				{/if}

				<div
					class="inline-flex rounded-xl border-[1.5px] border-edge bg-surface overflow-hidden shrink-0 text-[12.5px] font-extrabold self-start"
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

				{@render addSemesterForms()}
			</div>
		</div>
	{/if}

{#if actionMenuSem && actionMenuAnchorEl}
	{@const menuSemOwner = isSemesterOwner(actionMenuSem)}
	<AnchoredActionMenu
		anchorEl={actionMenuAnchorEl}
		ignoreOutsideEl={actionMenuAnchorEl}
		menuWidth={176}
		estimatedHeight={160}
		widthClass="min-w-44"
		zClass="z-[10002]"
		ariaLabel="Semester options"
		refreshKey={actionMenuSem.id}
		onClose={() => {
			actionMenuSemId = null;
			actionMenuAnchorEl = null;
		}}
	>
		{#snippet children({ placedAbove })}
			<div
				transition:scale={{
					start: 0.94,
					duration: 150,
					opacity: 0,
					easing: cubicOut,
				}}
				class="paper-card-sm {placedAbove
					? 'origin-bottom-left'
					: 'origin-top-left'} bg-surface-raised p-1.5 whitespace-nowrap flex flex-col gap-1 pointer-events-auto"
				role="menu"
			>
				{#if menuSemOwner}
					<button
						type="button"
						role="menuitem"
						onclick={() => {
							const target = actionMenuSem;
							actionMenuSemId = null;
							actionMenuAnchorEl = null;
							startEdit(target);
						}}
						class="w-full px-3 py-1.5 rounded-lg text-[13px] font-extrabold text-ink-strong hover:bg-surface-subtle-hover flex items-center gap-2 transition-colors text-left"
					>
						<span>Edit</span>
					</button>
				{/if}

				<button
					type="button"
					role="menuitem"
					disabled={duplicatingId === actionMenuSem.id}
					onclick={() => {
						const targetId = actionMenuSem.id;
						actionMenuSemId = null;
						actionMenuAnchorEl = null;
						errorMessage = null;
						confirmDuplicateId = targetId;
					}}
					class="w-full px-3 py-1.5 rounded-lg text-[13px] font-extrabold text-ink-strong hover:bg-surface-subtle-hover flex items-center gap-2 transition-colors text-left disabled:opacity-50"
				>
					<span>Duplicate</span>
				</button>

				<button
					type="button"
					role="menuitem"
					onclick={() => {
						const target = actionMenuSem;
						actionMenuSemId = null;
						actionMenuAnchorEl = null;
						requestDelete(target);
					}}
					class="w-full px-3 py-1.5 rounded-lg text-[13px] font-extrabold text-absent-text hover:bg-absent-subtle flex items-center gap-2 transition-colors text-left"
				>
					{#if menuSemOwner}
						<span>Delete</span>
					{:else}
						<span>Leave</span>
					{/if}
				</button>
			</div>
		{/snippet}
	</AnchoredActionMenu>
{/if}

{#if confirmDuplicateSem}
	{@const isDuplicating = duplicatingId === confirmDuplicateSem.id}
	<div
		use:portal
		use:lockScroll
		transition:fade={{ duration: 160 }}
		class="modal-backdrop fixed inset-0 z-[10005] bg-backdrop backdrop-blur-[1px] flex items-center justify-center overflow-hidden overscroll-contain"
		onclick={(e) => {
			if (e.target === e.currentTarget && !isDuplicating) {
				confirmDuplicateId = null;
			}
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
			aria-labelledby="confirm-duplicate-semester-title"
		>
			<div
				data-modal-titlebar
				class="flex items-start justify-between gap-3"
			>
				<div class="min-w-0">
					<h3
						id="confirm-duplicate-semester-title"
						class="text-lg font-semibold text-ink leading-tight break-words"
					>
						Duplicate "{confirmDuplicateSem.name}"?
					</h3>
					<p class="text-[13px] text-ink-muted mt-1.5 leading-relaxed">
						Creates a private copy named "{confirmDuplicateSem.name} copy"
						with your courses, schedule, attendance, notes, and timetable
						image, then switches to it.
					</p>
				</div>
				<button
					type="button"
					disabled={isDuplicating}
					onclick={() => (confirmDuplicateId = null)}
					class="p-1 rounded-lg text-ink-subtle hover:text-ink-hover hover:bg-surface-subtle-hover shrink-0 disabled:opacity-50"
					aria-label="Close duplicate semester confirmation"
				>
					<X class="w-4 h-4" />
				</button>
			</div>

			<div class="flex items-center justify-end gap-2 pt-1">
				<button
					type="button"
					disabled={isDuplicating}
					onclick={() => (confirmDuplicateId = null)}
					class="paper-btn px-3.5 py-2 rounded-xl bg-surface hover:bg-surface-muted-hover text-[13px] font-bold text-ink-strong disabled:opacity-50"
				>
					Cancel
				</button>
				<button
					type="button"
					disabled={isDuplicating}
					onclick={() => void handleDuplicate(confirmDuplicateSem.id)}
					class="paper-btn px-4 py-2 rounded-xl bg-present hover:bg-present-hover text-[13px] font-extrabold text-present-ink disabled:opacity-50"
				>
					{isDuplicating ? "Duplicating..." : "Duplicate"}
				</button>
			</div>
		</div>
	</div>
{/if}

{#if confirmDeleteSem}
	{@const semOwner = isSemesterOwner(confirmDeleteSem)}
	{@const details = detailsBySem[confirmDeleteSem.id]}
	{@const effectiveMemberCount =
		details?.memberCount ?? confirmDeleteSem.memberCount ?? 1}
	{@const needsTransfer =
		semOwner &&
		Boolean(confirmDeleteSem.isShared) &&
		effectiveMemberCount > 1}
	{@const isDeleting = deletingId === confirmDeleteSem.id}
	<div
		use:portal
		use:lockScroll
		transition:fade={{ duration: 160 }}
		class="modal-backdrop fixed inset-0 z-[10005] bg-backdrop backdrop-blur-[1px] flex items-center justify-center overflow-hidden overscroll-contain"
		onclick={(e) => {
			if (e.target === e.currentTarget && !isDeleting) {
				confirmDeleteId = null;
			}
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
			aria-labelledby="confirm-delete-semester-title"
		>
			<div
				data-modal-titlebar
				class="flex items-start justify-between gap-3"
			>
				<div class="min-w-0">
					<h3
						id="confirm-delete-semester-title"
						class="text-lg font-semibold text-ink leading-tight break-words"
					>
						{semOwner
							? `Delete "${confirmDeleteSem.name}"?`
							: `Leave "${confirmDeleteSem.name}"?`}
					</h3>
					<p class="text-[13px] text-ink-muted mt-1.5 leading-relaxed">
						{#if needsTransfer}
							Choose an admin to take over ownership before
							deleting this semester.
						{:else if semOwner}
							This will remove this semester along with its
							courses, attendance records, and notes.
						{:else}
							You will be removed from this shared semester.
						{/if}
					</p>
				</div>
				<button
					type="button"
					disabled={isDeleting}
					onclick={() => (confirmDeleteId = null)}
					class="p-1 rounded-lg text-ink-subtle hover:text-ink-hover hover:bg-surface-subtle-hover shrink-0 disabled:opacity-50"
					aria-label={semOwner
						? "Close delete semester confirmation"
						: "Close leave semester confirmation"}
				>
					<X class="w-4 h-4" />
				</button>
			</div>

			{#if needsTransfer}
				<select
					bind:value={transferTargetUserId}
					aria-label="Transfer ownership to admin"
					class="w-full px-3 py-2 rounded-xl border border-edge bg-surface text-[13px] font-bold text-ink"
				>
					{#each details?.admins ?? [] as admin (admin.userId)}
						<option value={admin.userId}>
							{admin.name
								? `${admin.name} (${admin.email})`
								: admin.email}
						</option>
					{/each}
				</select>
			{/if}

			<div class="flex items-center justify-end gap-2 pt-1">
				<button
					type="button"
					disabled={isDeleting}
					onclick={() => (confirmDeleteId = null)}
					class="paper-btn px-3.5 py-2 rounded-xl bg-surface hover:bg-surface-muted-hover text-[13px] font-bold text-ink-strong disabled:opacity-50"
				>
					Cancel
				</button>
				<button
					type="button"
					disabled={isDeleting ||
						(needsTransfer && !transferTargetUserId)}
					onclick={() => handleDeleteConfirmed(confirmDeleteSem)}
					class="paper-btn px-4 py-2 rounded-xl bg-absent hover:bg-absent-hover text-[13px] font-extrabold text-absent-ink disabled:opacity-50"
				>
					{#if isDeleting}
						{needsTransfer
							? "Transferring..."
							: semOwner
								? "Deleting..."
								: "Leaving..."}
					{:else if needsTransfer}
						Transfer &amp; Delete
					{:else if semOwner}
						Delete
					{:else}
						Leave
					{/if}
				</button>
			</div>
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
			transition:scale={{
				start: 0.94,
				duration: 200,
				opacity: 0,
				easing: cubicOut,
			}}
			class="modal-card paper-card w-full max-w-md bg-surface-raised p-5 sm:p-6 space-y-4"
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
						class="text-xl font-semibold tracking-tight text-ink leading-tight break-words"
					>
						Make "{confirmShareSem.name}" Shared
					</h3>
				</div>
				<button
					type="button"
					disabled={isSharing}
					onclick={() => (confirmShareId = null)}
					class="paper-btn p-1.5 rounded-xl bg-surface hover:bg-surface-subtle-hover shrink-0 disabled:opacity-50"
					aria-label="Close share confirmation"
				>
					<X class="w-4 h-4" />
				</button>
			</div>

			<div class="py-1 flex flex-col items-center text-center gap-2">
				<SharedSemesterArtwork class="w-52 sm:w-56 h-auto" />
				<div class="space-y-1">
					<p class="text-[15px] font-semibold tracking-tight text-ink leading-snug">
						One timetable, everyone in sync.
					</p>
					<p class="text-[12.5px] text-ink-muted leading-relaxed">
						Build the schedule once and share a code. Everyone keeps their own attendance without the back-and-forth.
					</p>
				</div>
			</div>

			<div class="space-y-2.5 pt-3 border-t border-dashed border-edge-subtle">
				<div class="flex items-start gap-2.5">
					<span
						class="w-6 h-6 rounded-lg bg-surface border border-edge-subtle flex items-center justify-center text-ink-secondary shrink-0 mt-0.5"
					>
						<Zap class="w-3.5 h-3.5" />
					</span>
					<div class="min-w-0">
						<p class="text-[12.5px] font-extrabold text-ink leading-snug">
							One setup for the whole class
						</p>
						<p class="text-[12px] text-ink-muted leading-snug mt-0.5">
							Share a 6-character code so nobody has to re-enter courses or timings.
						</p>
					</div>
				</div>
				<div class="flex items-start gap-2.5">
					<span
						class="w-6 h-6 rounded-lg bg-surface border border-edge-subtle flex items-center justify-center text-ink-secondary shrink-0 mt-0.5"
					>
						<RefreshCw class="w-3.5 h-3.5" />
					</span>
					<div class="min-w-0">
						<p class="text-[12.5px] font-extrabold text-ink leading-snug">
							No cancellation guesswork
						</p>
						<p class="text-[12px] text-ink-muted leading-snug mt-0.5">
							Cancelled classes sync for everyone instead of getting lost in chats.
						</p>
					</div>
				</div>
				<div class="flex items-start gap-2.5">
					<span
						class="w-6 h-6 rounded-lg bg-surface border border-edge-subtle flex items-center justify-center text-ink-secondary shrink-0 mt-0.5"
					>
						<Lock class="w-3.5 h-3.5" />
					</span>
					<div class="min-w-0">
						<p class="text-[12.5px] font-extrabold text-ink leading-snug">
							Your attendance stays yours
						</p>
						<p class="text-[12px] text-ink-muted leading-snug mt-0.5">
							Marks, notes, colors, thresholds, and hidden courses remain private.
						</p>
					</div>
				</div>
				<div class="flex items-start gap-2.5">
					<span
						class="w-6 h-6 rounded-lg bg-surface border border-edge-subtle flex items-center justify-center text-ink-secondary shrink-0 mt-0.5"
					>
						<Users class="w-3.5 h-3.5" />
					</span>
					<div class="min-w-0">
						<p class="text-[12.5px] font-extrabold text-ink leading-snug">
							Shared upkeep &amp; class stats
						</p>
						<p class="text-[12px] text-ink-muted leading-snug mt-0.5">
							Let course admins update slots and view anonymous class distribution.
						</p>
					</div>
				</div>
			</div>

			<p class="text-[12px] font-semibold text-od-text leading-snug">
				Once shared, this semester cannot be reverted to private.
			</p>

			<div class="flex items-center justify-end gap-2 pt-0.5">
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
					class="paper-btn px-4 py-2 rounded-xl bg-present hover:bg-present-hover text-[13px] font-extrabold text-present-ink inline-flex items-center gap-1.5 disabled:opacity-50"
				>
					<Globe class="w-3.5 h-3.5" />
					<span>{isSharing ? "Updating..." : "Make Shared"}</span>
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
			aria-labelledby="confirm-remove-admin-title"
		>
			<div
				data-modal-titlebar
				class="flex items-start justify-between gap-3"
			>
				<div class="min-w-0">
					<h3
						id="confirm-remove-admin-title"
						class="text-lg font-semibold text-ink leading-tight break-words"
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

{#if joinCodeMenuSem && joinCodeMenuAnchorEl}
	{@const menuCodeLocked = Boolean(
		detailsBySem[joinCodeMenuSem.id]?.shareCodeLocked ??
			joinCodeMenuSem.shareCodeLocked,
	)}
	<AnchoredActionMenu
		anchorEl={joinCodeMenuAnchorEl}
		ignoreOutsideEl={joinCodeMenuAnchorEl}
		menuWidth={192}
		estimatedHeight={108}
		widthClass="min-w-48"
		zClass="z-[10002]"
		ariaLabel="Join code options"
		refreshKey={joinCodeMenuSem.id}
		onClose={() => {
			joinCodeMenuSemId = null;
			joinCodeMenuAnchorEl = null;
		}}
	>
		{#snippet children({ placedAbove })}
			<div
				transition:scale={{
					start: 0.94,
					duration: 150,
					opacity: 0,
					easing: cubicOut,
				}}
				class="paper-card-sm {placedAbove
					? 'origin-bottom-right'
					: 'origin-top-right'} bg-surface-raised p-1.5 whitespace-nowrap flex flex-col gap-1 pointer-events-auto"
				role="menu"
			>
				<button
					type="button"
					role="menuitem"
					disabled={sharingBusyId === joinCodeMenuSem.id}
					onclick={() => {
						const targetId = joinCodeMenuSem.id;
						joinCodeMenuSemId = null;
						joinCodeMenuAnchorEl = null;
						void handleRegenerateCode(targetId);
					}}
					class="w-full px-3 py-1.5 rounded-lg text-[13px] font-extrabold text-ink-strong hover:bg-surface-subtle-hover flex items-center gap-2 transition-colors text-left disabled:opacity-50"
				>
					<span>Generate New Code</span>
				</button>

				<button
					type="button"
					role="menuitem"
					disabled={sharingBusyId === joinCodeMenuSem.id}
					onclick={() => {
						const targetId = joinCodeMenuSem.id;
						const nextLocked = !menuCodeLocked;
						joinCodeMenuSemId = null;
						joinCodeMenuAnchorEl = null;
						void handleToggleShareLock(targetId, nextLocked);
					}}
					class="w-full px-3 py-1.5 rounded-lg text-[13px] font-extrabold text-ink-strong hover:bg-surface-subtle-hover flex items-center gap-2 transition-colors text-left disabled:opacity-50"
				>
					<span>{menuCodeLocked ? "Unlock Joining" : "Lock Joining"}</span>
				</button>
			</div>
		{/snippet}
	</AnchoredActionMenu>
{/if}

{#if memberMenuState}
	{@const menuSemId = memberMenuState.semId}
	{@const menuMember = memberMenuState.member}
	<AnchoredActionMenu
		anchorEl={memberMenuState.anchorEl}
		ignoreOutsideEl={memberMenuState.anchorEl}
		menuWidth={176}
		estimatedHeight={108}
		widthClass="min-w-44"
		zClass="z-[10002]"
		ariaLabel="Member options"
		refreshKey={menuMember.userId}
		onClose={() => (memberMenuState = null)}
	>
		{#snippet children({ placedAbove })}
			<div
				transition:scale={{
					start: 0.94,
					duration: 150,
					opacity: 0,
					easing: cubicOut,
				}}
				class="paper-card-sm {placedAbove
					? 'origin-bottom-right'
					: 'origin-top-right'} bg-surface-raised p-1.5 whitespace-nowrap flex flex-col gap-1 pointer-events-auto"
				role="menu"
			>
				{#if menuMember.role === "ADMIN"}
					<button
						type="button"
						role="menuitem"
						onclick={() => {
							memberMenuState = null;
							openAdminCoursesModal("edit", menuSemId, menuMember);
						}}
						class="w-full px-3 py-1.5 rounded-lg text-[13px] font-extrabold text-ink-strong hover:bg-surface-subtle-hover flex items-center gap-2 transition-colors text-left"
					>
						<span>Edit Subjects</span>
					</button>
					<button
						type="button"
						role="menuitem"
						disabled={adminBusy}
						onclick={() => {
							memberMenuState = null;
							confirmRemoveAdmin = {
								semId: menuSemId,
								userId: menuMember.userId,
								label: menuMember.name || menuMember.email,
							};
						}}
						class="w-full px-3 py-1.5 rounded-lg text-[13px] font-extrabold text-absent-text hover:bg-absent-subtle flex items-center gap-2 transition-colors text-left disabled:opacity-50"
					>
						<span>Remove Admin</span>
					</button>
				{:else}
					<button
						type="button"
						role="menuitem"
						onclick={() => {
							memberMenuState = null;
							openAdminCoursesModal("add", menuSemId, menuMember);
						}}
						class="w-full px-3 py-1.5 rounded-lg text-[13px] font-extrabold text-ink-strong hover:bg-surface-subtle-hover flex items-center gap-2 transition-colors text-left"
					>
						<span>Add Admin</span>
					</button>
				{/if}
			</div>
		{/snippet}
	</AnchoredActionMenu>
{/if}

{#if adminCoursesModal}
	{@const modalCourses = getSemesterCourses(
		adminCoursesModal.semId,
		detailsBySem[adminCoursesModal.semId],
	)}
	<div
		use:portal
		use:lockScroll
		transition:fade={{ duration: 160 }}
		class="modal-backdrop fixed inset-0 z-[10005] bg-backdrop backdrop-blur-[1px] flex items-center justify-center overflow-hidden overscroll-contain"
		onclick={(e) => {
			if (e.target === e.currentTarget && !adminBusy) {
				adminCoursesModal = null;
			}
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
			class="modal-card paper-card w-full max-w-sm bg-surface-raised p-5"
			role="dialog"
			aria-modal="true"
			tabindex="-1"
			aria-labelledby="admin-subjects-modal-title"
		>
			<form onsubmit={submitAdminCoursesModal} class="space-y-4">
			<div
				data-modal-titlebar
				class="flex items-start justify-between gap-3"
			>
				<div class="min-w-0">
					<h3
						id="admin-subjects-modal-title"
						class="text-lg font-semibold text-ink leading-tight break-words"
					>
						{adminCoursesModal.mode === "add"
							? "Add Admin"
							: "Edit Admin Subjects"}
					</h3>
					<p class="text-[13px] text-ink-muted mt-1 leading-relaxed break-words">
						Select which subjects <span class="font-bold text-ink">{adminCoursesModal.label}</span> can manage.
					</p>
				</div>
				<button
					type="button"
					disabled={adminBusy}
					onclick={() => (adminCoursesModal = null)}
					class="p-1 rounded-lg text-ink-subtle hover:text-ink-hover hover:bg-surface-subtle-hover shrink-0 disabled:opacity-50"
					aria-label="Close admin subjects dialog"
				>
					<X class="w-4 h-4" />
				</button>
			</div>

			{#if modalCourses.length === 0}
				<p class="text-[12.5px] text-ink-subtle">No courses</p>
			{:else}
				<div class="flex flex-wrap gap-1.5">
					{#each modalCourses as c (c.id)}
						<label
							class="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border border-edge bg-surface text-[12px] font-bold text-ink cursor-pointer select-none"
						>
							<input
								type="checkbox"
								checked={adminCoursesModal.courseIds.includes(c.id)}
								onchange={() => {
									if (!adminCoursesModal) return;
									adminCoursesModal = {
										...adminCoursesModal,
										courseIds: toggleSelection(
											adminCoursesModal.courseIds,
											c.id,
										),
									};
								}}
								class="w-3.5 h-3.5 accent-present-accent"
							/>
							<span class="truncate max-w-32">{c.name}</span>
						</label>
					{/each}
				</div>
			{/if}

			{#if adminCoursesModal.error}
				<div
					class="p-2.5 rounded-xl bg-absent-subtle border border-absent-border text-[12.5px] font-bold text-absent-ink"
					role="alert"
				>
					{adminCoursesModal.error}
				</div>
			{/if}

			<div class="flex items-center justify-end gap-2 pt-1">
				<button
					type="button"
					disabled={adminBusy}
					onclick={() => (adminCoursesModal = null)}
					class="paper-btn px-3.5 py-2 rounded-xl bg-surface hover:bg-surface-muted-hover text-[13px] font-bold text-ink-strong disabled:opacity-50"
				>
					Cancel
				</button>
				<button
					type="submit"
					disabled={adminBusy}
					class="paper-btn px-4 py-2 rounded-xl bg-present hover:bg-present-hover text-[13px] font-extrabold text-present-ink disabled:opacity-50"
				>
					{adminBusy
						? "Saving..."
						: adminCoursesModal.mode === "add"
							? "Add Admin"
							: "Save"}
				</button>
			</div>
			</form>
		</div>
	</div>
{/if}
