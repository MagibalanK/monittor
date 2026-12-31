<script lang="ts">
	import { goto } from "$app/navigation";
	import { onDestroy, onMount } from "svelte";
	import { cubicOut } from "svelte/easing";
	import { fade, scale } from "svelte/transition";
	import {
		ArrowLeftRight,
		BarChart3,
		BookPlus,
		ChevronDown,
		Globe,
		GraduationCap,
		Loader2,
		LogOut,
		MoreVertical,
		Settings,
		Shield,
		StickyNote,
		User as UserIcon,
		ArrowDownToLine,
		X,
	} from "lucide-svelte";
	import { logoutMobileApi } from "$lib/api/client";
	import { logoutMobileSession } from "$lib/mobile/auth";
	import { isNativeAndroid } from "$lib/mobile/platform";
	import type { AuthUser, SemesterDTO } from "$lib/types";
	import { clientPreferences } from "$lib/preferences/client";
	import { portal } from "$lib/utils/portal";
	import { lockScroll } from "$lib/utils/scrollLock";
	import CutoffNotch from "./CutoffNotch.svelte";
	import MonittorLogo from "./MonittorLogo.svelte";
	import UndoRedoBar from "./UndoRedoBar.svelte";
	import { COMPACT_ENTER_Y, nextCompactState } from "./topHeaderScroll";

	let {
		user,
		activeSemester,
		canUndo = false,
		canRedo = false,
		undoingToday = false,
		isAdmin = false,
		hasSharedSemester = false,
		canManageCourses = true,
		hideNavLinks = false,
		tabHeaders = [],
		activeNavIndex = 0,
		navDragOriginIndex = 0,
		navDragOffsetPx = 0,
		navDragging = false,
		navSettling = false,
		cutoffDate = null,
		onGoHome,
		onResetCutoff,
		onJumpToCutoff,
		onUndo,
		onRedo,
		onUndoToday,
		onOpenHistory,
		onOpenNotes,
		onOpenPreferences,
		onOpenSemesters,
		onOpenNewCourse,
		onOpenImportCourses,
	}: {
		user: AuthUser;
		activeSemester: SemesterDTO | null;
		canUndo?: boolean;
		canRedo?: boolean;
		undoingToday?: boolean;
		isAdmin?: boolean;
		hasSharedSemester?: boolean;
		canManageCourses?: boolean;
		hideNavLinks?: boolean;
		tabHeaders?: readonly {
			key: string;
			title: string;
			subtitle?: string | null;
			badge?: string | null;
			showGlobe?: boolean;
			onSwitchSemester?: () => void;
			onOpenMenu?: (anchorEl: HTMLElement) => void;
			menuOpen?: boolean;
		}[];
		activeNavIndex?: number;
		navDragOriginIndex?: number;
		navDragOffsetPx?: number;
		navDragging?: boolean;
		navSettling?: boolean;
		cutoffDate?: string | null;
		onGoHome?: () => void;
		onResetCutoff?: () => void;
		onJumpToCutoff?: (dateIso: string) => void;
		onUndo?: () => void;
		onRedo?: () => void;
		onUndoToday?: () => void;
		onOpenHistory?: () => void;
		onOpenNotes: () => void;
		onOpenPreferences: () => void;
		onOpenSemesters: () => void;
		onOpenNewCourse: () => void;
		onOpenImportCourses: () => void;
	} = $props();

	let menuOpen = $state(false);
	let showLogoutConfirm = $state(false);
	let loggingOut = $state(false);
	let compact = $state(false);

	const headerSlotCount = $derived(tabHeaders.length + 1);
	const activeHeaderIndex = $derived(Math.max(0, activeNavIndex - 1));
	const isHeaderStaticSwipe = $derived(
		navDragging &&
			(navDragOriginIndex === 0 ||
				(navDragOriginIndex === 1 && navDragOffsetPx > 0)),
	);
	const headerDragOffsetPx = $derived(
		navDragging && !isHeaderStaticSwipe ? navDragOffsetPx : 0,
	);
	const headerTransitioning = $derived(navDragging || navSettling);

	$effect(() => {
		if (activeHeaderIndex !== 0 || navDragging) {
			menuOpen = false;
		}
	});

	function handleScroll() {
		const next = nextCompactState(compact, window.scrollY);
		if (next !== compact) {
			compact = next;
		}
	}

	onMount(() => {
		compact = window.scrollY >= COMPACT_ENTER_Y;
		window.addEventListener("scroll", handleScroll, { passive: true });
	});

	onDestroy(() => {
		if (typeof window !== "undefined") {
			window.removeEventListener("scroll", handleScroll);
		}
	});

	const initials = $derived.by(() => {
		const source = user.name?.trim() || user.email;
		const parts = source.split(/\s+/);
		if (parts.length >= 2) {
			return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
		}
		return source.slice(0, 2).toUpperCase();
	});

	function handleWindowPointerDown(event: PointerEvent) {
		const target = event.target as HTMLElement | null;
		if (menuOpen && target && !target.closest("[data-profile-menu]")) {
			menuOpen = false;
		}
	}

	function handleWindowKeydown(event: KeyboardEvent) {
		if (event.key === "Escape" && showLogoutConfirm && !loggingOut) {
			showLogoutConfirm = false;
		}
	}

	function openLogoutConfirm() {
		menuOpen = false;
		loggingOut = false;
		showLogoutConfirm = true;
	}

	const hasNotch = $derived(Boolean(cutoffDate && onResetCutoff));
	const statsHref = $derived(
		activeSemester?.isShared
			? `/stats?semester=${encodeURIComponent(activeSemester.id)}`
			: "/stats",
	);
	const showSharedStats = $derived(
		Boolean(activeSemester?.isShared || hasSharedSemester),
	);
	const nativeAndroid = $derived(isNativeAndroid());

	async function handleMobileLogout() {
		if (loggingOut) return;
		loggingOut = true;
		try {
			await logoutMobileApi();
		} catch {
			// Still clear local credentials even if offline
		}
		try {
			await logoutMobileSession();
			clientPreferences.reset();
			await goto("/login", { replaceState: true });
		} catch {
			loggingOut = false;
		}
	}
