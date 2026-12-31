<script lang="ts">
	import { fade, scale, slide } from "svelte/transition";
	import { cubicOut } from "svelte/easing";
	import {
		AlertTriangle,
		ArrowUpRight,
		ChevronDown,
		History,
		Redo2,
		SlidersHorizontal,
		Trash2,
		Undo2,
		X,
	} from "lucide-svelte";
	import {
		canRedoActivityInStack,
		canUndoActivityInStack,
	} from "$lib/activities/key";
	import {
		isLocationActivity,
		type LocationZoneInput,
	} from "$lib/activities/locationActions";
	import type {
		DarkPaletteId,
		OverviewViewMode,
		PreferencePatch,
		ThemeMode,
	} from "$lib/preferences";
	import type { CourseDTO, LocationZoneDTO } from "$lib/types";
	import HapticsSettings from "./HapticsSettings.svelte";
	import LocationAutoAttendanceSection from "./LocationAutoAttendanceSection.svelte";
	import ToggleSwitch from "./ToggleSwitch.svelte";
	import { activityHistory } from "$lib/stores/history";
	import {
		darkPalette,
		resolvedTheme,
		themeMode,
		userPreferences,
	} from "$lib/stores/preferences";
	import { DARK_PALETTE_OPTIONS } from "$lib/theme";
	import {
		applyGuardedNumericInput,
		commitNumericDraft,
		handleGuardedNumericKeyDown,
		type NumericGuardOptions,
	} from "$lib/utils/inputGuards";
	import {
		modalExitTransition,
		modalSwipeClose,
	} from "$lib/utils/modalSwipeClose";
	import { portal } from "$lib/utils/portal";
	import { lockScroll } from "$lib/utils/scrollLock";

	const DELETE_CONFIRM_PHRASE = "Confirm delete account";

	let {
		courses = [],
		locationPresets = [],
		customZones = [],
		courseZoneMap = {},
		locationsLoading = false,
		locationsError = null,
		historyModalOpen = false,
		embedded = false,
		active = true,
		onEnsureLocations,
		onCreateLocationZone,
		onUpdateLocationZone,
		onDeleteLocationZone,
		onToggleCourseZone,
		onUndoActivity,
		onRedoActivity,
		onOpenHistory,
		onClose,
		onPersist,
		onDeleteAccount,
	}: {
		courses?: CourseDTO[];
		locationPresets?: LocationZoneDTO[];
		customZones?: LocationZoneDTO[];
		courseZoneMap?: Record<string, string[]>;
		locationsLoading?: boolean;
		locationsError?: string | null;
		historyModalOpen?: boolean;
		embedded?: boolean;
		active?: boolean;
		onEnsureLocations?: () => void;
		onCreateLocationZone?: (input: LocationZoneInput) => void;
		onUpdateLocationZone?: (zoneId: string, input: LocationZoneInput) => void;
		onDeleteLocationZone?: (zoneId: string) => void;
		onToggleCourseZone?: (courseId: string, zoneId: string) => void;
		onUndoActivity?: (activityId: string) => boolean | void;
		onRedoActivity?: (activityId: string) => boolean | void;
		onOpenHistory?: () => void;
		onClose?: () => void;
		onPersist: (patch: PreferencePatch) => void;
		onDeleteAccount: (confirmation: string) => Promise<void>;
	} = $props();

	let deleteAccountExpanded = $state(false);
	let showDeleteConfirmModal = $state(false);
	let deleteConfirmText = $state("");
	let deletingAccount = $state(false);
	let deleteError = $state<string | null>(null);
	let thresholdText = $state("");
	let zoneFormOpen = $state(false);
	let hapticModalOpen = $state(false);

	const latestLocationUndoId = $derived.by(() => {
		const stack = $activityHistory.undoStack;
		for (let i = stack.length - 1; i >= 0; i -= 1) {
			const entry = stack[i];
			if (isLocationActivity(entry) && canUndoActivityInStack(entry.id, stack)) {
				return entry.id;
			}
		}
		return null;
	});

	const latestLocationRedoId = $derived.by(() => {
		const stack = $activityHistory.redoStack;
		for (let i = stack.length - 1; i >= 0; i -= 1) {
			const entry = stack[i];
			if (isLocationActivity(entry) && canRedoActivityInStack(entry.id, stack)) {
				return entry.id;
			}
		}
		return null;
	});

	const showLocationHistoryControls = $derived(
		Boolean(
			(onUndoActivity || onRedoActivity || onOpenHistory) &&
				($userPreferences.autoAttendanceEnabled ||
					latestLocationUndoId ||
					latestLocationRedoId),
		),
	);

	function handleLocationUndo() {
		if (!latestLocationUndoId || !onUndoActivity) return;
		onUndoActivity(latestLocationUndoId);
	}

	function handleLocationRedo() {
		if (!latestLocationRedoId || !onRedoActivity) return;
		onRedoActivity(latestLocationRedoId);
	}

	const thresholdGuardOptions = $derived<NumericGuardOptions>({
		min: 1,
		max: 100,
		allowDecimal: true,
		maxDecimals: 2,
		fallback: $userPreferences.defaultThreshold,
	});

	$effect(() => {
		thresholdText = String($userPreferences.defaultThreshold);
	});

	function commitDefaultThreshold() {
		const next = commitNumericDraft(thresholdText, thresholdGuardOptions);
		thresholdText = String(next);
		if (next !== $userPreferences.defaultThreshold) {
			updateField("defaultThreshold", next);
		}
	}

	function selectLaunchOverview(mode: OverviewViewMode) {
		updateField("launchOverviewView", mode);
	}

	function selectThemeMode(mode: ThemeMode) {
		updateField("themeMode", mode);
	}

	function selectDarkPalette(palette: DarkPaletteId) {
		updateField("darkPalette", palette);
	}

	function updateField<K extends keyof PreferencePatch>(
		key: K,
		value: PreferencePatch[K],
	) {
		onPersist({ [key]: value } as PreferencePatch);
	}

	async function handleConfirmDeleteAccount() {
		if (
			deletingAccount ||
			deleteConfirmText.trim() !== DELETE_CONFIRM_PHRASE
		) {
			return;
		}
		deletingAccount = true;
		deleteError = null;
		try {
			await onDeleteAccount(deleteConfirmText.trim());
		} catch (err) {
			deleteError =
				err instanceof Error
					? err.message
					: "Failed to delete account. Please try again.";
			deletingAccount = false;
		}
	}
