import { and, asc, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import {
	DEFAULT_ZONE_RADIUS_METERS,
	NITT_LOCATION_PRESETS,
	clampZoneRadiusMeters,
	computePolygonBounds,
	extractPresetKey,
	getPresetZoneByKey,
	isPresetZoneId,
	isValidCoordinates,
	parsePolygon,
	presetIdFromKey
} from '$lib/locationPresets';
import { getOwnedSemesterRawState } from '$lib/server/attendance';
import { getDb } from '$lib/server/db';
import {
	courseLocationZones,
	courses,
	semesters,
	userLocationZones
} from '$lib/server/db/schema';
import { logActivity } from '$lib/server/writes/activity';
import { SemesterWrites } from '$lib/server/writes/semester';
import { hasSemesterAccessSql } from '$lib/server/writes/ownership';
import { forbidden, invalid, notFound } from '$lib/server/writes/errors';
import type {
	AutoAttendancePlanDTO,
	AutoAttendanceSlotDTO,
	GeoPointDTO,
	LocationZoneDTO,
	LocationsStateDTO
} from '$lib/types';
import type { UndoableActivity } from '$lib/types/history';
import { isValidUuid } from '$lib/utils/ids';
import { addDaysIso, DEFAULT_APP_TIMEZONE, getDayOfWeekFromIso, getTodayIso, isValidIsoDate } from '$lib/utils/dates';

const MAX_ZONE_NAME_LEN = 60;
const MAX_CUSTOM_ZONES_PER_USER = 50;

function toCustomZoneDto(row: typeof userLocationZones.$inferSelect): LocationZoneDTO {
	return {
		id: row.id,
		name: row.name,
		latitude: row.latitude,
		longitude: row.longitude,
		radiusMeters: row.radiusMeters,
		polygon: Array.isArray(row.polygon) && row.polygon.length >= 3 ? row.polygon : null,
		isPreset: false,
		presetKey: null,
		editable: true,
		deletable: true
	};
}

/** Shared DTO projection and DAuth preset gating for custom zones and course bindings. */
export function projectLocationState(params: {
	zoneRows: readonly (typeof userLocationZones.$inferSelect)[];
	bindingRows: readonly { courseId: string; presetKey: string | null; zoneId: string | null }[];
	isDauthUser: boolean;
}): {
	presets: LocationZoneDTO[];
	customZones: LocationZoneDTO[];
	courseZoneMap: Record<string, string[]>;
} {
	const customZones = params.zoneRows.map(toCustomZoneDto);
	const customIds = new Set(customZones.map((z) => z.id));
	const presets: LocationZoneDTO[] = params.isDauthUser ? [...NITT_LOCATION_PRESETS] : [];

	const courseZoneMap: Record<string, string[]> = {};
	for (const row of params.bindingRows) {
		let mappedId: string | null = null;
		if (row.presetKey) {
			if (params.isDauthUser && getPresetZoneByKey(row.presetKey)) {
				mappedId = presetIdFromKey(row.presetKey);
			}
		} else if (row.zoneId && customIds.has(row.zoneId)) {
			mappedId = row.zoneId;
		}
		if (!mappedId) continue;
		const existing = courseZoneMap[row.courseId] ?? [];
		if (!existing.includes(mappedId)) {
			existing.push(mappedId);
		}
		courseZoneMap[row.courseId] = existing;
	}

	return { presets, customZones, courseZoneMap };
}

function validateZoneInput(
	input: {
		name?: unknown;
		latitude?: unknown;
		longitude?: unknown;
		radiusMeters?: unknown;
		polygon?: unknown;
	},
	requireAllFields: boolean
): {
	name?: string;
	latitude?: number;
	longitude?: number;
	radiusMeters?: number;
	polygon?: GeoPointDTO[] | null;
} {
	const result: {
		name?: string;
		latitude?: number;
		longitude?: number;
		radiusMeters?: number;
		polygon?: GeoPointDTO[] | null;
	} = {};

	if (input.name !== undefined || requireAllFields) {
		if (typeof input.name !== 'string' || !input.name.trim()) {
			throw invalid('Location name is required.');
		}
		const trimmed = input.name.trim();
		if (trimmed.length > MAX_ZONE_NAME_LEN) {
			throw invalid(`Location name must be at most ${MAX_ZONE_NAME_LEN} characters.`);
		}
		result.name = trimmed;
	}

	let hasPolygon = false;
	if (input.polygon !== undefined) {
		const parsedPoly = parsePolygon(input.polygon);
		if (!parsedPoly.ok) {
			throw invalid(parsedPoly.message);
		}
		result.polygon = parsedPoly.polygon;
		if (parsedPoly.polygon) {
			hasPolygon = true;
			const bounds = computePolygonBounds(parsedPoly.polygon);
			result.latitude = bounds.latitude;
			result.longitude = bounds.longitude;
			result.radiusMeters = bounds.radiusMeters;
		}
	}

	if (!hasPolygon) {
		if (input.latitude !== undefined || input.longitude !== undefined || requireAllFields) {
			if (!isValidCoordinates(input.latitude, input.longitude)) {
				throw invalid('Valid latitude (-90..90) and longitude (-180..180) are required.');
			}
			result.latitude = input.latitude as number;
			result.longitude = input.longitude as number;
		}

		if (input.radiusMeters !== undefined) {
			if (typeof input.radiusMeters !== 'number' || !Number.isFinite(input.radiusMeters)) {
				throw invalid('Radius must be a valid number in meters.');
			}
			result.radiusMeters = clampZoneRadiusMeters(input.radiusMeters);
		} else if (requireAllFields) {
			result.radiusMeters = DEFAULT_ZONE_RADIUS_METERS;
		}
	}

	return result;
}

export async function getUserLocationsState(
	user: Pick<
		NonNullable<App.Locals['user']>,
		'id' | 'isDauthUser' | 'autoAttendanceEnabled' | 'autoMarkAbsentOnMiss'
	>
): Promise<LocationsStateDTO> {
	const db = getDb();
	const [zoneRows, bindingRows] = await Promise.all([
		db
			.select()
			.from(userLocationZones)
			.where(and(eq(userLocationZones.userId, user.id), isNull(userLocationZones.deletedAt)))
			.orderBy(asc(userLocationZones.createdAt), asc(userLocationZones.name)),
		db
			.select({
				courseId: courseLocationZones.courseId,
				presetKey: courseLocationZones.presetKey,
				zoneId: courseLocationZones.zoneId
			})
			.from(courseLocationZones)
			.where(eq(courseLocationZones.userId, user.id))
	]);

	const { presets, customZones, courseZoneMap } = projectLocationState({
		zoneRows,
		bindingRows,
		isDauthUser: Boolean(user.isDauthUser)
	});

	return {
		presets,
		customZones,
		courseZoneMap,
		autoAttendanceEnabled: user.autoAttendanceEnabled,
		autoMarkAbsentOnMiss: user.autoMarkAbsentOnMiss
	};
}

export async function createCustomLocationZone(
	userId: string,
	input: {
		id?: unknown;
		name?: unknown;
		latitude?: unknown;
		longitude?: unknown;
		radiusMeters?: unknown;
		polygon?: unknown;
	},
	activity?: UndoableActivity
): Promise<LocationZoneDTO> {
	let requestedId: string | undefined;
	if (input.id !== undefined && input.id !== null) {
		if (typeof input.id !== 'string' || !isValidUuid(input.id)) {
			throw invalid('Invalid location id.');
		}
		requestedId = input.id;
	}

	const validated = validateZoneInput(input, true);
	const db = getDb();
	const now = new Date();

	const created = await db.transaction(async (tx) => {
		if (requestedId) {
			const [foreign] = await tx
				.select({ id: userLocationZones.id })
				.from(userLocationZones)
				.where(
					and(eq(userLocationZones.id, requestedId), ne(userLocationZones.userId, userId))
				)
				.limit(1);
			if (foreign) {
				throw forbidden('Location id belongs to another user.');
			}
		}

		const existing = await tx
			.select({ id: userLocationZones.id })
			.from(userLocationZones)
			.where(and(eq(userLocationZones.userId, userId), isNull(userLocationZones.deletedAt)));

		const activeOthers = requestedId
			? existing.filter((row) => row.id !== requestedId)
			: existing;

		if (activeOthers.length >= MAX_CUSTOM_ZONES_PER_USER) {
			throw invalid(`You can save up to ${MAX_CUSTOM_ZONES_PER_USER} custom locations.`);
		}

		const values = {
			...(requestedId ? { id: requestedId } : {}),
			userId,
			name: validated.name!,
			latitude: validated.latitude!,
			longitude: validated.longitude!,
			radiusMeters: validated.radiusMeters ?? DEFAULT_ZONE_RADIUS_METERS,
			polygon: validated.polygon ?? null,
			deletedAt: null,
			updatedAt: now
		};

		const insertQuery = tx.insert(userLocationZones).values(values);
		const [row] = await (requestedId
			? insertQuery
					.onConflictDoUpdate({
						target: userLocationZones.id,
						set: {
							name: values.name,
							latitude: values.latitude,
							longitude: values.longitude,
							radiusMeters: values.radiusMeters,
							polygon: values.polygon,
							deletedAt: null,
							updatedAt: now
						},
						where: eq(userLocationZones.userId, userId)
					})
					.returning()
			: insertQuery.returning());

		if (!row) {
			throw forbidden('Cannot overwrite another user location.');
		}

		if (activity) {
			await logActivity({ userId, activity }, tx);
		}

		return row;
	});

	return toCustomZoneDto(created);
}

export async function updateCustomLocationZone(
	userId: string,
	zoneId: string,
	input: {
		name?: unknown;
		latitude?: unknown;
		longitude?: unknown;
		radiusMeters?: unknown;
		polygon?: unknown;
	},
	activity?: UndoableActivity
): Promise<LocationZoneDTO> {
	if (isPresetZoneId(zoneId)) {
		throw forbidden('Preconfigured locations cannot be edited.');
	}
	if (!isValidUuid(zoneId)) {
		throw invalid('Invalid location id.');
	}

	const validated = validateZoneInput(input, false);
	if (Object.keys(validated).length === 0) {
		throw invalid('At least one field is required to update.');
	}

	const db = getDb();
	const updated = await db.transaction(async (tx) => {
		const [row] = await tx
			.update(userLocationZones)
			.set({
				...validated,
				updatedAt: new Date()
			})
			.where(
				and(
					eq(userLocationZones.id, zoneId),
					eq(userLocationZones.userId, userId),
					isNull(userLocationZones.deletedAt)
				)
			)
			.returning();

		if (!row) {
			throw notFound('Location not found.');
		}

		if (activity) {
			await logActivity({ userId, activity }, tx);
		}

		return row;
	});

	return toCustomZoneDto(updated);
}

export async function deleteCustomLocationZone(
	userId: string,
	zoneId: string,
	activity?: UndoableActivity
): Promise<void> {
	if (isPresetZoneId(zoneId)) {
		throw forbidden('Preconfigured locations cannot be deleted.');
	}
	if (!isValidUuid(zoneId)) {
		throw invalid('Invalid location id.');
	}

	const db = getDb();
	const deleted = await db.transaction(async (tx) => {
		await tx
			.delete(courseLocationZones)
			.where(
				and(
					eq(courseLocationZones.userId, userId),
					eq(courseLocationZones.zoneId, zoneId)
				)
			);

		const [row] = await tx
			.update(userLocationZones)
			.set({ deletedAt: new Date(), updatedAt: new Date() })
			.where(
				and(
					eq(userLocationZones.id, zoneId),
					eq(userLocationZones.userId, userId),
					isNull(userLocationZones.deletedAt)
				)
			)
			.returning({ id: userLocationZones.id });

		if (!row) return null;

		if (activity) {
			await logActivity({ userId, activity }, tx);
		}

		return row;
	});

	if (!deleted) {
		throw notFound('Location not found.');
	}
}

export async function setCourseLocationZones(
	user: Pick<NonNullable<App.Locals['user']>, 'id' | 'isDauthUser'>,
	courseId: string,
	rawZoneIds: unknown,
	activity?: UndoableActivity
): Promise<string[]> {
	if (!isValidUuid(courseId)) {
		throw invalid('Valid courseId is required.');
	}
	if (!Array.isArray(rawZoneIds)) {
		throw invalid('zoneIds must be an array.');
	}

	const uniqueIds = [
		...new Set(
			rawZoneIds
				.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
				.map((item) => item.trim())
		)
	];

	const presetKeys: string[] = [];
	const customZoneIds: string[] = [];

	for (const id of uniqueIds) {
		if (isPresetZoneId(id)) {
			if (!user.isDauthUser) {
				throw forbidden('Preconfigured NITT locations are only available for DAuth accounts.');
			}
			const key = extractPresetKey(id);
			if (!key) {
				throw invalid(`Unknown preconfigured location: ${id}`);
			}
			presetKeys.push(key);
		} else {
			if (!isValidUuid(id)) {
				throw invalid(`Invalid location id: ${id}`);
			}
			customZoneIds.push(id);
		}
	}

	const db = getDb();

	const [accessibleCourse] = await db
		.select({ id: courses.id })
		.from(courses)
		.innerJoin(semesters, eq(courses.semesterId, semesters.id))
		.where(
			and(
				eq(courses.id, courseId),
				isNull(courses.deletedAt),
				isNull(semesters.deletedAt),
				hasSemesterAccessSql(semesters.userId, semesters.id, user.id)
			)
		)
		.limit(1);

	if (!accessibleCourse) {
		throw notFound('Course not found.');
	}

	if (customZoneIds.length > 0) {
		const ownedZones = await db
			.select({ id: userLocationZones.id })
			.from(userLocationZones)
			.where(
				and(
					eq(userLocationZones.userId, user.id),
					isNull(userLocationZones.deletedAt),
					inArray(userLocationZones.id, customZoneIds)
				)
			);
		if (ownedZones.length !== customZoneIds.length) {
			throw notFound('One or more selected locations were not found.');
		}
	}

	await db.transaction(async (tx) => {
		// Serialize concurrent replacements per (user, course) so READ COMMITTED
		// snapshots can never interleave DELETE + INSERT into a 23505 (409) conflict.
		await tx.execute(
			sql`SELECT pg_advisory_xact_lock(hashtext(${user.id}), hashtext(${courseId}))`
		);

		await tx
			.delete(courseLocationZones)
			.where(
				and(
					eq(courseLocationZones.userId, user.id),
					eq(courseLocationZones.courseId, courseId)
				)
			);

		const values = [
			...presetKeys.map((presetKey) => ({
				userId: user.id,
				courseId,
				presetKey,
				zoneId: null
			})),
			...customZoneIds.map((zoneId) => ({
				userId: user.id,
				courseId,
				presetKey: null,
				zoneId
			}))
		];

		if (values.length > 0) {
			await tx.insert(courseLocationZones).values(values).onConflictDoNothing();
		}

		if (activity) {
			await logActivity({ userId: user.id, activity }, tx);
		}
	});

	return [
		...presetKeys.map((key) => presetIdFromKey(key)),
		...customZoneIds
	];
}

function normalizeHm(timeValue: string | null | undefined): string | null {
	if (!timeValue) return null;
	const trimmed = timeValue.trim();
	const match = /^(\d{2}):(\d{2})/.exec(trimmed);
	return match ? `${match[1]}:${match[2]}` : null;
}

export async function getMobileAutoAttendancePlan(
	user: NonNullable<App.Locals['user']>,
	requestedTodayIso?: string | null
): Promise<AutoAttendancePlanDTO> {
	const todayIso =
		requestedTodayIso && isValidIsoDate(requestedTodayIso) ? requestedTodayIso : getTodayIso();

	const db = getDb();
	const [{ activeSemesterId, semesters: semesterList }, locationState] = await Promise.all([
		SemesterWrites.ensureActive(user.id, db),
		getUserLocationsState(user)
	]);

	const activeSem = semesterList.find((s) => s.id === activeSemesterId) ?? null;
	const allZones = [...locationState.presets, ...locationState.customZones];

	if (!activeSem || !locationState.autoAttendanceEnabled) {
		return {
			enabled: locationState.autoAttendanceEnabled,
			markAbsentOnMiss: locationState.autoMarkAbsentOnMiss,
			excludeWeekends: user.excludeWeekends,
			timezone: DEFAULT_APP_TIMEZONE,
			generatedAt: new Date().toISOString(),
			semester: activeSem
				? {
						id: activeSem.id,
						name: activeSem.name,
						startDate: activeSem.startDate,
						endDate: activeSem.endDate
					}
				: null,
			zones: allZones,
			slots: []
		};
	}

	const rawState = await getOwnedSemesterRawState(user.id, activeSem.id);
	if (!rawState) {
		return {
			enabled: locationState.autoAttendanceEnabled,
			markAbsentOnMiss: locationState.autoMarkAbsentOnMiss,
			excludeWeekends: user.excludeWeekends,
			timezone: DEFAULT_APP_TIMEZONE,
			generatedAt: new Date().toISOString(),
			semester: null,
			zones: allZones,
			slots: []
		};
	}

	const markedKeys = new Set(rawState.records.map((r) => `${r.scheduleId}|${r.date}`));
	const sharedCancelledKeys = new Set(
		(rawState.sharedCancellations ?? []).map((sc) => `${sc.scheduleId}|${sc.date}`)
	);

	const dates: string[] = [];
	for (let offset = 0; offset < 7; offset += 1) {
		const dateIso = addDaysIso(todayIso, offset);
		if (dateIso >= activeSem.startDate && dateIso <= activeSem.endDate) {
			dates.push(dateIso);
		}
	}

	const slots: AutoAttendanceSlotDTO[] = [];

	for (const course of rawState.rawCourses) {
		if (course.hidden) continue;
		const zoneIds = locationState.courseZoneMap[course.id] ?? [];
		if (zoneIds.length === 0) continue;

		for (const schedule of course.schedules) {
			const startTime = normalizeHm(schedule.startTime);
			const endTime = normalizeHm(schedule.endTime);
			if (!startTime || !endTime || endTime <= startTime) continue;

			for (const dateIso of dates) {
				const day = getDayOfWeekFromIso(dateIso);
				const matches =
					schedule.scheduleType === 'AD_HOC'
						? schedule.specificDate === dateIso
						: schedule.day === day;
				if (!matches) continue;

				if (
					user.excludeWeekends &&
					schedule.scheduleType === 'REPEATING' &&
					(day === 'SAT' || day === 'SUN')
				) {
					continue;
				}

				const key = `${schedule.id}|${dateIso}`;
				if (sharedCancelledKeys.has(key) || markedKeys.has(key)) continue;

				slots.push({
					scheduleId: schedule.id,
					courseId: course.id,
					courseName: course.name,
					courseIcon: course.iconSvg,
					courseColor: course.color,
					date: dateIso,
					startTime,
					endTime,
					zoneIds
				});
			}
		}
	}

	slots.sort(
		(a, b) =>
			a.date.localeCompare(b.date) ||
			a.startTime.localeCompare(b.startTime) ||
			a.courseName.localeCompare(b.courseName)
	);

	return {
		enabled: locationState.autoAttendanceEnabled,
		markAbsentOnMiss: locationState.autoMarkAbsentOnMiss,
		excludeWeekends: user.excludeWeekends,
		timezone: DEFAULT_APP_TIMEZONE,
		generatedAt: new Date().toISOString(),
		semester: {
			id: activeSem.id,
			name: activeSem.name,
			startDate: activeSem.startDate,
			endDate: activeSem.endDate
		},
		zones: allZones,
		slots
	};
}
