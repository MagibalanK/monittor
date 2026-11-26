<script lang="ts">
	import { untrack } from "svelte";
	import { fade, scale } from "svelte/transition";
	import { cubicOut } from "svelte/easing";
	import {
		ArrowDown,
		ArrowRight,
		ArrowUp,
		CalendarClock,
		Check,
		Eraser,
		Pointer,
		ShieldCheck,
		X,
	} from "lucide-svelte";
	import {
		activeGestureGuide,
		dismissGestureGuide,
	} from "$lib/stores/gestureGuide";
	import { themeMode } from "$lib/stores/preferences";
	import { getThemedCourseColor } from "$lib/utils/constants";
	import { formatTimeShort } from "$lib/utils/dates";
	import { portal } from "$lib/utils/portal";
	import CourseIcon from "./CourseIcon.svelte";

	type GuideStep = "up" | "down" | "tap";

	const STEPS: {
		id: GuideStep;
		title: string;
	}[] = [
		{
			id: "up",
			title: "Swipe Up → Present",
		},
		{
			id: "down",
			title: "Swipe Down → Absent",
		},
		{
			id: "tap",
			title: "Tap → Full Action Menu",
		},
	];

	let dialogEl = $state<HTMLElement | null>(null);
	let currentStep = $state<GuideStep>("up");
	let stepVersion = $state(0);
	let spotlightRect = $state<{
		left: number;
		top: number;
		width: number;
		height: number;
	} | null>(null);

	const activeGuide = $derived($activeGestureGuide);
	const currentStepIndex = $derived(
		Math.max(
			0,
			STEPS.findIndex((s) => s.id === currentStep),
		),
	);
	const currentStepMeta = $derived(STEPS[currentStepIndex] ?? STEPS[0]);
	const isFinalStep = $derived(currentStepIndex === STEPS.length - 1);

	function updateSpotlight() {
		const anchor = activeGuide?.anchorEl;
		if (!anchor || !anchor.isConnected || typeof window === "undefined") {
			if (spotlightRect !== null) spotlightRect = null;
			return;
		}
		const rect = anchor.getBoundingClientRect();
		if (
			rect.width <= 0 ||
			rect.height <= 0 ||
			rect.bottom < 0 ||
			rect.top > window.innerHeight ||
			rect.right < 0 ||
			rect.left > window.innerWidth
		) {
			if (spotlightRect !== null) spotlightRect = null;
			return;
		}
		const left = Math.round(rect.left);
		const top = Math.round(rect.top);
		const width = Math.round(rect.width);
		const height = Math.round(rect.height);
		if (
			spotlightRect &&
			spotlightRect.left === left &&
			spotlightRect.top === top &&
			spotlightRect.width === width &&
			spotlightRect.height === height
		) {
			return;
		}
		spotlightRect = { left, top, width, height };
	}

	$effect(() => {
		const guide = activeGuide;
		if (!guide) {
			spotlightRect = null;
			return;
		}

		currentStep = "up";

		untrack(() => updateSpotlight());

		const focusTimer = setTimeout(() => {
			dialogEl?.focus({ preventScroll: true });
		}, 20);

		let rafId: number | null = null;
		const onViewportChange = () => {
			if (rafId !== null) return;
			rafId = requestAnimationFrame(() => {
				rafId = null;
				updateSpotlight();
			});
		};
		window.addEventListener("resize", onViewportChange);
		window.addEventListener("scroll", onViewportChange, {
			passive: true,
			capture: true,
		});

		return () => {
			clearTimeout(focusTimer);
			if (rafId !== null) cancelAnimationFrame(rafId);
			window.removeEventListener("resize", onViewportChange);
			window.removeEventListener("scroll", onViewportChange, {
				capture: true,
			});
		};
	});

	function nextStep() {
		if (currentStepIndex < STEPS.length - 1) {
			currentStep = STEPS[currentStepIndex + 1].id;
			stepVersion += 1;
		}
	}

	function handleStageClick() {
		if (currentStepIndex < STEPS.length - 1) {
			nextStep();
		} else {
			stepVersion += 1;
		}
	}

	const popoverPlacement = $derived.by(() => {
		if (typeof window === "undefined" || !spotlightRect) {
			return "items-center justify-center";
		}
		const spaceBelow =
			window.innerHeight - (spotlightRect.top + spotlightRect.height);
		const spaceAbove = spotlightRect.top;
		if (spaceBelow >= 370 || spaceAbove >= 370)
			return "items-start justify-center";
		return "items-center justify-center";
	});

	const popoverOffsetStyle = $derived.by(() => {
		if (typeof window === "undefined" || !spotlightRect) return "";
		const spaceBelow =
			window.innerHeight - (spotlightRect.top + spotlightRect.height);
		const spaceAbove = spotlightRect.top;
		if (spaceBelow >= 370) {
			return `margin-top: ${Math.max(12, Math.round(spotlightRect.top + spotlightRect.height + 12))}px;`;
		}
		if (spaceAbove >= 370) {
			return `margin-top: ${Math.max(12, Math.round(spotlightRect.top - 360))}px;`;
		}
		return "";
	});