</script>

<svelte:window
	onpointerdown={handleWindowPointerDown}
	onkeydown={handleWindowKeydown}
/>

<!-- Reserves the expanded header height so compacting the fixed bar never shifts page layout -->
<div
	class="header-spacer shrink-0"
	class:has-notch={hasNotch && activeHeaderIndex === 0}
	aria-hidden="true"
></div>

<header
	class="top-header fixed inset-x-0 z-40"
	class:compact
	class:has-notch={hasNotch && activeHeaderIndex === 0}
>
	<div
		class="header-track flex items-stretch will-change-transform"
		style="width: {headerSlotCount * 100}%; transform: translate3d(calc(-{(activeHeaderIndex * 100) / headerSlotCount}% + {headerDragOffsetPx}px), 0, 0); transition: {navDragging || !navSettling ? 'none' : 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)'};"
	>
		<!-- Slot 0: Shared by Home & Timetable (stays pinned when swiping between them) -->
		<div
			class="relative shrink-0 min-w-0"
			style="width: {100 / headerSlotCount}%; visibility: {activeHeaderIndex === 0 || headerTransitioning ? 'visible' : 'hidden'};"
			inert={activeHeaderIndex !== 0}
		>
			{#if cutoffDate && onResetCutoff}
				<div class="notch-anchor absolute top-full inset-x-0 pointer-events-none">
					<CutoffNotch
						{cutoffDate}
						onReset={onResetCutoff}
						onJump={onJumpToCutoff}
					/>
				</div>
			{/if}
			<div
				class="header-inner w-full max-w-6xl mx-auto px-4 sm:px-6 flex items-center justify-between gap-2 sm:gap-3"
			>
		<!-- Left: Brand -->
		<a
			href="/"
			onclick={(e) => {
				if (onGoHome) {
					e.preventDefault();
					onGoHome();
				}
			}}
			class="brand-link flex items-center shrink-0 hover:opacity-90 transition-opacity"
			aria-label="Monittor"
		>
			<MonittorLogo variant="full" class="brand-logo" />
		</a>

		<!-- Right: Undo/Redo + Profile Dropdown -->
		<div
			class="relative flex items-center gap-1 min-[400px]:gap-1.5 sm:gap-2 shrink-0"
			data-profile-menu
		>
			{#if onUndo && onRedo && onUndoToday}
				<div class="inline-flex shrink-0">
					<UndoRedoBar
						{canUndo}
						{canRedo}
						{undoingToday}
						{onUndo}
						{onRedo}
						{onUndoToday}
						{onOpenHistory}
					/>
				</div>
			{/if}

			<button
				type="button"
				onclick={() => (menuOpen = !menuOpen)}
				class="account-btn paper-btn flex items-center rounded-xl bg-surface hover:bg-info-subtle text-ink"
				aria-expanded={menuOpen}
				aria-label="Open profile menu"
			>
				{#if user.avatarUrl}
					<img
						src={user.avatarUrl}
						alt={user.name ?? user.email}
						class="avatar rounded-lg object-cover border border-edge shrink-0"
					/>
				{:else}
					<span
						class="avatar avatar-initials rounded-lg bg-forecast border border-edge flex items-center justify-center font-extrabold text-ink shrink-0"
					>
						{initials}
					</span>
				{/if}
				<span
					class="account-name hidden md:block text-[13.5px] font-bold text-ink truncate"
				>
					{user.name ?? user.email.split("@")[0]}
				</span>
				<ChevronDown
					strokeWidth={2.25}
					class="w-4 h-4 shrink-0 text-ink"
				/>
			</button>

			{#if menuOpen}
				<div
					transition:scale={{
						start: 0.94,
						duration: 150,
						opacity: 0,
						easing: cubicOut,
					}}
					class="paper-card origin-top-right absolute right-0 top-[calc(100%+8px)] w-64 p-2 z-50 bg-surface-raised"
				>
					<div class="py-1.5 space-y-1">
						{#if activeSemester && canManageCourses}
							<button
								type="button"
								onclick={() => {
									menuOpen = false;
									onOpenNewCourse();
								}}
								class="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13.5px] font-bold text-ink-strong hover:bg-surface-subtle-hover transition-colors text-left"
							>
								<BookPlus class="w-4 h-4" />
								Add Course
							</button>
						{/if}

						{#if activeSemester && canManageCourses}
							<button
								type="button"
								onclick={() => {
									menuOpen = false;
									onOpenImportCourses();
								}}
								class="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13.5px] font-bold text-ink-strong hover:bg-surface-subtle-hover transition-colors text-left"
							>
								<ArrowDownToLine class="w-4 h-4" />
								Import Courses
							</button>
						{/if}

						<button
							type="button"
							onclick={() => {
								menuOpen = false;
								onOpenNotes();
							}}
							class="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13.5px] font-bold text-ink-strong hover:bg-surface-subtle-hover transition-colors text-left"
						>
							<StickyNote class="w-4 h-4" />
							Notes
						</button>

						{#if !hideNavLinks}
							<button
								type="button"
								onclick={() => {
									menuOpen = false;
									onOpenPreferences();
								}}
								class="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13.5px] font-bold text-ink-strong hover:bg-surface-subtle-hover transition-colors text-left"
							>
								<Settings class="w-4 h-4" />
								Settings
							</button>

							<button
								type="button"
								onclick={() => {
									menuOpen = false;
									onOpenSemesters();
								}}
								class="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13.5px] font-bold text-ink-strong hover:bg-surface-subtle-hover transition-colors text-left"
							>
								<GraduationCap
									class="w-[18px] h-[18px] -mx-[1px] shrink-0"
									strokeWidth={16 / 9}
								/>
								Semesters
							</button>

							{#if showSharedStats}
								<a
									href={statsHref}
									onclick={() => (menuOpen = false)}
									class="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13.5px] font-bold text-ink-strong hover:bg-surface-subtle-hover transition-colors text-left"
								>
									<BarChart3 class="w-4 h-4" />
									Shared Stats
								</a>
							{/if}
						{/if}

						{#if isAdmin}
							<a
								href="/admin"
								onclick={() => (menuOpen = false)}
								class="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13.5px] font-bold text-ink-strong hover:bg-surface-subtle-hover transition-colors text-left"
							>
								<Shield class="w-4 h-4" />
								Admin
							</a>
						{/if}
					</div>

					<div class="pt-1 border-t border-dashed border-edge-subtle">
						<div class="px-3 py-2.5 border-dashed border-edge-subtle">
							<div class="flex items-center gap-2">
								<!-- <p
									class="text-xs font-extrabold text-ink truncate"
								>
									{user.name ?? "Student"}
								</p> -->
							</div>
							<p
								class="text-xs text-ink-muted truncate mt-0.5"
							>
								{user.email}
							</p>
						</div>
						<button
							type="button"
							onclick={openLogoutConfirm}
							class="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13.5px] font-bold text-ink-strong hover:bg-surface-subtle-hover transition-colors text-left"
						>
							<LogOut class="w-4 h-4" />
							Logout
						</button>
					</div>
				</div>
			{/if}
		</div>
			</div>
		</div>

		<!-- Slots 1+: Tab title bars for Statistics, Settings, Semester -->
		{#each tabHeaders as item, idx (item.key)}
			{@const slotIdx = idx + 1}
			<div
				class="shrink-0 min-w-0"
				style="width: {100 / headerSlotCount}%; visibility: {activeHeaderIndex === slotIdx || headerTransitioning ? 'visible' : 'hidden'};"
				inert={activeHeaderIndex !== slotIdx}
			>
				<div
					class="header-inner w-full max-w-6xl mx-auto px-4 sm:px-6 flex items-center justify-between gap-2 min-w-0"
				>
					{#if item.onSwitchSemester}
						<button
							type="button"
							onclick={item.onSwitchSemester}
							class="paper-btn w-8 h-8 rounded-xl bg-surface hover:bg-surface-subtle-hover text-ink flex items-center justify-center shrink-0"
							title="Change semester"
							aria-label="Change semester"
						>
							<ArrowLeftRight class="w-3.5 h-3.5" />
						</button>
					{:else if item.onOpenMenu}
						<span class="w-8 h-8 shrink-0" aria-hidden="true"></span>
					{/if}

					<div class="brand-link flex-1 flex flex-col items-center justify-center min-w-0">
						<div class="flex items-center justify-center gap-1.5 min-w-0 max-w-full">
							{#if item.showGlobe}
								<Globe
									class="w-4 h-4 text-ink-secondary shrink-0"
									aria-label="Shared semester"
								/>
							{/if}
							<h1
								class="text-xl sm:text-2xl font-semibold tracking-tight text-ink leading-tight truncate"
							>
								{item.title}
							</h1>
							{#if item.badge}
								<span
									class="inline-flex items-center px-2.5 py-0.5 rounded-full border border-edge-subtle bg-surface-subtle text-[12px] font-bold text-ink-secondary truncate shrink-0 max-w-36"
								>
									{item.badge}
								</span>
							{/if}
						</div>
						{#if item.subtitle}
							<p
								class="text-[11.5px] font-mono-num text-ink-muted leading-tight mt-0.5 truncate max-w-full"
							>
								{item.subtitle}
							</p>
						{/if}
					</div>

					{#if item.onOpenMenu}
						<button
							type="button"
							onclick={(e) => item.onOpenMenu?.(e.currentTarget)}
							class="paper-btn w-8 h-8 rounded-xl bg-surface hover:bg-surface-subtle-hover text-ink flex items-center justify-center shrink-0"
							title="Semester options"
							aria-label="Semester options"
							aria-haspopup="menu"
							aria-expanded={Boolean(item.menuOpen)}
						>
							<MoreVertical class="w-4 h-4" />
						</button>
					{:else if item.onSwitchSemester}
						<span class="w-8 h-8 shrink-0" aria-hidden="true"></span>
					{/if}
				</div>
			</div>
		{/each}
	</div>
</header>

{#if showLogoutConfirm}
	<div
		use:portal
		use:lockScroll
		transition:fade={{ duration: 160 }}
		class="modal-backdrop fixed inset-0 z-[10005] bg-backdrop backdrop-blur-[1px] flex items-center justify-center overflow-hidden overscroll-contain"
		onclick={(e) => {
			if (e.target === e.currentTarget && !loggingOut) {
				showLogoutConfirm = false;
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
			aria-labelledby="logout-confirm-title"
		>
			<div
				data-modal-titlebar
				class="flex items-start justify-between gap-3"
			>
				<div>
					<h3
						id="logout-confirm-title"
						class="text-lg font-semibold text-ink leading-tight"
					>
						Log out?
					</h3>
					<p class="text-[13px] text-ink-muted mt-1.5 leading-relaxed">
						You will be signed out of
						<span class="font-bold text-ink-strong break-all"
							>{user.email}</span
						>
						on this device.
					</p>
				</div>
				<button
					type="button"
					disabled={loggingOut}
					onclick={() => (showLogoutConfirm = false)}
					class="p-1 rounded-lg text-ink-subtle hover:text-ink-hover hover:bg-surface-subtle-hover shrink-0 disabled:opacity-40"
					aria-label="Close logout dialog"
				>
					<X class="w-4 h-4" />
				</button>
			</div>

			<div class="flex items-center justify-end gap-2 pt-1">
				<button
					type="button"
					disabled={loggingOut}
					onclick={() => (showLogoutConfirm = false)}
					class="paper-btn px-3.5 py-2 rounded-xl bg-surface hover:bg-surface-muted-hover text-[13px] font-bold text-ink-strong disabled:opacity-50"
				>
					Cancel
				</button>
				{#if nativeAndroid}
					<button
						type="button"
						disabled={loggingOut}
						onclick={() => void handleMobileLogout()}
						class="paper-btn px-4 py-2 rounded-xl bg-absent hover:bg-absent-hover text-[13px] font-extrabold text-absent-ink inline-flex items-center gap-1.5 disabled:opacity-50"
					>
						{#if loggingOut}
							<Loader2 class="w-3.5 h-3.5 animate-spin" />
							<span>Logging out...</span>
						{:else}
							<span>Logout</span>
						{/if}
					</button>
				{:else}
					<form
						method="POST"
						action="/auth/logout"
						onsubmit={() => {
							loggingOut = true;
							clientPreferences.reset();
						}}
					>
						<button
							type="submit"
							disabled={loggingOut}
							class="paper-btn px-4 py-2 rounded-xl bg-absent hover:bg-absent-hover text-[13px] font-extrabold text-absent-ink inline-flex items-center gap-1.5 disabled:opacity-50"
						>
							{#if loggingOut}
								<Loader2 class="w-3.5 h-3.5 animate-spin" />
								<span>Logging out...</span>
							{:else}
								<span>Logout</span>
							{/if}
						</button>
					</form>
				{/if}
			</div>
		</div>
	</div>
{/if}

<style>
	.top-header {
		top: var(--app-update-bar-h, 0px);
		overflow-x: clip;
	}

	/* ── Base (expanded) ───────────────────────────────────────────────── */
	.top-header::before {
		content: "";
		position: absolute;
		inset: 0;
		z-index: -1;
		pointer-events: none;
		background-color: var(--t-canvas-bg);
		border-bottom: 1px solid var(--t-border-subtle);
		opacity: 0;
		transition: opacity 200ms ease;
	}

	/* When the cutoff notch hangs below the title bar, keep the header backdrop opaque
	   from scrollY = 0 and let CutoffNotch draw the unified bottom border silhouette. */
	.top-header.has-notch::before {
		opacity: 1;
		border-bottom-color: transparent;
	}

	.notch-anchor {
		z-index: -2;
	}

	.header-spacer {
		height: calc(75px + env(safe-area-inset-top, 0px));
		transition: height 200ms ease;
	}

	@media (max-width: 767px) {
		.header-spacer.has-notch {
			height: calc(113px + env(safe-area-inset-top, 0px));
		}
	}

	.header-inner {
		padding-top: calc(24px + env(safe-area-inset-top, 0px));
		padding-bottom: 8px;
		transition:
			padding-top 220ms ease,
			padding-bottom 220ms ease;
	}

	.brand-link {
		min-height: 40px;
		transition:
			min-height 220ms ease,
			opacity 150ms ease;
	}

	.brand-link :global(.brand-logo) {
		height: 22px;
		width: auto;
		transform-origin: left center;
		transition:
			height 220ms ease,
			transform 220ms ease;
	}

	@media (min-width: 400px) {
		.brand-link :global(.brand-logo) {
			height: 25px;
		}
	}

	@media (min-width: 640px) {
		.brand-link :global(.brand-logo) {
			height: 30px;
		}
	}

	.account-btn {
		gap: 5px;
		padding: 5px 7px;
		transition:
			gap 220ms ease,
			padding 220ms ease;
	}

	@media (min-width: 640px) {
		.account-btn {
			gap: 8px;
			padding: 6px 10px;
		}
	}

	.avatar {
		width: 28px;
		height: 28px;
		transition:
			width 220ms ease,
			height 220ms ease;
	}

	.account-name {
		max-width: 130px;
		opacity: 1;
		overflow: hidden;
		transition:
			max-width 220ms ease,
			margin-right 220ms ease,
			opacity 150ms ease;
	}

	/* ── Compact (scrolled) ────────────────────────────────────────────── */
	.compact::before {
		opacity: 1;
	}

	.compact .header-inner {
		padding-top: calc(6px + env(safe-area-inset-top, 0px));
		padding-bottom: 6px;
	}

	/* When the undismissable update bar occupies env(safe-area-inset-top),
	   avoid reserving the safe-area inset a second time inside the header. */
	:global(:root[data-update-bar="1"]) .header-spacer {
		height: 75px;
	}

	@media (max-width: 767px) {
		:global(:root[data-update-bar="1"]) .header-spacer.has-notch {
			height: 113px;
		}
	}

	:global(:root[data-update-bar="1"]) .header-inner {
		padding-top: 24px;
	}

	:global(:root[data-update-bar="1"]) .compact .header-inner {
		padding-top: 6px;
	}

	.compact .brand-link {
		min-height: 34px;
	}

	.compact .brand-link :global(.brand-logo) {
		transform: scale(0.84);
	}

	.compact .account-btn {
		gap: 6px;
		padding: 4px 6px;
	}

	.compact .avatar {
		width: 24px;
		height: 24px;
	}

	.compact .account-name {
		max-width: 0;
		margin-right: -6px;
		opacity: 0;
	}

	@media (prefers-reduced-motion: reduce) {
		.header-spacer,
		.header-track,
		.top-header::before,
		.top-header * {
			transition-duration: 0.01ms !important;
		}
	}
</style>
