<script lang="ts">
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

<header
	class="w-full max-w-6xl mx-auto px-4 sm:px-6 pt-6 pb-2 flex items-center justify-between gap-3"
>
	<!-- Left: Brand -->
	<div class="flex items-center min-w-0">
		<a href="/" class="flex items-center gap-2.5 shrink-0 group">
			<div
				class="w-10 h-10 rounded-xl bg-[#86EFAC] border-[1.5px] border-gray-800 flex items-center justify-center"
			>
				<CalendarCheck2 class="w-5 h-5 text-gray-900" />
			</div>
			<div>
				<span
					class="text-xl font-extrabold tracking-tight text-gray-900 block leading-none"
				>
					Monittor
				</span>
				<span
					class="text-[10px] font-semibold uppercase tracking-widest text-gray-500"
				>
					Attendance
				</span>
			</div>
		</a>
	</div>

	<!-- Right: Undo/Redo (>1024) + Semester + Profile Dropdown -->
	<div class="relative flex items-center gap-2 shrink-0" data-profile-menu>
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

		{#if activeSemester}
			<button
				type="button"
				onclick={onOpenSemesters}
				class="paper-btn inline-flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-1.5 rounded-xl bg-[#FEF9C3] hover:bg-[#FEF08A] text-xs font-bold text-gray-900 max-w-32.5 sm:max-w-57.5"
				title="Manage Semesters"
			>
				<CalendarRange class="w-3.5 h-3.5 shrink-0" />
				<span class="truncate">
					{activeSemester.name}
				</span>
			</button>
		{/if}

		<button
			type="button"
			onclick={() => (menuOpen = !menuOpen)}
			class="paper-btn flex items-center gap-2 pl-1.5 pr-2.5 py-1.5 rounded-xl bg-white hover:bg-[#EFF6FF] text-gray-900"
			aria-expanded={menuOpen}
			aria-label="Open profile menu"
		>
			{#if user.avatarUrl}
				<img
					src={user.avatarUrl}
					alt={user.name ?? user.email}
					class="w-7 h-7 rounded-lg object-cover border border-gray-800 shrink-0"
				/>
			{:else}
				<span
					class="w-7 h-7 rounded-lg bg-[#C4B5FD] border border-gray-800 flex items-center justify-center text-xs font-extrabold text-gray-900 shrink-0"
				>
					{initials}
				</span>
			{/if}
			<span
				class="hidden md:block text-xs font-bold text-gray-900 max-w-32.5 truncate"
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
				<div class="px-3 py-2.5 border-b border-dashed border-gray-300">
					<div class="flex items-center gap-2">
						<UserIcon class="w-3.5 h-3.5 text-gray-500 shrink-0" />
						<p
							class="text-xs font-extrabold text-gray-900 truncate"
						>
							{user.name ?? "Student"}
						</p>
					</div>
					<p class="text-[11px] text-gray-600 truncate mt-0.5">
						{user.email}
					</p>
				</div>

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
							<BookPlus class="w-4 h-4 text-emerald-700" />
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
							<ArrowDownToLine class="w-4 h-4 text-blue-700" />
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
						<SlidersHorizontal class="w-4 h-4 text-blue-700" />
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
						<CalendarRange class="w-4 h-4 text-amber-700" />
						Semester Management
					</button>
				</div>

				<div class="pt-1 border-t border-dashed border-gray-300">
					<form
						method="POST"
						action="/auth/logout"
						onsubmit={() => clientPreferences.reset()}
					>
						<button
							type="submit"
							class="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-bold text-rose-700 hover:bg-rose-50 transition-colors text-left"
						>
							<LogOut class="w-4 h-4" />
							Logout
						</button>
					</form>
				</div>
			</div>
		{/if}
	</div>
</header>
