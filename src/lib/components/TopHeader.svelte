<script lang="ts">
	import { onDestroy, onMount } from "svelte";
	import { cubicOut } from "svelte/easing";
	import { scale } from "svelte/transition";
	import {
		BookPlus,
		CalendarRange,
		ChevronDown,
		LogOut,
		Shield,
		SlidersHorizontal,
		StickyNote,
		User as UserIcon,
		ArrowDownToLine,
	} from "lucide-svelte";
	import type { AuthUser, SemesterDTO } from "$lib/types";
	import { clientPreferences } from "$lib/preferences/client";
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
	let compact = $state(false);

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
</script>

<svelte:window onpointerdown={handleWindowPointerDown} />

<!-- Reserves the expanded header height so compacting the fixed bar never shifts page layout -->
<div class="header-spacer shrink-0" aria-hidden="true"></div>

<header class="top-header fixed top-0 inset-x-0 z-40" class:compact>
	<div
		class="header-inner w-full max-w-6xl mx-auto px-4 sm:px-6 flex items-center justify-between gap-2 sm:gap-3"
	>
		<!-- Left: Brand -->
		<a
			href="/"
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
				class="account-btn paper-btn flex items-center rounded-xl bg-white hover:bg-[#EFF6FF] text-gray-900"
				aria-expanded={menuOpen}
				aria-label="Open profile menu"
			>
				{#if user.avatarUrl}
					<img
						src={user.avatarUrl}
						alt={user.name ?? user.email}
						class="avatar rounded-lg object-cover border border-gray-800 shrink-0"
					/>
				{:else}
					<span
						class="avatar avatar-initials rounded-lg bg-[#C4B5FD] border border-gray-800 flex items-center justify-center font-extrabold text-gray-900 shrink-0"
					>
						{initials}
					</span>
				{/if}
				<span
					class="account-name hidden md:block text-xs font-bold text-gray-900 truncate"
				>
					{user.name ?? user.email.split("@")[0]}
				</span>
				<ChevronDown
					strokeWidth={2.25}
					class="w-4 h-4 shrink-0 text-gray-900"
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
					class="paper-card origin-top-right absolute right-0 top-[calc(100%+8px)] w-64 p-2 z-50 bg-[#FFFDF8]"
				>
					<div class="py-1.5 space-y-1">
						{#if activeSemester}
							<button
								type="button"
								onclick={() => {
									menuOpen = false;
									onOpenNewCourse();
								}}
								class="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-bold text-gray-800 hover:bg-gray-100 transition-colors text-left"
							>
								<BookPlus class="w-4 h-4" />
								Add Course
							</button>
						{/if}

						{#if activeSemester}
							<button
								type="button"
								onclick={() => {
									menuOpen = false;
									onOpenImportCourses();
								}}
								class="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-bold text-gray-800 hover:bg-gray-100 transition-colors text-left"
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
							class="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-bold text-gray-800 hover:bg-gray-100 transition-colors text-left"
						>
							<StickyNote class="w-4 h-4" />
							Notes
						</button>

						<button
							type="button"
							onclick={() => {
								menuOpen = false;
								onOpenPreferences();
							}}
							class="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-bold text-gray-800 hover:bg-gray-100 transition-colors text-left"
						>
							<SlidersHorizontal class="w-4 h-4" />
							Settings
						</button>

						<button
							type="button"
							onclick={() => {
								menuOpen = false;
								onOpenSemesters();
							}}
							class="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-bold text-gray-800 hover:bg-gray-100 transition-colors text-left"
						>
							<CalendarRange class="w-4 h-4" />
							Semesters
						</button>

						{#if isAdmin}
							<a
								href="/admin"
								onclick={() => (menuOpen = false)}
								class="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-bold text-gray-800 hover:bg-gray-100 transition-colors text-left"
							>
								<Shield class="w-4 h-4" />
								Admin
							</a>
						{/if}
					</div>

					<div class="pt-1 border-t border-dashed border-gray-300">
						<div class="px-3 py-2.5 border-dashed border-gray-300">
							<div class="flex items-center gap-2">
								<!-- <p
									class="text-xs font-extrabold text-gray-900 truncate"
								>
									{user.name ?? "Student"}
								</p> -->
							</div>
							<p
								class="text-[11px] text-gray-600 truncate mt-0.5"
							>
								{user.email}
							</p>
						</div>
						<form
							method="POST"
							action="/auth/logout"
							onsubmit={() => clientPreferences.reset()}
						>
							<button
								type="submit"
								class="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-bold text-gray-800 hover:bg-gray-100 transition-colors text-left"
							>
								<LogOut class="w-4 h-4" />
								Logout
							</button>
						</form>
					</div>
				</div>
			{/if}
		</div>
	</div>
</header>

<style>
	/* ── Base (expanded) ───────────────────────────────────────────────── */
	.top-header::before {
		content: "";
		position: absolute;
		inset: 0;
		z-index: -1;
		pointer-events: none;
		background-color: #fbfbfd;
		border-bottom: 1px solid #d1d5db;
		opacity: 0;
		transition: opacity 200ms ease;
	}

	:global(html.dark) .top-header::before {
		background-color: #13161f;
		border-bottom-color: #363e54;
	}

	.header-spacer {
		height: calc(75px + env(safe-area-inset-top, 0px));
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
		.top-header::before,
		.top-header * {
			transition-duration: 0.01ms !important;
		}
	}
</style>
