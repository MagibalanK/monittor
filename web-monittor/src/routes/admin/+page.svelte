<script lang="ts">
	import { goto, invalidateAll } from "$app/navigation";
	import {
		Activity,
		ArrowLeft,
		BookOpen,
		CalendarRange,
		RefreshCw,
		Search,
		Shield,
		Smartphone,
		Users,
		X,
	} from "lucide-svelte";
	import { formatDateDDMMYYYY, formatTimestampDDMMYYYY } from "$lib/utils/dates";
	import type { PageData } from "./$types";

	let { data }: { data: PageData } = $props();

	type UserSortKey = "activity" | "joined" | "courses" | "attendance";
	type UserSurfaceFilter = "ALL" | "PWA" | "BROWSER" | "UNKNOWN";

	let userSearch = $state("");
	let userSort = $state<UserSortKey>("activity");
	let userSurfaceFilter = $state<UserSurfaceFilter>("ALL");
	let activitySearch = $state("");
	let actionTypeFilter = $state("ALL");
	let showUndone = $state(true);
	let refreshing = $state(false);

	const selectedUserId = $derived(data.admin.selectedUser?.userId ?? null);

	const selectedUserSummary = $derived(
		selectedUserId
			? (data.admin.users.find((u) => u.id === selectedUserId) ?? null)
			: null,
	);

	function isUserPwa(u: PageData["admin"]["users"][number]): boolean {
		return Boolean(
			u.pwaInstalledAt ||
				u.lastClientSurface === "standalone" ||
				u.lastClientSurface === "android" ||
				u.standaloneSessionCount > 0,
		);
	}

	function isUserBrowserOnly(u: PageData["admin"]["users"][number]): boolean {
		return !isUserPwa(u) && (u.lastClientSurface === "browser" || u.browserSessionCount > 0);
	}

	const filteredUsers = $derived.by(() => {
		const q = userSearch.trim().toLowerCase();
		const list = data.admin.users.filter((u) => {
			if (userSurfaceFilter === "PWA" && !isUserPwa(u)) return false;
			if (userSurfaceFilter === "BROWSER" && !isUserBrowserOnly(u)) return false;
			if (userSurfaceFilter === "UNKNOWN" && (isUserPwa(u) || isUserBrowserOnly(u))) {
				return false;
			}
			if (!q) return true;
			return (
				u.email.toLowerCase().includes(q) ||
				(u.name?.toLowerCase().includes(q) ?? false) ||
				(u.rollNumber?.toLowerCase().includes(q) ?? false) ||
				(u.department?.toLowerCase().includes(q) ?? false)
			);
		});

		return [...list].sort((a, b) => {
			if (userSort === "joined") {
				return b.createdAt.localeCompare(a.createdAt);
			}
			if (userSort === "courses") {
				return b.courseCount - a.courseCount || b.attendanceCount - a.attendanceCount;
			}
			if (userSort === "attendance") {
				return b.attendanceCount - a.attendanceCount || b.activityCount - a.activityCount;
			}
			const aTime = a.lastActivityAt ?? a.createdAt;
			const bTime = b.lastActivityAt ?? b.createdAt;
			return bTime.localeCompare(aTime);
		});
	});

	const activitySource = $derived(
		data.admin.selectedUser
			? data.admin.selectedUser.activities
			: data.admin.recentActivities,
	);

	const availableActionTypes = $derived.by(() => {
		const types = new Set(activitySource.map((entry) => entry.actionType));
		return ["ALL", ...[...types].sort()];
	});

	const filteredActivities = $derived.by(() => {
		const q = activitySearch.trim().toLowerCase();
		return activitySource.filter((entry) => {
			if (!showUndone && entry.undone) return false;
			if (actionTypeFilter !== "ALL" && entry.actionType !== actionTypeFilter) {
				return false;
			}
			if (!q) return true;
			return (
				entry.description.toLowerCase().includes(q) ||
				entry.userEmail.toLowerCase().includes(q) ||
				(entry.userName?.toLowerCase().includes(q) ?? false) ||
				entry.actionType.toLowerCase().includes(q)
			);
		});
	});

	function getUserInitials(name: string | null, email: string): string {
		const source = name?.trim() || email;
		const parts = source.split(/\s+/);
		if (parts.length >= 2) {
			return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
		}
		return source.slice(0, 2).toUpperCase();
	}

	async function selectUser(userId: string | null) {
		const nextUrl = userId ? `/admin?user=${encodeURIComponent(userId)}` : "/admin";
		actionTypeFilter = "ALL";
		await goto(nextUrl, { keepFocus: true, noScroll: true });
	}

	async function handleRefresh() {
		refreshing = true;
		try {
			await invalidateAll();
		} finally {
			refreshing = false;
		}
	}
