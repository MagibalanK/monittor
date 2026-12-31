<script lang="ts">
	import { goto, invalidateAll, replaceState } from "$app/navigation";
	import { page } from "$app/stores";
	import { onMount, untrack } from "svelte";
	import { ArrowDownToLine, ArrowLeftRight, Globe, PlusCircle } from "lucide-svelte";
	import { createDashboardSessionController } from "$lib/dashboard/sessionController";
	import { logoutMobileSession } from "$lib/mobile/auth";
	import {
		consumeNativeWidgetDataDirty,
		consumePendingNativeNavTab,
	} from "$lib/mobile/autoAttendance";
	import {
		buildTodayWidgetSnapshot,
		scheduleNativeTodayWidgetSync,
	} from "$lib/mobile/widgetSync";
	import { listenAppResume } from "$lib/mobile/nativeChrome";
	import {
		hasCompletedAndroidOnboarding,
		markAndroidOnboardingCompleted,
	} from "$lib/mobile/onboarding";
	import { isNativeAndroid } from "$lib/mobile/platform";
	import { scheduleNativeAutoAttendanceSync } from "$lib/mobile/syncHelper";
	import type { PageData } from "./$types";
	import {
		ApiError,
		addCompScheduleApi,
		createCourseApi,
		duplicateSemesterApi,
		importCoursesApi,
		createSemesterApi,
		deleteAccountApi,
		deleteCourseApi,
		deleteSemesterApi,
		fetchLocationsApi,
		fetchMobileBootstrapApi,
		fetchMobileStatsApi,
		fetchSemesterDataApi,
		fetchSemesterSyncVersionApi,
		joinSemesterApi,
		undoTodayApi,
		updateCourseApi,
		updateCoursePreferencesApi,
		updatePreferencesApi,
		updateSemesterApi,
		uploadTimetableImageApi,
	} from "$lib/api/client";
	import {
		clearMobileSessionToken,
		patchCachedMobileSemesterMeta,
		saveCachedMobileBootstrap,
		saveCachedMobileUser,
		updateCachedMobileDashboard,
		type MobileBootstrapPayload,
	} from "$lib/mobile/platform";
	import { saveCachedTimetableImage } from "$lib/mobile/timetableImageCache";
	import type { CompressedTimetableImage } from "$lib/utils/imageCompression";
	import { createClientActivitiesAdapter } from "$lib/activities/client";
	import { createDayActions } from "$lib/activities/dayActions";
	import { createLocationActions } from "$lib/activities/locationActions";
	import { createSlotActions } from "$lib/activities/slotActions";
	import { NITT_LOCATION_PRESETS } from "$lib/locationPresets";
	import {
		attendanceSaveKey,
		courseSaveKey,
		noteSaveKey,
		scheduleSaveKey,
		semesterSaveKeys,
	} from "$lib/activities/key";
	import { describeActivity } from "$lib/activities/describe";
	import { getJumpSteps } from "$lib/activities/timeline";
	import ActivityToast from "$lib/components/ActivityToast.svelte";
	import AddHolidaysModal from "$lib/components/AddHolidaysModal.svelte";
	import AndroidOnboarding from "$lib/components/AndroidOnboarding.svelte";
	import AttendanceDonut from "$lib/components/AttendanceDonut.svelte";
	import BottomNavBar from "$lib/components/BottomNavBar.svelte";
	import CourseDetailModal from "$lib/components/CourseDetailModal.svelte";
	import CourseFormModal from "$lib/components/CourseFormModal.svelte";
	import DashboardSkeleton from "$lib/components/DashboardSkeleton.svelte";
	import ImportCoursesModal from "$lib/components/ImportCoursesModal.svelte";
	import NotesModal from "$lib/components/NotesModal.svelte";
	import PreferencesModal from "$lib/components/PreferencesModal.svelte";
	import PwaInstallBanner from "$lib/components/PwaInstallBanner.svelte";
	import SaveStatusPopup from "$lib/components/SaveStatusPopup.svelte";
	import SemesterModal from "$lib/components/SemesterModal.svelte";
	import SharedStatsPanel from "$lib/components/SharedStatsPanel.svelte";
	import { createSharedSemesterSync } from "$lib/components/sharedSemesterSync";
	import { tabSwipe } from "$lib/components/tabSwipe";
	import SwipeActionGuide from "$lib/components/SwipeActionGuide.svelte";
	import TimetableImageCard from "$lib/components/TimetableImageCard.svelte";
	import TimetableMatrix from "$lib/components/TimetableMatrix.svelte";
	import TodayClasses from "$lib/components/TodayClasses.svelte";
	import TopHeader from "$lib/components/TopHeader.svelte";
	import { beginTopLoading } from "$lib/components/topLoadingBar";
	import UndoHistoryModal from "$lib/components/UndoHistoryModal.svelte";
	import UndoTodayConfirmModal from "$lib/components/UndoTodayConfirmModal.svelte";
	import { activityHistory, getLocalDayStartIso } from "$lib/stores/history";
	import { showActivityToast } from "$lib/stores/activityToast";
	import {
		resetGestureGuides,
		setModalBlocked,
		setTouchEligible,
	} from "$lib/stores/gestureGuide";
	import { isTouchScreen } from "$lib/stores/inputMode";
	import {
		isCompactNav,
		resolveVisibleMobileNavTab,
		type MobileNavTab,
	} from "$lib/stores/layoutMode";
	import type { SharedSemesterStatsDTO } from "$lib/utils/sharedStats";
	import { clientPreferences } from "$lib/preferences/client";
	import { syncDashboardPwaState } from "$lib/pwa/installPromptStore";
	import { userPreferences } from "$lib/stores/preferences";
	import { enqueueDbSave, saveStatus } from "$lib/stores/saveStatus";
	import type {
		AttendanceRecordDTO,
		AuthUser,
		ClassNoteDTO,
		CourseDTO,
		DashboardPayload,
		DayNoteDTO,
		LocationZoneDTO,
		RawCourseDTO,
		ScheduleSlotDTO,
		SemesterDTO,
		SharedCancellationDTO,
	} from "$lib/types";
	import type { UndoableActivity } from "$lib/types/history";
	import type { DayOfWeek } from "$lib/utils/calculations";
	import {
		computeDashboardView,
		resolveDefaultWeekAnchorIso,
	} from "$lib/utils/dashboardEngine";
	import {
		addDaysIso,
		formatDateDDMMYYYY,
		getWeekStartMonday,
	} from "$lib/utils/dates";
	import type { HolidayTarget } from "$lib/utils/holidays";
	import {
		canEditCourseShared,
		isSemesterOwner,
	} from "$lib/utils/sharedSemester";

	type DashboardPageData = Omit<PageData, "dashboard"> & {
		dashboard: PageData["dashboard"] | DashboardPayload | null;
		hasCachedDashboard?: boolean;
		bootstrapPromise?: Promise<MobileBootstrapPayload>;
	};

	let { data }: { data: DashboardPageData } = $props();

	const userId = untrack(() => data.user.id);
	const initialCachedDashboard = untrack(() =>
		data.hasCachedDashboard &&
		data.dashboard &&
		!(data.dashboard instanceof Promise)
			? data.dashboard
			: null,
	);

	// Local state initialized immediately with cached snapshot (if any) or date defaults.
	let mobileUser = $state<AuthUser>(untrack(() => data.user));
	let mobileIsAdmin = $state<boolean>(untrack(() => data.isAdmin));
	let dashboardReady = $state(initialCachedDashboard !== null);
	let dashboardError = $state<string | null>(null);
	let semesters = $state<SemesterDTO[]>(
		initialCachedDashboard?.semesters ?? [],
	);
	let activeSemesterId = $state<string | null>(
		initialCachedDashboard?.activeSemesterId ?? null,
	);
	let rawCourses = $state<RawCourseDTO[]>(
		initialCachedDashboard?.rawCourses ?? [],
	);
	let records = $state<AttendanceRecordDTO[]>(
		initialCachedDashboard?.records ?? [],
	);
	let sharedCancellations = $state<SharedCancellationDTO[]>(
		initialCachedDashboard?.sharedCancellations ?? [],
	);
	let notes = $state<ClassNoteDTO[]>(initialCachedDashboard?.notes ?? []);
	let dayNotes = $state<DayNoteDTO[]>(initialCachedDashboard?.dayNotes ?? []);
	let locationPresets = $state<LocationZoneDTO[]>(
		untrack(() => (data.user.isDauthUser ? [...NITT_LOCATION_PRESETS] : [])),
	);
	let locationZones = $state<LocationZoneDTO[]>([]);
	let courseZoneMap = $state<Record<string, string[]>>({});
	let locationsLoaded = $state(false);
	let locationsLoading = $state(false);
	let locationsError = $state<string | null>(null);
	let todayIso = $state<string>(
		untrack(() => initialCachedDashboard?.todayIso ?? data.initialTodayIso),
	);
	let weekAnchorIso = $state<string>(
		untrack(
			() => initialCachedDashboard?.weekMondayIso ?? data.initialWeekMondayIso,
		),
	);
	let appliedDashboardPromise:
		| Promise<DashboardPayload>
		| DashboardPayload
		| null = null;
	let appliedBootstrapPromise: Promise<MobileBootstrapPayload> | null = null;
	let localCommitVersion = 0;
	let applyingServerDashboard = false;

	let showNotesModal = $state(false);
	let semesterModalInitialMode = $state<"create" | "join">("create");
	let showCourseFormModal = $state(false);
	let showImportCoursesModal = $state(false);
	let showAddHolidaysModal = $state(false);
	let showUndoHistoryModal = $state(false);
	let showUndoTodayConfirm = $state(false);
	let editingCourse = $state<CourseDTO | null>(null);
	let selectedDetailCourseId = $state<string | null>(null);
	let cutoffDate = $state<string | null>(null);
	let showDateSelector = $state(false);
	let showTimetableWeekends = $state(false);
	let undoingToday = $state(false);
	let showAndroidOnboarding = $state(
		untrack(
			() => isNativeAndroid() && !hasCompletedAndroidOnboarding(userId),
		),
	);

	function handleFinishAndroidOnboarding() {
		markAndroidOnboardingCompleted(userId);
		showAndroidOnboarding = false;
	}

	function clearCutoff() {
		cutoffDate = null;
		showDateSelector = false;
	}

	function toggleDateSelector() {
		if (showDateSelector) {
			clearCutoff();
		} else {
			showDateSelector = true;
		}
	}

	const activities = createClientActivitiesAdapter({
		userId,
		initialState: {
			semesters: initialCachedDashboard?.semesters ?? [],
			activeSemesterId: initialCachedDashboard?.activeSemesterId ?? null,
			courses: initialCachedDashboard?.rawCourses ?? [],
			records: initialCachedDashboard?.records ?? [],
			sharedCancellations: initialCachedDashboard?.sharedCancellations ?? [],
			notes: initialCachedDashboard?.notes ?? [],
			dayNotes: initialCachedDashboard?.dayNotes ?? [],
			locationZones: [],
			courseZoneMap: {},
		},
		onCommit: (next) => {
			const semesterChanged = activeSemesterId !== next.activeSemesterId;
			if (
				semesterChanged ||
				next.activeSemesterId === null ||
				(dashboardReady && next.courses.length === 0)
			) {
				selectedDetailCourseId = null;
				showAddHolidaysModal = false;
				showTimetableWeekends = false;
				clearCutoff();
			}
			semesters = next.semesters;
			activeSemesterId = next.activeSemesterId;
			rawCourses = next.courses;
			records = next.records;
			sharedCancellations = next.sharedCancellations ?? [];
			notes = next.notes ?? [];
			dayNotes = next.dayNotes ?? [];
			if (next.locationZones !== undefined) {
				locationZones = next.locationZones;
			}
			if (next.courseZoneMap !== undefined) {
				courseZoneMap = next.courseZoneMap;
			}
			if (dashboardReady && !applyingServerDashboard) {
				localCommitVersion += 1;
				if (isNativeAndroid()) {
					updateCachedMobileDashboard({
						todayIso,
						weekMondayIso: weekAnchorIso,
						semesters: next.semesters,
						activeSemesterId: next.activeSemesterId,
						rawCourses: next.courses,
						records: next.records,
						sharedCancellations: next.sharedCancellations ?? [],
						notes: next.notes ?? [],
						dayNotes: next.dayNotes ?? [],
					});
				}
			}
			if (semesterChanged && dashboardReady) {
				syncWeekToSemesterDefault();
				void prepareSemesterData(next.activeSemesterId, {
					syncDefaultWeek: true,
				});
			}
			if (dashboardReady) {
				scheduleNativeAutoAttendanceSync();
			}
		},
	});

	const {
		createZone: handleCreateLocationZone,
		updateZone: handleUpdateLocationZone,
		deleteZone: handleDeleteLocationZone,
		toggleCourseZone: handleToggleCourseZone,
	} = createLocationActions(activities, () => ({
		semesterId: activeSemesterId,
		courses: rawCourses,
		presets: locationPresets,
		customZones: locationZones,
		courseZoneMap,
	}));

	const sessionController = createDashboardSessionController({
		fetchLocations: fetchLocationsApi,
		persistPreferences: (patch) => {
			clientPreferences.update(patch, () => updatePreferencesApi(patch));
		},
		scheduleNativeSync: () => scheduleNativeAutoAttendanceSync(),
		getPendingSaveCount: () => $saveStatus.pendingCount,
		getLocalCommitVersion: () => localCommitVersion,
		isAnyModalOpen: () =>
			showNotesModal ||
			showCourseFormModal ||
			showImportCoursesModal ||
			showAddHolidaysModal ||
			showUndoHistoryModal ||
			showUndoTodayConfirm ||
			selectedDetailCourseId !== null,
		isLocationsLoaded: () => locationsLoaded,
		isDashboardReady: () => dashboardReady,
		isUnauthorizedError: (err) => err instanceof ApiError && err.status === 401,
		commitLocations: (customZones, nextCourseZoneMap) => {
			activities.patchLocations(customZones, nextCourseZoneMap);
		},
		onLocationStatusChange: (patch) => {
			if (patch.presets !== undefined) locationPresets = patch.presets;
			if (patch.loaded !== undefined) locationsLoaded = patch.loaded;
			if (patch.loading !== undefined) locationsLoading = patch.loading;
			if (patch.error !== undefined) locationsError = patch.error;
		},
		onBootstrapUser: (user, isAdmin) => {
			mobileUser = user;
			mobileIsAdmin = isAdmin;
			clientPreferences.hydrate(user);
		},
		onBootstrapUserOnly: (user) => {
			saveCachedMobileUser(user);
		},
		onBootstrapApplied: (bootstrap, options) => {
			saveCachedMobileBootstrap(bootstrap);
			applyDashboardPayload(bootstrap.dashboard, options);
		},
		onUnauthorized: async () => {
			clearMobileSessionToken();
			await goto("/login", { replaceState: true });
		},
		onBootstrapError: (message) => {
			dashboardError = message;
		},
	});

	const ensureLocationsLoaded = sessionController.ensureLocationsLoaded;
	const handlePersistPreferences = sessionController.persistPreferences;

	const {
		mark: handleMark,
		unmark: handleUnmark,
		saveNote: handleSaveNote,
		reschedule: handleReschedule,
		deleteComp: handleDeleteComp,
	} = createSlotActions(activities, () => ({
		semesterId: activeSemesterId,
		activeSemester,
		rawCourses,
		records,
		sharedCancellations,
		notes,
	}));

	const {
		bulkMark: handleBulkMarkDay,
		bulkUnmark: handleBulkUnmarkDay,
		markHolidays: handleMarkHolidays,
		saveNote: handleSaveDayNote,
	} = createDayActions(activities, () => ({
		semesterId: activeSemesterId,
		activeSemester,
		rawCourses,
		records,
		sharedCancellations,
		dayNotes,
	}));

	function applyHolidays(payload: {
		startDate: string;
		endDate: string;
		targets: HolidayTarget[];
	}) {
		const updatedCount = handleMarkHolidays(payload);
		if (updatedCount > 0) {
			showActivityToast(
				`Marked ${updatedCount} ${updatedCount === 1 ? "class" : "classes"} as Cancelled`,
			);
		} else {
			showActivityToast("No classes to update in that range");
		}
	}

	function applyDashboardPayload(
		payload: DashboardPayload,
		options?: { skipLocationReload?: boolean },
	) {
		todayIso = payload.todayIso;
		weekAnchorIso = payload.weekMondayIso;
		const prev = activities.load();
		applyingServerDashboard = true;
		try {
			activities.hydrate({
				semesters: payload.semesters,
				activeSemesterId: payload.activeSemesterId,
				courses: payload.rawCourses,
				records: payload.records,
				sharedCancellations: payload.sharedCancellations ?? [],
				notes: payload.notes,
				dayNotes: payload.dayNotes ?? [],
				locationZones: prev.locationZones ?? [],
				courseZoneMap: prev.courseZoneMap ?? {},
			});
		} finally {
			applyingServerDashboard = false;
		}
		dashboardReady = true;
		if (!options?.skipLocationReload) {
			locationsLoaded = false;
			if ($userPreferences.autoAttendanceEnabled) {
				void ensureLocationsLoaded(true);
			}
		}
	}

	async function handleRetryDashboard() {
		dashboardError = null;
		dashboardReady = false;
		appliedDashboardPromise = null;
		appliedBootstrapPromise = null;
		if (data.bootstrapPromise && typeof window !== "undefined") {
			const currentUrl = new URL(window.location.href);
			const { seq, startCommitVersion } = sessionController.beginBootstrap();
			await sessionController.consumeMobileBootstrap({
				promise: fetchMobileBootstrapApi({
					week: currentUrl.searchParams.get("week"),
					today: currentUrl.searchParams.get("today"),
				}),
				seq,
				hadCachedSnapshot: false,
				startCommitVersion,
			});
			return;
		}
		await invalidateAll();
	}

	$effect(() => {
		const nextUser = data.user;
		const nextIsAdmin = data.isAdmin;
		if (!data.bootstrapPromise) {
			mobileUser = nextUser;
			mobileIsAdmin = nextIsAdmin;
		}
	});

	$effect(() => {
		const bootstrapPromise = data.bootstrapPromise;
		if (bootstrapPromise) {
			if (appliedBootstrapPromise === bootstrapPromise) return;
			appliedBootstrapPromise = bootstrapPromise;
			dashboardError = null;

			const cached =
				data.hasCachedDashboard &&
				data.dashboard &&
				!(data.dashboard instanceof Promise)
					? data.dashboard
					: null;
			if (cached && !dashboardReady) {
				applyDashboardPayload(cached);
			} else if (!cached) {
				dashboardReady = false;
			}

			const hadCachedSnapshot = cached !== null || dashboardReady;
			const { seq, startCommitVersion, cancel } = sessionController.beginBootstrap();
			void sessionController.consumeMobileBootstrap({
				promise: bootstrapPromise,
				seq,
				hadCachedSnapshot,
				startCommitVersion,
			});
			return cancel;
		}

		if (!data.dashboard) return;
		if (appliedDashboardPromise === data.dashboard) return;
		if (!(data.dashboard instanceof Promise)) {
			appliedDashboardPromise = data.dashboard;
			dashboardError = null;
			applyDashboardPayload(data.dashboard);
			return;
		}

		const pending = data.dashboard;
		let cancelled = false;
		let settled = false;
		dashboardError = null;
		const stopLoading = beginTopLoading();

		const finish = () => {
			if (settled) return;
			settled = true;
			stopLoading();
		};

		pending.then(
			(payload) => {
				if (cancelled) return;
				appliedDashboardPromise = pending;
				applyDashboardPayload(payload);
				finish();
			},
			(err) => {
				if (cancelled) return;
				dashboardError =
					err instanceof Error
						? err.message
						: "An error has occurred. Please try again";
				finish();
			},
		);

		return () => {
			cancelled = true;
			finish();
		};
	});

	const sharedSync = createSharedSemesterSync({
		getActiveSemester: () => activeSemester,
		isEnabled: () => dashboardReady && Boolean(activeSemester?.isShared),
		getPendingSaveCount: () => $saveStatus.pendingCount,
		fetchVersion: async (semesterId) => {
			const res = await fetchSemesterSyncVersionApi(semesterId);
			return res.syncVersion;
		},
		onVersionChanged: async (semesterId, remoteVersion) => {
			const fetched = await fetchSemesterDataApi(semesterId);
			const current = activities.load();
			if (current.activeSemesterId !== semesterId) return;
			if ($saveStatus.pendingCount > 0) return;
			const resolvedVersion = fetched.syncVersion ?? remoteVersion;
			activities.commit({
				...current,
				semesters: current.semesters.map((s) =>
					s.id === semesterId
						? {
								...s,
								...(fetched.semester ?? {}),
								syncVersion: resolvedVersion,
							}
						: s,
				),
				courses: fetched.rawCourses,
				records: fetched.records,
				sharedCancellations: fetched.sharedCancellations ?? [],
				notes: fetched.notes ?? [],
				dayNotes: fetched.dayNotes ?? [],
			});
			sharedSync.setKnownVersion(semesterId, resolvedVersion);
		},
		onAccessLost: async () => {
			await invalidateAll();
		},
	});

	$effect(() => {
		const sem = activeSemester;
		if (sem?.isShared && typeof sem.syncVersion === "number") {
			sharedSync.setKnownVersion(sem.id, sem.syncVersion);
		}
		if (dashboardReady && sem?.isShared) {
			sharedSync.start();
		} else {
			sharedSync.stop();
		}
		return () => sharedSync.stop();
	});

	onMount(() => {
		activities.initSession();
		void syncDashboardPwaState();
		if (isNativeAndroid()) {
			scheduleNativeAutoAttendanceSync(300);
			return listenAppResume(() => {
				if (!dashboardReady || !activeSemesterId || showCourseFormModal) {
					return;
				}
				const semId = activeSemesterId;
				void (async () => {
					const dirty = await consumeNativeWidgetDataDirty();
					if (dirty && $saveStatus.pendingCount === 0) {
						try {
							const fetched = await fetchSemesterDataApi(semId);
							const current = activities.load();
							if (
								current.activeSemesterId === semId &&
								$saveStatus.pendingCount === 0
							) {
								activities.commit({
									...current,
									semesters: fetched.semester
										? current.semesters.map((s) =>
												s.id === semId
													? { ...s, ...fetched.semester }
													: s,
											)
										: current.semesters,
									courses: fetched.rawCourses,
									records: fetched.records,
									sharedCancellations:
										fetched.sharedCancellations ?? [],
									notes: fetched.notes ?? [],
									dayNotes: fetched.dayNotes ?? [],
								});
								if (typeof fetched.syncVersion === "number") {
									sharedSync.setKnownVersion(
										semId,
										fetched.syncVersion,
									);
								}
								return;
							}
						} catch {
							// Fall back to ensuring semester visibility from cache/network.
						}
					}
					await prepareSemesterData(semId);
				})();
			});
		}
	});

	const activeSemester = $derived(
		semesters.find((s) => s.id === activeSemesterId) ?? null,
	);

	// Recomputes entire dashboard view synchronously in 0ms whenever local state or preferences change
	const view = $derived(
		computeDashboardView({
			activeSemester,
			rawCourses,
			records,
			sharedCancellations,
			notes,
			dayNotes,
			todayIso,
			weekAnchorIso,
			excludeWeekends: $userPreferences.excludeWeekends,
			showTimetableWeekends,
			cutoffDate,
		}),
	);

	let lastWeekendToggleWeek = untrack(() => view.weekMondayIso);
	let lastWeekendToggleSemesterId = untrack(() => activeSemesterId);

	$effect(() => {
		const currentWeek = view.weekMondayIso;
		const currentSemId = activeSemesterId;
		const excludeWeekends = $userPreferences.excludeWeekends;
		if (
			!excludeWeekends ||
			currentWeek !== lastWeekendToggleWeek ||
			currentSemId !== lastWeekendToggleSemesterId
		) {
			lastWeekendToggleWeek = currentWeek;
			lastWeekendToggleSemesterId = currentSemId;
			showTimetableWeekends = false;
		}
	});

	const selectedDetailCourse = $derived(
		selectedDetailCourseId
			? (view.courses.find((c) => c.id === selectedDetailCourseId) ??
					null)
			: null,
	);

	$effect(() => {
		setTouchEligible($isTouchScreen && $userPreferences.todaySwipeAction);
	});

	$effect(() => {
		setModalBlocked(
			showAndroidOnboarding ||
				showNotesModal ||
				showCourseFormModal ||
				showImportCoursesModal ||
				showAddHolidaysModal ||
				showUndoHistoryModal ||
				showUndoTodayConfirm ||
				selectedDetailCourse !== null,
		);
	});

	function syncWeekToSemesterDefault() {
		showTimetableWeekends = false;
		const sem = semesters.find((s) => s.id === activeSemesterId) ?? null;
		weekAnchorIso = resolveDefaultWeekAnchorIso({
			activeSemester: sem,
			rawCourses,
			records,
			sharedCancellations,
			notes,
			dayNotes,
			todayIso,
		});
		if (typeof window !== "undefined") {
			const nextUrl = new URL(window.location.href);
			if (nextUrl.searchParams.has("week")) {
				nextUrl.searchParams.delete("week");
				replaceState(nextUrl, {});
			}
		}
	}

	async function prepareSemesterData(
		semesterId: string | null,
		options?: { syncDefaultWeek?: boolean },
	) {
		if (!semesterId) {
			activities.commit({
				...activities.load(),
				courses: [],
				records: [],
				sharedCancellations: [],
				notes: [],
				dayNotes: [],
			});
			if (options?.syncDefaultWeek) syncWeekToSemesterDefault();
			return;
		}
		await activities.ensureSemesterVisible(semesterId);
		if (options?.syncDefaultWeek && activeSemesterId === semesterId) {
			syncWeekToSemesterDefault();
		}
	}

	function handleUndo() {
		if (undoingToday) return;
		const activity = $activityHistory.undoStack.at(-1);
		if (!activity) return;
		showActivityToast(
			`Undoing ${describeActivity(activity, activities.load())}`,
		);
		activities.stepFromStack("undo");
	}

	function handleUndoActivity(activityId: string): boolean {
		if (undoingToday) return false;
		const stateBefore = activities.load();
		const undone = activities.undoActivity(activityId);
		if (!undone) return false;
		showActivityToast(`Undoing ${describeActivity(undone, stateBefore)}`);
		return true;
	}

	function handleRedo() {
		if (undoingToday) return;
		const activity = $activityHistory.redoStack.at(-1);
		if (!activity) return;
		showActivityToast(
			`Redoing ${describeActivity(activity, activities.load())}`,
		);
		activities.stepFromStack("redo");
	}

	function handleRedoActivity(activityId: string): boolean {
		if (undoingToday) return false;
		const stateBefore = activities.load();
		const redone = activities.redoActivity(activityId);
		if (!redone) return false;
		showActivityToast(`Redoing ${describeActivity(redone, stateBefore)}`);
		return true;
	}

	function handleJumpToHistory(targetIndex: number) {
		if (undoingToday) return;
		const jump = getJumpSteps(
			$activityHistory.undoStack.length,
			targetIndex,
		);
		if (!jump) return;
		for (let i = 0; i < jump.count; i++) {
			activities.stepFromStack(jump.direction);
		}
	}

	function requestUndoToday() {
		if (!dashboardReady || undoingToday) return;
		showUndoTodayConfirm = true;
	}

	function handleUndoToday() {
		if (undoingToday) return;
		undoingToday = true;
		const dayStartIso = getLocalDayStartIso();
		enqueueDbSave(
			async () => {
				try {
					const {
						activities: todaysActivities,
						activeSemesterId: resolvedActive,
					} = await undoTodayApi(dayStartIso);
					await activities.undoToday(todaysActivities);
					await prepareSemesterData(resolvedActive);
					showActivityToast(
						todaysActivities.length > 0
							? `Undid ${todaysActivities.length} change${todaysActivities.length === 1 ? "" : "s"} from today`
							: "No changes from today to undo",
					);
				} finally {
					undoingToday = false;
				}
			},
			undefined,
			true,
		);
	}

	function handleAddComp(payload: {
		courseId: string;
		specificDate: string;
		startTime?: string | null;
		endTime?: string | null;
	}) {
		if (!activeSemesterId) return;
		const scheduleId = crypto.randomUUID();
		const schedule: ScheduleSlotDTO = {
			id: scheduleId,
			courseId: payload.courseId,
			scheduleType: "AD_HOC",
			day: null,
			specificDate: payload.specificDate,
			startTime: payload.startTime ?? null,
			endTime: payload.endTime ?? null,
		};

		const activity: UndoableActivity = {
			id: crypto.randomUUID(),
			type: "COMP_ADD",
			semesterId: activeSemesterId,
			schedule,
			records: [],
		};

		activities.applyForward(
			activity,
			() =>
				addCompScheduleApi({
					id: scheduleId,
					...payload,
					activity,
				}),
			{ recordedByPersist: true },
		);
	}

	function setWeekAnchor(nextAnchor: string, clearQuery = false) {
		if (getWeekStartMonday(nextAnchor) !== view.weekMondayIso) {
			showTimetableWeekends = false;
		}
		weekAnchorIso = nextAnchor;

		const nextUrl = new URL($page.url);
		if (clearQuery) {
			nextUrl.searchParams.delete("week");
		} else {
			nextUrl.searchParams.set("week", nextAnchor);
		}
		replaceState(nextUrl, {});
	}

	function handleNavigateWeek(offsetWeeks: number | "today") {
		const nextAnchor =
			offsetWeeks === "today"
				? getWeekStartMonday(todayIso)
				: addDaysIso(view.weekMondayIso, offsetWeeks * 7);
		setWeekAnchor(nextAnchor, offsetWeeks === "today");
	}

	function handleJumpToDate(dateIso: string) {
		const nextAnchor = getWeekStartMonday(dateIso);
		setWeekAnchor(nextAnchor, nextAnchor === getWeekStartMonday(todayIso));
	}

	function handleSaveCourse(payload: {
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
	}) {
		if (payload.id && activeSemesterId) {
			const courseId = payload.id;
			const beforeCourse =
				rawCourses.find((c) => c.id === courseId) ?? null;

			if (
				activeSemester?.isShared &&
				!canEditCourseShared(activeSemester, beforeCourse)
			) {
				const current = activities.load();
				activities.commit({
					...current,
					courses: current.courses.map((c) =>
						c.id === courseId
							? {
									...c,
									name: payload.name,
									color: payload.color,
									iconSvg: payload.iconSvg,
									threshold: payload.threshold,
									odIsPresent: payload.odIsPresent,
									isCustomized: true,
								}
							: c,
					),
				});
				enqueueDbSave(
					() =>
						updateCoursePreferencesApi(courseId, {
							name: payload.name,
							color: payload.color,
							iconSvg: payload.iconSvg,
							threshold: payload.threshold,
							odIsPresent: payload.odIsPresent,
						}),
					`course-pref:${courseId}`,
				);
				return;
			}

			const normalizedSchedules = payload.schedules.map((s) => ({
				id: s.id ?? crypto.randomUUID(),
				courseId,
				scheduleType: "REPEATING" as const,
				day: s.day,
				specificDate: null,
				startTime: s.startTime ?? null,
				endTime: s.endTime ?? null,
			}));

			const keptScheduleIds = new Set(
				normalizedSchedules.map((s) => s.id),
			);
			const adHocSchedules =
				beforeCourse?.schedules.filter(
					(s) => s.scheduleType === "AD_HOC",
				) ?? [];
			for (const s of adHocSchedules) keptScheduleIds.add(s.id);

			const afterCourse: RawCourseDTO = {
				id: courseId,
				semesterId: beforeCourse?.semesterId ?? activeSemesterId,
				name: payload.name,
				description:
					payload.description !== undefined
						? payload.description
						: (beforeCourse?.description ?? null),
				color: payload.color,
				iconSvg: payload.iconSvg,
				threshold: payload.threshold,
				odIsPresent: payload.odIsPresent,
				hidden: beforeCourse?.hidden,
				isCustomized: beforeCourse?.isCustomized,
				canEditShared: beforeCourse?.canEditShared,
				schedules: [...normalizedSchedules, ...adHocSchedules],
			};

			const droppedRecords = records.filter(
				(r) =>
					r.courseId === courseId &&
					!keptScheduleIds.has(r.scheduleId),
			);
			const droppedNotes = notes.filter(
				(n) =>
					n.courseId === courseId &&
					!keptScheduleIds.has(n.scheduleId),
			);

			const activity: UndoableActivity = {
				id: crypto.randomUUID(),
				type: "COURSE_UPDATE",
				semesterId: afterCourse.semesterId,
				beforeCourse,
				afterCourse,
				droppedRecords,
				droppedNotes,
			};

			activities.applyForward(
				activity,
				() =>
					updateCourseApi(courseId, {
						name: payload.name,
						...(payload.description !== undefined
							? { description: payload.description }
							: {}),
						color: payload.color,
						iconSvg: payload.iconSvg,
						threshold: payload.threshold,
						odIsPresent: payload.odIsPresent,
						schedules: normalizedSchedules.map((s) => ({
							id: s.id,
							day: s.day!,
							startTime: s.startTime,
							endTime: s.endTime,
						})),
						activity,
					}),
				{ recordedByPersist: true },
			);
		} else if (activeSemester) {
			const courseId = crypto.randomUUID();
			const normalizedSchedules = payload.schedules.map((s) => ({
				id: crypto.randomUUID(),
				courseId,
				scheduleType: "REPEATING" as const,
				day: s.day,
				specificDate: null,
				startTime: s.startTime ?? null,
				endTime: s.endTime ?? null,
			}));

			const afterCourse: RawCourseDTO = {
				id: courseId,
				semesterId: activeSemester.id,
				name: payload.name,
				description: payload.description ?? null,
				color: payload.color,
				iconSvg: payload.iconSvg,
				threshold: payload.threshold,
				odIsPresent: payload.odIsPresent,
				schedules: normalizedSchedules,
			};

			const activity: UndoableActivity = {
				id: crypto.randomUUID(),
				type: "COURSE_CREATE",
				semesterId: activeSemester.id,
				beforeCourse: null,
				afterCourse,
				droppedRecords: [],
			};

			activities.applyForward(
				activity,
				() =>
					createCourseApi({
						id: courseId,
						semesterId: activeSemester.id,
						name: payload.name,
						description: payload.description ?? null,
						color: payload.color,
						iconSvg: payload.iconSvg,
						threshold: payload.threshold,
						odIsPresent: payload.odIsPresent,
						schedules: normalizedSchedules.map((s) => ({
							id: s.id,
							day: s.day!,
							startTime: s.startTime,
							endTime: s.endTime,
						})),
						activity,
					}),
				{ recordedByPersist: true },
			);

			const defaultZoneId = locationPresets[0]?.id ?? locationZones[0]?.id ?? null;
			if (locationsLoaded && defaultZoneId) {
				activities.patchLocations(locationZones, {
					...courseZoneMap,
					[courseId]: [defaultZoneId],
				});
			}
		}
	}

	function handleImportCourses(
		courses: RawCourseDTO[],
		timetableImage?: CompressedTimetableImage | null,
	) {
		if (!activeSemester || courses.length === 0) return;
		const semesterId = activeSemester.id;
		const shouldSaveTimetableImage = Boolean(
			timetableImage &&
				isSemesterOwner(activeSemester) &&
				!activeSemester.timetableImageVersion,
		);
		const activity: UndoableActivity = {
			id: crypto.randomUUID(),
			type: "COURSES_IMPORT",
			semesterId,
			courses,
		};
		activities.applyForward(
			activity,
			() =>
				importCoursesApi({
					semesterId,
					activity,
					courses: courses.map((course) => ({
						id: course.id,
						name: course.name,
						description: course.description ?? null,
						color: course.color,
						iconSvg: course.iconSvg,
						threshold: course.threshold,
						odIsPresent: course.odIsPresent,
						schedules: course.schedules
							.filter(
								(slot) =>
									slot.scheduleType === "REPEATING" &&
									slot.day,
							)
							.map((slot) => ({
								id: slot.id,
								day: slot.day!,
								startTime: slot.startTime,
								endTime: slot.endTime,
							})),
					})),
				}),
			{ recordedByPersist: true },
		);
		const defaultZoneId = locationPresets[0]?.id ?? locationZones[0]?.id ?? null;
		if (locationsLoaded && defaultZoneId) {
			const nextCourseZoneMap = { ...courseZoneMap };
			for (const course of courses) {
				nextCourseZoneMap[course.id] = [defaultZoneId];
			}
			activities.patchLocations(locationZones, nextCourseZoneMap);
		}
		showImportCoursesModal = false;
		if (shouldSaveTimetableImage && timetableImage) {
			void uploadTimetableImageApi(semesterId, timetableImage)
				.then(async (res) => {
					await saveCachedTimetableImage({
						semesterId,
						version: res.version,
						blob: timetableImage.blob,
					});
					handleTimetableImageVersionChange(semesterId, res.version);
				})
				.catch((err) => {
					console.warn("Could not save timetable picture:", err);
				});
		}
	}

	async function handleResetCoursePersonal(courseId: string) {
		const targetSemesterId = activeSemesterId;
		if (!targetSemesterId) return;
		try {
			const res = await updateCoursePreferencesApi(courseId, {
				resetCustomizations: true,
			});
			const current = activities.load();
			if (current.activeSemesterId === targetSemesterId) {
				activities.commit({
					...current,
					courses: current.courses.map((c) =>
						c.id === courseId ? { ...res.course } : c,
					),
				});
			} else {
				activities.invalidateSemester(targetSemesterId);
			}
			showActivityToast("Course reset to shared defaults");
		} catch (err) {
			showActivityToast(
				err instanceof Error ? err.message : "Failed to reset course",
			);
		}
	}

	function handleDeleteCourse(courseId: string) {
		if (!activeSemesterId) return;
		const beforeCourse = rawCourses.find((c) => c.id === courseId) ?? null;
		const droppedRecords = records.filter((r) => r.courseId === courseId);
		const droppedNotes = notes.filter((n) => n.courseId === courseId);

		if (beforeCourse) {
			const activity: UndoableActivity = {
				id: crypto.randomUUID(),
				type: "COURSE_DELETE",
				semesterId: beforeCourse.semesterId,
				beforeCourse,
				afterCourse: null,
				droppedRecords,
				droppedNotes,
			};
			activities.applyForward(
				activity,
				() => deleteCourseApi(courseId, activity),
				{ recordedByPersist: true },
			);
		} else {
			enqueueDbSave(
				() => deleteCourseApi(courseId),
				[
					courseSaveKey(courseId),
					...droppedRecords.map((r) => scheduleSaveKey(r.scheduleId)),
					...droppedRecords.map((r) =>
						attendanceSaveKey(r.scheduleId, r.date),
					),
					...droppedNotes.map((n) =>
						noteSaveKey(n.scheduleId, n.date),
					),
				],
			);
		}
	}

	function handleCreateSemester(payload: {
		name: string;
		startDate: string;
		endDate: string;
	}) {
		const prevActive = activeSemesterId;
		const id = crypto.randomUUID();
		const newSem: SemesterDTO = { id, ...payload };
		// The row does not exist yet: seed an empty cache entry and let the
		// Activity apply/commit activate it instead of fetching /api/dashboard.
		activities.seedSemester(id);

		const activity: UndoableActivity = {
			id: crypto.randomUUID(),
			type: "SEMESTER_CREATE",
			beforeSemester: null,
			afterSemester: newSem,
			prevActiveSemesterId: prevActive,
			nextActiveSemesterId: id,
		};

		activities.applyForward(
			activity,
			() =>
				createSemesterApi({
					id,
					...payload,
					setActive: true,
					activity,
				}),
			{ recordedByPersist: true },
		);
		selectNavTab("home");
	}

	function handleUpdateSemester(
		id: string,
		payload: { name: string; startDate: string; endDate: string },
	) {
		const beforeSemester = semesters.find((s) => s.id === id) ?? null;
		const afterSemester: SemesterDTO = beforeSemester
			? { ...beforeSemester, ...payload }
			: { id, ...payload };

		if (beforeSemester) {
			const activity: UndoableActivity = {
				id: crypto.randomUUID(),
				type: "SEMESTER_UPDATE",
				beforeSemester,
				afterSemester,
				prevActiveSemesterId: activeSemesterId,
				nextActiveSemesterId: activeSemesterId,
			};
			activities.applyForward(
				activity,
				() => updateSemesterApi(id, { ...payload, activity }),
				{ recordedByPersist: true },
			);
		} else {
			enqueueDbSave(
				() => updateSemesterApi(id, payload),
				semesterSaveKeys(id),
			);
		}
	}

	function handleActivateSemester(id: string) {
		if (id === activeSemesterId) return;
		const prevActive = activeSemesterId;
		const targetSem = semesters.find((s) => s.id === id) ?? null;

		const activity: UndoableActivity = {
			id: crypto.randomUUID(),
			type: "SEMESTER_ACTIVATE",
			beforeSemester: targetSem,
			afterSemester: targetSem,
			prevActiveSemesterId: prevActive,
			nextActiveSemesterId: id,
		};

		activities.applyForward(
			activity,
			() => updateSemesterApi(id, { activate: true, activity }),
			{ recordedByPersist: true },
		);
	}

	async function handleJoinSemester(code: string) {
		const res = await joinSemesterApi(code);
		const current = activities.load();
		const nextSemesters = current.semesters.some(
			(s) => s.id === res.semester.id,
		)
			? current.semesters.map((s) =>
					s.id === res.semester.id ? res.semester : s,
				)
			: [...current.semesters, res.semester];
		const nextActive = res.activeSemesterId ?? res.semester.id;
		activities.commit({
			...current,
			semesters: nextSemesters,
			activeSemesterId: nextActive,
		});
		await prepareSemesterData(nextActive, { syncDefaultWeek: true });
	}

	async function handleDuplicateSemester(id: string) {
		const res = await duplicateSemesterApi(id);
		const current = activities.load();
		const nextSemesters = [...current.semesters, res.semester];
		const nextActive = res.activeSemesterId ?? res.semester.id;
		activities.commit({
			...current,
			semesters: nextSemesters,
			activeSemesterId: nextActive,
		});
		await prepareSemesterData(nextActive, { syncDefaultWeek: true });
		showActivityToast(`Duplicated "${res.semester.name}"`);
	}

	function handleShareStateChange(
		semesterId: string,
		patch: Partial<SemesterDTO>,
	) {
		activities.patchSemesterMeta(semesterId, patch);
	}

	async function handleToggleCourseHidden(
		semesterId: string,
		courseId: string,
		hidden: boolean,
	) {
		await updateCoursePreferencesApi(courseId, { hidden });
		const current = activities.load();
		if (current.activeSemesterId === semesterId) {
			activities.commit({
				...current,
				courses: current.courses.map((c) =>
					c.id === courseId ? { ...c, hidden } : c,
				),
			});
		} else {
			activities.invalidateSemester(semesterId);
		}
	}

	async function handleDeleteSemester(
		id: string,
		transferToUserId?: string,
	) {
		const beforeSemester = semesters.find((s) => s.id === id) ?? null;
		const prevActive = activeSemesterId;
		// No array-order fallback: the active id is provisional until the delete
		// response returns the server-resolved one, which is then recorded.
		const nextActive = activeSemesterId === id ? null : activeSemesterId;

		if (beforeSemester && !beforeSemester.isShared && !transferToUserId) {
			const activity: UndoableActivity = {
				id: crypto.randomUUID(),
				type: "SEMESTER_DELETE",
				beforeSemester,
				afterSemester: null,
				prevActiveSemesterId: prevActive,
				nextActiveSemesterId: nextActive,
			};
			activities.applyForward(
				activity,
				() => deleteSemesterApi(id, activity),
				{ recordedByPersist: true },
			);
			return;
		}

		const res = await deleteSemesterApi(id, undefined, transferToUserId);
		const current = activities.load();
		const remainingSemesters = current.semesters.filter((s) => s.id !== id);
		const resolvedActive =
			res.activeSemesterId !== undefined
				? res.activeSemesterId
				: current.activeSemesterId === id
					? null
					: current.activeSemesterId;
		const switchingFromDeleted = current.activeSemesterId !== resolvedActive;
		activities.commit({
			...current,
			semesters: remainingSemesters,
			activeSemesterId: resolvedActive,
		});
		activities.invalidateSemester(id);
		if (switchingFromDeleted && resolvedActive) {
			await prepareSemesterData(resolvedActive, { syncDefaultWeek: true });
		}
	}

	function handleTimetableImageVersionChange(
		semesterId: string,
		nextVersion: string | null,
	) {
		activities.patchSemesterMeta(semesterId, {
			timetableImageVersion: nextVersion,
		});
		patchCachedMobileSemesterMeta(semesterId, {
			timetableImageVersion: nextVersion,
		});
	}

	async function handleDeleteAccount(confirmation: string) {
		await deleteAccountApi(confirmation);
		await logoutMobileSession();
		activities.clearAllHistory();
		clientPreferences.reset();
		resetGestureGuides();
		if (isNativeAndroid()) {
			await goto("/login", { replaceState: true });
		} else {
			window.location.assign("/login");
		}
	}

	let activeNavTab = $state<MobileNavTab>("home");
	let openSemestersAddRequest = $state<{
		seq: number;
		mode: "create" | "join";
	} | null>(null);
	let openSemestersAddSeq = 0;
	let semesterSwitchRequestSeq = $state(0);
	let semesterMenuRequest = $state<{
		seq: number;
		anchorEl: HTMLElement | null;
	} | null>(null);
	let semesterMenuOpen = $state(false);
	let semesterMenuSeq = 0;

	let navDragOffsetPx = $state(0);
	let navDragging = $state(false);
	let navSettling = $state(false);
	let navDragScrollY = $state(0);
	let navDragNeighborHeight = $state(0);
	let navDragOriginTab = $state<MobileNavTab | null>(null);
	let navDragViewportEl = $state<HTMLDivElement | null>(null);
	let navSettleTimer: ReturnType<typeof setTimeout> | null = null;

	let inlineStats = $state<SharedSemesterStatsDTO | null>(null);
	let inlineStatsSemesterId = $state<string | null>(null);
	let inlineStatsLoading = $state(false);
	let inlineStatsError = $state<string | null>(null);
	let inlineStatsSeq = 0;

	const showBottomNav = $derived($isCompactNav);
	const showStatsTab = $derived(Boolean(activeSemester?.isShared));
	const navTabs = $derived.by<MobileNavTab[]>(() =>
		showStatsTab
			? ["home", "timetable", "stats", "settings", "semesters"]
			: ["home", "timetable", "settings", "semesters"],
	);
	const activeNavIndex = $derived(Math.max(0, navTabs.indexOf(activeNavTab)));
	const navDragOriginIndex = $derived(
		navDragOriginTab ? navTabs.indexOf(navDragOriginTab) : activeNavIndex,
	);
	const showCutoffNotch = $derived(
		activeNavTab === "home" ||
			activeNavTab === "timetable" ||
			((navDragging || navSettling) &&
				(navDragOriginTab === "home" ||
					navDragOriginTab === "timetable")),
	);
	const headerTabItems = $derived.by(() => [
		...(showStatsTab
			? [
					{
						key: "stats",
						title: "Statistics",
						badge:
							inlineStats?.semester.name ??
							activeSemester?.name ??
							null,
					},
				]
			: []),
		{ key: "settings", title: "Settings" },
		{
			key: "semesters",
			title: activeSemester?.name ?? "Semester",
			subtitle: activeSemester
				? `${formatDateDDMMYYYY(activeSemester.startDate)} → ${formatDateDDMMYYYY(activeSemester.endDate)}`
				: null,
			showGlobe: Boolean(activeSemester?.isShared),
			onSwitchSemester: activeSemester
				? () => {
						semesterSwitchRequestSeq += 1;
					}
				: undefined,
			onOpenMenu: activeSemester
				? (anchorEl: HTMLElement) => {
						semesterMenuSeq += 1;
						semesterMenuRequest = { seq: semesterMenuSeq, anchorEl };
					}
				: undefined,
			menuOpen: semesterMenuOpen,
		},
	]);

	$effect(() => {
		const resolved = resolveVisibleMobileNavTab(activeNavTab, showStatsTab);
		if (resolved !== activeNavTab) {
			activeNavTab = resolved;
		}
	});

	function clearNavSettleTimer() {
		if (navSettleTimer !== null) {
			clearTimeout(navSettleTimer);
			navSettleTimer = null;
		}
	}

	function selectNavTab(tab: MobileNavTab) {
		const resolved = resolveVisibleMobileNavTab(tab, showStatsTab);
		clearNavSettleTimer();
		navDragging = false;
		navSettling = false;
		navDragOffsetPx = 0;
		navDragScrollY = 0;
		navDragNeighborHeight = 0;
		navDragOriginTab = null;
		activeNavTab = resolved;
		if (typeof window !== "undefined") {
			window.scrollTo({ top: 0 });
		}
	}

	function openSemestersView(create = false, mode: "create" | "join" = "create") {
		semesterModalInitialMode = mode;
		if (create) {
			openSemestersAddSeq += 1;
			openSemestersAddRequest = { seq: openSemestersAddSeq, mode };
		}
		selectNavTab("semesters");
	}

	function openPreferencesView() {
		selectNavTab("settings");
	}

	function handleNavDragStart() {
		clearNavSettleTimer();
		navDragging = true;
		navSettling = false;
		navDragOriginTab = activeNavTab;
		navDragScrollY = typeof window !== "undefined" ? window.scrollY : 0;
		if (navDragViewportEl && typeof window !== "undefined") {
			const rect = navDragViewportEl.getBoundingClientRect();
			const visibleHeight = Math.max(
				0,
				window.innerHeight - (rect.top + navDragScrollY),
			);
			navDragNeighborHeight = Math.round(
				Math.min(rect.height, visibleHeight),
			);
		} else {
			navDragNeighborHeight = 0;
		}
		navDragOffsetPx = 0;
	}

	function handleNavDragMove(offsetX: number) {
		navDragOffsetPx = offsetX;
	}

	function handleNavDragEnd(step: -1 | 0 | 1) {
		const originTab = navDragOriginTab ?? activeNavTab;
		const originIndex = Math.max(0, navTabs.indexOf(originTab));
		const nextIndex = originIndex + step;
		const didSwitch = step !== 0 && nextIndex >= 0 && nextIndex < navTabs.length;
		navDragging = false;
		navDragOffsetPx = 0;
		if (didSwitch) {
			activeNavTab = navTabs[nextIndex];
		}
		navSettling = true;
		clearNavSettleTimer();
		navSettleTimer = setTimeout(() => {
			navSettling = false;
			navDragOriginTab = null;
			navDragScrollY = 0;
			navDragNeighborHeight = 0;
			navSettleTimer = null;
			if (didSwitch && typeof window !== "undefined") {
				window.scrollTo({ top: 0 });
			}
		}, 270);
	}

	async function loadInlineStats(semesterId: string) {
		const seq = ++inlineStatsSeq;
		const hasSameSem = inlineStatsSemesterId === semesterId && inlineStats !== null;
		inlineStatsLoading = !hasSameSem;
		inlineStatsError = null;
		try {
			const res = await fetchMobileStatsApi(semesterId);
			if (seq !== inlineStatsSeq) return;
			inlineStats = res.stats;
			inlineStatsSemesterId = semesterId;
			inlineStatsLoading = false;
		} catch (err) {
			if (seq !== inlineStatsSeq) return;
			if (err instanceof ApiError && err.status === 401) {
				clearMobileSessionToken();
				await goto("/login", { replaceState: true });
				return;
			}
			inlineStatsError =
				err instanceof Error && err.message
					? err.message
					: "Unable to load shared semester stats. Please try again.";
			inlineStatsLoading = false;
		}
	}

	$effect(() => {
		if (!dashboardReady || activeNavTab !== "stats") {
			return;
		}
		if (!activeSemester?.isShared) {
			inlineStats = null;
			inlineStatsSemesterId = null;
			inlineStatsError = null;
			inlineStatsLoading = false;
			return;
		}
		const targetSemId = activeSemester.id;
		untrack(() => {
			void loadInlineStats(targetSemId);
		});
	});

	$effect(() => {
		if (
			dashboardReady &&
			activeNavTab === "settings" &&
			!locationsLoaded &&
			$saveStatus.pendingCount === 0
		) {
			untrack(() => {
				void ensureLocationsLoaded();
			});
		}
	});

	$effect(() => {
		if (!isNativeAndroid() || !dashboardReady) return;
		const snapshot = buildTodayWidgetSnapshot({
			todayIso,
			activeSemester,
			todayClasses: view.todayClasses,
			rawCourses,
			sharedCancellations,
		});
		untrack(() => {
			scheduleNativeTodayWidgetSync(snapshot);
		});
	});

	function applyPendingNativeNavTab() {
		if (!isNativeAndroid() || !dashboardReady) return;
		void consumePendingNativeNavTab().then((tab) => {
			if (tab === "timetable" || tab === "home") {
				selectNavTab(tab);
			}
		});
	}

	$effect(() => {
		if (isNativeAndroid() && dashboardReady) {
			untrack(() => applyPendingNativeNavTab());
		}
	});

	onMount(() => {
		const onNativeBack = (event: Event) => {
			if (showAndroidOnboarding) return;
			if (activeNavTab !== "home") {
				event.preventDefault();
				selectNavTab("home");
			}
		};
		const onNativeNavigateTab = () => {
			applyPendingNativeNavTab();
		};
		window.addEventListener("monittor:back", onNativeBack);
		window.addEventListener("monittor:navigate-tab", onNativeNavigateTab);
		return () => {
			clearNavSettleTimer();
			window.removeEventListener("monittor:back", onNativeBack);
			window.removeEventListener("monittor:navigate-tab", onNativeNavigateTab);
		};
	});