</script>

<svelte:window
	onkeydown={(e) => {
		if (historyModalOpen) return;
		if (e.key === "Escape") {
			if (showDeleteConfirmModal) {
				if (!deletingAccount) showDeleteConfirmModal = false;
			} else if (!hapticModalOpen && !embedded) {
				onClose?.();
			}
			return;
		}
		if (embedded || showDeleteConfirmModal || hapticModalOpen || zoneFormOpen) return;
		const target = e.target as HTMLElement | null;
		const inInput =
			target &&
			(target.tagName === "INPUT" ||
				target.tagName === "TEXTAREA" ||
				target.tagName === "SELECT" ||
				target.isContentEditable);
		if (inInput) return;

		if ((e.metaKey || e.ctrlKey) && !e.altKey) {
			if (e.key.toLowerCase() === "z" && !e.shiftKey) {
				if (latestLocationUndoId && onUndoActivity) {
					e.preventDefault();
					handleLocationUndo();
				}
			} else if (
				(e.key.toLowerCase() === "z" && e.shiftKey) ||
				(e.key.toLowerCase() === "y" && !e.shiftKey)
			) {
				if (latestLocationRedoId && onRedoActivity) {
					e.preventDefault();
					handleLocationRedo();
				}
			}
		}
	}}
/>

