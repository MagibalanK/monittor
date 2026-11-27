<script lang="ts">
	import { onDestroy, onMount } from "svelte";
	import {
		BookPlus,
		CalendarCheck2,
		CalendarRange,
		ChevronDown,
		LogOut,
		SlidersHorizontal,
		User as UserIcon,
		ArrowDownToLine,
	} from "lucide-svelte";
	import type { AuthUser, SemesterDTO } from "$lib/types";
	import { clientPreferences } from "$lib/preferences/client";
	import UndoRedoBar from "./UndoRedoBar.svelte";
	import { COMPACT_THRESHOLD, snapTarget } from "./topHeaderScroll";

	let {
		user,
		activeSemester,
		canUndo = false,
		canRedo = false,
		undoingToday = false,
		onUndo,
		onRedo,
		onUndoToday,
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
		onUndo?: () => void;
		onRedo?: () => void;
		onUndoToday?: () => void;
		onOpenPreferences: () => void;
		onOpenSemesters: () => void;
		onOpenNewCourse: () => void;
		onOpenImportCourses: () => void;
	} = $props();

	let menuOpen = $state(false);
	let compact = $state(false);

	let snapping = false;
	let snapGrace: ReturnType<typeof setTimeout> | undefined;
	let snapDebounce: ReturnType<typeof setTimeout> | undefined;

	function doSnap() {
		if (snapping) return;
		const target = snapTarget(window.scrollY);
		if (target === null) return;
		snapping = true;
		// Set compact to its final target state right now so the CSS
		// transition runs once cleanly, without toggling during the scroll.
		compact = target >= COMPACT_THRESHOLD;
		window.scrollTo({ top: target, behavior: "smooth" });
		clearTimeout(snapGrace);
		snapGrace = setTimeout(() => {
			snapping = false;
			snapGrace = undefined;
			// Reconcile in case the smooth scroll landed slightly off.
			compact = window.scrollY >= COMPACT_THRESHOLD;
		}, 600);
	}

	function handleScroll() {
		// While snapping, do not update compact — the transition is already
		// running toward the target state; touching compact would flicker it.
		if (!snapping) {
			compact = window.scrollY >= COMPACT_THRESHOLD;
			clearTimeout(snapDebounce);
			snapDebounce = setTimeout(doSnap, 120);
		}
	}

	function handleScrollEnd() {
		if (snapping) return;
		clearTimeout(snapDebounce);
		snapDebounce = undefined;
		doSnap();
	}

	onMount(() => {
		compact = window.scrollY >= COMPACT_THRESHOLD;
		window.addEventListener("scroll", handleScroll, { passive: true });
		if ("onscrollend" in window) {
			window.addEventListener("scrollend", handleScrollEnd);
		}
	});

	onDestroy(() => {
		if (typeof window !== "undefined") {
			window.removeEventListener("scroll", handleScroll);
			window.removeEventListener("scrollend", handleScrollEnd);
		}
		clearTimeout(snapDebounce);
		clearTimeout(snapGrace);
	});

	const initials = $derived.by(() => {
		const source = user.name?.trim() || user.email;
		const parts = source.split(/\s+/);
		if (parts.length >= 2) {
			return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
		}
		return source.slice(0, 2).toUpperCase();
	});

	function handleWindowClick(event: MouseEvent) {
		const target = event.target as HTMLElement | null;
		if (menuOpen && target && !target.closest("[data-profile-menu]")) {
			menuOpen = false;
		}
	}
</script>

<svelte:window onclick={handleWindowClick} />

