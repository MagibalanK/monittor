<script lang="ts">
	import { onMount } from "svelte";
	import { slide } from "svelte/transition";
	import { cubicOut } from "svelte/easing";
	import {
		ChevronDown,
		Crosshair,
		Lock,
		Pencil,
		Plus,
		Redo2,
		RefreshCw,
		ShieldCheck,
		Trash2,
		Undo2,
		X,
	} from "lucide-svelte";
	import LocationZoneMapEditor from "./LocationZoneMapEditor.svelte";
	import ToggleSwitch from "./ToggleSwitch.svelte";
	import type { LocationZoneInput } from "$lib/activities/locationActions";
	import {
		DEFAULT_ZONE_RADIUS_METERS,
		MAX_POLYGON_VERTICES,
		MAX_ZONE_RADIUS_METERS,
		MIN_POLYGON_VERTICES,
		MIN_ZONE_RADIUS_METERS,
		clampZoneRadiusMeters,
		computePolygonBounds,
		isValidCoordinates
	} from "$lib/locationPresets";
	import {
		clearLocalProbeLogs,
		getCurrentPositionOnce,
		getLocalProbeLogs,
		getNativePermissionStatus,
		openBatteryOptimizationSettings,
		requestBackgroundLocationPermission,
		requestForegroundLocationPermission,
		requestNotificationPermission,
		type NativePermissionStatus,
		type NativeProbeLogEntry,
	} from "$lib/mobile/autoAttendance";
	import { listenAppResume } from "$lib/mobile/nativeChrome";
	import { isNativeAndroid } from "$lib/mobile/platform";
	import { scheduleNativeAutoAttendanceSync } from "$lib/mobile/syncHelper";
	import type { PreferencePatch } from "$lib/preferences";
	import { userPreferences } from "$lib/stores/preferences";
	import type { CourseDTO, GeoPointDTO, LocationZoneDTO } from "$lib/types";
	import { portal } from "$lib/utils/portal";
	import { lockScroll } from "$lib/utils/scrollLock";

	interface MapDraftSnapshot {
		mode: "polygon" | "circle";
		polygon: GeoPointDTO[];
		latText: string;
		lngText: string;
		radius: number;
	}

	let {
		courses = [],
		presets = [],
		customZones = [],
		courseZoneMap = {},
		locationsLoading = false,
		locationsError = null,
		active = true,
		onZoneFormOpenChange,
		onEnsureLocations,
		onPersist,
		onCreateLocationZone,
		onUpdateLocationZone,
		onDeleteLocationZone,
		onToggleCourseZone,
	}: {
		courses?: CourseDTO[];
		presets?: LocationZoneDTO[];
		customZones?: LocationZoneDTO[];
		courseZoneMap?: Record<string, string[]>;
		locationsLoading?: boolean;
		locationsError?: string | null;
		active?: boolean;
		onZoneFormOpenChange?: (open: boolean) => void;
		onEnsureLocations?: () => void;
		onPersist: (patch: PreferencePatch) => void;
		onCreateLocationZone: (input: LocationZoneInput) => void;
		onUpdateLocationZone: (zoneId: string, input: LocationZoneInput) => void;
		onDeleteLocationZone: (zoneId: string) => void;
		onToggleCourseZone: (courseId: string, zoneId: string) => void;
	} = $props();

	const nativeAndroid = $derived(isNativeAndroid());

	let permissionStatus = $state<NativePermissionStatus | null>(null);
	let showDisclosureModal = $state(false);
	let disclosureBusy = $state(false);

	let showZoneForm = $state(false);
	let editingZoneId = $state<string | null>(null);
	let zoneMode = $state<"polygon" | "circle">("polygon");
	let zoneName = $state("");
	let zoneLatText = $state("");
	let zoneLngText = $state("");
	let zoneRadius = $state(DEFAULT_ZONE_RADIUS_METERS);
	let zonePolygon = $state<GeoPointDTO[]>([]);
	let showManualCoords = $state(false);
	let previewZoneId = $state<string | null>(null);
	let zoneMapRef = $state<{ centerOn: (lat: number, lng: number, zoom?: number) => void } | null>(null);
	let gpsCapturing = $state(false);
	let zoneError = $state<string | null>(null);

	let draftUndoStack = $state<MapDraftSnapshot[]>([]);
	let draftRedoStack = $state<MapDraftSnapshot[]>([]);
	let pendingRadiusOrigin = $state<MapDraftSnapshot | null>(null);
	let pendingCoordOrigin = $state<MapDraftSnapshot | null>(null);

	let showSubjectLocations = $state(false);
	let showLogs = $state(false);
	let probeLogs = $state<NativeProbeLogEntry[]>([]);
	let logsLoading = $state(false);

	const allZones = $derived([...presets, ...customZones]);
	const visibleCourses = $derived(courses.filter((c) => !c.hidden));
	const hasAllRequiredPermissions = $derived(
		permissionStatus !== null &&
			permissionStatus.foregroundLocation &&
			permissionStatus.backgroundLocation &&
			permissionStatus.notifications &&
			permissionStatus.ignoringBatteryOptimizations,
	);
	const canClearDraft = $derived(
		zoneMode === "polygon"
			? zonePolygon.length > 0
			: Boolean(zoneLatText.trim() || zoneLngText.trim()),
	);

	$effect(() => {
		onZoneFormOpenChange?.(showZoneForm);
	});

	function snapshotDraft(): MapDraftSnapshot {
		return {
			mode: zoneMode,
			polygon: zonePolygon.map((p) => ({ ...p })),
			latText: zoneLatText,
			lngText: zoneLngText,
			radius: zoneRadius,
		};
	}

	function draftsEqual(a: MapDraftSnapshot, b: MapDraftSnapshot): boolean {
		if (
			a.mode !== b.mode ||
			a.latText !== b.latText ||
			a.lngText !== b.lngText ||
			a.radius !== b.radius ||
			a.polygon.length !== b.polygon.length
		) {
			return false;
		}
		return a.polygon.every(
			(pt, idx) =>
				pt.latitude === b.polygon[idx].latitude &&
				pt.longitude === b.polygon[idx].longitude,
		);
	}

	function applyDraftSnapshot(snapshot: MapDraftSnapshot) {
		zoneMode = snapshot.mode;
		zonePolygon = snapshot.polygon.map((p) => ({ ...p }));
		zoneLatText = snapshot.latText;
		zoneLngText = snapshot.lngText;
		zoneRadius = snapshot.radius;
		zoneError = null;
	}

	function commitDraftChange(before: MapDraftSnapshot) {
		if (draftsEqual(before, snapshotDraft())) return;
		draftUndoStack = [...draftUndoStack, before];
		draftRedoStack = [];
	}

	function resetDraftHistory() {
		draftUndoStack = [];
		draftRedoStack = [];
		pendingRadiusOrigin = null;
		pendingCoordOrigin = null;
	}

	function handleDraftUndo() {
		if (draftUndoStack.length === 0) return;
		const prev = draftUndoStack[draftUndoStack.length - 1];
		draftUndoStack = draftUndoStack.slice(0, -1);
		draftRedoStack = [...draftRedoStack, snapshotDraft()];
		applyDraftSnapshot(prev);
	}

	function handleDraftRedo() {
		if (draftRedoStack.length === 0) return;
		const next = draftRedoStack[draftRedoStack.length - 1];
		draftRedoStack = draftRedoStack.slice(0, -1);
		draftUndoStack = [...draftUndoStack, snapshotDraft()];
		applyDraftSnapshot(next);
	}

	function handleClearDraft() {
		const before = snapshotDraft();
		if (zoneMode === "polygon") {
			zonePolygon = [];
		} else {
			zoneLatText = "";
			zoneLngText = "";
		}
		zoneError = null;
		commitDraftChange(before);
	}

	onMount(() => {
		onEnsureLocations?.();
		if (nativeAndroid) {
			void refreshPermissions();
			return listenAppResume(() => {
				if (active) {
					void refreshPermissions();
				}
			});
		}
	});

	$effect(() => {
		if (nativeAndroid && active) {
			void refreshPermissions();
		}
	});

	async function refreshPermissions() {
		if (!nativeAndroid) return;
		permissionStatus = await getNativePermissionStatus();
	}

	async function handleToggleAutoAttendance(next: boolean) {
		if (!next) {
			onPersist({ autoAttendanceEnabled: false });
			scheduleNativeAutoAttendanceSync(150);
			return;
		}

		if (nativeAndroid) {
			const perms = await getNativePermissionStatus();
			permissionStatus = perms;
			if (!perms?.foregroundLocation || !perms?.backgroundLocation) {
				showDisclosureModal = true;
				return;
			}
		}

		onPersist({ autoAttendanceEnabled: true });
		scheduleNativeAutoAttendanceSync(150);
	}

	async function handleAcceptDisclosure() {
		disclosureBusy = true;
		try {
			let fg = permissionStatus?.foregroundLocation ?? false;
			if (!fg) {
				fg = await requestForegroundLocationPermission();
			}
			if (fg) {
				const bg = await requestBackgroundLocationPermission();
				if (bg) {
					await requestNotificationPermission().catch(() => false);
				}
			}
			await refreshPermissions();
			onPersist({ autoAttendanceEnabled: true });
			scheduleNativeAutoAttendanceSync(150);
			showDisclosureModal = false;
		} finally {
			disclosureBusy = false;
		}
	}

	function openAddZone() {
		previewZoneId = null;
		editingZoneId = null;
		zoneMode = "polygon";
		zoneName = "";
		zoneLatText = "";
		zoneLngText = "";
		zoneRadius = DEFAULT_ZONE_RADIUS_METERS;
		zonePolygon = [];
		showManualCoords = false;
		zoneError = null;
		resetDraftHistory();
		showZoneForm = true;
	}

	function openEditZone(zone: LocationZoneDTO) {
		if (!zone.editable) return;
		previewZoneId = null;
		editingZoneId = zone.id;
		zoneName = zone.name;
		zoneLatText = String(zone.latitude);
		zoneLngText = String(zone.longitude);
		zoneRadius = zone.radiusMeters;
		zonePolygon = zone.polygon ? zone.polygon.map((p) => ({ ...p })) : [];
		zoneMode = zonePolygon.length >= MIN_POLYGON_VERTICES ? "polygon" : "circle";
		showManualCoords = false;
		zoneError = null;
		resetDraftHistory();
		showZoneForm = true;
	}

	function parseNullableCoord(text: string): number | null {
		if (!text.trim()) return null;
		const num = Number(text);
		return Number.isFinite(num) ? num : null;
	}

	const parsedCircleLat = $derived(parseNullableCoord(zoneLatText));
	const parsedCircleLng = $derived(parseNullableCoord(zoneLngText));
	const previewZone = $derived(
		previewZoneId ? (allZones.find((z) => z.id === previewZoneId) ?? null) : null,
	);

	async function handleCaptureCurrentGps() {
		gpsCapturing = true;
		zoneError = null;
		try {
			const fix = await getCurrentPositionOnce();
			const before = snapshotDraft();
			if (zoneMode === "polygon") {
				if (zonePolygon.length >= MAX_POLYGON_VERTICES) {
					zoneError = `Maximum ${MAX_POLYGON_VERTICES} corners reached.`;
					return;
				}
				zonePolygon = [
					...zonePolygon,
					{
						latitude: Number(fix.latitude.toFixed(6)),
						longitude: Number(fix.longitude.toFixed(6)),
					},
				];
				zoneMapRef?.centerOn(fix.latitude, fix.longitude, 19);
			} else {
				zoneLatText = fix.latitude.toFixed(6);
				zoneLngText = fix.longitude.toFixed(6);
				zoneMapRef?.centerOn(fix.latitude, fix.longitude, 18);
			}
			commitDraftChange(before);
		} catch (err) {
			zoneError =
				err instanceof Error ? err.message : "Could not capture current GPS.";
		} finally {
			gpsCapturing = false;
		}
	}

	function handleSaveZone(e: SubmitEvent) {
		e.preventDefault();

		const trimmedName = zoneName.trim();
		if (!trimmedName) {
			zoneError = "Enter a name for this location.";
			return;
		}

		let latitude: number;
		let longitude: number;
		let radiusMeters: number;
		let polygonPayload: GeoPointDTO[] | null = null;

		if (zoneMode === "polygon") {
			if (zonePolygon.length < MIN_POLYGON_VERTICES) {
				zoneError = `Tap at least ${MIN_POLYGON_VERTICES} corners on the map to form a boundary.`;
				return;
			}
			const bounds = computePolygonBounds(zonePolygon);
			latitude = bounds.latitude;
			longitude = bounds.longitude;
			radiusMeters = bounds.radiusMeters;
			polygonPayload = zonePolygon;
		} else {
			latitude = Number(zoneLatText);
			longitude = Number(zoneLngText);
			radiusMeters = clampZoneRadiusMeters(Number(zoneRadius) || DEFAULT_ZONE_RADIUS_METERS);

			if (!isValidCoordinates(latitude, longitude)) {
				zoneError = "Tap on the map or enter valid latitude & longitude.";
				return;
			}
		}

		zoneError = null;
		const payload: LocationZoneInput = {
			name: trimmedName,
			latitude,
			longitude,
			radiusMeters,
			polygon: polygonPayload,
		};

		if (editingZoneId) {
			onUpdateLocationZone(editingZoneId, payload);
		} else {
			onCreateLocationZone(payload);
		}
		showZoneForm = false;
	}

	function handleDeleteZone(zone: LocationZoneDTO) {
		if (!zone.deletable) return;
		if (previewZoneId === zone.id) previewZoneId = null;
		if (editingZoneId === zone.id) showZoneForm = false;
		onDeleteLocationZone(zone.id);
	}

	function toggleCourseZone(courseId: string, zoneId: string) {
		onToggleCourseZone(courseId, zoneId);
	}

	async function toggleLogsView() {
		showLogs = !showLogs;
		if (showLogs && nativeAndroid) {
			logsLoading = true;
			probeLogs = await getLocalProbeLogs();
			logsLoading = false;
		}
	}

	async function handleClearLogs() {
		await clearLocalProbeLogs();
		probeLogs = [];
	}