{#snippet locationHistoryBar()}
	{#if showLocationHistoryControls}
		<div class="paper-card-sm bg-surface px-1 py-0.5 flex items-center gap-0.5">
			<button
				type="button"
				disabled={!latestLocationUndoId}
				onclick={handleLocationUndo}
				class="p-1.5 rounded-lg text-ink-strong enabled:hover:bg-surface-muted-hover disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
				title="Undo location change"
				aria-label="Undo location change"
			>
				<Undo2 class="w-3.5 h-3.5" />
			</button>
			{#if onOpenHistory}
				<button
					type="button"
					onclick={onOpenHistory}
					class="p-1.5 rounded-lg text-ink-secondary hover:bg-surface-muted-hover transition-colors"
					title="Open history"
					aria-label="Open history"
				>
					<History class="w-3.5 h-3.5" />
				</button>
			{/if}
			<button
				type="button"
				disabled={!latestLocationRedoId}
				onclick={handleLocationRedo}
				class="p-1.5 rounded-lg text-ink-strong enabled:hover:bg-surface-muted-hover disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
				title="Redo location change"
				aria-label="Redo location change"
			>
				<Redo2 class="w-3.5 h-3.5" />
			</button>
		</div>
	{/if}
{/snippet}

{#snippet settingsSections()}
	<div class="{embedded ? 'space-y-4' : 'flex-1 min-h-0 overflow-y-auto space-y-4 py-4 px-0.5'}">
			<section class="space-y-2.5">
				<h3
					class="text-xs font-extrabold uppercase tracking-wider text-ink-subtle px-0.5"
				>
					Defaults
				</h3>
				<div class="space-y-2.5">
					<label
						class="paper-card-sm p-3.5 flex items-start justify-between gap-3 cursor-pointer bg-surface-muted"
					>
						<div>
							<p class="text-[13.5px] font-extrabold text-ink">
								Exclude Weekends
							</p>
							<p class="text-[12.5px] text-ink-muted mt-0.5">
								{$userPreferences.excludeWeekends
									? "Hides weekends from Timetable & Charts"
									: "Shows weekends in Timetable & Charts"}
							</p>
						</div>
						<input
							type="checkbox"
							checked={$userPreferences.excludeWeekends}
							onchange={(e) =>
								updateField(
									"excludeWeekends",
									e.currentTarget.checked,
								)}
							class="w-5 h-5 mt-0.5 accent-present-accent shrink-0"
						/>
					</label>

					<div class="paper-card-sm p-3.5 bg-surface-muted space-y-2">
						<div class="flex items-center justify-between gap-2">
							<div>
								<p class="text-[13.5px] font-extrabold text-ink">
									Default Global Threshold
								</p>
								<p class="text-[12.5px] text-ink-muted">
									Pre-fills {$userPreferences.defaultThreshold}%
									as the target for newly created courses
								</p>
							</div>
							<div class="flex items-center gap-1">
								<input
									type="text"
									inputmode="decimal"
									aria-label="Default Global Threshold"
									value={thresholdText}
									onkeydown={(e) => {
										if (e.key === "Enter") {
											e.currentTarget.blur();
											return;
										}
										handleGuardedNumericKeyDown(
											e,
											thresholdGuardOptions,
											(next) => {
												thresholdText = String(next);
												if (
													next !==
													$userPreferences.defaultThreshold
												) {
													updateField(
														"defaultThreshold",
														next,
													);
												}
											},
											1,
										);
									}}
									oninput={(e) => {
										thresholdText =
											applyGuardedNumericInput(
												e.currentTarget,
												thresholdText,
												thresholdGuardOptions,
											);
									}}
									onblur={commitDefaultThreshold}
									class="w-16 px-2 py-1 rounded-lg border border-edge bg-surface text-[13.5px] font-mono-num font-bold text-right"
								/>
								<span class="text-[13.5px] font-bold">%</span>
							</div>
						</div>
					</div>

					<label
						class="paper-card-sm p-3.5 flex items-start justify-between gap-3 cursor-pointer bg-surface-muted"
					>
						<div>
							<p class="text-[13.5px] font-extrabold text-ink">
								Default OD Inclusion
							</p>
							<p class="text-[12.5px] text-ink-muted mt-0.5">
								{$userPreferences.defaultOdIsPresent
									? "Counts OD as Present by default for new courses"
									: "Does not count OD as Present by default for new courses"}
							</p>
						</div>
						<input
							type="checkbox"
							checked={$userPreferences.defaultOdIsPresent}
							onchange={(e) =>
								updateField(
									"defaultOdIsPresent",
									e.currentTarget.checked,
								)}
							class="w-5 h-5 mt-0.5 accent-present-accent shrink-0"
						/>
					</label>
					<div
						class="paper-card-sm p-3.5 flex items-center justify-between gap-3 bg-surface-muted"
					>
						<div>
							<p class="text-[13.5px] font-extrabold text-ink">
								Overview on Launch
							</p>
						</div>
						<div
							class="inline-flex rounded-xl border border-edge bg-surface overflow-hidden shrink-0"
						>
							<button
								type="button"
								onclick={() => selectLaunchOverview("donut")}
								class="px-2.5 py-1 text-[13px] font-extrabold transition-colors {$userPreferences.launchOverviewView ===
								'donut'
									? 'bg-present text-ink'
									: 'text-ink-muted hover:bg-surface-subtle'}"
							>
								Donut
							</button>
							<button
								type="button"
								onclick={() => selectLaunchOverview("detailed")}
								class="px-2.5 py-1 text-[13px] font-extrabold border-l border-edge transition-colors {$userPreferences.launchOverviewView ===
								'detailed'
									? 'bg-present text-ink'
									: 'text-ink-muted hover:bg-surface-subtle'}"
							>
								Detailed
							</button>
						</div>
					</div>
				</div>
			</section>

			<section class="space-y-2.5 pt-1">
				<h3
					class="text-xs font-extrabold uppercase tracking-wider text-ink-subtle px-0.5"
				>
					Appearance
				</h3>
				<div class="space-y-2.5">
					<div class="paper-card-sm p-3.5 bg-surface-muted space-y-3">
						<div class="flex items-center justify-between gap-3">
							<div>
								<p class="text-[13.5px] font-extrabold text-ink">
									Theme
								</p>
							</div>
							<div
								class="inline-flex rounded-xl border border-edge bg-surface overflow-hidden shrink-0"
							>
								<button
									type="button"
									onclick={() => selectThemeMode("system")}
									class="px-2.5 py-1 text-[13px] font-extrabold transition-colors {$themeMode ===
									'system'
										? 'bg-present text-ink'
										: 'text-ink-muted hover:bg-surface-subtle'}"
								>
									System
								</button>
								<button
									type="button"
									onclick={() => selectThemeMode("light")}
									class="px-2.5 py-1 text-[13px] font-extrabold border-l border-edge transition-colors {$themeMode ===
									'light'
										? 'bg-present text-ink'
										: 'text-ink-muted hover:bg-surface-subtle'}"
								>
									Light
								</button>
								<button
									type="button"
									onclick={() => selectThemeMode("dark")}
									class="px-2.5 py-1 text-[13px] font-extrabold border-l border-edge transition-colors {$themeMode ===
									'dark'
										? 'bg-present text-ink'
										: 'text-ink-muted hover:bg-surface-subtle'}"
								>
									Dark
								</button>
							</div>
						</div>

						{#if $resolvedTheme === 'dark'}
							<div
								transition:slide={{ duration: 150, easing: cubicOut }}
								class="pt-2.5  space-y-2"
							>
								<div
									class="grid grid-cols-3 rounded-xl border border-edge bg-surface overflow-hidden"
									role="radiogroup"
									aria-label="Dark palette"
								>
									{#each DARK_PALETTE_OPTIONS as option, i}
										<button
											type="button"
											role="radio"
											aria-checked={$darkPalette === option.id}
											onclick={() => selectDarkPalette(option.id)}
											class="inline-flex items-center justify-center gap-1.5 px-2 py-1.5 text-[13px] font-extrabold transition-colors {i > 0
												? 'border-l border-edge'
												: ''} {$darkPalette === option.id
												? 'bg-present text-ink'
												: 'text-ink-muted hover:bg-surface-subtle'}"
										>
											<span
												class="w-2.5 h-2.5 rounded-full border border-ink-subtle shrink-0"
												style="background-color: {option.previewColor};"
												aria-hidden="true"
											></span>
											<span>{option.label}</span>
										</button>
									{/each}
								</div>
							</div>
						{/if}
					</div>

					<label
						class="paper-card-sm p-3.5 flex items-center justify-between gap-3 cursor-pointer bg-surface-muted"
					>
						<div>
							<p class="text-[13.5px] font-extrabold text-ink">
								Compact Timetable
							</p>
						</div>
						<ToggleSwitch
							checked={$userPreferences.compactMode}
							onChange={(next) => updateField("compactMode", next)}
							ariaLabel="Compact Timetable"
						/>
					</label>
				</div>
			</section>

			<section class="space-y-2.5 pt-1">
				<h3
					class="text-xs font-extrabold uppercase tracking-wider text-ink-subtle px-0.5"
				>
					Interactions
				</h3>
				<div class="space-y-2.5">
					<label
						class="paper-card-sm p-3.5 flex items-center justify-between gap-3 cursor-pointer bg-surface-muted"
					>
						<div>
							<p class="text-[13.5px] font-extrabold text-ink">
								Swipe action in today's classes
							</p>
						</div>
						<ToggleSwitch
							checked={$userPreferences.todaySwipeAction}
							onChange={(next) => updateField("todaySwipeAction", next)}
							ariaLabel="Today's Classes Card Swipe"
						/>
					</label>

					<HapticsSettings
						onModalOpenChange={(open) => (hapticModalOpen = open)}
					/>
				</div>
			</section>

			<LocationAutoAttendanceSection
				{courses}
				presets={locationPresets}
				{customZones}
				{courseZoneMap}
				{locationsLoading}
				{locationsError}
				{active}
				onZoneFormOpenChange={(open) => (zoneFormOpen = open)}
				{onEnsureLocations}
				{onPersist}
				onCreateLocationZone={(input) => onCreateLocationZone?.(input)}
				onUpdateLocationZone={(zoneId, input) => onUpdateLocationZone?.(zoneId, input)}
				onDeleteLocationZone={(zoneId) => onDeleteLocationZone?.(zoneId)}
				onToggleCourseZone={(courseId, zoneId) => onToggleCourseZone?.(courseId, zoneId)}
			/>

			<section class="space-y-2.5 pt-1">
				<h3
					class="text-xs font-extrabold uppercase tracking-wider text-ink-subtle px-0.5"
				>
					Account
				</h3>
				<div class="space-y-2">
					<a
						href="/privacy"
						class="paper-card-sm p-3.5 flex items-center justify-between gap-3 bg-surface-muted hover:bg-surface-muted-hover transition-colors"
					>
						<p class="text-[13.5px] font-extrabold text-ink">
							Privacy Policy
						</p>
						<ArrowUpRight class="w-4 h-4 text-ink-secondary shrink-0" />
					</a>

					<div class="paper-card-sm bg-surface-muted overflow-hidden">
						<button
							type="button"
							aria-expanded={deleteAccountExpanded}
							onclick={() => (deleteAccountExpanded = !deleteAccountExpanded)}
							class="w-full p-3.5 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-surface-muted-hover transition-colors"
						>
							<p class="text-[13.5px] font-extrabold text-ink">
								Delete Account
							</p>
							<ChevronDown
								class="w-4 h-4 text-ink-secondary shrink-0 transition-transform duration-150 {deleteAccountExpanded
									? 'rotate-180'
									: ''}"
							/>
						</button>

						{#if deleteAccountExpanded}
							<div
								transition:slide={{ duration: 150, easing: cubicOut }}
								class="px-3.5 pb-3.5 pt-2.5 border-t border-dashed border-edge-subtle flex items-center justify-between gap-3"
							>
								<p class="text-xs text-ink-muted leading-snug min-w-0">
									Permanently deletes your account, semesters, courses, timetable, attendance history, notes, and saved locations. This cannot be undone.
								</p>
								<button
									type="button"
									onclick={() => {
										deleteConfirmText = "";
										deleteError = null;
										showDeleteConfirmModal = true;
									}}
									class="paper-btn px-3 py-1.5 rounded-xl bg-absent hover:bg-absent-hover text-[13px] font-extrabold text-absent-ink inline-flex items-center gap-1.5 shrink-0"
								>
									<Trash2 class="w-3.5 h-3.5" />
									Delete
								</button>
							</div>
						{/if}
					</div>
				</div>
			</section>
	</div>
{/snippet}

{#if embedded}
	<section class="space-y-4 w-full max-w-xl mx-auto">
		<div class="flex items-center justify-between gap-2 px-0.5">
			<h2 class="text-lg font-extrabold tracking-tight text-ink leading-tight">
				Settings
			</h2>
		</div>
		{@render settingsSections()}
	</section>
{:else}
	<div
		use:portal
		use:lockScroll
		data-blocks-global-undo
		transition:fade={{ duration: 160 }}
		class="modal-backdrop modal-backdrop-full fixed inset-0 z-[10000] bg-backdrop backdrop-blur-[1px] flex items-center justify-center overflow-hidden overscroll-contain"
		onclick={(e) => {
			if (
				e.target === e.currentTarget &&
				!showDeleteConfirmModal &&
				!hapticModalOpen &&
				!historyModalOpen
			)
				onClose?.();
		}}
		onkeydown={(e) => {
			if (
				e.key === "Escape" &&
				!showDeleteConfirmModal &&
				!hapticModalOpen &&
				!historyModalOpen
			)
				onClose?.();
		}}
		role="dialog"
		aria-modal="true"
		tabindex="-1"
	>
		<div
			use:modalSwipeClose={{
				onClose: () => onClose?.(),
				enabled: !showDeleteConfirmModal && !hapticModalOpen && !historyModalOpen,
			}}
			in:scale={{
				start: 0.94,
				duration: 200,
				opacity: 0,
				easing: cubicOut,
			}}
			out:modalExitTransition
			class="modal-card modal-card-full paper-card w-full max-w-md bg-surface-raised p-5 sm:p-6 overflow-hidden"
		>
			<div
				data-modal-titlebar
				class="shrink-0 flex items-center justify-between gap-2 pb-3 border-b border-dashed border-edge-subtle"
			>
				<div class="flex items-center gap-2">
					<h2 class="text-lg font-extrabold text-ink">Settings</h2>
				</div>
				<div class="flex items-center gap-1.5 shrink-0">
					{@render locationHistoryBar()}
					<button
						type="button"
						onclick={() => onClose?.()}
						class="paper-btn p-1.5 rounded-xl bg-surface hover:bg-surface-subtle-hover"
						aria-label="Close settings"
					>
						<X class="w-4 h-4" />
					</button>
				</div>
			</div>

			{@render settingsSections()}

			<div
				class="shrink-0 flex items-center justify-end pt-3 border-t border-dashed border-edge-subtle"
			>
				<button
					type="button"
					onclick={() => onClose?.()}
					class="paper-btn px-4 py-2 rounded-xl bg-present text-[13.5px] font-extrabold text-ink"
				>
					Done
				</button>
			</div>
		</div>
	</div>
{/if}

{#if showDeleteConfirmModal}
	<div
		use:portal
		use:lockScroll
		transition:fade={{ duration: 160 }}
		class="modal-backdrop fixed inset-0 z-[10005] bg-backdrop backdrop-blur-[1px] flex items-center justify-center overflow-hidden overscroll-contain"
		onclick={(e) => {
			if (e.target === e.currentTarget && !deletingAccount) {
				showDeleteConfirmModal = false;
			}
		}}
		onkeydown={(e) => {
			if (e.key === "Escape" && !deletingAccount) {
				e.stopPropagation();
				showDeleteConfirmModal = false;
			}
		}}
		role="dialog"
		aria-modal="true"
		tabindex="-1"
		aria-labelledby="delete-account-title"
	>
		<div
			transition:scale={{
				start: 0.94,
				duration: 200,
				opacity: 0,
				easing: cubicOut,
			}}
			class="modal-card paper-card w-full max-w-sm bg-surface-raised p-5 space-y-4"
		>
			<div class="flex items-start justify-between gap-3">
				<div class="flex items-start gap-3">
					<div>
						<h3
							id="delete-account-title"
							class="text-base font-extrabold text-ink leading-tight"
						>
							Delete your account? 🥺
						</h3>
						<p class="text-[13px] text-ink-muted mt-1.5 leading-relaxed">
							<strong>This action cannot be undone.</strong>
						</p>
					</div>
				</div>
				<button
					type="button"
					disabled={deletingAccount}
					onclick={() => (showDeleteConfirmModal = false)}
					class="p-1 rounded-lg text-ink-subtle hover:text-ink-hover hover:bg-surface-subtle-hover shrink-0 disabled:opacity-40"
					aria-label="Close delete account dialog"
				>
					<X class="w-4 h-4" />
				</button>
			</div>

			<div class="space-y-1.5">
				<label
					for="delete-account-confirm-input"
					class="block text-[13px] font-bold text-ink-secondary"
				>
					Type &nbsp;
					<span class="font-mono-num font-extrabold text-absent-text">
						{DELETE_CONFIRM_PHRASE}
					</span>
					&nbsp;to confirm:
				</label>
				<input
					id="delete-account-confirm-input"
					type="text"
					bind:value={deleteConfirmText}
					maxlength={50}
					placeholder={DELETE_CONFIRM_PHRASE}
					autocomplete="off"
					spellcheck={false}
					disabled={deletingAccount}
					class="w-full px-3 py-2 rounded-xl border-[1.5px] border-absent-border bg-surface text-[13px] font-bold text-ink"
				/>
			</div>

			{#if deleteError}
				<div
					class="p-2.5 rounded-xl bg-absent-subtle border border-absent-border text-[13px] font-bold text-absent-ink"
				>
					{deleteError}
				</div>
			{/if}

			<div class="flex items-center justify-end gap-2 pt-1">
				<button
					type="button"
					disabled={deletingAccount}
					onclick={() => (showDeleteConfirmModal = false)}
					class="paper-btn px-3.5 py-2 rounded-xl bg-surface hover:bg-surface-muted-hover text-[13px] font-bold text-ink-strong disabled:opacity-40"
				>
					Cancel
				</button>
				<button
					type="button"
					disabled={deletingAccount ||
						deleteConfirmText.trim() !== DELETE_CONFIRM_PHRASE}
					onclick={handleConfirmDeleteAccount}
					class="paper-btn px-4 py-2 rounded-xl bg-absent hover:bg-absent-hover text-[13px] font-extrabold text-absent-ink disabled:opacity-40 disabled:cursor-not-allowed"
				>
					{deletingAccount ? "Deleting..." : "Delete Account"}
				</button>
			</div>
		</div>
	</div>
{/if}