<header class="top-header sticky top-0 z-40 w-full" class:compact>
	<div
		class="header-inner w-full max-w-6xl mx-auto px-4 sm:px-6 flex items-center justify-between gap-3"
	>
		<!-- Left: Brand -->
		<a href="/" class="brand-link flex items-center shrink-0 group">
			<div
				class="logo-box bg-[#86EFAC] border-[1.5px] border-gray-800 flex items-center justify-center"
			>
				<CalendarCheck2 class="logo-icon text-gray-900" />
			</div>
			<div class="brand-text">
				<span
					class="brand-title font-extrabold tracking-tight text-gray-900 leading-none block"
				>
					Monittor
				</span>
				<span
					class="tagline text-[10px] font-semibold uppercase tracking-widest text-gray-500"
				>
					Attendance
				</span>
			</div>
		</a>

		<!-- Right: Undo/Redo (≥720px) + Profile Dropdown -->
		<div
			class="relative flex items-center gap-2 shrink-0"
			data-profile-menu
		>
			{#if onUndo && onRedo && onUndoToday}
				<div class="hidden min-[720px]:inline-flex shrink-0">
					<UndoRedoBar
						inline={true}
						{canUndo}
						{canRedo}
						{undoingToday}
						{onUndo}
						{onRedo}
						{onUndoToday}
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
					class="paper-card absolute right-0 top-[calc(100%+8px)] w-64 p-2 z-50 bg-[#FFFDF8]"
				>
					<div class="py-1.5 space-y-1">
						{#if activeSemester}
							<button
								type="button"
								onclick={() => {
									menuOpen = false;
									onOpenNewCourse();
								}}
								class="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-bold text-gray-800 hover:bg-[#ECFDF5] transition-colors text-left"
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
								class="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-bold text-gray-800 hover:bg-[#EFF6FF] transition-colors text-left"
							>
								<ArrowDownToLine class="w-4 h-4" />
								Import Courses
							</button>
						{/if}

						<button
							type="button"
							onclick={() => {
								menuOpen = false;
								onOpenPreferences();
							}}
							class="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-bold text-gray-800 hover:bg-[#EFF6FF] transition-colors text-left"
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
							class="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-bold text-gray-800 hover:bg-[#FEFCE8] transition-colors text-left"
						>
							<CalendarRange class="w-4 h-4" />
							Semesters
						</button>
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
								class="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-bold transition-colors text-left"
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
	.top-header {
		background-color: transparent;
		border-bottom: 1px solid transparent;
		transition:
			background-color 220ms ease,
			border-color 220ms ease,
			backdrop-filter 220ms ease,
			-webkit-backdrop-filter 220ms ease;
	}

	.header-inner {
		padding-top: 24px;
		padding-bottom: 8px;
		transition: padding-top 220ms ease;
	}

	.brand-link {
		gap: 10px;
		transition: gap 220ms ease;
	}

	.logo-box {
		width: 40px;
		height: 40px;
		border-radius: 12px;
		transition:
			width 220ms ease,
			height 220ms ease,
			border-radius 220ms ease;
	}

	.logo-icon {
		width: 20px;
		height: 20px;
		transition:
			width 220ms ease,
			height 220ms ease;
	}

	.brand-text {
		display: flex;
		flex-direction: column;
		justify-content: center;
		height: 40px;
		transition: height 220ms ease;
	}

	.brand-title {
		font-size: 20px;
		transition: font-size 220ms ease;
	}

	.tagline {
		line-height: 12px;
		max-height: 12px;
		opacity: 1;
		overflow: hidden;
		transition:
			max-height 220ms ease,
			opacity 160ms ease;
	}

	.account-btn {
		gap: 8px;
		padding: 6px 10px;
		transition:
			gap 220ms ease,
			padding 220ms ease;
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
			opacity 160ms ease;
	}

	/* ── Compact (scrolled) ────────────────────────────────────────────── */
	.compact {
		background-color: rgba(251, 251, 253, 0.88);
		border-color: rgba(209, 213, 219, 0.65);
		backdrop-filter: blur(10px);
		-webkit-backdrop-filter: blur(10px);
	}

	:global(html.dark) .compact {
		background-color: rgba(19, 22, 31, 0.88);
		border-color: rgba(54, 62, 84, 0.75);
	}

	.compact .header-inner {
		padding-top: 8px;
	}

	.compact .brand-link {
		gap: 8px;
	}

	.compact .logo-box {
		width: 32px;
		height: 32px;
		border-radius: 8px;
	}

	.compact .logo-icon {
		width: 16px;
		height: 16px;
	}

	.compact .brand-text {
		height: 32px;
	}

	.compact .brand-title {
		font-size: 16px;
	}

	.compact .tagline {
		max-height: 0;
		opacity: 0;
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
		opacity: 0;
	}
</style>