</script>

<svelte:window
	onkeydown={(e) => {
		if (showDisclosureModal && e.key === "Escape") {
			e.stopPropagation();
			e.stopImmediatePropagation();
			if (!disclosureBusy) showDisclosureModal = false;
			return;
		}
		if (!showZoneForm) return;
		if (
			typeof document !== "undefined" &&
			document.querySelector("[data-undo-history-modal]")
		) {
			return;
		}
		if (e.key === "Escape") {
			e.stopPropagation();
			e.stopImmediatePropagation();
			showZoneForm = false;
			return;
		}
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
				if (draftUndoStack.length > 0) {
					e.preventDefault();
					e.stopPropagation();
					e.stopImmediatePropagation();
					handleDraftUndo();
				}
			} else if (
				(e.key.toLowerCase() === "z" && e.shiftKey) ||
				(e.key.toLowerCase() === "y" && !e.shiftKey)
			) {
				if (draftRedoStack.length > 0) {
					e.preventDefault();
					e.stopPropagation();
					e.stopImmediatePropagation();
					handleDraftRedo();
				}
			}
		}
	}}
/>

<section class="space-y-2.5 pt-1">
	<div class="flex items-center justify-between gap-2 px-0.5">
		<h3 class="text-xs font-extrabold uppercase tracking-wider text-ink-subtle">
			Auto Attendance
		</h3>
		{#if !nativeAndroid}
			<span class="text-[11px] font-bold text-ink-muted">Android App Feature</span>
		{/if}
	</div>

	<div class="space-y-2.5">
		<label
			class="paper-card-sm p-3.5 flex items-center justify-between gap-3 cursor-pointer bg-surface-muted"
		>
			<div class="min-w-0">
				<p class="text-[13.5px] font-extrabold text-ink">
					Auto-mark by location
				</p>
			</div>
			<ToggleSwitch
				checked={$userPreferences.autoAttendanceEnabled}
				onChange={(next) => void handleToggleAutoAttendance(next)}
				ariaLabel="Auto-mark attendance by location"
			/>
		</label>

		{#if $userPreferences.autoAttendanceEnabled}
			<div transition:slide={{ duration: 150, easing: cubicOut }} class="space-y-2.5">
				<label
					class="paper-card-sm p-3.5 flex items-center justify-between gap-3 cursor-pointer bg-surface-muted"
				>
					<div class="min-w-0">
						<p class="text-[13.5px] font-extrabold text-ink">
							Mark Absent if not detected
						</p>
					</div>
					<ToggleSwitch
						checked={$userPreferences.autoMarkAbsentOnMiss}
						onChange={(next) => {
							onPersist({ autoMarkAbsentOnMiss: next });
							scheduleNativeAutoAttendanceSync(150);
						}}
						ariaLabel="Mark Absent if not detected"
					/>
				</label>

				{#if nativeAndroid && permissionStatus && !hasAllRequiredPermissions}
					{@const hasLocation =
						permissionStatus.foregroundLocation &&
						permissionStatus.backgroundLocation}
					{@const hasBattery = permissionStatus.ignoringBatteryOptimizations}
					{@const hasNotifications = permissionStatus.notifications}
					<div class="space-y-2.5 px-0.5 py-1">
						<div class="flex items-center justify-between gap-2">
							<span class="text-[13px] font-extrabold text-ink inline-flex items-center gap-1.5">
								<ShieldCheck class="w-4 h-4 text-ink-muted" />
								Android Permissions
							</span>
							<button
								type="button"
								onclick={() => void refreshPermissions()}
								class="text-xs font-bold text-ink-muted hover:text-ink inline-flex items-center gap-1"
							>
								<RefreshCw class="w-3 h-3" /> Check
							</button>
						</div>

						{#if !hasLocation || !hasBattery}
							<p class="text-[11.5px] font-semibold text-od-text leading-snug">
								Auto-attendance won't work reliably unless Background location is allowed and Battery restriction is disabled.
							</p>
						{/if}

						<div class="space-y-2">
							<div class="flex items-center justify-between gap-3">
								<span class="text-[13px] font-bold text-ink">
									Background location
								</span>
								{#if !hasLocation}
									<button
										type="button"
										onclick={() => (showDisclosureModal = true)}
										class="paper-btn px-3 py-1 rounded-lg bg-surface text-ink text-[11.5px] font-bold shrink-0"
									>
										Enable
									</button>
								{:else}
									<span class="text-[11.5px] font-bold text-ink-muted shrink-0">
										Enabled ✓
									</span>
								{/if}
							</div>

							<div class="flex items-center justify-between gap-3">
								<span class="text-[13px] font-bold text-ink">
									Unrestricted battery
								</span>
								{#if !hasBattery}
									<button
										type="button"
										onclick={() => void openBatteryOptimizationSettings()}
										class="paper-btn px-3 py-1 rounded-lg bg-surface text-ink text-[11.5px] font-bold shrink-0"
									>
										Enable
									</button>
								{:else}
									<span class="text-[11.5px] font-bold text-ink-muted shrink-0">
										Enabled ✓
									</span>
								{/if}
							</div>

							<div class="flex items-center justify-between gap-3">
								<span class="text-[13px] font-bold text-ink">
									Notifications
								</span>
								{#if !hasNotifications}
									<button
										type="button"
										onclick={() =>
											void requestNotificationPermission().then(refreshPermissions)}
										class="paper-btn px-3 py-1 rounded-lg bg-surface text-ink text-[11.5px] font-bold shrink-0"
									>
										Enable
									</button>
								{:else}
									<span class="text-[11.5px] font-bold text-ink-muted shrink-0">
										Enabled ✓
									</span>
								{/if}
							</div>
						</div>
					</div>
				{/if}

				<!-- Saved Locations -->
				<div class="paper-card-sm bg-surface-muted overflow-hidden">
					<div class="px-3.5 py-3 flex items-center justify-between gap-2">
						<p class="text-[13.5px] font-extrabold text-ink">
							Locations
						</p>
						<button
							type="button"
							onclick={openAddZone}
							class="paper-btn px-2.5 py-1 rounded-lg bg-surface hover:bg-surface-subtle-hover text-xs font-extrabold text-ink inline-flex items-center gap-1"
						>
							<Plus class="w-3.5 h-3.5" />
							Add
						</button>
					</div>

					{#if locationsLoading}
						<p class="px-3.5 py-3 border-t border-dashed border-edge-subtle text-xs text-ink-muted">Loading locations…</p>
					{:else if locationsError}
						<p class="px-3.5 py-3 border-t border-dashed border-edge-subtle text-xs font-bold text-absent-text">{locationsError}</p>
					{:else if allZones.length === 0}
						<p class="px-3.5 py-3 border-t border-dashed border-edge-subtle text-xs text-ink-muted">
							No locations added yet. Tap <strong>Add</strong> to save a classroom or campus zone.
						</p>
					{:else}
						<div>
							{#each allZones as zone (zone.id)}
								{@const isExpanded = previewZone?.id === zone.id}
								<div class="border-t border-dashed border-edge-subtle">
									<div
										class="flex items-center gap-1.5 px-3.5 py-2.5 transition-colors hover:bg-surface-muted-hover"
									>
										<button
											type="button"
											onclick={() =>
												(previewZoneId = isExpanded ? null : zone.id)}
											aria-expanded={isExpanded}
											class="flex-1 min-w-0 flex items-center justify-between gap-2 text-left cursor-pointer"
										>
											<span class="text-[13px] font-bold text-ink truncate">
												{zone.name}
											</span>
											{#if zone.isPreset}
												<span
													class="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-surface border border-edge-subtle text-[10.5px] font-extrabold text-ink-muted shrink-0"
												>
													<Lock class="w-2.5 h-2.5" /> NITT
												</span>
											{/if}
										</button>

										{#if zone.editable || zone.deletable}
											<div class="flex items-center gap-1 shrink-0">
												{#if zone.editable}
													<button
														type="button"
														onclick={() => openEditZone(zone)}
														class="p-1.5 rounded-lg text-ink-secondary hover:bg-surface-subtle-hover"
														aria-label="Edit {zone.name}"
													>
														<Pencil class="w-3.5 h-3.5" />
													</button>
												{/if}
												{#if zone.deletable}
													<button
														type="button"
														onclick={() => void handleDeleteZone(zone)}
														class="p-1.5 rounded-lg text-absent-text hover:bg-absent-subtle"
														aria-label="Delete {zone.name}"
													>
														<Trash2 class="w-3.5 h-3.5" />
													</button>
												{/if}
											</div>
										{/if}
									</div>

									{#if isExpanded}
										<div
											transition:slide={{ duration: 150, easing: cubicOut }}
											class="px-3.5 pb-3.5 space-y-1.5"
										>
											<p class="text-[11px] font-mono-num text-ink-muted">
												{#if zone.polygon && zone.polygon.length >= 3}
													Boundary • {zone.polygon.length} corners
												{:else}
													{zone.latitude.toFixed(4)}, {zone.longitude.toFixed(4)} • {zone.radiusMeters}m
												{/if}
											</p>
											<LocationZoneMapEditor
												readonly={true}
												mode={zone.polygon && zone.polygon.length >= 3
													? "polygon"
													: "circle"}
												latitude={zone.latitude}
												longitude={zone.longitude}
												radiusMeters={zone.radiusMeters}
												polygon={zone.polygon ?? []}
												existingZones={allZones}
												focusZoneId={zone.id}
											/>
										</div>
									{/if}
								</div>
							{/each}
						</div>
					{/if}

					{#if showZoneForm}
						<div class="p-3.5 border-t border-dashed border-edge-subtle">
							<form
								onsubmit={handleSaveZone}
								class="p-3 rounded-xl border border-edge bg-surface-raised space-y-2.5"
							>
							<div class="flex items-center justify-between gap-2">
								<p class="text-xs font-extrabold text-ink">
									{editingZoneId ? "Edit Location" : "New Location"}
								</p>
								<button
									type="button"
									onclick={() => (showZoneForm = false)}
									class="p-1 rounded-lg text-ink-muted hover:text-ink"
									aria-label="Close location form"
								>
									<X class="w-3.5 h-3.5" />
								</button>
							</div>

							<input
								type="text"
								bind:value={zoneName}
								maxlength={60}
								placeholder="Name (e.g. CSE Lab 2)"
								class="w-full px-2.5 py-1.5 rounded-lg border border-edge bg-surface text-[13px] font-bold text-ink"
							/>

							<div
								class="grid grid-cols-2 rounded-lg border border-edge bg-surface overflow-hidden"
								role="radiogroup"
								aria-label="Location boundary type"
							>
								<button
									type="button"
									role="radio"
									aria-checked={zoneMode === "polygon"}
									onclick={() => {
										if (zoneMode !== "polygon") {
											const before = snapshotDraft();
											zoneMode = "polygon";
											zoneError = null;
											commitDraftChange(before);
										}
									}}
									class="px-2.5 py-1.5 text-xs font-extrabold transition-colors {zoneMode ===
									'polygon'
										? 'bg-present text-ink'
										: 'text-ink-muted hover:bg-surface-subtle'}"
								>
									Boundary (Polygon)
								</button>
								<button
									type="button"
									role="radio"
									aria-checked={zoneMode === "circle"}
									onclick={() => {
										if (zoneMode !== "circle") {
											const before = snapshotDraft();
											zoneMode = "circle";
											zoneError = null;
											commitDraftChange(before);
										}
									}}
									class="px-2.5 py-1.5 text-xs font-extrabold border-l border-edge transition-colors {zoneMode ===
									'circle'
										? 'bg-present text-ink'
										: 'text-ink-muted hover:bg-surface-subtle'}"
								>
									Radius (Circle)
								</button>
							</div>

							<LocationZoneMapEditor
								bind:this={zoneMapRef}
								mode={zoneMode}
								latitude={parsedCircleLat}
								longitude={parsedCircleLng}
								radiusMeters={zoneRadius}
								polygon={zonePolygon}
								existingZones={allZones}
								focusZoneId={editingZoneId}
								onChangeCircle={(center) => {
									const before = snapshotDraft();
									zoneLatText = center.latitude.toFixed(6);
									zoneLngText = center.longitude.toFixed(6);
									commitDraftChange(before);
								}}
								onChangePolygon={(next) => {
									const before = snapshotDraft();
									zonePolygon = next.slice(0, MAX_POLYGON_VERTICES);
									commitDraftChange(before);
								}}
							/>

							<div class="flex flex-wrap items-center justify-between gap-2">
								<button
									type="button"
									disabled={gpsCapturing}
									onclick={() => void handleCaptureCurrentGps()}
									class="paper-btn px-2.5 py-1.5 rounded-lg bg-surface text-xs font-bold text-ink inline-flex items-center gap-1 disabled:opacity-50"
								>
									<Crosshair class="w-3.5 h-3.5" />
									{#if gpsCapturing}
										Getting GPS…
									{:else if zoneMode === "polygon"}
										Add Corner at GPS
									{:else}
										Use Current Location
									{/if}
								</button>

								<div class="flex items-center gap-1">
									<button
										type="button"
										disabled={draftUndoStack.length === 0}
										onclick={handleDraftUndo}
										class="px-2 py-1 rounded-lg border border-edge bg-surface text-xs font-bold text-ink disabled:opacity-40 inline-flex items-center gap-1"
										title="Undo map edit"
										aria-label="Undo map edit"
									>
										<Undo2 class="w-3 h-3" /> Undo
									</button>
									<button
										type="button"
										disabled={draftRedoStack.length === 0}
										onclick={handleDraftRedo}
										class="px-2 py-1 rounded-lg border border-edge bg-surface text-xs font-bold text-ink disabled:opacity-40 inline-flex items-center gap-1"
										title="Redo map edit"
										aria-label="Redo map edit"
									>
										<Redo2 class="w-3 h-3" /> Redo
									</button>
									<button
										type="button"
										disabled={!canClearDraft}
										onclick={handleClearDraft}
										class="px-2 py-1 rounded-lg border border-edge bg-surface text-xs font-bold text-absent-text disabled:opacity-40"
									>
										Clear
									</button>
								</div>
							</div>

							{#if zoneMode === "circle"}
								<div class="space-y-1.5">
									<label class="text-xs font-bold text-ink-secondary inline-flex items-center gap-1.5">
										<span>Radius</span>
										<input
											type="number"
											min={MIN_ZONE_RADIUS_METERS}
											max={MAX_ZONE_RADIUS_METERS}
											bind:value={zoneRadius}
											onfocus={() => {
												if (!pendingRadiusOrigin) {
													pendingRadiusOrigin = snapshotDraft();
												}
											}}
											onchange={() => {
												if (pendingRadiusOrigin) {
													commitDraftChange(pendingRadiusOrigin);
													pendingRadiusOrigin = null;
												}
											}}
											class="w-16 px-2 py-1 rounded-lg border border-edge bg-surface text-xs font-mono-num text-right text-ink"
										/>
										<span>m</span>
									</label>
									<input
										type="range"
										min={MIN_ZONE_RADIUS_METERS}
										max={MAX_ZONE_RADIUS_METERS}
										step={5}
										bind:value={zoneRadius}
										onpointerdown={() => {
											if (!pendingRadiusOrigin) {
												pendingRadiusOrigin = snapshotDraft();
											}
										}}
										onfocus={() => {
											if (!pendingRadiusOrigin) {
												pendingRadiusOrigin = snapshotDraft();
											}
										}}
										onchange={() => {
											if (pendingRadiusOrigin) {
												commitDraftChange(pendingRadiusOrigin);
												pendingRadiusOrigin = null;
											}
										}}
										class="w-full accent-present-text"
									/>
								</div>
							{/if}

							<div>
								<button
									type="button"
									onclick={() => (showManualCoords = !showManualCoords)}
									class="text-[11.5px] font-bold text-ink-muted hover:text-ink underline underline-offset-2"
								>
									{showManualCoords ? "Hide coordinates" : "Edit coordinates manually"}
								</button>

								{#if showManualCoords}
									{#if zoneMode === "circle"}
										<div class="grid grid-cols-2 gap-2 mt-2">
											<input
												type="number"
												step="any"
												bind:value={zoneLatText}
												onfocus={() => {
													if (!pendingCoordOrigin) {
														pendingCoordOrigin = snapshotDraft();
													}
												}}
												onchange={() => {
													if (pendingCoordOrigin) {
														commitDraftChange(pendingCoordOrigin);
														pendingCoordOrigin = null;
													}
												}}
												placeholder="Latitude"
												class="w-full px-2.5 py-1.5 rounded-lg border border-edge bg-surface text-[12.5px] font-mono-num text-ink"
											/>
											<input
												type="number"
												step="any"
												bind:value={zoneLngText}
												onfocus={() => {
													if (!pendingCoordOrigin) {
														pendingCoordOrigin = snapshotDraft();
													}
												}}
												onchange={() => {
													if (pendingCoordOrigin) {
														commitDraftChange(pendingCoordOrigin);
														pendingCoordOrigin = null;
													}
												}}
												placeholder="Longitude"
												class="w-full px-2.5 py-1.5 rounded-lg border border-edge bg-surface text-[12.5px] font-mono-num text-ink"
											/>
										</div>
									{:else if zonePolygon.length === 0}
										<p class="text-[11.5px] text-ink-muted mt-1.5">
											Tap points on the map or use GPS to add corners.
										</p>
									{:else}
										<div class="max-h-28 overflow-y-auto space-y-1 mt-2">
											{#each zonePolygon as pt, idx (idx)}
												<div class="flex items-center justify-between gap-2 px-2 py-1 rounded-lg bg-surface border border-edge-subtle text-[11px] font-mono-num text-ink">
													<span>#{idx + 1}: {pt.latitude.toFixed(6)}, {pt.longitude.toFixed(6)}</span>
													<button
														type="button"
														onclick={() => {
															const before = snapshotDraft();
															zonePolygon = zonePolygon.filter((_, i) => i !== idx);
															commitDraftChange(before);
														}}
														class="text-absent-text font-bold"
														aria-label="Remove corner {idx + 1}"
													>
														×
													</button>
												</div>
											{/each}
										</div>
									{/if}
								{/if}
							</div>

							{#if zoneError}
								<p class="text-xs font-bold text-absent-text">{zoneError}</p>
							{/if}

							<div class="flex justify-end gap-2">
								<button
									type="button"
									onclick={() => (showZoneForm = false)}
									class="px-2.5 py-1.5 rounded-lg text-xs font-bold text-ink-muted"
								>
									Cancel
								</button>
								<button
									type="submit"
									class="paper-btn px-3 py-1.5 rounded-lg bg-present text-xs font-extrabold text-ink"
								>
									Save Location
								</button>
							</div>
							</form>
						</div>
					{/if}
				</div>

				<!-- Subject -> Locations assignment -->
				{#if visibleCourses.length > 0 && allZones.length > 0}
					<div class="paper-card-sm bg-surface-muted overflow-hidden">
						<button
							type="button"
							onclick={() => (showSubjectLocations = !showSubjectLocations)}
							aria-expanded={showSubjectLocations}
							class="w-full px-3.5 py-3 flex items-center justify-between gap-2 text-left transition-colors hover:bg-surface-muted-hover cursor-pointer"
						>
							<span class="text-[13.5px] font-extrabold text-ink">
								Subject Locations
							</span>
							<ChevronDown
								class="w-4 h-4 text-ink-muted shrink-0 transition-transform duration-150 {showSubjectLocations
									? 'rotate-180'
									: ''}"
							/>
						</button>

						{#if showSubjectLocations}
							<div transition:slide={{ duration: 150, easing: cubicOut }}>
								<p class="px-3.5 pb-2.5 text-[11.5px] text-ink-muted">
									Select one or more locations per subject. Subjects with none are skipped.
								</p>
								{#each visibleCourses as course (course.id)}
									{@const selectedIds = courseZoneMap[course.id] ?? []}
									<div class="px-3.5 py-2.5 border-t border-dashed border-edge-subtle space-y-1.5">
										<p class="text-[13px] font-bold text-ink truncate">
											{course.name}
										</p>
										<div class="flex flex-wrap gap-1.5">
											{#each allZones as zone (zone.id)}
												{@const selected = selectedIds.includes(zone.id)}
												<button
													type="button"
													aria-pressed={selected}
													onclick={() => toggleCourseZone(course.id, zone.id)}
													class="px-2.5 py-1 rounded-lg border text-[11.5px] font-bold transition-colors cursor-pointer {selected
														? 'bg-present border-edge text-ink'
														: 'bg-surface border-edge-subtle text-ink-muted hover:text-ink'}"
												>
													{zone.name}
												</button>
											{/each}
										</div>
									</div>
								{/each}
							</div>
						{/if}
					</div>
				{/if}

				{#if nativeAndroid}
					<div class="paper-card-sm overflow-hidden bg-surface-muted">
						<button
							type="button"
							onclick={() => void toggleLogsView()}
							aria-expanded={showLogs}
							class="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left text-[12.5px] font-extrabold text-ink hover:bg-surface-subtle-hover transition-colors"
						>
							<span>On-Device Check Logs</span>
							<ChevronDown
								class="w-4 h-4 text-ink-muted shrink-0 transition-transform duration-150 {showLogs
									? 'rotate-180'
									: ''}"
							/>
						</button>

						{#if showLogs}
							<div
								transition:slide={{ duration: 160, easing: cubicOut }}
								class="px-3.5 pb-3.5 pt-2 border-t border-dashed border-edge-subtle space-y-2"
							>
								{#if logsLoading}
									<p class="text-xs text-ink-muted">Loading logs…</p>
								{:else if probeLogs.length === 0}
									<p class="text-xs text-ink-muted">
										No location checks recorded on this device yet.
									</p>
								{:else}
									<div class="flex justify-end">
										<button
											type="button"
											onclick={() => void handleClearLogs()}
											class="text-xs font-bold text-absent-text"
										>
											Clear
										</button>
									</div>
									<div class="max-h-40 overflow-y-auto space-y-1.5">
										{#each probeLogs as entry (entry.id)}
											<div class="px-2 py-1.5 rounded-lg bg-surface border border-edge-subtle text-[11px]">
												<div class="flex items-center justify-between gap-2 font-bold text-ink">
													<span class="truncate">{entry.courseName}</span>
													<span>{entry.outcome}</span>
												</div>
												<div class="text-ink-muted font-mono-num">
													{new Date(entry.timestampMs).toLocaleTimeString([], {
														hour: "2-digit",
														minute: "2-digit",
													})}
													{#if entry.zoneName}
														• {entry.zoneName}
													{/if}
													{#if entry.distanceMeters !== null}
														• {Math.round(entry.distanceMeters)}m
													{/if}
													{#if entry.accuracyMeters !== null}
														(±{Math.round(entry.accuracyMeters)}m)
													{/if}
												</div>
											</div>
										{/each}
									</div>
								{/if}
							</div>
						{/if}
					</div>
				{/if}
			</div>
		{/if}
	</div>
</section>

{#if showDisclosureModal}
	<div
		use:portal
		use:lockScroll
		class="modal-backdrop fixed inset-0 z-[10005] bg-backdrop backdrop-blur-[1px] flex items-center justify-center overflow-hidden overscroll-contain"
		role="dialog"
		aria-modal="true"
		aria-labelledby="location-disclosure-title"
	>
		<div class="modal-card paper-card w-full max-w-sm bg-surface-raised p-5 space-y-4">
			<div class="space-y-1.5">
				<h3
					id="location-disclosure-title"
					class="text-lg font-semibold text-ink"
				>
					Location Access for Auto-Attendance
				</h3>
				<p class="text-[13px] text-ink-secondary leading-relaxed">
					Monittor checks your device location in the background{" "}
					<strong>only during your scheduled class hours</strong>{" "}
					to verify whether you are inside your selected classroom or campus zone and mark attendance automatically.
				</p>
				<p class="text-[12.5px] text-ink-muted leading-relaxed">
					Live GPS readings stay <strong>100% on this device</strong> and are never uploaded or shared. You can turn this off anytime and still track attendance manually.
					{" "}
					<a
						href="/privacy"
						class="font-bold text-ink-secondary hover:text-ink underline underline-offset-2"
					>
						Privacy Policy
					</a>
				</p>
			</div>

			<div class="flex items-center justify-end gap-2">
				<button
					type="button"
					disabled={disclosureBusy}
					onclick={() => (showDisclosureModal = false)}
					class="paper-btn px-3.5 py-2 rounded-xl bg-surface text-[13px] font-bold text-ink-strong"
				>
					Not Now
				</button>
				<button
					type="button"
					disabled={disclosureBusy}
					onclick={() => void handleAcceptDisclosure()}
					class="paper-btn px-4 py-2 rounded-xl bg-present text-[13px] font-extrabold text-ink"
				>
					{disclosureBusy ? "Requesting…" : "Allow"}
				</button>
			</div>
		</div>
	</div>
{/if}
