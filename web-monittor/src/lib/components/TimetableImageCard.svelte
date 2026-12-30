<script lang="ts">
	import { onDestroy } from "svelte";
	import { fade, scale } from "svelte/transition";
	import { cubicOut } from "svelte/easing";
	import {
		Image as ImageIcon,
		Loader2,
		MoreVertical,
		Trash2,
		Upload,
		X,
	} from "lucide-svelte";
	import {
		deleteTimetableImageApi,
		fetchTimetableImageBlobApi,
		uploadTimetableImageApi,
	} from "$lib/api/client";
	import {
		deleteCachedTimetableImage,
		getCachedTimetableImage,
		saveCachedTimetableImage,
	} from "$lib/mobile/timetableImageCache";
	import { compressTimetableImage } from "$lib/utils/imageCompression";
	import { dismissOnOutside, portal } from "$lib/utils/portal";
	import { lockScroll } from "$lib/utils/scrollLock";
	import { modalExitTransition, modalSwipeClose } from "$lib/utils/modalSwipeClose";
	import {
		DOUBLE_TAP_ZOOM_SCALE,
		clampPanOffset,
		computePinchTransform,
		computeZoomAtPoint,
		type ZoomBounds,
		type ZoomTransform,
	} from "./timetableImageZoom";

	let {
		semesterId,
		semesterName,
		imageVersion = null,
		canManage = false,
		onVersionChange,
	}: {
		semesterId: string;
		semesterName: string;
		imageVersion?: string | null;
		canManage?: boolean;
		onVersionChange: (semesterId: string, nextVersion: string | null) => void;
	} = $props();

	let fileInputEl = $state<HTMLInputElement | null>(null);
	let kebabContainerEl = $state<HTMLDivElement | null>(null);
	let kebabOpen = $state(false);
	let objectUrl = $state<string | null>(null);
	let loadedKey = $state<string | null>(null);
	let loading = $state(false);
	let loadError = $state<string | null>(null);
	let busyLabel = $state<string | null>(null);
	let actionError = $state<string | null>(null);
	let showRemoveConfirm = $state(false);
	let showViewer = $state(false);
	let retryNonce = $state(0);
	let loadSeq = 0;

	// Fullscreen viewer zoom/pan state
	let viewerViewportEl = $state<HTMLDivElement | null>(null);
	let viewerImgEl = $state<HTMLImageElement | null>(null);
	let zoom = $state<ZoomTransform>({ scale: 1, tx: 0, ty: 0 });
	let isGesturing = $state(false);
	let isPinching = $state(false);

	const activePointers = new Map<number, { x: number; y: number }>();
	let panStart: { pointerX: number; pointerY: number; tx: number; ty: number } | null = null;
	let pinchStart: {
		initial: ZoomTransform;
		distance: number;
		midX: number;
		midY: number;
	} | null = null;
	let pointerMoved = false;
	let gestureStartedWithPinch = false;
	let pendingBackdropClick = false;
	let lastTapTime = 0;
	let lastTapPos = { x: 0, y: 0 };

	const currentKey = $derived(
		semesterId && imageVersion ? `${semesterId}:${imageVersion}` : null,
	);
	const isBusy = $derived(busyLabel !== null);

	function setObjectUrl(nextBlob: Blob | null, key: string | null) {
		if (objectUrl) {
			URL.revokeObjectURL(objectUrl);
		}
		objectUrl = nextBlob ? URL.createObjectURL(nextBlob) : null;
		loadedKey = key;
	}

	onDestroy(() => {
		loadSeq += 1;
		if (objectUrl) {
			URL.revokeObjectURL(objectUrl);
			objectUrl = null;
		}
	});

	$effect(() => {
		const targetSemId = semesterId;
		const targetVersion = imageVersion;
		const key = targetSemId && targetVersion ? `${targetSemId}:${targetVersion}` : null;
		void retryNonce;

		if (!key || !targetVersion) {
			loadSeq += 1;
			loading = false;
			loadError = null;
			setObjectUrl(null, null);
			if (targetSemId) {
				void deleteCachedTimetableImage(targetSemId);
			}
			return;
		}

		if (loadedKey === key && objectUrl) {
			return;
		}

		const seq = ++loadSeq;
		loading = true;
		loadError = null;

		(async () => {
			try {
				const cached = await getCachedTimetableImage(targetSemId, targetVersion);
				if (seq !== loadSeq) return;
				if (cached) {
					setObjectUrl(cached, key);
					loading = false;
					return;
				}

				const fetched = await fetchTimetableImageBlobApi(targetSemId, targetVersion);
				if (seq !== loadSeq) return;
				if (!fetched) {
					setObjectUrl(null, null);
					await deleteCachedTimetableImage(targetSemId);
					onVersionChange(targetSemId, null);
					loading = false;
					return;
				}

				setObjectUrl(fetched, key);
				loading = false;
				void saveCachedTimetableImage({
					semesterId: targetSemId,
					version: targetVersion,
					blob: fetched,
				});
			} catch (err) {
				if (seq !== loadSeq) return;
				loadError =
					err instanceof Error ? err.message : "Could not load timetable picture.";
				loading = false;
			}
		})();
	});

	function openFilePicker() {
		if (!canManage || isBusy) return;
		kebabOpen = false;
		actionError = null;
		fileInputEl?.click();
	}

	async function handleFileSelected(e: Event & { currentTarget: HTMLInputElement }) {
		const file = e.currentTarget.files?.[0];
		e.currentTarget.value = "";
		if (!file || !canManage || isBusy) return;

		actionError = null;
		busyLabel = "Uploading...";
		const targetSemId = semesterId;
		try {
			const compressed = await compressTimetableImage(file);
			const result = await uploadTimetableImageApi(targetSemId, compressed);
			await saveCachedTimetableImage({
				semesterId: targetSemId,
				version: result.version,
				blob: compressed.blob,
			});
			if (semesterId === targetSemId) {
				loadSeq += 1;
				loadError = null;
				setObjectUrl(compressed.blob, `${targetSemId}:${result.version}`);
			}
			onVersionChange(targetSemId, result.version);
		} catch (err) {
			actionError =
				err instanceof Error ? err.message : "Could not upload timetable picture.";
		} finally {
			busyLabel = null;
		}
	}

	async function handleConfirmRemove() {
		if (!canManage || isBusy) return;
		actionError = null;
		busyLabel = "Removing...";
		const targetSemId = semesterId;
		try {
			await deleteTimetableImageApi(targetSemId);
			await deleteCachedTimetableImage(targetSemId);
			showRemoveConfirm = false;
			closeViewer();
			if (semesterId === targetSemId) {
				loadSeq += 1;
				loadError = null;
				setObjectUrl(null, null);
			}
			onVersionChange(targetSemId, null);
		} catch (err) {
			actionError =
				err instanceof Error ? err.message : "Could not remove timetable picture.";
		} finally {
			busyLabel = null;
		}
	}

	function resetViewerState() {
		zoom = { scale: 1, tx: 0, ty: 0 };
		isGesturing = false;
		isPinching = false;
		activePointers.clear();
		panStart = null;
		pinchStart = null;
		pointerMoved = false;
		gestureStartedWithPinch = false;
		pendingBackdropClick = false;
	}

	function handleWindowKeydown(e: KeyboardEvent) {
		if (e.key !== "Escape") return;
		if (showViewer) {
			e.stopPropagation();
			closeViewer();
		} else if (showRemoveConfirm && !isBusy) {
			e.stopPropagation();
			showRemoveConfirm = false;
		}
	}

	function openViewer() {
		if (!objectUrl) return;
		kebabOpen = false;
		resetViewerState();
		showViewer = true;
	}

	function closeViewer() {
		showViewer = false;
		resetViewerState();
	}

	function getZoomBounds(): ZoomBounds {
		const vw = viewerViewportEl?.clientWidth || window.innerWidth;
		const vh = viewerViewportEl?.clientHeight || window.innerHeight;
		const contentWidth = viewerImgEl?.offsetWidth || vw;
		const contentHeight = viewerImgEl?.offsetHeight || vh;
		return {
			viewportWidth: vw,
			viewportHeight: vh,
			contentWidth,
			contentHeight,
		};
	}

	function readTwoPointers() {
		const pts = [...activePointers.values()];
		if (pts.length < 2) return null;
		const [a, b] = pts;
		return {
			distance: Math.hypot(b.x - a.x, b.y - a.y),
			midX: (a.x + b.x) / 2,
			midY: (a.y + b.y) / 2,
		};
	}

	function handleViewerPointerDown(e: PointerEvent) {
		if (e.pointerType === "mouse" && e.button !== 0) return;
		if ((e.target as Element | null)?.closest("button")) return;
		const viewport = e.currentTarget as HTMLDivElement;
		try {
			viewport.setPointerCapture(e.pointerId);
		} catch {
			// Ignore pointer capture errors
		}
		activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

		if (activePointers.size === 1) {
			pointerMoved = false;
			gestureStartedWithPinch = false;
			pendingBackdropClick = false;
			isGesturing = true;
			pinchStart = null;
			panStart = {
				pointerX: e.clientX,
				pointerY: e.clientY,
				tx: zoom.tx,
				ty: zoom.ty,
			};
		} else if (activePointers.size === 2) {
			const pair = readTwoPointers();
			if (pair) {
				isPinching = true;
				gestureStartedWithPinch = true;
				pointerMoved = true;
				isGesturing = true;
				panStart = null;
				pinchStart = {
					initial: { ...zoom },
					distance: pair.distance,
					midX: pair.midX,
					midY: pair.midY,
				};
			}
		}
	}

	function handleViewerPointerMove(e: PointerEvent) {
		if (!activePointers.has(e.pointerId)) return;
		activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

		if (activePointers.size >= 2 && pinchStart) {
			const pair = readTwoPointers();
			if (!pair) return;
			zoom = computePinchTransform({
				initial: pinchStart.initial,
				initialDistance: pinchStart.distance,
				initialMidX: pinchStart.midX,
				initialMidY: pinchStart.midY,
				currentDistance: pair.distance,
				currentMidX: pair.midX,
				currentMidY: pair.midY,
				bounds: getZoomBounds(),
			});
			return;
		}

		if (activePointers.size === 1 && panStart) {
			const dx = e.clientX - panStart.pointerX;
			const dy = e.clientY - panStart.pointerY;
			if (Math.hypot(dx, dy) > 6) {
				pointerMoved = true;
			}
			if (zoom.scale > 1.001) {
				const clamped = clampPanOffset(
					panStart.tx + dx,
					panStart.ty + dy,
					zoom.scale,
					getZoomBounds(),
				);
				zoom = { ...zoom, tx: clamped.tx, ty: clamped.ty };
			}
		}
	}

	function handleViewerPointerUp(e: PointerEvent) {
		if (!activePointers.has(e.pointerId)) return;
		const wasSingleTap =
			activePointers.size === 1 && !pointerMoved && !gestureStartedWithPinch;
		const imgRect = viewerImgEl?.getBoundingClientRect();
		const hitBackdrop =
			!imgRect ||
			e.clientX < imgRect.left ||
			e.clientX > imgRect.right ||
			e.clientY < imgRect.top ||
			e.clientY > imgRect.bottom;

		activePointers.delete(e.pointerId);

		if (activePointers.size === 1) {
			const [remaining] = [...activePointers.values()];
			pinchStart = null;
			panStart = {
				pointerX: remaining.x,
				pointerY: remaining.y,
				tx: zoom.tx,
				ty: zoom.ty,
			};
			return;
		}

		if (activePointers.size === 0) {
			isGesturing = false;
			isPinching = false;
			panStart = null;
			pinchStart = null;
			if (zoom.scale <= 1.02) {
				zoom = { scale: 1, tx: 0, ty: 0 };
			}
		}

		if (!wasSingleTap) return;

		if (hitBackdrop && zoom.scale <= 1.02) {
			// Defer closing until the trailing click event fires so it cannot pass through to elements behind the modal.
			pendingBackdropClick = true;
			return;
		}

		const now = Date.now();
		const tapDist = Math.hypot(e.clientX - lastTapPos.x, e.clientY - lastTapPos.y);
		if (now - lastTapTime < 280 && tapDist < 32) {
			lastTapTime = 0;
			if (zoom.scale > 1.05) {
				zoom = { scale: 1, tx: 0, ty: 0 };
			} else {
				zoom = computeZoomAtPoint({
					current: zoom,
					nextScale: DOUBLE_TAP_ZOOM_SCALE,
					anchorX: e.clientX,
					anchorY: e.clientY,
					bounds: getZoomBounds(),
				});
			}
		} else {
			lastTapTime = now;
			lastTapPos = { x: e.clientX, y: e.clientY };
		}
	}

	function handleViewerPointerCancel(e: PointerEvent) {
		activePointers.delete(e.pointerId);
		if (activePointers.size === 0) {
			isGesturing = false;
			isPinching = false;
			panStart = null;
			pinchStart = null;
			if (zoom.scale <= 1.02) {
				zoom = { scale: 1, tx: 0, ty: 0 };
			}
		}
	}

	function handleViewerClick(e: MouseEvent) {
		e.stopPropagation();
		if ((e.target as Element | null)?.closest("button")) return;
		if (pendingBackdropClick) {
			pendingBackdropClick = false;
			closeViewer();
		}
	}

	function handleViewerWheel(e: WheelEvent) {
		if (!e.ctrlKey && !e.metaKey && zoom.scale <= 1.01) return;
		e.preventDefault();
		const factor = Math.exp(-e.deltaY * 0.004);
		zoom = computeZoomAtPoint({
			current: zoom,
			nextScale: zoom.scale * factor,
			anchorX: e.clientX,
			anchorY: e.clientY,
			bounds: getZoomBounds(),
		});
	}