</script>

{#if activeGuide}
	<div
		use:portal
		transition:fade={{ duration: 150 }}
		class="fixed inset-0 z-[9990] flex {popoverPlacement} p-3 sm:p-4 overflow-y-auto overscroll-contain"
		role="presentation"
	>
		<!-- Spotlight cutout around the real target cell on screen when visible -->
		{#if spotlightRect}
			<svg
				class="fixed inset-0 w-full h-full pointer-events-none"
				aria-hidden="true"
			>
				<defs>
					<mask id="gesture-guide-spotlight-mask">
						<rect width="100%" height="100%" fill="white" />
						<rect
							x={Math.max(0, spotlightRect.left - 5)}
							y={Math.max(0, spotlightRect.top - 5)}
							width={spotlightRect.width + 10}
							height={spotlightRect.height + 10}
							rx="12"
							fill="black"
						/>
					</mask>
				</defs>
				<rect
					width="100%"
					height="100%"
					fill="rgba(15, 23, 42, 0.56)"
					mask="url(#gesture-guide-spotlight-mask)"
				/>
			</svg>
			<div
				class="fixed pointer-events-none rounded-xl border-2 border-[#FDE047] shadow-[0_0_0_2px_rgba(31,41,55,0.8)] animate-pulse"
				style="left: {spotlightRect.left -
					5}px; top: {spotlightRect.top -
					5}px; width: {spotlightRect.width +
					10}px; height: {spotlightRect.height + 10}px;"
				aria-hidden="true"
			></div>
		{:else}
			<div
				class="fixed inset-0 bg-gray-900/55 backdrop-blur-[1px] pointer-events-none"
				aria-hidden="true"
			></div>
		{/if}

		<div
			bind:this={dialogEl}
			transition:scale={{
				start: 0.95,
				duration: 180,
				opacity: 0,
				easing: cubicOut,
			}}
			style={popoverOffsetStyle}
			class="paper-card relative z-10 w-full max-w-[356px] bg-[#FFFDF8] p-4 space-y-3"
			role="dialog"
			aria-modal="true"
			tabindex="-1"
			aria-labelledby="gesture-guide-title"
		>
			<!-- Header -->
			<div class="min-w-0">
				<h3
					id="gesture-guide-title"
					class="text-sm font-extrabold text-gray-900 mt-1.5 leading-snug"
				>
					{activeGuide.kind === "today"
						? "Quick Touch Actions on Cards"
						: "Quick Touch Actions on Cells"}
				</h3>
			</div>

			<!-- Live Animated Stage -->
			<button
				type="button"
				onclick={handleStageClick}
				class="w-full rounded-2xl border-[1.5px] border-gray-800 bg-[#FAF6EE] px-4 py-5 relative overflow-hidden flex flex-col items-center justify-center min-h-[172px] text-left cursor-pointer"
				aria-label={isFinalStep
					? "Replay current action demo"
					: "Go to next action demo"}
			>
				{#key `${activeGuide.kind}:${currentStep}:${stepVersion}`}
					{#if activeGuide.kind === "today"}
						<!-- TODAY'S CLASS CARD REPLICA -->
						<div
							class="relative w-full max-w-[235px] select-none pointer-events-none"
						>
							{#if currentStep === "up"}
								<div
									class="absolute -top-7 left-1/2 -translate-x-1/2 z-20"
								>
									<div
										class="guide-badge-up px-2.5 py-0.5 rounded-full bg-[#86EFAC] border border-gray-800 text-[10px] font-extrabold text-emerald-950 flex items-center gap-1 whitespace-nowrap"
									>
										<ArrowUp class="w-3 h-3" /> Present
									</div>
								</div>
							{:else if currentStep === "down"}
								<div
									class="absolute -bottom-7 left-1/2 -translate-x-1/2 z-20"
								>
									<div
										class="guide-badge-down px-2.5 py-0.5 rounded-full bg-[#FDA4AF] border border-gray-800 text-[10px] font-extrabold text-rose-950 flex items-center gap-1 whitespace-nowrap"
									>
										<ArrowDown class="w-3 h-3" /> Absent
									</div>
								</div>
							{/if}

							<div
								class="paper-card-sm px-2.5 py-2 bg-white relative {currentStep ===
								'up'
									? 'guide-card-up'
									: currentStep === 'down'
										? 'guide-card-down'
										: 'guide-card-tap'}"
							>
								<div class="space-y-1.5 min-w-0">
									<div
										class="flex items-center gap-2 min-w-0"
									>
										<span
											class="w-6 h-6 rounded-lg border border-gray-800 flex items-center justify-center shrink-0"
											style="background-color: {getThemedCourseColor(
												activeGuide.slot.courseColor,
												$themeMode === 'dark',
											)};"
										>
											<CourseIcon
												name={activeGuide.slot
													.courseIcon}
												class="w-3 h-3 text-gray-900"
											/>
										</span>
										<div
											class="flex items-baseline justify-between gap-1.5 min-w-0 flex-1"
										>
											<span
												class="block text-xs font-extrabold text-gray-900 truncate"
											>
												{activeGuide.slot.courseName}
											</span>
											{#if activeGuide.slot.startTime}
												<span
													class="shrink-0 text-[10px] text-gray-600 font-mono-num font-semibold"
												>
													{formatTimeShort(
														activeGuide.slot
															.startTime,
													)}
												</span>
											{/if}
										</div>
									</div>

									<div
										class="flex items-center justify-between gap-2 relative h-5"
									>
										<span
											class="guide-pill-default inline-block text-[10px] font-extrabold px-2 py-0.5 rounded-full border border-gray-800 bg-white text-gray-600 {currentStep ===
												'up' || currentStep === 'down'
												? 'guide-pill-fadeout'
												: ''}"
										>
											No Data
										</span>
										{#if currentStep === "up"}
											<span
												class="guide-pill-result absolute left-0 inline-block text-[10px] font-extrabold px-2 py-0.5 rounded-full border border-gray-800 bg-[#86EFAC] text-emerald-950"
											>
												Present
											</span>
										{:else if currentStep === "down"}
											<span
												class="guide-pill-result absolute left-0 inline-block text-[10px] font-extrabold px-2 py-0.5 rounded-full border border-gray-800 bg-[#FDA4AF] text-rose-950"
											>
												Absent
											</span>
										{/if}
									</div>
								</div>

								{#if currentStep === "tap"}
									<div
										class="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none"
									>
										<div
											class="guide-tap-ripple w-8 h-8 rounded-full border-2 border-gray-800 bg-[#FDE047]/60"
										></div>
									</div>
								{/if}
							</div>

							{#if currentStep === "tap"}
								<!-- Mini SlotActionMenu preview -->
								<div
									class="absolute left-1/2 -translate-x-1/2 -bottom-6 z-20"
								>
									<div
										class="guide-menu-pop paper-card-sm bg-[#FFFDF8] px-2.5 py-2 flex items-center gap-1.5 shadow-sm whitespace-nowrap"
									>
										<span
											class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-[#DCFCE7] border border-gray-800 text-[9px] font-extrabold text-emerald-950"
										>
											<Check class="w-2.5 h-2.5" /> Present
										</span>
										<span
											class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-[#FFE4E6] border border-gray-800 text-[9px] font-extrabold text-rose-950"
										>
											<X class="w-2.5 h-2.5" /> Absent
										</span>
										<span
											class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-[#FEF08A] border border-gray-800 text-[9px] font-extrabold text-amber-950"
										>
											<ShieldCheck class="w-2.5 h-2.5" /> OD
										</span>
										<span
											class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-[#DBEAFE] border border-gray-800 text-[9px] font-extrabold text-blue-950"
										>
											<CalendarClock
												class="w-2.5 h-2.5"
											/> Shift
										</span>
									</div>
								</div>
							{/if}

							<!-- Animated Touch Indicator -->
							<div
								class="guide-finger {currentStep === 'up'
									? 'guide-finger-up'
									: currentStep === 'down'
										? 'guide-finger-down'
										: 'guide-finger-tap'}"
								aria-hidden="true"
							>
								<Pointer class="w-4 h-4 text-gray-900" />
							</div>
						</div>
					{:else}
						<!-- TIME TABLE CELL REPLICA -->
						<div
							class="relative flex flex-col items-center gap-2 select-none pointer-events-none"
						>
							<div class="flex items-center gap-1.5">
								<span
									class="w-4 h-4 rounded border border-gray-800 inline-flex items-center justify-center"
									style="background-color: {getThemedCourseColor(
										activeGuide.slot.courseColor,
										$themeMode === 'dark',
									)};"
								>
									<CourseIcon
										name={activeGuide.slot.courseIcon}
										class="w-2.5 h-2.5 text-gray-900"
									/>
								</span>
								<span
									class="text-[11px] font-extrabold text-gray-900 truncate max-w-[180px]"
								>
									{activeGuide.slot.courseName}
								</span>
							</div>

							<div
								class="relative flex items-center justify-center"
							>
								<div
									class="relative w-24 h-14 rounded-xl border-[1.5px] border-gray-800 bg-[#E5E7EB] overflow-hidden flex items-center justify-center {currentStep ===
									'tap'
										? 'guide-card-tap'
										: ''}"
								>
									{#if currentStep === "up"}
										<div
											class="guide-cell-fill-up absolute inset-0 bg-[#86EFAC] flex items-center justify-center text-[11px] font-extrabold text-emerald-950"
										>
											↑ Present
										</div>
									{:else if currentStep === "down"}
										<div
											class="guide-cell-fill-down absolute inset-0 bg-[#FDA4AF] flex items-center justify-center text-[11px] font-extrabold text-rose-950"
										>
											↓ Absent
										</div>
									{:else}
										<span
											class="text-[10px] font-bold text-gray-600"
											>Tap cell</span
										>
										<div
											class="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none"
										>
											<div
												class="guide-tap-ripple w-8 h-8 rounded-full border-2 border-gray-800 bg-[#FDE047]/60"
											></div>
										</div>
									{/if}
								</div>

								{#if currentStep === "tap"}
									<div
										class="absolute left-1/2 -translate-x-1/2 -bottom-7 z-20"
									>
										<div
											class="guide-menu-pop paper-card-sm bg-[#FFFDF8] px-2.5 py-2 flex items-center gap-1.5 shadow-sm whitespace-nowrap"
										>
											<span
												class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-[#FEF08A] border border-gray-800 text-[9px] font-extrabold text-amber-950"
											>
												<ShieldCheck
													class="w-2.5 h-2.5"
												/> On Duty
											</span>
											<span
												class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-[#DBEAFE] border border-gray-800 text-[9px] font-extrabold text-blue-950"
											>
												<CalendarClock
													class="w-2.5 h-2.5"
												/> Reschedule
											</span>
											<span
												class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-white border border-gray-800 text-[9px] font-extrabold text-gray-700"
											>
												<Eraser class="w-2.5 h-2.5" /> Clear
											</span>
										</div>
									</div>
								{/if}

								<div
									class="guide-finger {currentStep === 'up'
										? 'guide-finger-up'
										: currentStep === 'down'
											? 'guide-finger-down'
											: 'guide-finger-tap'}"
									aria-hidden="true"
								>
									<Pointer class="w-4 h-4 text-gray-900" />
								</div>
							</div>

							{#if activeGuide.isMultiCell}
								<span
									class="block text-[10px] font-semibold text-gray-600 mt-1"
								>
									Multi-class cells open a picker; swipe or
									tap each class inside.
								</span>
							{/if}
						</div>
					{/if}
				{/key}
			</button>

			<!-- Step Label -->
			<div class="text-center">
				<p class="text-xs font-extrabold text-gray-900">
					{currentStepMeta.title}
				</p>
			</div>

			<!-- Footer -->
			<div class="flex items-center justify-between gap-2 pt-1">
				<span class="text-[11px] font-mono-num text-gray-500 font-bold">
					{currentStepIndex + 1} / {STEPS.length}
				</span>
				{#if isFinalStep}
					<button
						type="button"
						onclick={() => dismissGestureGuide(true)}
						class="paper-btn px-4 py-1.5 rounded-xl bg-[#86EFAC] hover:bg-[#4ade80] text-xs font-extrabold text-gray-900 shrink-0"
					>
						Got it
					</button>
				{:else}
					<button
						type="button"
						onclick={nextStep}
						class="paper-btn px-4 py-1.5 rounded-xl bg-[#FDE047] hover:bg-[#facc15] text-xs font-extrabold text-gray-900 inline-flex items-center gap-1 shrink-0"
					>
						<span>Next</span>
						<ArrowRight class="w-3.5 h-3.5" />
					</button>
				{/if}
			</div>
		</div>
	</div>
{/if}

<style>
	.guide-finger {
		position: absolute;
		left: 50%;
		top: 50%;
		width: 30px;
		height: 30px;
		margin-left: -15px;
		margin-top: -15px;
		border-radius: 9999px;
		border: 2px solid #1f2937;
		background-color: rgba(254, 240, 138, 0.92);
		display: flex;
		align-items: center;
		justify-content: center;
		box-shadow: 0 3px 10px rgba(0, 0, 0, 0.18);
		z-index: 30;
	}

	.guide-finger-up {
		animation: guideFingerUp 2.4s cubic-bezier(0.22, 1, 0.36, 1) infinite;
	}
	.guide-finger-down {
		animation: guideFingerDown 2.4s cubic-bezier(0.22, 1, 0.36, 1) infinite;
	}
	.guide-finger-tap {
		animation: guideFingerTap 2.4s ease-in-out infinite;
	}

	.guide-card-up {
		animation: guideCardUp 2.4s cubic-bezier(0.22, 1, 0.36, 1) infinite;
	}
	.guide-card-down {
		animation: guideCardDown 2.4s cubic-bezier(0.22, 1, 0.36, 1) infinite;
	}
	.guide-card-tap {
		animation: guideCardTap 2.4s ease-in-out infinite;
	}

	.guide-badge-up,
	.guide-badge-down {
		animation: guideBadgePop 2.4s ease-in-out infinite;
	}

	.guide-pill-fadeout {
		animation: guidePillFadeOut 2.4s ease-in-out infinite;
	}
	.guide-pill-result {
		animation: guidePillFadeIn 2.4s ease-in-out infinite;
	}

	.guide-cell-fill-up {
		animation: guideCellFillUp 2.4s cubic-bezier(0.22, 1, 0.36, 1) infinite;
	}
	.guide-cell-fill-down {
		animation: guideCellFillDown 2.4s cubic-bezier(0.22, 1, 0.36, 1)
			infinite;
	}

	.guide-tap-ripple {
		animation: guideTapRipple 2.4s ease-out infinite;
	}
	.guide-menu-pop {
		animation: guideMenuPop 2.4s ease-out infinite;
	}

	@keyframes guideFingerUp {
		0%,
		12% {
			transform: translateY(10px) scale(1);
			opacity: 0;
		}
		22% {
			transform: translateY(10px) scale(0.92);
			opacity: 1;
		}
		55%,
		75% {
			transform: translateY(-28px) scale(0.92);
			opacity: 1;
		}
		88%,
		100% {
			transform: translateY(-28px) scale(1);
			opacity: 0;
		}
	}

	@keyframes guideFingerDown {
		0%,
		12% {
			transform: translateY(-10px) scale(1);
			opacity: 0;
		}
		22% {
			transform: translateY(-10px) scale(0.92);
			opacity: 1;
		}
		55%,
		75% {
			transform: translateY(28px) scale(0.92);
			opacity: 1;
		}
		88%,
		100% {
			transform: translateY(28px) scale(1);
			opacity: 0;
		}
	}

	@keyframes guideFingerTap {
		0%,
		10% {
			transform: scale(1.1);
			opacity: 0;
		}
		22% {
			transform: scale(1);
			opacity: 1;
		}
		32% {
			transform: scale(0.84);
			opacity: 1;
		}
		42%,
		100% {
			transform: scale(1.05);
			opacity: 0;
		}
	}

	@keyframes guideCardUp {
		0%,
		20% {
			transform: translateY(0);
		}
		55%,
		70% {
			transform: translateY(-20px);
		}
		85%,
		100% {
			transform: translateY(0);
		}
	}

	@keyframes guideCardDown {
		0%,
		20% {
			transform: translateY(0);
		}
		55%,
		70% {
			transform: translateY(20px);
		}
		85%,
		100% {
			transform: translateY(0);
		}
	}

	@keyframes guideCardTap {
		0%,
		26% {
			transform: scale(1);
		}
		33% {
			transform: scale(0.96);
		}
		42%,
		100% {
			transform: scale(1);
		}
	}

	@keyframes guideBadgePop {
		0%,
		36% {
			opacity: 0;
			transform: scale(0.9);
		}
		46%,
		72% {
			opacity: 1;
			transform: scale(1);
		}
		84%,
		100% {
			opacity: 0;
			transform: scale(0.94);
		}
	}

	@keyframes guidePillFadeOut {
		0%,
		60% {
			opacity: 1;
		}
		70%,
		92% {
			opacity: 0;
		}
		100% {
			opacity: 1;
		}
	}

	@keyframes guidePillFadeIn {
		0%,
		60% {
			opacity: 0;
		}
		70%,
		92% {
			opacity: 1;
		}
		100% {
			opacity: 0;
		}
	}

	@keyframes guideCellFillUp {
		0%,
		22% {
			transform: translateY(100%);
			opacity: 0.4;
		}
		55%,
		90% {
			transform: translateY(0%);
			opacity: 1;
		}
		100% {
			transform: translateY(100%);
			opacity: 0;
		}
	}

	@keyframes guideCellFillDown {
		0%,
		22% {
			transform: translateY(-100%);
			opacity: 0.4;
		}
		55%,
		90% {
			transform: translateY(0%);
			opacity: 1;
		}
		100% {
			transform: translateY(-100%);
			opacity: 0;
		}
	}

	@keyframes guideTapRipple {
		0%,
		26% {
			transform: scale(0.4);
			opacity: 0;
		}
		34% {
			transform: scale(1);
			opacity: 0.9;
		}
		52%,
		100% {
			transform: scale(1.65);
			opacity: 0;
		}
	}

	@keyframes guideMenuPop {
		0%,
		36% {
			opacity: 0;
			transform: translateY(6px) scale(0.95);
		}
		46%,
		90% {
			opacity: 1;
			transform: translateY(0) scale(1);
		}
		100% {
			opacity: 0;
			transform: translateY(4px) scale(0.97);
		}
	}
</style>
