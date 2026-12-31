<script lang="ts">
	import { onMount } from "svelte";
	import { fade } from "svelte/transition";
	import { ArrowLeft, ArrowRight, Check } from "lucide-svelte";
	import MonittorLogo from "./MonittorLogo.svelte";
	import {
		getNativePermissionStatus,
		openBatteryOptimizationSettings,
		requestBackgroundLocationPermission,
		requestForegroundLocationPermission,
		requestNotificationPermission,
		type NativePermissionStatus,
	} from "$lib/mobile/autoAttendance";
	import { listenAppResume } from "$lib/mobile/nativeChrome";

	const SLIDE_COUNT = 3;
	const SWIPE_LOCK_PX = 10;
	const SWIPE_COMMIT_PX = 56;
	const SWIPE_FLICK_VELOCITY = 0.35;

	let {
		onFinish,
	}: {
		onFinish: () => void;
	} = $props();

	let slideIndex = $state(0);
	let dragOffsetPx = $state(0);
	let isDragging = $state(false);
	let permissionStatus = $state<NativePermissionStatus | null>(null);
	let busyPermission = $state<
		"foreground" | "background" | "battery" | "notifications" | null
	>(null);

	let tracking = false;
	let locked = false;
	let startX = 0;
	let startY = 0;
	let lastX = 0;
	let lastTime = 0;
	let velocityX = 0;

	const hasForeground = $derived(Boolean(permissionStatus?.foregroundLocation));
	const hasBackground = $derived(
		Boolean(
			permissionStatus?.foregroundLocation &&
				permissionStatus?.backgroundLocation,
		),
	);
	const hasBattery = $derived(
		Boolean(permissionStatus?.ignoringBatteryOptimizations),
	);
	const hasNotifications = $derived(Boolean(permissionStatus?.notifications));
	const allPermissionsGranted = $derived(
		hasForeground && hasBackground && hasBattery && hasNotifications,
	);
	const isLastSlide = $derived(slideIndex === SLIDE_COUNT - 1);

	async function refreshPermissions() {
		permissionStatus = await getNativePermissionStatus();
	}

	async function handleEnableForeground() {
		if (busyPermission) return;
		busyPermission = "foreground";
		try {
			await requestForegroundLocationPermission();
			await refreshPermissions();
		} finally {
			busyPermission = null;
		}
	}

	async function handleEnableBackground() {
		if (busyPermission || !hasForeground) return;
		busyPermission = "background";
		try {
			await requestBackgroundLocationPermission();
			await refreshPermissions();
		} finally {
			busyPermission = null;
		}
	}

	async function handleEnableBattery() {
		if (busyPermission) return;
		busyPermission = "battery";
		try {
			await openBatteryOptimizationSettings();
		} finally {
			busyPermission = null;
		}
	}

	async function handleEnableNotifications() {
		if (busyPermission) return;
		busyPermission = "notifications";
		try {
			await requestNotificationPermission();
			await refreshPermissions();
		} finally {
			busyPermission = null;
		}
	}

	function goNext() {
		if (isLastSlide) {
			onFinish();
			return;
		}
		slideIndex = Math.min(SLIDE_COUNT - 1, slideIndex + 1);
	}

	function goBack() {
		if (slideIndex > 0) {
			slideIndex -= 1;
		}
	}

	function handleTouchStart(e: TouchEvent) {
		if (e.touches.length !== 1) return;
		const target = e.target as Element | null;
		if (target?.closest("button")) return;
		const touch = e.touches[0];
		tracking = true;
		locked = false;
		startX = touch.clientX;
		startY = touch.clientY;
		lastX = touch.clientX;
		lastTime = performance.now();
		velocityX = 0;
	}

	function handleTouchMove(e: TouchEvent) {
		if (!tracking || e.touches.length !== 1) return;
		const touch = e.touches[0];
		const dx = touch.clientX - startX;
		const dy = touch.clientY - startY;
		const now = performance.now();
		const dt = now - lastTime;
		if (dt > 0) {
			velocityX = velocityX * 0.35 + ((touch.clientX - lastX) / dt) * 0.65;
			lastX = touch.clientX;
			lastTime = now;
		}

		if (!locked) {
			if (Math.abs(dy) >= SWIPE_LOCK_PX && Math.abs(dy) >= Math.abs(dx)) {
				tracking = false;
				return;
			}
			if (Math.abs(dx) < SWIPE_LOCK_PX) return;
			locked = true;
			isDragging = true;
		}

		if (e.cancelable) e.preventDefault();
		const atStart = slideIndex === 0 && dx > 0;
		const atEnd = slideIndex === SLIDE_COUNT - 1 && dx < 0;
		dragOffsetPx = atStart || atEnd ? dx * 0.25 : dx;
	}

	function handleTouchEnd() {
		if (!tracking) return;
		const dx = lastX - startX;
		if (locked) {
			const shouldAdvance =
				(dx <= -SWIPE_COMMIT_PX ||
					(velocityX <= -SWIPE_FLICK_VELOCITY && dx <= -24)) &&
				slideIndex < SLIDE_COUNT - 1;
			const shouldRetreat =
				(dx >= SWIPE_COMMIT_PX ||
					(velocityX >= SWIPE_FLICK_VELOCITY && dx >= 24)) &&
				slideIndex > 0;

			if (shouldAdvance) slideIndex += 1;
			else if (shouldRetreat) slideIndex -= 1;
		}
		tracking = false;
		locked = false;
		isDragging = false;
		dragOffsetPx = 0;
	}

	onMount(() => {
		void refreshPermissions();
		const stopResume = listenAppResume(() => {
			void refreshPermissions();
		});
		const onNativeBack = (event: Event) => {
			if (slideIndex > 0) {
				event.preventDefault();
				goBack();
			}
		};
		window.addEventListener("monittor:back", onNativeBack);
		return () => {
			stopResume();
			window.removeEventListener("monittor:back", onNativeBack);
		};
	});
