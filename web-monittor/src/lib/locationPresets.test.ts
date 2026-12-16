import { describe, expect, it } from 'vitest';
import {
	DEFAULT_ZONE_RADIUS_METERS,
	MAX_ZONE_RADIUS_METERS,
	MIN_ZONE_RADIUS_METERS,
	NITT_LOCATION_PRESETS,
	clampZoneRadiusMeters,
	computePolygonBounds,
	extractPresetKey,
	getPresetZoneById,
	isPresetZoneId,
	isValidCoordinates,
	parsePolygon
} from './locationPresets';

describe('locationPresets', () => {
	it('exposes locked Orion and Logos polygon presets for DAuth users', () => {
		expect(NITT_LOCATION_PRESETS.map((p) => p.name)).toEqual(['Orion', 'Logos']);
		const orion = getPresetZoneById('preset:nitt_orion')!;
		const logos = getPresetZoneById('preset:nitt_logos')!;
		expect(orion.polygon?.length).toBe(11);
		expect(logos.polygon?.length).toBe(12);

		for (const preset of NITT_LOCATION_PRESETS) {
			expect(preset.isPreset).toBe(true);
			expect(preset.editable).toBe(false);
			expect(preset.deletable).toBe(false);
			expect(isPresetZoneId(preset.id)).toBe(true);
			expect(getPresetZoneById(preset.id)).toEqual(preset);
			expect(extractPresetKey(preset.id)).toBe(preset.presetKey);
			expect(isValidCoordinates(preset.latitude, preset.longitude)).toBe(true);
			expect(preset.radiusMeters).toBeGreaterThanOrEqual(100);
		}
		expect(isPresetZoneId('11111111-1111-4111-8111-111111111111')).toBe(false);
		expect(extractPresetKey('preset:unknown')).toBeNull();
	});

	it('clamps zone radius bounds, validates coordinates, and parses polygons', () => {
		expect(DEFAULT_ZONE_RADIUS_METERS).toBe(90);
		expect(clampZoneRadiusMeters(10)).toBe(MIN_ZONE_RADIUS_METERS);
		expect(clampZoneRadiusMeters(999)).toBe(MAX_ZONE_RADIUS_METERS);
		expect(clampZoneRadiusMeters(124.6)).toBe(125);

		expect(isValidCoordinates(10.759900266789295, 78.81075177908062)).toBe(true);
		expect(isValidCoordinates(-90, 180)).toBe(true);
		expect(isValidCoordinates(91, 78)).toBe(false);
		expect(isValidCoordinates(10, 181)).toBe(false);
		expect(isValidCoordinates(Number.NaN, 78)).toBe(false);

		expect(parsePolygon(null)).toEqual({ ok: true, polygon: null });
		expect(parsePolygon([{ latitude: 10.76, longitude: 78.81 }]).ok).toBe(false);
		const tri = [
			{ latitude: 10.76, longitude: 78.81 },
			{ latitude: 10.761, longitude: 78.81 },
			{ latitude: 10.76, longitude: 78.811 }
		];
		expect(parsePolygon(tri)).toEqual({ ok: true, polygon: tri });
		const bounds = computePolygonBounds(tri);
		expect(bounds.radiusMeters).toBeGreaterThanOrEqual(100);
		expect(bounds.latitude).toBeCloseTo(10.7605, 4);
	});
});