</script>

<svelte:head>
	<title>Internal Admin • Monittor</title>
</svelte:head>

<div class="min-h-screen bg-canvas text-ink flex flex-col">
	<header
		class="border-b border-edge-subtle bg-surface-raised sticky z-30"
		style="top: var(--app-update-bar-h, 0px);"
	>
		<div class="w-full max-w-6xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between gap-3">
			<div class="flex items-center gap-3 min-w-0">
				<a
					href="/"
					class="paper-btn p-2 rounded-xl bg-surface hover:bg-surface-subtle-hover text-ink inline-flex items-center gap-1.5 text-[13px] font-extrabold shrink-0"
					title="Back to Dashboard"
				>
					<ArrowLeft class="w-3.5 h-3.5" />
					<span class="hidden sm:inline">Dashboard</span>
				</a>
				<div class="min-w-0">
					<div class="flex items-center gap-2">
						<Shield class="w-4 h-4 text-ink-strong shrink-0" />
						<h1 class="text-base sm:text-lg font-extrabold text-ink truncate">
							Internal Admin
						</h1>
					</div>
					<p class="text-xs text-ink-muted truncate">
						Signed in as {data.user.email} • Updated {formatTimestampDDMMYYYY(data.admin.generatedAt)}
					</p>
				</div>
			</div>

			<button
				type="button"
				onclick={handleRefresh}
				disabled={refreshing}
				class="paper-btn px-3 py-1.5 rounded-xl bg-surface hover:bg-surface-subtle-hover text-[13px] font-extrabold text-ink inline-flex items-center gap-1.5 shrink-0 disabled:opacity-50"
			>
				<RefreshCw class="w-3.5 h-3.5 {refreshing ? 'animate-spin' : ''}" />
				<span>Refresh</span>
			</button>
		</div>
	</header>

	<main class="w-full max-w-6xl mx-auto px-4 sm:px-6 py-5 space-y-5 flex-1">
		<!-- Overview KPIs -->
		<section class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
			<div class="paper-card-sm p-3.5 bg-surface-raised">
				<div class="flex items-center justify-between text-ink-subtle">
					<span class="text-xs font-bold uppercase tracking-wider">Users</span>
					<Users class="w-4 h-4" />
				</div>
				<p class="text-2xl font-extrabold font-mono-num text-ink mt-1">
					{data.admin.stats.totalUsers}
				</p>
				<p class="text-xs text-ink-muted mt-0.5">
					{data.admin.stats.activeSessions} active session{data.admin.stats.activeSessions === 1 ? "" : "s"}
				</p>
			</div>

			<div class="paper-card-sm p-3.5 bg-surface-raised">
				<div class="flex items-center justify-between text-ink-subtle">
					<span class="text-xs font-bold uppercase tracking-wider">Web App</span>
					<Smartphone class="w-4 h-4" />
				</div>
				<p class="text-2xl font-extrabold font-mono-num text-ink mt-1">
					{data.admin.stats.pwaUsers}
					<span class="text-[13px] font-semibold text-ink-subtle">app</span>
				</p>
				<p class="text-xs text-ink-muted mt-0.5">
					{data.admin.stats.browserOnlyUsers} browser • {data.admin.stats.pwaSessions}/{data.admin.stats.browserSessions} sess
				</p>
			</div>

			<div class="paper-card-sm p-3.5 bg-surface-raised">
				<div class="flex items-center justify-between text-ink-subtle">
					<span class="text-xs font-bold uppercase tracking-wider">Active Users</span>
					<Activity class="w-4 h-4" />
				</div>
				<p class="text-2xl font-extrabold font-mono-num text-ink mt-1">
					{data.admin.stats.activeLast24h}
					<span class="text-[13px] font-semibold text-ink-subtle">/ 24h</span>
				</p>
				<p class="text-xs text-ink-muted mt-0.5">
					{data.admin.stats.activeLast7d} active in last 7 days
				</p>
			</div>

			<div class="paper-card-sm p-3.5 bg-surface-raised">
				<div class="flex items-center justify-between text-ink-subtle">
					<span class="text-xs font-bold uppercase tracking-wider">Academic Data</span>
					<BookOpen class="w-4 h-4" />
				</div>
				<p class="text-2xl font-extrabold font-mono-num text-ink mt-1">
					{data.admin.stats.totalCourses}
					<span class="text-[13px] font-semibold text-ink-subtle">courses</span>
				</p>
				<p class="text-xs text-ink-muted mt-0.5">
					{data.admin.stats.totalSemesters} semesters • {data.admin.stats.totalAttendanceRecords} marks
				</p>
			</div>

			<div class="paper-card-sm p-3.5 bg-surface-raised">
				<div class="flex items-center justify-between text-ink-subtle">
					<span class="text-xs font-bold uppercase tracking-wider">Activity Logs</span>
					<CalendarRange class="w-4 h-4" />
				</div>
				<p class="text-2xl font-extrabold font-mono-num text-ink mt-1">
					{data.admin.stats.totalActivityLogs}
				</p>
				<p class="text-xs text-ink-muted mt-0.5">
					{data.admin.stats.totalUndoneLogs} undone
				</p>
			</div>
		</section>

		<div class="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
			<!-- Left: Users List -->
			<section class="lg:col-span-6 paper-card bg-surface-raised p-4 sm:p-5 space-y-3">
				<div class="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-dashed border-edge-subtle">
					<h2 class="text-sm font-extrabold text-ink">
						All Users ({filteredUsers.length})
					</h2>
					<div class="flex items-center gap-1.5">
						<select
							bind:value={userSurfaceFilter}
							aria-label="Filter by app surface"
							class="px-2.5 py-1 rounded-lg border border-edge bg-surface text-[13px] font-bold text-ink"
						>
							<option value="ALL">All surfaces</option>
							<option value="PWA">Web App</option>
							<option value="BROWSER">Browser only</option>
							<option value="UNKNOWN">Not recorded</option>
						</select>
						<select
							bind:value={userSort}
							aria-label="Sort users"
							class="px-2.5 py-1 rounded-lg border border-edge bg-surface text-[13px] font-bold text-ink"
						>
							<option value="activity">Recent activity</option>
							<option value="joined">Newest joined</option>
							<option value="courses">Most courses</option>
							<option value="attendance">Most marks</option>
						</select>
					</div>
				</div>

				<div class="relative">
					<Search class="w-3.5 h-3.5 text-ink-subtle absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
					<input
						type="text"
						bind:value={userSearch}
						placeholder="Search name, email, roll number, dept..."
						class="w-full pl-8 pr-3 py-1.5 rounded-xl border-[1.5px] border-edge bg-surface text-[13px] font-semibold text-ink focus:outline-none"
					/>
				</div>

				{#if filteredUsers.length === 0}
					<p class="text-[13px] text-ink-subtle text-center py-8">
						No users match that filter.
					</p>
				{:else}
					<div class="space-y-2 max-h-[34rem] overflow-y-auto pr-1">
						{#each filteredUsers as u (u.id)}
							{@const isSelected = selectedUserId === u.id}
							<button
								type="button"
								onclick={() => selectUser(isSelected ? null : u.id)}
								class="w-full text-left p-3 rounded-xl border transition-colors {isSelected
									? 'bg-surface border-[1.5px] border-edge'
									: 'bg-surface-muted hover:bg-surface-hover border-edge-subtle'}"
							>
								<div class="flex items-start gap-2.5">
									{#if u.avatarUrl}
										<img
											src={u.avatarUrl}
											alt={u.name ?? u.email}
											class="w-8 h-8 rounded-lg border border-edge object-cover shrink-0"
											referrerpolicy="no-referrer"
										/>
									{:else}
										<span
											class="w-8 h-8 rounded-lg bg-surface border border-edge flex items-center justify-center text-xs font-extrabold text-ink shrink-0"
										>
											{getUserInitials(u.name, u.email)}
										</span>
									{/if}

									<div class="min-w-0 flex-1 space-y-1">
										<div class="flex items-center justify-between gap-2">
											<p class="text-[13px] font-extrabold text-ink truncate">
												{u.name?.trim() || u.email}
											</p>
											<div class="flex items-center gap-1 shrink-0">
												{#if isUserPwa(u)}
													<span class="text-[11.5px] font-bold px-1.5 py-0.5 rounded bg-present-soft border border-present-border text-present-ink">
														{u.browserSessionCount > 0 || u.lastClientSurface === "browser" ? "App + Web" : "Web App"}
													</span>
												{:else if isUserBrowserOnly(u)}
													<span class="text-[11.5px] font-bold px-1.5 py-0.5 rounded bg-surface border border-edge-subtle text-ink-secondary">
														Browser
													</span>
												{/if}
												{#if u.hasGoogle}
													<span class="text-[11.5px] font-bold px-1.5 py-0.5 rounded bg-surface border border-edge-subtle text-ink-secondary">
														Google
													</span>
												{/if}
												{#if u.hasDauth}
													<span class="text-[11.5px] font-bold px-1.5 py-0.5 rounded bg-surface border border-edge-subtle text-ink-secondary">
														DAuth
													</span>
												{/if}
											</div>
										</div>

										<p class="text-[12.5px] text-ink-muted truncate">
											{u.email}
											{#if u.rollNumber}
												• {u.rollNumber}
											{/if}
											{#if u.department}
												({u.department})
											{/if}
										</p>

										<div class="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12.5px] text-ink-secondary font-mono-num pt-0.5">
											<span>{u.semesterCount} sem</span>
											<span>{u.courseCount} courses</span>
											<span>{u.attendanceCount} marks</span>
											<span>{u.activityCount} logs</span>
											{#if u.activeSessionCount > 0}
												<span class="text-present-text font-bold">
													{u.activeSessionCount} active sess
												</span>
											{/if}
										</div>

										<div class="flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-ink-subtle pt-0.5">
											<span>
												Joined {formatTimestampDDMMYYYY(u.createdAt, { includeTime: false })}
												{#if u.activeSemesterName}
													• Sem: {u.activeSemesterName}
												{/if}
											</span>
											<span>
												Last active: {formatTimestampDDMMYYYY(u.lastActivityAt)}
											</span>
										</div>
									</div>
								</div>
							</button>
						{/each}
					</div>
				{/if}
			</section>

			<!-- Right: Selected User Details & Activity Feed -->
			<section class="lg:col-span-6 space-y-4">
				{#if selectedUserSummary && data.admin.selectedUser}
					<div class="paper-card bg-surface-raised p-4 sm:p-5 space-y-3">
						<div class="flex items-start justify-between gap-2 pb-2.5 border-b border-dashed border-edge-subtle">
							<div class="min-w-0">
								<p class="text-xs font-bold uppercase tracking-wider text-ink-subtle">
									Selected User
								</p>
								<h2 class="text-sm font-extrabold text-ink truncate">
									{selectedUserSummary.name?.trim() || selectedUserSummary.email}
								</h2>
								<p class="text-[12.5px] text-ink-muted truncate">
									{selectedUserSummary.email}
								</p>
							</div>
							<button
								type="button"
								onclick={() => selectUser(null)}
								class="paper-btn px-2.5 py-1 rounded-lg bg-surface hover:bg-surface-subtle-hover text-[12.5px] font-bold text-ink-strong inline-flex items-center gap-1 shrink-0"
							>
								<X class="w-3 h-3" /> All users
							</button>
						</div>

						<div class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[12.5px]">
							<div class="p-2 rounded-lg bg-surface-muted border border-edge-subtle">
								<p class="text-ink-subtle font-bold">Attended / Absent</p>
								<p class="font-mono-num font-extrabold text-ink mt-0.5">
									{selectedUserSummary.attendedCount} / {selectedUserSummary.absentCount}
								</p>
							</div>
							<div class="p-2 rounded-lg bg-surface-muted border border-edge-subtle">
								<p class="text-ink-subtle font-bold">OD / Cancelled</p>
								<p class="font-mono-num font-extrabold text-ink mt-0.5">
									{selectedUserSummary.odCount} / {selectedUserSummary.cancelledCount}
								</p>
							</div>
							<div class="p-2 rounded-lg bg-surface-muted border border-edge-subtle">
								<p class="text-ink-subtle font-bold">Theme</p>
								<p class="font-extrabold text-ink mt-0.5 truncate">
									{selectedUserSummary.themeMode} / {selectedUserSummary.darkPalette}
								</p>
							</div>
							<div class="p-2 rounded-lg bg-surface-muted border border-edge-subtle">
								<p class="text-ink-subtle font-bold">Defaults</p>
								<p class="font-mono-num font-extrabold text-ink mt-0.5">
									{selectedUserSummary.defaultThreshold}% {selectedUserSummary.compactMode ? "• Compact" : ""}
								</p>
							</div>
							<div class="p-2 rounded-lg bg-surface-muted border border-edge-subtle col-span-2 sm:col-span-4">
								<p class="text-ink-subtle font-bold">Client Surface (Web App vs Browser)</p>
								<p class="font-extrabold text-ink mt-0.5">
									{#if isUserPwa(selectedUserSummary)}
										Web App installed{selectedUserSummary.pwaInstalledAt ? ` (${formatTimestampDDMMYYYY(selectedUserSummary.pwaInstalledAt)})` : ""}
									{:else if isUserBrowserOnly(selectedUserSummary)}
										Browser only
									{:else}
										Not recorded yet
									{/if}
									<span class="font-mono-num font-semibold text-ink-muted ml-2">
										• Latest: {selectedUserSummary.lastClientSurface === "android" ? "Android App" : selectedUserSummary.lastClientSurface === "standalone" ? "Web App" : selectedUserSummary.lastClientSurface === "browser" ? "Browser" : "—"}
										• Active sess: {selectedUserSummary.standaloneSessionCount} app / {selectedUserSummary.browserSessionCount} browser
									</span>
								</p>
							</div>
						</div>

						{#if data.admin.selectedUser.semesters.length > 0}
							<div class="space-y-1.5">
								<p class="text-[12.5px] font-extrabold text-ink-secondary">
									Semesters & Courses
								</p>
								<div class="space-y-1.5 max-h-36 overflow-y-auto pr-1">
									{#each data.admin.selectedUser.semesters as sem (sem.id)}
										<div class="p-2 rounded-lg bg-surface-muted border border-edge-subtle text-[12.5px]">
											<div class="flex items-center justify-between gap-2">
												<span class="font-extrabold {sem.isActive ? 'text-present-text' : 'text-ink'}">
													{sem.name}
												</span>
												<span class="font-mono-num text-ink-subtle">
													{formatDateDDMMYYYY(sem.startDate)} → {formatDateDDMMYYYY(sem.endDate)}
												</span>
											</div>
											{#if sem.courses.length > 0}
												<p class="text-ink-muted mt-1 leading-snug">
													{sem.courses.map((c) => `${c.name} (${c.threshold}%)`).join(", ")}
												</p>
											{:else}
												<p class="text-ink-subtle italic mt-0.5">No courses</p>
											{/if}
										</div>
									{/each}
								</div>
							</div>
						{/if}
					</div>
				{/if}

				<!-- Activity Feed -->
				<div class="paper-card bg-surface-raised p-4 sm:p-5 space-y-3">
					<div class="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-dashed border-edge-subtle">
						<h2 class="text-sm font-extrabold text-ink">
							{selectedUserSummary
								? `User Activity (${filteredActivities.length})`
								: `Recent Activity (${filteredActivities.length})`}
						</h2>

						<label class="inline-flex items-center gap-1.5 text-[12.5px] font-bold text-ink-secondary cursor-pointer select-none">
							<input type="checkbox" bind:checked={showUndone} class="w-3.5 h-3.5 rounded" />
							Show undone
						</label>
					</div>

					<div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
						<div class="relative sm:col-span-2">
							<Search class="w-3.5 h-3.5 text-ink-subtle absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
							<input
								type="text"
								bind:value={activitySearch}
								placeholder="Filter activity or user..."
								class="w-full pl-8 pr-3 py-1.5 rounded-xl border-[1.5px] border-edge bg-surface text-[13px] font-semibold text-ink focus:outline-none"
							/>
						</div>
						<select
							bind:value={actionTypeFilter}
							aria-label="Filter action type"
							class="px-2.5 py-1.5 rounded-xl border-[1.5px] border-edge bg-surface text-[13px] font-bold text-ink"
						>
							{#each availableActionTypes as actionType}
								<option value={actionType}>
									{actionType === "ALL" ? "All actions" : actionType}
								</option>
							{/each}
						</select>
					</div>

					{#if filteredActivities.length === 0}
						<p class="text-[13px] text-ink-subtle text-center py-8">
							No activity logs match that filter.
						</p>
					{:else}
						<div class="space-y-1.5 max-h-[30rem] overflow-y-auto pr-1">
							{#each filteredActivities as entry (entry.id)}
								<div
									class="p-2.5 rounded-xl border text-[13px] space-y-1 bg-surface-muted {entry.undone
										? 'border-dashed border-edge-subtle text-ink-subtle'
										: 'border-edge-subtle text-ink'}"
								>
									<div class="flex items-start justify-between gap-2 {entry.undone ? 'opacity-60' : ''}">
										<p class="font-bold leading-snug break-words">
											{entry.description}
										</p>
										<div class="flex items-center gap-1 shrink-0">
											{#if entry.undone}
												<span class="text-[11.5px] font-bold px-1.5 py-0.5 rounded bg-surface border border-edge-subtle text-ink-muted">
													Undone
												</span>
											{/if}
											<span class="text-[11.5px] font-mono-num px-1.5 py-0.5 rounded bg-surface border border-edge-subtle text-ink-secondary">
												{entry.actionType}
											</span>
										</div>
									</div>
									<div class="flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-ink-subtle">
										<span class="truncate">
											{entry.userName?.trim() ? `${entry.userName} (${entry.userEmail})` : entry.userEmail}
										</span>
										<span class="font-mono-num shrink-0">
											{formatTimestampDDMMYYYY(entry.createdAt)}
										</span>
									</div>
								</div>
							{/each}
						</div>
					{/if}
				</div>
			</section>
		</div>
	</main>
</div>
