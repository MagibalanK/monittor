<script lang="ts">
	import { onDestroy, onMount } from "svelte";
	import "leaflet/dist/leaflet.css";
	import type * as LeafletNS from "leaflet";
	import { Layers, LocateFixed } from "lucide-svelte";
	import { darkPalette, resolvedTheme } from "$lib/stores/preferences";
	import { getThemePalette } from "$lib/theme";
	import type { GeoPointDTO, LocationZoneDTO } from "$lib/types";

	let {
		mode = "polygon",
		readonly = false,
		latitude = null,
		longitude = null,
		radiusMeters = 90,
		polygon = [],
		existingZones = [],
		focusZoneId = null,
		onChangeCircle,
		onChangePolygon,
	}: {
		mode?: "circle" | "polygon";
		readonly?: boolean;
		latitude?: number | null;
		longitude?: number | null;
		radiusMeters?: number;
		polygon?: GeoPointDTO[];
		existingZones?: LocationZoneDTO[];
		focusZoneId?: string | null;
		onChangeCircle?: (center: GeoPointDTO) => void;
		onChangePolygon?: (next: GeoPointDTO[]) => void;
	} = $props();

	const DEFAULT_CENTER: [number, number] = [10.7602, 78.8124];

	let mapContainer = $state<HTMLDivElement | null>(null);
	let tileLayerMode = $state<"satellite" | "street">("satellite");
	let mapReady = $state(false);

	let LRef: typeof LeafletNS | null = null;
	let mapInstance: LeafletNS.Map | null = null;
	let baseLayer: LeafletNS.TileLayer | null = null;
	let backgroundLayerGroup: LeafletNS.LayerGroup | null = null;
	let activeLayerGroup: LeafletNS.LayerGroup | null = null;
	let hasInitialFit = false;

	const palette = $derived(
		getThemePalette($resolvedTheme === "dark", $darkPalette),
	);

	function applyBaseTiles(tileKind: "satellite" | "street") {
		if (!LRef || !mapInstance) return;
		if (baseLayer) {
			mapInstance.removeLayer(baseLayer);
		}
		const url =
			tileKind === "satellite"
				? "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
				: "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
		const attribution =
			tileKind === "satellite" ? "Esri Imagery" : "OpenStreetMap";

		baseLayer = LRef.tileLayer(url, {
			maxZoom: 20,
			maxNativeZoom: 19,
			attribution,
		}).addTo(mapInstance);
	}

	function createVertexIcon(L: typeof LeafletNS, label: string, interactive: boolean) {
		return L.divIcon({
			className: "monittor-map-vertex-wrapper",
			iconSize: [22, 22],
			iconAnchor: [11, 11],
			html: `<div class="monittor-map-vertex ${interactive ? "is-interactive" : ""}">${label}</div>`,
		});
	}

	function createCenterIcon(L: typeof LeafletNS) {
		return L.divIcon({
			className: "monittor-map-vertex-wrapper",
			iconSize: [18, 18],
			iconAnchor: [9, 9],
			html: `<div class="monittor-map-center"></div>`,
		});
	}

	function fitActiveGeometry() {
		if (!LRef || !mapInstance) return;
		if (mode === "polygon" && polygon.length >= 2) {
			const bounds = LRef.latLngBounds(
				polygon.map((p) => [p.latitude, p.longitude] as [number, number]),
			);
			mapInstance.fitBounds(bounds, { padding: [26, 26], maxZoom: 19 });
			return;
		}
		if (polygon.length === 1) {
			mapInstance.setView([polygon[0].latitude, polygon[0].longitude], 18);
			return;
		}
		if (latitude !== null && longitude !== null) {
			mapInstance.setView([latitude, longitude], 18);
			return;
		}
		const firstExisting = existingZones[0];
		if (firstExisting) {
			mapInstance.setView([firstExisting.latitude, firstExisting.longitude], 17);
			return;
		}
		mapInstance.setView(DEFAULT_CENTER, 17);
	}

	function renderOverlays() {
		if (!LRef || !mapInstance || !backgroundLayerGroup || !activeLayerGroup) return;
		const L = LRef;
		backgroundLayerGroup.clearLayers();
		activeLayerGroup.clearLayers();

		for (const zone of existingZones) {
			if (focusZoneId && zone.id === focusZoneId) continue;
			if (zone.polygon && zone.polygon.length >= 3) {
				L.polygon(
					zone.polygon.map((p) => [p.latitude, p.longitude]),
					{
						color: palette.info.text,
						weight: 1.5,
						dashArray: "4 4",
						fillColor: palette.info.fill,
						fillOpacity: 0.14,
						interactive: false,
					},
				)
					.bindTooltip(zone.name, { sticky: false })
					.addTo(backgroundLayerGroup);
			} else {
				L.circle([zone.latitude, zone.longitude], {
					radius: zone.radiusMeters,
					color: palette.info.text,
					weight: 1.5,
					dashArray: "4 4",
					fillColor: palette.info.fill,
					fillOpacity: 0.14,
					interactive: false,
				})
					.bindTooltip(zone.name, { sticky: false })
					.addTo(backgroundLayerGroup);
			}
		}

		if (mode === "polygon") {
			if (polygon.length >= 3) {
				L.polygon(
					polygon.map((p) => [p.latitude, p.longitude]),
					{
						color: palette.present.strong,
						weight: 2.5,
						fillColor: palette.present.fill,
						fillOpacity: 0.3,
						interactive: false,
					},
				).addTo(activeLayerGroup);
			} else if (polygon.length === 2) {
				L.polyline(
					polygon.map((p) => [p.latitude, p.longitude]),
					{
						color: palette.present.strong,
						weight: 2,
						dashArray: "5 4",
						interactive: false,
					},
				).addTo(activeLayerGroup);
			}

			polygon.forEach((pt, idx) => {
				const marker = L.marker([pt.latitude, pt.longitude], {
					draggable: !readonly,
					icon: createVertexIcon(L, String(idx + 1), !readonly),
				});
				if (!readonly) {
					marker.on("dragend", () => {
						const ll = marker.getLatLng();
						const next = polygon.map((item, i) =>
							i === idx
								? { latitude: ll.lat, longitude: ll.lng }
								: item,
						);
						onChangePolygon?.(next);
					});
				}
				marker.addTo(activeLayerGroup!);
			});
		} else if (latitude !== null && longitude !== null) {
			L.circle([latitude, longitude], {
				radius: radiusMeters,
				color: palette.present.strong,
				weight: 2.5,
				fillColor: palette.present.fill,
				fillOpacity: 0.28,
				interactive: false,
			}).addTo(activeLayerGroup);

			const centerMarker = L.marker([latitude, longitude], {
				draggable: !readonly,
				icon: createCenterIcon(L),
			});
			if (!readonly) {
				centerMarker.on("dragend", () => {
					const ll = centerMarker.getLatLng();
					onChangeCircle?.({ latitude: ll.lat, longitude: ll.lng });
				});
			}
			centerMarker.addTo(activeLayerGroup);
		}

		if (!hasInitialFit) {
			hasInitialFit = true;
			fitActiveGeometry();
		}
	}

	export function centerOn(lat: number, lng: number, zoom = 18) {
		mapInstance?.setView([lat, lng], zoom);
	}

	onMount(async () => {
		if (!mapContainer) return;
		const L = (await import("leaflet")).default;
		LRef = L;

		const map = L.map(mapContainer, {
			center: DEFAULT_CENTER,
			zoom: 17,
			zoomControl: true,
			attributionControl: false,
		});
		mapInstance = map;
		backgroundLayerGroup = L.layerGroup().addTo(map);
		activeLayerGroup = L.layerGroup().addTo(map);

		applyBaseTiles(tileLayerMode);

		map.on("click", (ev: LeafletNS.LeafletMouseEvent) => {
			if (readonly) return;
			const clicked = { latitude: ev.latlng.lat, longitude: ev.latlng.lng };
			if (mode === "polygon") {
				onChangePolygon?.([...polygon, clicked]);
			} else {
				onChangeCircle?.(clicked);
			}
		});

		mapReady = true;
		renderOverlays();
		setTimeout(() => map.invalidateSize(), 120);
	});

	onDestroy(() => {
		mapInstance?.remove();
		mapInstance = null;
	});

	$effect(() => {
		if (!mapReady) return;
		applyBaseTiles(tileLayerMode);
	});

	$effect(() => {
		if (!mapReady) return;
		void mode;
		void readonly;
		void latitude;
		void longitude;
		void radiusMeters;
		void polygon;
		void existingZones;
		void focusZoneId;
		void palette;
		renderOverlays();
	});

	$effect(() => {
		if (!mapReady || !focusZoneId) return;
		hasInitialFit = false;
		renderOverlays();
	});
