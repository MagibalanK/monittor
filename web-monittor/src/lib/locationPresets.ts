import type { GeoPointDTO, LocationZoneDTO } from '$lib/types';

export const MIN_ZONE_RADIUS_METERS = 30;
export const MAX_ZONE_RADIUS_METERS = 500;
export const DEFAULT_ZONE_RADIUS_METERS = 90;
export const MIN_POLYGON_VERTICES = 3;
export const MAX_POLYGON_VERTICES = 40;
const GEOFENCE_POLYGON_MIN_RADIUS_METERS = 100;
const GEOFENCE_POLYGON_PADDING_METERS = 30;
const EARTH_RADIUS_METERS = 6_371_000;

export const PRESET_ZONE_PREFIX = 'preset:';

export type NittPresetKey = 'nitt_orion' | 'nitt_logos';

export interface PresetZoneDefinition extends LocationZoneDTO {
	presetKey: NittPresetKey;
	isPreset: true;
	editable: false;
	deletable: false;
}

export function haversineDistanceMeters(
	lat1: number,
	lng1: number,
	lat2: number,
	lng2: number
): number {
	const toRad = (deg: number) => (deg * Math.PI) / 180;
	const dLat = toRad(lat2 - lat1);
	const dLng = toRad(lng2 - lng1);
	const rLat1 = toRad(lat1);
	const rLat2 = toRad(lat2);
	const a =
		Math.sin(dLat / 2) ** 2 +
		Math.cos(rLat1) * Math.cos(rLat2) * Math.sin(dLng / 2) ** 2;
	return EARTH_RADIUS_METERS * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Computes a center + bounding geofence radius covering every polygon corner.
 * Android GeofencingClient uses this circle only as a wake-up trigger, while
 * Kotlin checks the exact polygon footprint on wake-up.
 */
export function computePolygonBounds(polygon: readonly GeoPointDTO[]): {
	latitude: number;
	longitude: number;
	radiusMeters: number;
} {
	let minLat = Infinity;
	let maxLat = -Infinity;
	let minLng = Infinity;
	let maxLng = -Infinity;

	for (const pt of polygon) {
		if (pt.latitude < minLat) minLat = pt.latitude;
		if (pt.latitude > maxLat) maxLat = pt.latitude;
		if (pt.longitude < minLng) minLng = pt.longitude;
		if (pt.longitude > maxLng) maxLng = pt.longitude;
	}

	const centerLat = (minLat + maxLat) / 2;
	const centerLng = (minLng + maxLng) / 2;
	let maxDist = 0;
	for (const pt of polygon) {
		const dist = haversineDistanceMeters(centerLat, centerLng, pt.latitude, pt.longitude);
		if (dist > maxDist) maxDist = dist;
	}

	const radiusMeters = Math.round(
		Math.min(
			MAX_ZONE_RADIUS_METERS,
			Math.max(GEOFENCE_POLYGON_MIN_RADIUS_METERS, maxDist + GEOFENCE_POLYGON_PADDING_METERS)
		)
	);

	return {
		latitude: centerLat,
		longitude: centerLng,
		radiusMeters
	};
}

const ORION_POLYGON: readonly GeoPointDTO[] = [
	{ latitude: 10.760508309577233, longitude: 78.81060624536542 },
	{ latitude: 10.760514593906326, longitude: 78.81091649063418 },
	{ latitude: 10.760099827904886, longitude: 78.81113718056764 },
	{ latitude: 10.75991129771559, longitude: 78.81107001406616 },
	{ latitude: 10.759521668284147, longitude: 78.81108280768548 },
	{ latitude: 10.75937712820575, longitude: 78.81115956940148 },
	{ latitude: 10.758924654468869, longitude: 78.81094847468252 },
	{ latitude: 10.75892151228777, longitude: 78.81067661027174 },
	{ latitude: 10.759345706440401, longitude: 78.81045592033828 },
	{ latitude: 10.759697630025215, longitude: 78.8106222373896 },
	{ latitude: 10.760055837537925, longitude: 78.81044952352863 }
];

const LOGOS_POLYGON: readonly GeoPointDTO[] = [
	{ latitude: 10.760711030259218, longitude: 78.81422999650033 },
	{ latitude: 10.760560256997348, longitude: 78.81408703632552 },
	{ latitude: 10.760609826297248, longitude: 78.81404078450426 },
	{ latitude: 10.760512753077316, longitude: 78.8138894149074 },
	{ latitude: 10.760969203477723, longitude: 78.81341428256167 },
	{ latitude: 10.7611241073027, longitude: 78.81343110140577 },
	{ latitude: 10.761446307003686, longitude: 78.81380952539793 },
	{ latitude: 10.76138847631348, longitude: 78.8138536748637 },
	{ latitude: 10.761502072301594, longitude: 78.813994532683 },
	{ latitude: 10.761435980095538, longitude: 78.81406601277041 },
	{ latitude: 10.761466960818929, longitude: 78.81413328814679 },
	{ latitude: 10.761301730257376, longitude: 78.81425732712201 }
];

const ORION_BOUNDS = computePolygonBounds(ORION_POLYGON);
const LOGOS_BOUNDS = computePolygonBounds(LOGOS_POLYGON);

/**
 * Locked NITT campus presets shown to DAuth users.
 * Polygon footprints & bounding wake-up centers can be updated here without touching DB rows.
 */
export const NITT_LOCATION_PRESETS: readonly PresetZoneDefinition[] = [
	{
		id: 'preset:nitt_orion',
		presetKey: 'nitt_orion',
		name: 'Orion',
		latitude: ORION_BOUNDS.latitude,
		longitude: ORION_BOUNDS.longitude,
		radiusMeters: ORION_BOUNDS.radiusMeters,
		polygon: [...ORION_POLYGON],
		isPreset: true,
		editable: false,
		deletable: false
	},
	{
		id: 'preset:nitt_logos',
		presetKey: 'nitt_logos',
		name: 'Logos',
		latitude: LOGOS_BOUNDS.latitude,
		longitude: LOGOS_BOUNDS.longitude,
		radiusMeters: LOGOS_BOUNDS.radiusMeters,
		polygon: [...LOGOS_POLYGON],
		isPreset: true,
		editable: false,
		deletable: false
	}
];

const PRESET_BY_ID = new Map<string, PresetZoneDefinition>(
	NITT_LOCATION_PRESETS.map((preset) => [preset.id, preset])
);

const PRESET_BY_KEY = new Map<string, PresetZoneDefinition>(
	NITT_LOCATION_PRESETS.map((preset) => [preset.presetKey, preset])
);

export function isPresetZoneId(zoneId: string): boolean {
	return zoneId.startsWith(PRESET_ZONE_PREFIX);
}

export function getPresetZoneById(zoneId: string): PresetZoneDefinition | null {
	return PRESET_BY_ID.get(zoneId) ?? null;
}

export function getPresetZoneByKey(presetKey: string): PresetZoneDefinition | null {
	return PRESET_BY_KEY.get(presetKey) ?? null;
}

export function presetIdFromKey(presetKey: string): string {
	return `${PRESET_ZONE_PREFIX}${presetKey}`;
}

export function extractPresetKey(zoneId: string): NittPresetKey | null {
	const found = PRESET_BY_ID.get(zoneId);
	return found ? found.presetKey : null;
}

export function clampZoneRadiusMeters(value: number): number {
	return Math.round(Math.min(MAX_ZONE_RADIUS_METERS, Math.max(MIN_ZONE_RADIUS_METERS, value)));
}

export function isValidCoordinates(latitude: unknown, longitude: unknown): boolean {
	return (
		typeof latitude === 'number' &&
		typeof longitude === 'number' &&
		Number.isFinite(latitude) &&
		Number.isFinite(longitude) &&
		latitude >= -90 &&
		latitude <= 90 &&
		longitude >= -180 &&
		longitude <= 180
	);
}

export type ParsePolygonResult =
	| { ok: true; polygon: GeoPointDTO[] | null }
	| { ok: false; message: string };

export function parsePolygon(input: unknown): ParsePolygonResult {
	if (input === null || input === undefined) {
		return { ok: true, polygon: null };
	}
	if (!Array.isArray(input)) {
		return { ok: false, message: 'Polygon must be an array of coordinates.' };
	}
	if (input.length === 0) {
		return { ok: true, polygon: null };
	}
	if (input.length < MIN_POLYGON_VERTICES) {
		return {
			ok: false,
			message: `Polygon boundary must have at least ${MIN_POLYGON_VERTICES} corners.`
		};
	}
	if (input.length > MAX_POLYGON_VERTICES) {
		return {
			ok: false,
			message: `Polygon boundary can have at most ${MAX_POLYGON_VERTICES} corners.`
		};
	}

	const polygon: GeoPointDTO[] = [];
	for (const pt of input) {
		if (!pt || typeof pt !== 'object') {
			return { ok: false, message: 'Each polygon corner must have latitude and longitude.' };
		}
		const lat = (pt as { latitude?: unknown }).latitude;
		const lng = (pt as { longitude?: unknown }).longitude;
		if (!isValidCoordinates(lat, lng)) {
			return { ok: false, message: 'Polygon corner contains invalid coordinates.' };
		}
		polygon.push({ latitude: lat as number, longitude: lng as number });
	}

	return { ok: true, polygon };
}