</script>

<div
	out:fade={{ duration: 180 }}
	class="onboarding-shell fixed inset-0 z-[10020] bg-canvas text-ink flex flex-col overflow-hidden"
>
	<!-- Top spacer -->
	<div class="shrink-0 h-6"></div>

	<!-- Fullscreen swipeable slides -->
	<div
		role="presentation"
		class="flex-1 min-h-0 w-full overflow-hidden"
		ontouchstart={handleTouchStart}
		ontouchmove={handleTouchMove}
		ontouchend={handleTouchEnd}
		ontouchcancel={handleTouchEnd}
	>
		<div
			class="h-full flex items-stretch will-change-transform"
			style="width: {SLIDE_COUNT * 100}%; transform: translate3d(calc(-{(slideIndex * 100) / SLIDE_COUNT}% + {dragOffsetPx}px), 0, 0); transition: {isDragging ? 'none' : 'transform 300ms cubic-bezier(0.22, 1, 0.36, 1)'};"
		>
			<!-- Slide 1: Hero -->
			<section
				class="h-full shrink-0 flex flex-col items-center justify-center px-7 pb-6 text-center"
				style="width: {100 / SLIDE_COUNT}%;"
				aria-hidden={slideIndex !== 0}
			>
				<div class="w-full max-w-sm flex flex-col items-center gap-7">
					<!-- Minimalist paper attendance art -->
					<svg
						viewBox="0 0 220 156"
						class="w-52 h-auto select-none pointer-events-none"
						fill="none"
						aria-hidden="true"
					>
						<rect
							x="28"
							y="26"
							width="136"
							height="104"
							rx="18"
							transform="rotate(-7 96 78)"
							fill="var(--t-empty-sheet-back)"
							stroke="var(--t-border-subtle)"
							stroke-width="1.5"
						/>
						<rect
							x="42"
							y="22"
							width="136"
							height="104"
							rx="18"
							fill="var(--t-surface-primary)"
							stroke="var(--t-border-strong)"
							stroke-width="1.75"
						/>

						<!-- Mini donut ring -->
						<circle
							cx="92"
							cy="74"
							r="26"
							stroke="var(--t-surface-track)"
							stroke-width="11"
						/>
						<circle
							cx="92"
							cy="74"
							r="26"
							stroke="var(--t-present-fill)"
							stroke-width="11"
							stroke-dasharray="106 164"
							stroke-linecap="round"
							transform="rotate(-90 92 74)"
						/>
						<circle
							cx="92"
							cy="74"
							r="26"
							stroke="var(--t-info-fill)"
							stroke-width="11"
							stroke-dasharray="28 164"
							stroke-dashoffset="-112"
							stroke-linecap="round"
							transform="rotate(-90 92 74)"
						/>
						<circle cx="92" cy="74" r="5" fill="var(--t-ink-primary)" opacity="0.16" />

						<!-- Clean class row lines -->
						<rect x="132" y="54" width="30" height="7" rx="3.5" fill="var(--t-present-fill)" />
						<rect x="132" y="70" width="24" height="7" rx="3.5" fill="var(--t-info-fill)" />
						<rect x="132" y="86" width="28" height="7" rx="3.5" fill="var(--t-od-fill)" />

						<!-- Floating check badge -->
						<circle
							cx="176"
							cy="28"
							r="16"
							fill="var(--t-present-subtle)"
							stroke="var(--t-border-strong)"
							stroke-width="1.75"
						/>
						<path
							d="M 169 28.5 L 173.8 33.2 L 183 23.2"
							stroke="var(--t-present-text)"
							stroke-width="2.6"
							stroke-linecap="round"
							stroke-linejoin="round"
						/>

						<!-- Subtle accent dots -->
						<circle cx="24" cy="48" r="4" fill="var(--t-info-fill)" />
						<circle cx="192" cy="108" r="5" fill="var(--t-od-fill)" />
						<circle cx="34" cy="128" r="3" fill="var(--t-present-fill)" />
					</svg>

					<div class="space-y-2.5 flex flex-col items-center">
						<MonittorLogo
							variant="full"
							class="h-11 sm:h-12 w-auto"
							ariaHidden={false}
						/>
						<p class="text-[15.5px] font-bold text-ink leading-snug max-w-[18rem]">
							Your attendance so you bunk without stress
						</p>
					</div>
				</div>
			</section>

			<!-- Slide 2: Shared Semesters -->
			<section
				class="h-full shrink-0 flex flex-col items-center justify-center px-7 pb-6"
				style="width: {100 / SLIDE_COUNT}%;"
				aria-hidden={slideIndex !== 1}
			>
				<div class="w-full max-w-sm flex flex-col items-center gap-7">
					<svg
						viewBox="0 0 228 118"
						class="w-60 h-auto select-none pointer-events-none"
						fill="none"
						aria-hidden="true"
					>
						<rect
							x="10"
							y="22"
							width="84"
							height="74"
							rx="12"
							fill="var(--t-empty-sheet-back)"
							stroke="var(--t-border-subtle)"
							stroke-width="1.35"
						/>
						<rect
							x="16"
							y="16"
							width="84"
							height="74"
							rx="12"
							fill="var(--t-surface-primary)"
							stroke="var(--t-border-strong)"
							stroke-width="1.65"
						/>
						<rect x="25" y="26" width="28" height="6" rx="3" fill="var(--t-ink-primary)" opacity="0.78" />
						<circle cx="87" cy="29" r="3" fill="var(--t-present-fill)" stroke="var(--t-border-strong)" stroke-width="1" />

						<rect x="25" y="40" width="18" height="10" rx="3" fill="var(--t-present-fill)" stroke="var(--t-border-subtle)" stroke-width="1" />
						<rect x="47" y="40" width="22" height="10" rx="3" fill="var(--t-info-fill)" stroke="var(--t-border-subtle)" stroke-width="1" />
						<rect x="73" y="40" width="18" height="10" rx="3" fill="var(--t-surface-empty-cell)" stroke="var(--t-border-subtle)" stroke-width="1" stroke-dasharray="2 2" />

						<rect x="25" y="55" width="26" height="10" rx="3" fill="var(--t-od-fill)" stroke="var(--t-border-subtle)" stroke-width="1" />
						<rect x="55" y="55" width="15" height="10" rx="3" fill="var(--t-present-fill)" stroke="var(--t-border-subtle)" stroke-width="1" />
						<rect x="74" y="55" width="17" height="10" rx="3" fill="var(--t-info-fill)" stroke="var(--t-border-subtle)" stroke-width="1" />

						<rect x="25" y="70" width="16" height="10" rx="3" fill="var(--t-surface-empty-cell)" stroke="var(--t-border-subtle)" stroke-width="1" stroke-dasharray="2 2" />
						<rect x="45" y="70" width="24" height="10" rx="3" fill="var(--t-present-fill)" stroke="var(--t-border-subtle)" stroke-width="1" />
						<rect x="73" y="70" width="18" height="10" rx="3" fill="var(--t-od-fill)" stroke="var(--t-border-subtle)" stroke-width="1" />

						<path
							d="M 100 53 C 124 53, 128 26, 152 26"
							stroke="var(--t-border-hover)"
							stroke-width="1.5"
							stroke-dasharray="3.5 3.5"
							stroke-linecap="round"
						/>
						<path
							d="M 100 53 C 124 53, 128 58, 152 58"
							stroke="var(--t-border-hover)"
							stroke-width="1.5"
							stroke-dasharray="3.5 3.5"
							stroke-linecap="round"
						/>
						<path
							d="M 100 53 C 124 53, 128 90, 152 90"
							stroke="var(--t-border-hover)"
							stroke-width="1.5"
							stroke-dasharray="3.5 3.5"
							stroke-linecap="round"
						/>

						<rect
							x="108"
							y="45"
							width="28"
							height="16"
							rx="8"
							fill="var(--t-surface-raised)"
							stroke="var(--t-border-strong)"
							stroke-width="1.35"
						/>
						<circle cx="115.5" cy="53" r="1.4" fill="var(--t-ink-secondary)" />
						<circle cx="122" cy="53" r="1.4" fill="var(--t-ink-secondary)" />
						<circle cx="128.5" cy="53" r="1.4" fill="var(--t-ink-secondary)" />

						<rect x="152" y="13" width="66" height="26" rx="9" fill="var(--t-surface-primary)" stroke="var(--t-border-strong)" stroke-width="1.45" />
						<circle cx="166" cy="26" r="7.5" fill="var(--t-present-subtle)" stroke="var(--t-present-border)" stroke-width="1" />
						<circle cx="166" cy="23.7" r="2.2" fill="var(--t-ink-secondary)" />
						<path d="M 161.8 30.5 C 162.6 27.8, 169.4 27.8, 170.2 30.5" stroke="var(--t-ink-secondary)" stroke-width="1.4" stroke-linecap="round" />
						<rect x="179" y="21" width="21" height="4" rx="2" fill="var(--t-surface-track)" />
						<rect x="179" y="28" width="14" height="3.5" rx="1.75" fill="var(--t-present-fill)" />
						<path d="M 205.5 26.5 l 2.2 2.2 l 4.2 -4.8" stroke="var(--t-present-text)" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />

						<rect x="152" y="45" width="66" height="26" rx="9" fill="var(--t-surface-primary)" stroke="var(--t-border-strong)" stroke-width="1.45" />
						<circle cx="166" cy="58" r="7.5" fill="var(--t-info-subtle)" stroke="var(--t-border-subtle)" stroke-width="1" />
						<circle cx="166" cy="55.7" r="2.2" fill="var(--t-ink-secondary)" />
						<path d="M 161.8 62.5 C 162.6 59.8, 169.4 59.8, 170.2 62.5" stroke="var(--t-ink-secondary)" stroke-width="1.4" stroke-linecap="round" />
						<rect x="179" y="53" width="24" height="4" rx="2" fill="var(--t-surface-track)" />
						<rect x="179" y="60" width="18" height="3.5" rx="1.75" fill="var(--t-info-fill)" />
						<circle cx="209" cy="58" r="2.5" fill="var(--t-info-text)" opacity="0.7" />

						<rect x="152" y="77" width="66" height="26" rx="9" fill="var(--t-surface-primary)" stroke="var(--t-border-strong)" stroke-width="1.45" />
						<circle cx="166" cy="90" r="7.5" fill="var(--t-od-subtle)" stroke="var(--t-border-subtle)" stroke-width="1" />
						<circle cx="166" cy="87.7" r="2.2" fill="var(--t-ink-secondary)" />
						<path d="M 161.8 94.5 C 162.6 91.8, 169.4 91.8, 170.2 94.5" stroke="var(--t-ink-secondary)" stroke-width="1.4" stroke-linecap="round" />
						<rect x="179" y="85" width="18" height="4" rx="2" fill="var(--t-surface-track)" />
						<rect x="179" y="92" width="22" height="3.5" rx="1.75" fill="var(--t-od-fill)" />
						<circle cx="209" cy="90" r="2.5" fill="var(--t-od-text)" opacity="0.75" />
					</svg>

					<div class="w-full space-y-2.5 text-left">
						<p class="text-[11px] font-extrabold uppercase tracking-widest text-ink-subtle">
							Shared Semesters
						</p>
						<h2 class="text-[26px] font-semibold tracking-tight text-ink leading-tight">
							One timetable, everyone in sync.
						</h2>
						<p class="text-[13.5px] text-ink-muted leading-relaxed">
							Share a code so nobody has to rebuild the schedule. Cancellations stay synced while your own attendance stays private.
						</p>
					</div>
				</div>
			</section>

			<!-- Slide 3: Auto Attendance & Permissions -->
			<section
				class="h-full shrink-0 flex flex-col items-center px-7 pb-4 overflow-y-auto"
				style="width: {100 / SLIDE_COUNT}%;"
				aria-hidden={slideIndex !== 2}
			>
				<div class="w-full max-w-sm my-auto space-y-5 py-2">
					<div class="flex flex-col items-center gap-4">
						<!-- Minimalist campus geofence art -->
						<svg
							viewBox="0 0 220 156"
							class="w-40 h-auto select-none pointer-events-none"
							fill="none"
							aria-hidden="true"
						>
							<circle
								cx="110"
								cy="82"
								r="64"
								stroke="var(--t-border-subtle)"
								stroke-width="1.4"
								stroke-dasharray="4 4"
							/>
							<circle
								cx="110"
								cy="82"
								r="44"
								fill="var(--t-present-subtle)"
								stroke="var(--t-present-border)"
								stroke-width="1.4"
							/>
							<polygon
								points="84,66 130,58 144,92 118,112 78,100"
								fill="var(--t-surface-primary)"
								stroke="var(--t-border-strong)"
								stroke-width="1.75"
								stroke-linejoin="round"
							/>
							<path
								d="M 110 40 C 97.8 40 88 49.6 88 61.6 C 88 77.2 110 96 110 96 C 110 96 132 77.2 132 61.6 C 132 49.6 122.2 40 110 40 Z"
								fill="var(--t-present-fill)"
								stroke="var(--t-border-strong)"
								stroke-width="1.75"
								stroke-linejoin="round"
							/>
							<circle
								cx="110"
								cy="61"
								r="9.5"
								fill="var(--t-surface-primary)"
								stroke="var(--t-border-strong)"
								stroke-width="1.5"
							/>
							<path
								d="M 105.6 61.2 L 108.6 64.2 L 114.6 58"
								stroke="var(--t-present-text)"
								stroke-width="2.2"
								stroke-linecap="round"
								stroke-linejoin="round"
							/>
							<circle cx="38" cy="52" r="4" fill="var(--t-info-fill)" />
							<circle cx="182" cy="112" r="5" fill="var(--t-od-fill)" />
							<circle cx="48" cy="126" r="3" fill="var(--t-present-fill)" />
						</svg>

						<div class="w-full space-y-1.5 text-left">
							<p class="text-[11px] font-extrabold uppercase tracking-widest text-ink-subtle">
								Auto Attendance
							</p>
							<h2 class="text-[26px] font-semibold tracking-tight text-ink leading-tight">
								Marked automatically in class.
							</h2>
							<p class="text-[13px] text-ink-muted leading-relaxed">
								Checks your location only during class hours. GPS stays on your device.
							</p>
						</div>
					</div>

					<!-- Borderless permissions list directly on page -->
					<div>
						<div class="py-3 flex items-center justify-between gap-3">
							<div class="min-w-0">
								<p class="text-[13.5px] font-extrabold text-ink leading-tight">
									Location
								</p>
								<p class="text-[11.5px] text-ink-muted mt-0.5">
									While using the app
								</p>
							</div>
							{#if hasForeground}
								<span class="text-[11.5px] font-bold text-ink-muted inline-flex items-center gap-1 shrink-0">
									Enabled <Check class="w-3.5 h-3.5" />
								</span>
							{:else}
								<button
									type="button"
									disabled={busyPermission !== null}
									onclick={() => void handleEnableForeground()}
									class="paper-btn px-3 py-1 rounded-lg bg-surface text-ink text-[11.5px] font-bold shrink-0 disabled:opacity-50"
								>
									Enable
								</button>
							{/if}
						</div>

						<div class="py-3 border-t border-dashed border-edge-subtle flex items-center justify-between gap-3">
							<div class="min-w-0">
								<p class="text-[13.5px] font-extrabold text-ink leading-tight">
									Background location
								</p>
								<p class="text-[11.5px] text-ink-muted mt-0.5">
									{hasForeground
										? "Allow all the time"
										: "Allow Location first"}
								</p>
							</div>
							{#if hasBackground}
								<span class="text-[11.5px] font-bold text-ink-muted inline-flex items-center gap-1 shrink-0">
									Enabled <Check class="w-3.5 h-3.5" />
								</span>
							{:else}
								<button
									type="button"
									disabled={busyPermission !== null || !hasForeground}
									onclick={() => void handleEnableBackground()}
									class="paper-btn px-3 py-1 rounded-lg bg-surface text-ink text-[11.5px] font-bold shrink-0 disabled:opacity-45 disabled:cursor-not-allowed"
								>
									Enable
								</button>
							{/if}
						</div>

						<div class="py-3 border-t border-dashed border-edge-subtle flex items-center justify-between gap-3">
							<div class="min-w-0">
								<p class="text-[13.5px] font-extrabold text-ink leading-tight">
									Unrestricted battery
								</p>
								<p class="text-[11.5px] text-ink-muted mt-0.5">
									Keep class checks running
								</p>
							</div>
							{#if hasBattery}
								<span class="text-[11.5px] font-bold text-ink-muted inline-flex items-center gap-1 shrink-0">
									Enabled <Check class="w-3.5 h-3.5" />
								</span>
							{:else}
								<button
									type="button"
									disabled={busyPermission !== null}
									onclick={() => void handleEnableBattery()}
									class="paper-btn px-3 py-1 rounded-lg bg-surface text-ink text-[11.5px] font-bold shrink-0 disabled:opacity-50"
								>
									Enable
								</button>
							{/if}
						</div>

						<div class="py-3 border-t border-dashed border-edge-subtle flex items-center justify-between gap-3">
							<div class="min-w-0">
								<p class="text-[13.5px] font-extrabold text-ink leading-tight">
									Notifications
								</p>
								<p class="text-[11.5px] text-ink-muted mt-0.5">
									Attendance updates & quick undo
								</p>
							</div>
							{#if hasNotifications}
								<span class="text-[11.5px] font-bold text-ink-muted inline-flex items-center gap-1 shrink-0">
									Enabled <Check class="w-3.5 h-3.5" />
								</span>
							{:else}
								<button
									type="button"
									disabled={busyPermission !== null}
									onclick={() => void handleEnableNotifications()}
									class="paper-btn px-3 py-1 rounded-lg bg-surface text-ink text-[11.5px] font-bold shrink-0 disabled:opacity-50"
								>
									Enable
								</button>
							{/if}
						</div>
					</div>
				</div>
			</section>
		</div>
	</div>

	<!-- Bottom progress & controls -->
	<div class="shrink-0 px-6 pt-3 pb-6 space-y-5">
		<div class="flex items-center justify-center gap-1.5" aria-hidden="true">
			{#each Array.from({ length: SLIDE_COUNT }) as _, idx}
				<span
					class="h-1.5 rounded-full transition-all duration-200 {idx === slideIndex
						? 'w-6 bg-ink'
						: 'w-1.5 bg-edge-subtle'}"
				></span>
			{/each}
		</div>

		<div class="w-full max-w-sm mx-auto flex items-center gap-3">
			{#if slideIndex > 0}
				<button
					type="button"
					onclick={goBack}
					class="paper-btn px-4 py-2.5 rounded-xl bg-surface hover:bg-surface-muted-hover text-[13.5px] font-extrabold text-ink inline-flex items-center gap-1.5 shrink-0"
				>
					<ArrowLeft class="w-4 h-4" />
					Back
				</button>
			{/if}
			<button
				type="button"
				onclick={goNext}
				class="paper-btn flex-1 px-5 py-2.5 rounded-xl bg-present hover:bg-present-hover text-[13.5px] font-extrabold text-present-ink inline-flex items-center justify-center gap-1.5"
			>
				{#if isLastSlide}
					<span>{allPermissionsGranted ? "Get started" : "Finish"}</span>
					<Check class="w-4 h-4" />
				{:else}
					<span>Next</span>
					<ArrowRight class="w-4 h-4" />
				{/if}
			</button>
		</div>
	</div>
</div>

<style>
	.onboarding-shell {
		padding-top: env(safe-area-inset-top, 0px);
		padding-right: env(safe-area-inset-right, 0px);
		padding-bottom: env(safe-area-inset-bottom, 0px);
		padding-left: env(safe-area-inset-left, 0px);
	}
</style>
