<script lang="ts">
	import { goto } from "$app/navigation";
	import { ArrowLeft, Lock, Mail, MapPin, ShieldCheck, Trash2 } from "lucide-svelte";
	import MonittorLogo from "$lib/components/MonittorLogo.svelte";
	import { isNativeAndroid } from "$lib/mobile/platform";

	const SUPPORT_EMAIL = "2captain.of.the.sofa@gmail.com";
	const EFFECTIVE_DATE = "December 17, 2026";

	function handleBack() {
		if (typeof window !== "undefined" && window.history.length > 1) {
			window.history.back();
			return;
		}
		void goto("/");
	}
</script>

<svelte:head>
	<title>Privacy Policy — Monittor</title>
	<meta
		name="description"
		content="Privacy Policy and account deletion instructions for Monittor by Kreativ Devs."
	/>
</svelte:head>

<div class="min-h-screen bg-canvas text-ink px-4 py-6 sm:py-10">
	<div class="max-w-2xl mx-auto space-y-5">
		<div class="flex items-center justify-between gap-3">
			<button
				type="button"
				onclick={handleBack}
				class="paper-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-surface hover:bg-surface-hover text-xs font-extrabold text-ink"
			>
				<ArrowLeft class="w-3.5 h-3.5" />
				Back
			</button>

			<a
				href="/"
				class="text-xs font-extrabold text-ink-secondary hover:text-ink underline underline-offset-2"
			>
				Open Monittor
			</a>
		</div>

		<header class="paper-card p-6 sm:p-7 space-y-3">
			<div class="flex items-center justify-between gap-3 flex-wrap">
				<MonittorLogo variant="full" class="h-7 w-auto" />
				<span
					class="px-2.5 py-1 rounded-lg bg-surface-muted border border-edge-subtle text-[11px] font-bold text-ink-muted"
				>
					Effective {EFFECTIVE_DATE}
				</span>
			</div>
			<div>
				<h1 class="text-xl sm:text-2xl font-extrabold text-ink tracking-tight">
					Privacy Policy
				</h1>
				<p class="text-[13.5px] text-ink-secondary mt-1.5 leading-relaxed">
					Monittor (package <code class="font-mono-num text-xs">com.monittor.app</code>)
					is published by <strong>Kreativ Devs</strong> as a college timetable and attendance
					tracker with optional on-device location auto-attendance.
				</p>
			</div>
		</header>

		<section class="paper-card p-5 sm:p-6 space-y-2.5">
			<h2 class="text-base font-extrabold text-ink inline-flex items-center gap-2">
				<ShieldCheck class="w-4 h-4 text-present-text shrink-0" />
				1. Information We Collect
			</h2>
			<p class="text-[13.5px] text-ink-secondary leading-relaxed">
				When you create or sign into an account via Google Sign-In or NIT Trichy DAuth, we store
				only the information needed to run your personal tracker across web and mobile:
			</p>
			<ul class="list-disc pl-5 space-y-1.5 text-[13.5px] text-ink-secondary leading-relaxed">
				<li>
					<strong>Account details:</strong> Name, email address, and authentication provider
					identifiers (Google or DAuth) used to identify your workspace and keep sessions secure.
				</li>
				<li>
					<strong>Academic & attendance records:</strong> Semesters, courses, timetable slots,
					attendance status marks (Attended, Absent, OD, Cancelled), course notes, and UI/app
					preferences.
				</li>
				<li>
					<strong>User-saved campus zone pins:</strong> Static classroom or building boundary
					coordinates and radii that you explicitly save on the map or link to courses, synced
					only so your setup persists across reinstalls and devices.
				</li>
			</ul>
		</section>

		<section class="paper-card p-5 sm:p-6 space-y-2.5">
			<h2 class="text-base font-extrabold text-ink inline-flex items-center gap-2">
				<MapPin class="w-4 h-4 text-present-text shrink-0" />
				2. Location Permissions & On-Device Auto-Attendance
			</h2>
			<p class="text-[13.5px] text-ink-secondary leading-relaxed">
				Location access (<code class="font-mono-num text-xs">ACCESS_FINE_LOCATION</code>,{" "}
				<code class="font-mono-num text-xs">ACCESS_COARSE_LOCATION</code>, and{" "}
				<code class="font-mono-num text-xs">ACCESS_BACKGROUND_LOCATION</code>) is{" "}
				<strong>strictly optional</strong>. You can decline location permissions and continue
				using all manual timetable and attendance features.
			</p>
			<ul class="list-disc pl-5 space-y-1.5 text-[13.5px] text-ink-secondary leading-relaxed">
				<li>
					<strong>Class-window checks only:</strong> After you opt in through the in-app
					location disclosure, Monittor checks device location strictly during your scheduled
					class time windows to verify whether you entered a zone linked to that course.
				</li>
				<li>
					<strong>100% on-device GPS processing:</strong> Live GPS readings, distance/accuracy
					checks, and on-device diagnostic logs remain strictly on your Android device in local
					storage. <strong>Raw GPS coordinates are never sent to our servers.</strong>
				</li>
				<li>
					<strong>Attendance sync only:</strong> Only the resulting attendance status
					(<code class="font-mono-num text-xs">ATTENDED</code>, or{" "}
					<code class="font-mono-num text-xs">ABSENT</code> if enabled) is sent to your
					attendance log.
				</li>
			</ul>
		</section>

		<section class="paper-card p-5 sm:p-6 space-y-2.5">
			<h2 class="text-base font-extrabold text-ink inline-flex items-center gap-2">
				<Lock class="w-4 h-4 text-present-text shrink-0" />
				3. Data Security, Ads & Third-Party Sharing
			</h2>
			<ul class="list-disc pl-5 space-y-1.5 text-[13.5px] text-ink-secondary leading-relaxed">
				<li>
					<strong>No ads or trackers:</strong> Monittor contains no third-party advertising SDKs,
					cross-app tracking, or data broker sharing. We never sell or rent your data.
				</li>
				<li>
					<strong>Encryption:</strong> All data transmitted between the app and{" "}
					<code class="font-mono-num text-xs">monittor.vercel.app</code> is encrypted in transit
					via HTTPS/TLS. Android session tokens are stored locally using Android{" "}
					<code class="font-mono-num text-xs">EncryptedSharedPreferences</code>.
				</li>
				<li>
					<strong>Audience:</strong> Monittor is built for college and high-school students (ages
					13+) and is not intended for children under 13.
				</li>
			</ul>
		</section>

		<section id="delete-account" class="paper-card p-5 sm:p-6 space-y-2.5 scroll-mt-6">
			<h2 class="text-base font-extrabold text-ink inline-flex items-center gap-2">
				<Trash2 class="w-4 h-4 text-absent-text shrink-0" />
				4. Account & Data Deletion
			</h2>
			<p class="text-[13.5px] text-ink-secondary leading-relaxed">
				You have complete control over your data and can permanently delete your account at any
				time:
			</p>
			<ul class="list-disc pl-5 space-y-1.5 text-[13.5px] text-ink-secondary leading-relaxed">
				<li>
					<strong>Self-service inside the app or web:</strong> Open{" "}
					<strong>Settings → Account → Delete Account</strong>. This immediately and permanently
					deletes your profile, active sessions, semesters, courses, timetable slots, attendance
					records, notes, and saved classroom zones from our servers.
				</li>
				<li>
					<strong>Deletion via email request:</strong> If you no longer have app access, email{" "}
					<a
						href="mailto:{SUPPORT_EMAIL}?subject=Delete%20Monittor%20Account"
						class="font-bold text-ink underline underline-offset-2"
					>
						{SUPPORT_EMAIL}
					</a>{" "}
					from your registered email address with the subject{" "}
					<strong>"Delete Monittor Account"</strong>. Requests are completed within 7 days.
				</li>
				<li>
					<strong>Local device data:</strong> Uninstalling the Android app or clearing app storage
					in Android Settings removes all locally cached timetables, session tokens, and on-device
					location check logs.
				</li>
			</ul>
		</section>

		<footer class="paper-card p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
			<div class="space-y-0.5">
				<p class="text-sm font-extrabold text-ink inline-flex items-center gap-1.5">
					<Mail class="w-4 h-4 text-present-text shrink-0" />
					Contact & Privacy Questions
				</p>
				<p class="text-xs text-ink-muted">
					Kreativ Devs •
					<a
						href="mailto:{SUPPORT_EMAIL}"
						class="font-bold text-ink-secondary hover:text-ink underline underline-offset-2"
					>
						{SUPPORT_EMAIL}
					</a>
				</p>
			</div>
			{#if !isNativeAndroid()}
				<a
					href="/login"
					class="paper-btn inline-flex items-center justify-center px-3.5 py-2 rounded-xl bg-surface hover:bg-surface-hover text-xs font-extrabold text-ink shrink-0"
				>
					Go to Sign In
				</a>
			{/if}
		</footer>
	</div>
</div>
