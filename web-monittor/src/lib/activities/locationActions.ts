import {
	createLocationZoneApi,
	deleteLocationZoneApi,
	setCourseLocationZonesApi,
	updateLocationZoneApi
} from '$lib/api/client';
import type { GeoPointDTO, LocationZoneDTO, RawCourseDTO } from '$lib/types';
import type { UndoableActivity } from '$lib/types/history';
import type { ActionSink } from './actionShared';
import { copyLocationZone } from './index';

export interface LocationActionState {
	semesterId: string | null;
	courses: RawCourseDTO[];
	presets: LocationZoneDTO[];
	customZones: LocationZoneDTO[];
	courseZoneMap: Record<string, string[]>;
}

export interface LocationZoneInput {
	name: string;
	latitude: number;
	longitude: number;
	radiusMeters: number;
	polygon?: GeoPointDTO[] | null;
}

export const LOCATION_ACTIVITY_TYPE_SET = new Set<UndoableActivity['type']>([
	'LOCATION_ZONE_CREATE',
	'LOCATION_ZONE_UPDATE',
	'LOCATION_ZONE_DELETE',
	'COURSE_LOCATION_ZONES_UPDATE'
]);

export function isLocationActivity(activity: UndoableActivity): boolean {
	return LOCATION_ACTIVITY_TYPE_SET.has(activity.type);
}

/**
 * Coordinates instant optimistic updates, FIFO persistence locks, and undo/redo
 * Activity logging for custom location zones and per-course zone bindings.
 */
export function createLocationActions(
	activities: ActionSink,
	getState: () => LocationActionState
) {
	const includeActivity = activities.includeActivity !== false;

	function createZone(input: LocationZoneInput): LocationZoneDTO {
		const id = crypto.randomUUID();
		const afterZone: LocationZoneDTO = {
			id,
			name: input.name,
			latitude: input.latitude,
			longitude: input.longitude,
			radiusMeters: input.radiusMeters,
			polygon: input.polygon ? input.polygon.map((p) => ({ ...p })) : null,
			isPreset: false,
			presetKey: null,
			editable: true,
			deletable: true
		};

		const activity: UndoableActivity = {
			id: crypto.randomUUID(),
			type: 'LOCATION_ZONE_CREATE',
			beforeZone: null,
			afterZone: copyLocationZone(afterZone)
		};

		activities.applyForward(
			activity,
			() =>
				createLocationZoneApi({
					id,
					name: afterZone.name,
					latitude: afterZone.latitude,
					longitude: afterZone.longitude,
					radiusMeters: afterZone.radiusMeters,
					polygon: afterZone.polygon,
					...(includeActivity ? { activity } : {})
				}),
			{ recordedByPersist: includeActivity }
		);

		return afterZone;
	}

	function updateZone(zoneId: string, input: LocationZoneInput): LocationZoneDTO | null {
		const { customZones } = getState();
		const existing = customZones.find((z) => z.id === zoneId);
		if (!existing || !existing.editable) return null;

		const beforeZone = copyLocationZone(existing);
		const afterZone: LocationZoneDTO = {
			...beforeZone,
			name: input.name,
			latitude: input.latitude,
			longitude: input.longitude,
			radiusMeters: input.radiusMeters,
			polygon: input.polygon ? input.polygon.map((p) => ({ ...p })) : null
		};

		const activity: UndoableActivity = {
			id: crypto.randomUUID(),
			type: 'LOCATION_ZONE_UPDATE',
			beforeZone,
			afterZone: copyLocationZone(afterZone)
		};

		activities.applyForward(
			activity,
			() =>
				updateLocationZoneApi(zoneId, {
					name: afterZone.name,
					latitude: afterZone.latitude,
					longitude: afterZone.longitude,
					radiusMeters: afterZone.radiusMeters,
					polygon: afterZone.polygon,
					...(includeActivity ? { activity } : {})
				}),
			{ recordedByPersist: includeActivity }
		);

		return afterZone;
	}

	function deleteZone(zoneId: string): void {
		const { customZones, courseZoneMap } = getState();
		const existing = customZones.find((z) => z.id === zoneId);
		if (!existing || !existing.deletable) return;

		const droppedCourseIds = Object.entries(courseZoneMap)
			.filter(([, ids]) => ids.includes(zoneId))
			.map(([courseId]) => courseId);

		const activity: UndoableActivity = {
			id: crypto.randomUUID(),
			type: 'LOCATION_ZONE_DELETE',
			beforeZone: copyLocationZone(existing),
			afterZone: null,
			droppedCourseIds
		};

		activities.applyForward(
			activity,
			() => deleteLocationZoneApi(zoneId, includeActivity ? activity : undefined),
			{ recordedByPersist: includeActivity }
		);
	}

	function toggleCourseZone(courseId: string, zoneId: string): void {
		const { semesterId, courses, presets, customZones, courseZoneMap } = getState();
		const course = courses.find((c) => c.id === courseId);
		const resolvedSemesterId = course?.semesterId ?? semesterId;
		if (!resolvedSemesterId) return;

		const beforeZoneIds = [...(courseZoneMap[courseId] ?? [])];
		const removing = beforeZoneIds.includes(zoneId);
		const afterZoneIds = removing
			? beforeZoneIds.filter((id) => id !== zoneId)
			: [...beforeZoneIds, zoneId];

		const zoneName = [...presets, ...customZones].find((z) => z.id === zoneId)?.name;

		const activity: UndoableActivity = {
			id: crypto.randomUUID(),
			type: 'COURSE_LOCATION_ZONES_UPDATE',
			semesterId: resolvedSemesterId,
			courseId,
			...(course?.name ? { courseName: course.name } : {}),
			beforeZoneIds,
			afterZoneIds,
			...(removing
				? zoneName
					? { removedZoneNames: [zoneName] }
					: {}
				: zoneName
					? { addedZoneNames: [zoneName] }
					: {})
		};

		activities.applyForward(
			activity,
			() =>
				setCourseLocationZonesApi(
					courseId,
					afterZoneIds,
					includeActivity ? activity : undefined
				),
			{ recordedByPersist: includeActivity }
		);
	}

	return {
		createZone,
		updateZone,
		deleteZone,
		toggleCourseZone
	};
}