</script>

{#snippet appFooter()}
	<footer class="w-full pt-2 pb-3 mt-auto">
		<div
			class="border-t border-dashed border-edge-subtle pt-4 flex flex-wrap items-center justify-center gap-x-1.5 gap-y-1 text-center text-[13px] text-ink-subtle"
		>
			<p class="font-medium">Found bugs or have feedback?</p>
			<a
				href="https://github.com/MagibalanK"
				target="_blank"
				rel="noopener noreferrer"
				class="font-semibold text-ink-muted opacity-90 hover:opacity-100 hover:text-ink-hover transition-all underline-offset-4 hover:underline"
				>GitHub</a
			>
		</div>
	</footer>
{/snippet}

{#snippet emptySemesterState(scope: string)}
	<div
		class="flex-1 flex flex-col items-center justify-center text-center py-10 gap-3"
	>
		<svg
			viewBox="0 0 120 100"
			class="w-28 h-auto select-none pointer-events-none"
			fill="none"
			aria-hidden="true"
		>
			<defs>
				<clipPath id="empty-cal-clip-{scope}">
					<rect x="22" y="20" width="76" height="68" rx="12" />
				</clipPath>
			</defs>

			<!-- Back tilted sheet for paper depth -->
			<rect
				x="22"
				y="20"
				width="76"
				height="68"
				rx="12"
				transform="rotate(-6 60 54)"
				fill="var(--t-empty-sheet-back)"
				stroke="var(--t-border-card)"
				stroke-width="1.75"
			/>

			<!-- Main calendar sheet + mint header -->
			<g clip-path="url(#empty-cal-clip-{scope})">
				<rect
					x="22"
					y="20"
					width="76"
					height="68"
					fill="var(--t-surface-primary)"
				/>
				<rect
					x="22"
					y="20"
					width="76"
					height="20"
					fill="var(--t-present-fill)"
				/>
				<line
					x1="22"
					y1="40"
					x2="98"
					y2="40"
					stroke="var(--t-border-button)"
					stroke-width="1.75"
				/>
			</g>
			<rect
				x="22"
				y="20"
				width="76"
				height="68"
				rx="12"
				fill="none"
				stroke="var(--t-border-button)"
				stroke-width="1.75"
			/>

			<!-- Binder rings -->
			<rect
				x="39"
				y="13"
				width="6"
				height="13"
				rx="3"
				fill="var(--t-empty-binder)"
				stroke="var(--t-border-button)"
				stroke-width="1.75"
			/>
			<rect
				x="75"
				y="13"
				width="6"
				height="13"
				rx="3"
				fill="var(--t-empty-binder)"
				stroke="var(--t-border-button)"
				stroke-width="1.75"
			/>

			<!-- Empty dashed date slots -->
			{#each [48, 65] as cellY}
				{#each [31, 52, 73] as cellX}
					<rect
						x={cellX}
						y={cellY}
						width="16"
						height="12"
						rx="3"
						fill="var(--t-empty-slot-fill)"
						stroke="var(--t-empty-slot-stroke)"
						stroke-width="1.25"
						stroke-dasharray="3 2"
					/>
				{/each}
			{/each}
		</svg>

		<p class="text-sm font-medium text-ink-muted">
			Start by adding your first semester!
		</p>

		<div class="mt-1 flex flex-wrap items-center justify-center gap-2.5">
			<button
				type="button"
				onclick={() => openSemestersView(semesters.length === 0, "create")}
				class="paper-btn px-4 py-2 rounded-xl bg-present text-[13px] font-extrabold text-ink inline-flex items-center gap-1.5"
			>
				<PlusCircle class="w-4 h-4" /> Add Semester
			</button>
			<button
				type="button"
				onclick={() => openSemestersView(true, "join")}
				class="paper-btn px-4 py-2 rounded-xl bg-surface hover:bg-surface-subtle-hover text-[13px] font-extrabold text-ink inline-flex items-center gap-1.5"
			>
				<Globe class="w-4 h-4" /> Join with Code
			</button>
		</div>
	</div>
{/snippet}

{#snippet emptyCoursesState(scope: string)}
	{#if activeSemester}
		<div class="flex justify-end px-0.5">
			<button
				type="button"
				onclick={() => openSemestersView(false)}
				class="inline-flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-1.5 text-[13px] font-bold text-ink-secondary hover:text-ink-hover max-w-32.5 sm:max-w-57.5"
				title="Manage Semesters"
			>
				<span class="truncate">
					{activeSemester.name}
				</span>
				<ArrowLeftRight class="w-3.5 h-3.5 shrink-0" />
			</button>
		</div>

		<div
			class="flex-1 flex flex-col items-center justify-center text-center py-10 gap-3"
		>
			<svg
				viewBox="0 0 120 100"
				class="w-28 h-auto select-none pointer-events-none"
				fill="none"
				aria-hidden="true"
			>
				<defs>
					<clipPath id="empty-course-clip-{scope}">
						<rect x="24" y="16" width="72" height="72" rx="10" />
					</clipPath>
				</defs>

				<!-- Back tilted sheet for paper depth -->
				<rect
					x="24"
					y="16"
					width="72"
					height="72"
					rx="10"
					transform="rotate(-6 60 52)"
					fill="var(--t-empty-sheet-back)"
					stroke="var(--t-border-card)"
					stroke-width="1.75"
				/>

				<!-- Main notebook/course card + blue spine + bookmark -->
				<g clip-path="url(#empty-course-clip-{scope})">
					<rect
						x="24"
						y="16"
						width="72"
						height="72"
						fill="var(--t-surface-primary)"
					/>
					<rect
						x="24"
						y="16"
						width="14"
						height="72"
						fill="var(--t-info-fill)"
					/>
					<line
						x1="38"
						y1="16"
						x2="38"
						y2="88"
						stroke="var(--t-border-button)"
						stroke-width="1.75"
					/>
					<path
						d="M 74 16 L 74 30 L 79 26 L 84 30 L 84 16 Z"
						fill="var(--t-neutral-btn-bg)"
						stroke="var(--t-border-button)"
						stroke-width="1.5"
						stroke-linejoin="round"
					/>
				</g>
				<rect
					x="24"
					y="16"
					width="72"
					height="72"
					rx="10"
					fill="none"
					stroke="var(--t-border-button)"
					stroke-width="1.75"
				/>

				<!-- Empty dashed course list lines -->
				{#each [41, 55, 69] as rowY}
					<rect
						x="46"
						y={rowY}
						width="40"
						height="8"
						rx="3"
						fill="var(--t-empty-slot-fill)"
						stroke="var(--t-empty-slot-stroke)"
						stroke-width="1.25"
						stroke-dasharray="3 2"
					/>
				{/each}
			</svg>

			{#if rawCourses.length > 0}
				<p class="text-sm font-medium text-ink-muted">
					All courses in this semester are hidden
				</p>
			{:else if isSemesterOwner(activeSemester)}
				<div class="space-y-1">
					<p class="text-sm font-medium text-ink-muted">
						Now lets add your courses to
					</p>
					<p class="text-xl sm:text-2xl font-extrabold tracking-tight text-ink leading-tight">
						{activeSemester.name}
					</p>
				</div>
			{:else}
				<p class="text-sm font-medium text-ink-muted">
					No courses in this semester yet
				</p>
			{/if}

			{#if rawCourses.length > 0}
				<div class="mt-1 flex flex-wrap items-center justify-center gap-2.5">
					<button
						type="button"
						onclick={() => openSemestersView(false)}
						class="paper-btn px-4 py-2 rounded-xl bg-surface hover:bg-surface-subtle-hover text-[13px] font-extrabold text-ink inline-flex items-center gap-1.5"
					>
						Manage Semesters
					</button>
				</div>
			{:else if isSemesterOwner(activeSemester)}
				<div class="mt-1 flex flex-wrap items-center justify-center gap-2.5">
					<button
						type="button"
						onclick={() => (showImportCoursesModal = true)}
						class="paper-btn px-4 py-2 rounded-xl bg-info text-[13px] font-extrabold text-ink inline-flex items-center gap-1.5"
					>
						<ArrowDownToLine class="w-4 h-4" /> Import Courses (easier)
					</button>
					<button
						type="button"
						onclick={() => {
							editingCourse = null;
							showCourseFormModal = true;
						}}
						class="paper-btn px-4 py-2 rounded-xl bg-surface hover:bg-surface-subtle-hover text-[13px] font-extrabold text-ink inline-flex items-center gap-1.5"
					>
						<PlusCircle class="w-4 h-4" /> Add Course Manually
					</button>
				</div>
			{/if}
		</div>
	{/if}
{/snippet}

{#snippet todayClassesBlock()}
	<TodayClasses
		{todayIso}
		todayClasses={view.todayClasses}
		{activeSemester}
		{rawCourses}
		{sharedCancellations}
		hasCourses={view.courses.length > 0}
		swipeEnabled={$userPreferences.todaySwipeAction}
		onMark={handleMark}
		onUnmark={handleUnmark}
		onReschedule={handleReschedule}
		onDeleteComp={handleDeleteComp}
		onSaveNote={handleSaveNote}
		onOpenCreateSemester={() => openSemestersView(true)}
		onOpenSemesters={() => openSemestersView(false)}
		onOpenCreateCourse={() => {
			editingCourse = null;
			showCourseFormModal = true;
		}}
		onImportCourses={() => (showImportCoursesModal = true)}
	/>
{/snippet}

{#snippet attendanceOverviewBlock()}
	<AttendanceDonut
		courses={view.courses}
		globalStats={view.globalStats}
		thisWeekStats={view.thisWeekStats}
		onSelectCourse={(course) => (selectedDetailCourseId = course.id)}
	/>
{/snippet}

{#snippet timetableBlock()}
	<TimetableMatrix
		courses={view.courses}
		{activeSemester}
		{sharedCancellations}
		weekMondayIso={view.weekMondayIso}
		{todayIso}
		weekColumns={view.weekColumns}
		timetableSlots={view.timetableSlots}
		dayNotesByDate={view.dayNotesByDate}
		compact={$userPreferences.compactMode}
		{showDateSelector}
		{cutoffDate}
		showWeekendsToggle={$userPreferences.excludeWeekends}
		showWeekends={showTimetableWeekends}
		onToggleWeekends={() => {
			if ($userPreferences.excludeWeekends) {
				showTimetableWeekends = !showTimetableWeekends;
			}
		}}
		onToggleDateSelector={toggleDateSelector}
		onSelectCutoffDate={(date) => (cutoffDate = date)}
		onOpenAddHolidays={() => (showAddHolidaysModal = true)}
		onNavigateWeek={handleNavigateWeek}
		onMark={handleMark}
		onUnmark={handleUnmark}
		onReschedule={handleReschedule}
		onAddComp={handleAddComp}
		onDeleteComp={handleDeleteComp}
		onSaveNote={handleSaveNote}
		onBulkMarkDay={handleBulkMarkDay}
		onBulkUnmarkDay={handleBulkUnmarkDay}
		onSaveDayNote={handleSaveDayNote}
		onSelectCourse={(course) => (selectedDetailCourseId = course.id)}
	/>
{/snippet}

{#snippet timetableImageBlock()}
	{#if activeSemester}
		<TimetableImageCard
			semesterId={activeSemester.id}
			semesterName={activeSemester.name}
			imageVersion={activeSemester.timetableImageVersion ?? null}
			canManage={isSemesterOwner(activeSemester)}
			onVersionChange={handleTimetableImageVersionChange}
		/>
	{/if}
{/snippet}

<div class="min-h-screen flex flex-col">
	<TopHeader
		user={mobileUser}
		{activeSemester}
		canUndo={dashboardReady && $activityHistory.undoStack.length > 0}
		canRedo={dashboardReady && $activityHistory.redoStack.length > 0}
		{undoingToday}
		isAdmin={mobileIsAdmin}
		hasSharedSemester={semesters.some((s) => Boolean(s.isShared))}
		canManageCourses={isSemesterOwner(activeSemester)}
		hideNavLinks={true}
		tabHeaders={headerTabItems}
		{activeNavIndex}
		{navDragOriginIndex}
		{navDragOffsetPx}
		{navDragging}
		{navSettling}
		cutoffDate={showCutoffNotch ? cutoffDate : null}
		onGoHome={() => selectNavTab("home")}
		onResetCutoff={clearCutoff}
		onJumpToCutoff={handleJumpToDate}
		onUndo={handleUndo}
		onRedo={handleRedo}
		onUndoToday={requestUndoToday}
		onOpenHistory={() => (showUndoHistoryModal = true)}
		onOpenNotes={() => {
			if (!dashboardReady) return;
			showNotesModal = true;
		}}
		onOpenPreferences={openPreferencesView}
		onOpenSemesters={() => {
			if (!dashboardReady) return;
			openSemestersView(false);
		}}
		onOpenNewCourse={() => {
			if (!dashboardReady) return;
			editingCourse = null;
			showCourseFormModal = true;
		}}
		onOpenImportCourses={() => {
			if (!dashboardReady) return;
			showImportCoursesModal = true;
		}}
	/>

	<main
		class="w-full pt-4 flex-1 flex flex-col"
		class:desktop-side-nav-pad={!showBottomNav}
	>
		<div class="w-full max-w-6xl mx-auto px-4 sm:px-6">
			<PwaInstallBanner />
		</div>

		{#if dashboardError}
			<div class="w-full max-w-6xl mx-auto px-4 sm:px-6">
				<div class="paper-card p-6 text-center space-y-3 my-4">
					<p class="text-sm font-extrabold text-ink">
						Couldn't load your dashboard
					</p>
					<p class="text-[13px] text-ink-muted">
						{dashboardError}
					</p>
					<button
						type="button"
						onclick={handleRetryDashboard}
						class="paper-btn px-4 py-2 rounded-xl bg-present text-[13px] font-extrabold text-ink"
					>
						Try again
					</button>
				</div>
			</div>
		{:else if !dashboardReady}
			<div class="w-full max-w-6xl mx-auto px-4 sm:px-6">
				<DashboardSkeleton {showBottomNav} />
			</div>
		{:else}
			<div
				bind:this={navDragViewportEl}
				class="tab-pager-viewport overflow-x-clip w-full flex-1 flex flex-col"
				use:tabSwipe={{
					enabled: true,
					getActiveIndex: () => activeNavIndex,
					getTabCount: () => navTabs.length,
					onDragStart: handleNavDragStart,
					onDragMove: handleNavDragMove,
					onDragEnd: handleNavDragEnd,
				}}
			>
				<div
					class="tab-pager-track flex flex-1 items-stretch will-change-transform"
					style="width: {navTabs.length * 100}%; transform: translate3d(calc(-{(activeNavIndex * 100) / navTabs.length}% + {navDragOffsetPx}px), 0, 0); transition: {navDragging || !navSettling ? 'none' : 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)'};"
				>
					{#each navTabs as tab, idx (tab)}
						{@const isActive = activeNavTab === tab}
						{@const isTransitioning = navDragging || navSettling}
						{@const isNeighbor =
							isTransitioning &&
							Math.abs(idx - navDragOriginIndex) <= 1}
						{@const isSlideVisible = isActive || isNeighbor}
						{@const isNeighborSlide =
							!isActive &&
							isNeighbor &&
							(tab !== navDragOriginTab || navDragScrollY === 0)}
						{@const shouldOffsetY =
							isTransitioning &&
							navDragOriginTab !== null &&
							tab !== navDragOriginTab}
						<div
							class="tab-pager-slide shrink-0 min-w-0 flex flex-col"
							class:is-hidden={!isSlideVisible}
							class:is-neighbor={isNeighborSlide}
							style="width: {100 / navTabs.length}%;{isNeighborSlide &&
							navDragNeighborHeight > 0
								? ` --tab-neighbor-height: ${navDragNeighborHeight}px;`
								: ''}{shouldOffsetY && navDragScrollY > 0
								? ` transform: translateY(${navDragScrollY}px);`
								: ''}"
							inert={!isActive}
						>
							<div
								class="bottom-nav-slide-pad w-full max-w-6xl mx-auto px-4 sm:px-6 flex-1 flex flex-col"
								class:compact={showBottomNav}
							>
								{#if tab === "home"}
									{#if !activeSemester}
										{@render emptySemesterState("home")}
									{:else if view.courses.length === 0}
										{@render emptyCoursesState("home")}
									{:else}
										<div class="space-y-5">
											{@render todayClassesBlock()}
											{@render attendanceOverviewBlock()}
										</div>
									{/if}
								{:else if tab === "timetable"}
									{#if !activeSemester}
										{@render emptySemesterState("timetable")}
									{:else if view.courses.length === 0}
										{@render emptyCoursesState("timetable")}
									{:else}
										<div class="space-y-5">
											{@render timetableBlock()}
											{@render timetableImageBlock()}
										</div>
									{/if}
								{:else if tab === "stats"}
									<SharedStatsPanel
										hideTitle
										isLoading={inlineStatsLoading}
										loadError={inlineStatsError}
										stats={inlineStats}
										semesterName={activeSemester?.name ?? null}
										onRetry={() => {
											if (activeSemester?.isShared) {
												void loadInlineStats(activeSemester.id);
											}
										}}
										onBackToDashboard={() => selectNavTab("home")}
									/>
								{:else if tab === "settings"}
									<div class="flex-1 flex flex-col gap-6">
										<PreferencesModal
											embedded
											active={activeNavTab === "settings"}
											userEmail={mobileUser.email}
											courses={view.courses}
											{locationPresets}
											customZones={locationZones}
											{courseZoneMap}
											{locationsLoading}
											{locationsError}
											historyModalOpen={showUndoHistoryModal}
											onEnsureLocations={activeNavTab === "settings"
												? () => void ensureLocationsLoaded()
												: undefined}
											onCreateLocationZone={handleCreateLocationZone}
											onUpdateLocationZone={handleUpdateLocationZone}
											onDeleteLocationZone={handleDeleteLocationZone}
											onToggleCourseZone={handleToggleCourseZone}
											onUndoActivity={handleUndoActivity}
											onRedoActivity={handleRedoActivity}
											onOpenHistory={() => (showUndoHistoryModal = true)}
											onPersist={handlePersistPreferences}
											onDeleteAccount={handleDeleteAccount}
										/>
										{@render appFooter()}
									</div>
								{:else if tab === "semesters"}
									<SemesterModal
										active={activeNavTab === "semesters"}
										{semesters}
										{activeSemester}
										courses={rawCourses}
										{todayIso}
										initialAddMode={semesterModalInitialMode}
										openAddRequest={openSemestersAddRequest}
										switchRequestSeq={semesterSwitchRequestSeq}
										menuRequest={semesterMenuRequest}
										onActionMenuOpenChange={(open) =>
											(semesterMenuOpen = open)}
										onCreate={handleCreateSemester}
										onJoin={handleJoinSemester}
										onUpdate={handleUpdateSemester}
										onActivate={handleActivateSemester}
										onDelete={handleDeleteSemester}
										onDuplicate={handleDuplicateSemester}
										onShareStateChange={handleShareStateChange}
										onToggleCourseHidden={handleToggleCourseHidden}
									/>
								{/if}
							</div>
						</div>
					{/each}
				</div>
			</div>
		{/if}
	</main>
</div>

{#if showAndroidOnboarding}
	<AndroidOnboarding onFinish={handleFinishAndroidOnboarding} />
{/if}

{#if showUndoTodayConfirm}
	<UndoTodayConfirmModal
		{undoingToday}
		onConfirm={handleUndoToday}
		onClose={() => (showUndoTodayConfirm = false)}
	/>
{/if}

{#if showUndoHistoryModal}
	<UndoHistoryModal
		history={$activityHistory}
		activitiesState={{
			semesters,
			activeSemesterId,
			courses: rawCourses,
			records,
			sharedCancellations,
			notes,
			dayNotes,
			locationZones,
			courseZoneMap,
		}}
		{undoingToday}
		onUndo={handleUndo}
		onRedo={handleRedo}
		onJumpTo={handleJumpToHistory}
		onClose={() => (showUndoHistoryModal = false)}
	/>
{/if}

{#if dashboardReady}
	<BottomNavBar
		activeTab={activeNavTab}
		showStats={showStatsTab}
		orientation={showBottomNav ? "horizontal" : "vertical"}
		onSelect={selectNavTab}
	/>
{/if}

<!-- Always-visible bottom-right DB Sync Status Popup -->
<SaveStatusPopup liftForBottomNav={showBottomNav && dashboardReady} />

<!-- Bottom-center Undo/Redo activity confirmation -->
<ActivityToast liftForBottomNav={showBottomNav && dashboardReady} />

<!-- First-time touch swipe/tap instruction guide -->
<SwipeActionGuide />

{#if selectedDetailCourse}
	<CourseDetailModal
		course={selectedDetailCourse}
		excludeWeekends={$userPreferences.excludeWeekends}
		onClose={() => (selectedDetailCourseId = null)}
		onEditCourse={(course) => {
			editingCourse = course;
			showCourseFormModal = true;
		}}
	/>
{/if}

{#if showCourseFormModal}
	{@const isPersonalEdit = Boolean(
		editingCourse &&
			activeSemester?.isShared &&
			!canEditCourseShared(activeSemester, editingCourse),
	)}
	<CourseFormModal
		course={editingCourse}
		defaultThreshold={$userPreferences.defaultThreshold}
		defaultOdIsPresent={$userPreferences.defaultOdIsPresent}
		personalMode={isPersonalEdit}
		canDelete={isSemesterOwner(activeSemester)}
		onClose={() => {
			showCourseFormModal = false;
			editingCourse = null;
		}}
		onSave={handleSaveCourse}
		onDelete={handleDeleteCourse}
		onResetPersonal={handleResetCoursePersonal}
	/>
{/if}

{#if showImportCoursesModal}
	<ImportCoursesModal
		semesterId={activeSemester?.id ?? ""}
		semesterName={activeSemester?.name ?? "this semester"}
		defaultThreshold={$userPreferences.defaultThreshold}
		defaultOdIsPresent={$userPreferences.defaultOdIsPresent}
		onClose={() => (showImportCoursesModal = false)}
		onImport={handleImportCourses}
	/>
{/if}

{#if showAddHolidaysModal && activeSemester}
	<AddHolidaysModal
		{activeSemester}
		{rawCourses}
		{records}
		{sharedCancellations}
		excludeWeekends={$userPreferences.excludeWeekends}
		{todayIso}
		onApply={applyHolidays}
		onClose={() => (showAddHolidaysModal = false)}
	/>
{/if}

{#if showNotesModal}
	<NotesModal
		{activeSemester}
		{rawCourses}
		{records}
		{sharedCancellations}
		{notes}
		{dayNotes}
		onClose={() => (showNotesModal = false)}
		onMark={handleMark}
		onUnmark={handleUnmark}
		onReschedule={handleReschedule}
		onDeleteComp={handleDeleteComp}
		onSaveNote={handleSaveNote}
		onBulkMarkDay={handleBulkMarkDay}
		onBulkUnmarkDay={handleBulkUnmarkDay}
		onSaveDayNote={handleSaveDayNote}
	/>
{/if}

<style>
	.desktop-side-nav-pad {
		padding-left: 5.25rem;
	}

	@media (min-width: 1320px) {
		.desktop-side-nav-pad {
			padding-left: 0;
		}
	}

	.tab-pager-slide.is-hidden {
		height: 0;
		align-self: flex-start;
		overflow: hidden;
		visibility: hidden;
		pointer-events: none;
	}

	.tab-pager-slide.is-neighbor {
		height: var(--tab-neighbor-height, auto);
		max-height: var(--tab-neighbor-height, 100dvh);
		align-self: flex-start;
		overflow: hidden;
		pointer-events: none;
	}

	.bottom-nav-slide-pad {
		padding-bottom: 1.5rem;
	}

	.bottom-nav-slide-pad.compact {
		padding-bottom: calc(5.75rem + env(safe-area-inset-bottom, 0px));
	}

	@media (prefers-reduced-motion: reduce) {
		.tab-pager-track {
			transition: none !important;
		}
	}
</style>