</script>

<div
	data-no-modal-swipe
	class="relative rounded-xl overflow-hidden border border-edge bg-surface-muted"
>
	<div bind:this={mapContainer} class="w-full h-56 sm:h-64 z-0"></div>

	<div class="absolute top-2 right-2 z-[400] flex items-center gap-1.5">
		<button
			type="button"
			onclick={() =>
				(tileLayerMode =
					tileLayerMode === "satellite" ? "street" : "satellite")}
			class="px-2 py-1 rounded-lg bg-surface-raised/95 border border-edge text-[11px] font-extrabold text-ink inline-flex items-center gap-1 shadow-sm"
			title="Switch map layer"
		>
			<Layers class="w-3 h-3" />
			{tileLayerMode === "satellite" ? "Street" : "Satellite"}
		</button>

		<button
			type="button"
			onclick={fitActiveGeometry}
			class="p-1.5 rounded-lg bg-surface-raised/95 border border-edge text-ink shadow-sm"
			title="Center on zone"
			aria-label="Center map on zone"
		>
			<LocateFixed class="w-3.5 h-3.5" />
		</button>
	</div>

	{#if !readonly}
		<div
			class="px-2.5 py-1.5 bg-surface-raised/95 border-t border-edge-subtle text-[11px] font-medium text-ink-muted"
		>
			{#if mode === "polygon"}
				Tap corners on the map in order around the building ({polygon.length} placed{polygon.length < 3
					? `, need ${3 - polygon.length} more`
					: ""}). Drag corners to adjust.
			{:else}
				Tap anywhere on the map to place the center, or drag the pin.
			{/if}
		</div>
	{/if}
</div>

<style>
	:global(.monittor-map-vertex-wrapper) {
		background: transparent;
		border: 0;
	}

	:global(.monittor-map-vertex) {
		width: 22px;
		height: 22px;
		border-radius: 9999px;
		background: var(--t-present-fill);
		color: var(--t-present-ink);
		border: 2px solid var(--t-ink-primary);
		display: flex;
		align-items: center;
		justify-content: center;
		font-size: 10px;
		font-weight: 800;
		box-shadow: 0 1px 4px rgba(0, 0, 0, 0.35);
	}

	:global(.monittor-map-vertex.is-interactive) {
		cursor: grab;
	}

	:global(.monittor-map-center) {
		width: 18px;
		height: 18px;
		border-radius: 9999px;
		background: var(--t-present-fill);
		border: 2.5px solid var(--t-ink-primary);
		box-shadow: 0 1px 4px rgba(0, 0, 0, 0.4);
		cursor: grab;
	}
</style>