</script>

<svelte:window onkeydown={handleWindowKeydown} />

<input
	bind:this={fileInputEl}
	type="file"
	accept="image/*"
	class="hidden"
	onchange={handleFileSelected}
/>

<section class="space-y-2.5">
	<div class="flex items-center justify-between gap-2 px-0.5">
		<h2
			class="text-lg font-extrabold tracking-tight text-ink leading-tight shrink-0"
		>
			Time Table Picture
		</h2>

		{#if canManage && currentKey}
			<div bind:this={kebabContainerEl} class="relative inline-flex items-center gap-2 shrink-0">
				{#if isBusy}
					<span class="text-[12.5px] font-bold text-ink-muted inline-flex items-center gap-1">
						<Loader2 class="w-3.5 h-3.5 animate-spin" />
						<span>{busyLabel}</span>
					</span>
				{/if}
				<button
					type="button"
					disabled={isBusy}
					onclick={() => (kebabOpen = !kebabOpen)}
					class="paper-btn px-2 py-1.5 rounded-xl bg-surface hover:bg-surface-muted-hover inline-flex items-center justify-center text-ink disabled:opacity-50"
					title="Picture options"
					aria-label="Picture options"
					aria-expanded={kebabOpen}
				>
					<MoreVertical class="w-4 h-4" />
				</button>

				{#if kebabOpen}
					<div
						use:dismissOnOutside={{
							allowInside: () => kebabContainerEl,
							onDismiss: () => (kebabOpen = false),
						}}
						transition:scale={{
							start: 0.94,
							duration: 150,
							opacity: 0,
							easing: cubicOut,
						}}
						class="paper-card-sm origin-top-right absolute right-0 top-full mt-2 bg-surface-raised p-1.5 whitespace-nowrap z-50 min-w-36 flex flex-col gap-1"
						role="menu"
					>
						<button
							type="button"
							role="menuitem"
							onclick={openFilePicker}
							class="w-full px-3 py-1.5 rounded-lg text-[13px] font-extrabold text-ink-strong hover:bg-surface-subtle-hover flex items-center gap-2 transition-colors text-left"
						>
							<Upload class="w-3.5 h-3.5 shrink-0" />
							<span>Replace</span>
						</button>
						<button
							type="button"
							role="menuitem"
							onclick={() => {
								kebabOpen = false;
								actionError = null;
								showRemoveConfirm = true;
							}}
							class="w-full px-3 py-1.5 rounded-lg text-[13px] font-extrabold text-absent-text hover:bg-absent-subtle flex items-center gap-2 transition-colors text-left"
						>
							<Trash2 class="w-3.5 h-3.5 shrink-0" />
							<span>Remove</span>
						</button>
					</div>
				{/if}
			</div>
		{/if}
	</div>

	{#if actionError}
		<div
			class="paper-card-sm p-3 bg-absent-subtle border-absent-border text-[12.5px] font-bold text-absent-ink flex items-center justify-between gap-2"
		>
			<span>{actionError}</span>
			<button
				type="button"
				onclick={() => (actionError = null)}
				class="p-0.5 rounded-lg hover:bg-absent-subtle-hover shrink-0"
				aria-label="Dismiss error"
			>
				<X class="w-3.5 h-3.5" />
			</button>
		</div>
	{/if}

	{#if !currentKey}
		<div
			class="rounded-xl border border-dashed border-edge-subtle bg-surface-muted p-6 sm:p-8 flex flex-col items-center text-center gap-3"
		>
			<div
				class="w-11 h-11 rounded-2xl bg-surface border-[1.5px] border-edge-subtle flex items-center justify-center text-ink-muted"
			>
				<ImageIcon class="w-5 h-5" />
			</div>
			<p class="text-[13.5px] font-extrabold text-ink">
				{canManage
					? "No timetable picture yet"
					: "No timetable picture uploaded yet"}
			</p>
			{#if canManage}
				<button
					type="button"
					disabled={isBusy}
					onclick={openFilePicker}
					class="paper-btn px-4 py-2 rounded-xl bg-present hover:bg-present-hover text-[13px] font-extrabold text-ink inline-flex items-center gap-1.5 disabled:opacity-60"
				>
					{#if isBusy}
						<Loader2 class="w-4 h-4 animate-spin" />
						<span>{busyLabel}</span>
					{:else}
						<Upload class="w-4 h-4" />
						<span>Upload timetable</span>
					{/if}
				</button>
			{/if}
		</div>
	{:else if loading && !objectUrl}
		<div
			class="rounded-xl border border-dashed border-edge-subtle bg-surface-muted h-48 flex items-center justify-center gap-2 text-[13px] font-bold text-ink-muted"
		>
			<Loader2 class="w-4 h-4 animate-spin" />
			<span>Loading...</span>
		</div>
	{:else if loadError && !objectUrl}
		<div
			class="rounded-xl border border-dashed border-edge-subtle bg-surface-muted p-6 text-center space-y-3"
		>
			<p class="text-[13px] font-bold text-ink-muted">{loadError}</p>
			<button
				type="button"
				onclick={() => (retryNonce += 1)}
				class="paper-btn px-3.5 py-1.5 rounded-xl bg-surface hover:bg-surface-muted-hover text-[12.5px] font-extrabold text-ink"
			>
				Retry
			</button>
		</div>
	{:else if objectUrl}
		<div class="w-full max-w-3xl mx-auto flex justify-center">
			<button
				type="button"
				onclick={openViewer}
				class="block max-w-full rounded-xl overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink-ring"
				aria-label="View full timetable picture"
			>
				<img
					src={objectUrl}
					alt={`${semesterName} timetable`}
					class="block max-w-full h-auto max-h-[520px] rounded-xl"
				/>
			</button>
		</div>
	{/if}
</section>

{#if showRemoveConfirm}
	<div
		use:portal
		use:lockScroll
		transition:fade={{ duration: 150 }}
		class="modal-backdrop fixed inset-0 z-[10005] bg-backdrop backdrop-blur-[1px] flex items-center justify-center overflow-hidden overscroll-contain"
		onclick={(e) => {
			if (e.target === e.currentTarget && !isBusy) showRemoveConfirm = false;
		}}
		onkeydown={(e) => {
			if (e.key === "Escape" && !isBusy) {
				e.stopPropagation();
				showRemoveConfirm = false;
			}
		}}
		role="dialog"
		aria-modal="true"
		tabindex="-1"
		aria-labelledby="remove-timetable-image-title"
	>
		<div
			transition:scale={{ start: 0.94, duration: 180, opacity: 0, easing: cubicOut }}
			class="modal-card paper-card w-full max-w-sm bg-surface-raised p-5 space-y-4"
		>
			<div class="space-y-1.5">
				<h3
					id="remove-timetable-image-title"
					class="text-base font-extrabold text-ink leading-tight"
				>
					Remove timetable picture?
				</h3>
				<p class="text-[13px] text-ink-muted leading-relaxed">
					This will remove the picture for {semesterName}.
				</p>
			</div>

			<div class="flex items-center justify-end gap-2 pt-1">
				<button
					type="button"
					disabled={isBusy}
					onclick={() => (showRemoveConfirm = false)}
					class="px-3 py-1.5 rounded-xl text-[13px] font-extrabold text-ink-secondary hover:bg-surface-subtle-hover disabled:opacity-50"
				>
					Cancel
				</button>
				<button
					type="button"
					disabled={isBusy}
					onclick={handleConfirmRemove}
					class="paper-btn px-4 py-1.5 rounded-xl bg-absent hover:bg-absent-hover text-[13px] font-extrabold text-absent-ink inline-flex items-center gap-1.5 disabled:opacity-50"
				>
					{#if isBusy}
						<Loader2 class="w-3.5 h-3.5 animate-spin" />
						<span>Removing...</span>
					{:else}
						<span>Remove</span>
					{/if}
				</button>
			</div>
		</div>
	</div>
{/if}

{#if showViewer && objectUrl}
	<div
		use:portal
		use:lockScroll
		transition:fade={{ duration: 160 }}
		class="fixed inset-0 z-[10010] bg-backdrop backdrop-blur-[1px] overflow-hidden"
		onkeydown={(e) => {
			if (e.key === "Escape") {
				e.stopPropagation();
				closeViewer();
			}
		}}
		role="dialog"
		aria-modal="true"
		tabindex="-1"
		aria-label={`${semesterName} timetable picture viewer`}
		onclick={(e) => e.stopPropagation()}
	>
		<div
			bind:this={viewerViewportEl}
			use:modalSwipeClose={{
				onClose: closeViewer,
				enabled: zoom.scale <= 1.02 && !isPinching,
			}}
			in:scale={{ start: 0.94, duration: 180, opacity: 0, easing: cubicOut }}
			out:modalExitTransition
			role="presentation"
			class="relative w-full h-full flex items-center justify-center touch-none select-none overflow-hidden"
			onpointerdown={handleViewerPointerDown}
			onpointermove={handleViewerPointerMove}
			onpointerup={handleViewerPointerUp}
			onpointercancel={handleViewerPointerCancel}
			onclick={handleViewerClick}
			onwheel={handleViewerWheel}
		>
			<button
				type="button"
				onclick={closeViewer}
				class="paper-btn absolute z-20 p-2 rounded-xl bg-surface-raised text-ink"
				style="top: calc(1rem + env(safe-area-inset-top, 0px)); right: calc(1rem + env(safe-area-inset-right, 0px));"
				aria-label="Close viewer"
			>
				<X class="w-4 h-4" />
			</button>

			<img
				bind:this={viewerImgEl}
				src={objectUrl}
				alt={`${semesterName} timetable`}
				draggable="false"
				class="block w-full h-auto max-h-full object-contain pointer-events-none select-none will-change-transform"
				style="transform: translate3d({zoom.tx}px, {zoom.ty}px, 0) scale({zoom.scale}); transform-origin: center center; transition: {isGesturing ? 'none' : 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)'};"
			/>
		</div>
	</div>
{/if}
