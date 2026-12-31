import { sql } from 'drizzle-orm';
import {
	boolean,
	check,
	customType,
	date,
	doublePrecision,
	index,
	integer,
	jsonb,
	numeric,
	pgEnum,
	pgTable,
	text,
	time,
	timestamp,
	unique,
	uniqueIndex,
	uuid,
	type AnyPgColumn
} from 'drizzle-orm/pg-core';
import { DEFAULT_COURSE_COLOR } from '../../theme';
import type { GeoPointDTO } from '../../types';

const bytea = customType<{ data: Buffer; driverData: Buffer | Uint8Array }>({
	dataType() {
		return 'bytea';
	},
	toDriver(value: Buffer) {
		return value;
	},
	fromDriver(value: Buffer | Uint8Array) {
		return Buffer.isBuffer(value) ? value : Buffer.from(value);
	}
});

// ==============================================================================
// 1. ENUMS (Strict Type Safety matching Spec)
// ==============================================================================
export const attendanceStatusEnum = pgEnum('attendance_status', [
	'ATTENDED',
	'ABSENT',
	'OD',
	'CANCELLED'
]);

export const dayOfWeekEnum = pgEnum('day_of_week', [
	'MON',
	'TUE',
	'WED',
	'THU',
	'FRI',
	'SAT',
	'SUN'
]);

export const scheduleTypeEnum = pgEnum('schedule_type', ['REPEATING', 'AD_HOC']);

export const semesterMemberRoleEnum = pgEnum('semester_member_role', ['ADMIN', 'MEMBER']);

// ==============================================================================
// 2. TABLES DEFINITIONS
// ==============================================================================

export const users = pgTable('users', {
	id: uuid('id').defaultRandom().primaryKey(),
	email: text('email').notNull().unique(),
	name: text('name'),
	avatarUrl: text('avatar_url'),
	rollNumber: text('roll_number'),
	department: text('department'),
	googleId: text('google_id').unique(),
	dauthId: text('dauth_id').unique(),

	// User Preferences (Spec Section 2.1)
	excludeWeekends: boolean('exclude_weekends').notNull().default(true),
	defaultThreshold: numeric('default_threshold', { precision: 5, scale: 2 })
		.notNull()
		.default('75.00'),
	defaultOdIsPresent: boolean('default_od_is_present').notNull().default(false),
	compactMode: boolean('compact_mode').notNull().default(true),
	launchOverviewView: text('launch_overview_view').notNull().default('donut'),
	themeMode: text('theme_mode').notNull().default('system'),
	darkPalette: text('dark_palette').notNull().default('graphite'),
	todaySwipeAction: boolean('today_swipe_action').notNull().default(false),
	autoAttendanceEnabled: boolean('auto_attendance_enabled').notNull().default(true),
	autoMarkAbsentOnMiss: boolean('auto_mark_absent_on_miss').notNull().default(true),

	// Active Semester Context (Spec Section 2.2)
	activeSemesterId: uuid('active_semester_id').references((): AnyPgColumn => semesters.id, {
		onDelete: 'set null'
	}),

	// Client surface telemetry (Browser vs installed PWA)
	lastClientSurface: text('last_client_surface'),
	pwaInstalledAt: timestamp('pwa_installed_at', { withTimezone: true }),
	lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),

	createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
});

export const sessions = pgTable(
	'sessions',
	{
		id: text('id').primaryKey(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		clientSurface: text('client_surface'),
		lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
		expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
		createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
	},
	(table) => [index('idx_sessions_user').on(table.userId)]
);

export const semesters = pgTable(
	'semesters',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		startDate: date('start_date', { mode: 'string' }).notNull(),
		endDate: date('end_date', { mode: 'string' }).notNull(),
		isShared: boolean('is_shared').notNull().default(false),
		shareCode: text('share_code').unique(),
		shareCodeLocked: boolean('share_code_locked').notNull().default(false),
		syncVersion: integer('sync_version').notNull().default(1),
		deletedAt: timestamp('deleted_at', { withTimezone: true }),
		createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
	},
	(table) => [index('idx_semesters_user').on(table.userId)]
);

export const semesterMembers = pgTable(
	'semester_members',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		semesterId: uuid('semester_id')
			.notNull()
			.references(() => semesters.id, { onDelete: 'cascade' }),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		role: semesterMemberRoleEnum('role').notNull().default('MEMBER'),
		createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
	},
	(table) => [
		unique('semester_members_sem_user_unique').on(table.semesterId, table.userId),
		index('idx_semester_members_user').on(table.userId)
	]
);

export const courses = pgTable(
	'courses',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		semesterId: uuid('semester_id')
			.notNull()
			.references(() => semesters.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		description: text('description'),
		color: text('color').notNull().default(DEFAULT_COURSE_COLOR),
		iconSvg: text('icon_svg').default('book-open'),
		threshold: numeric('threshold', { precision: 5, scale: 2 }).notNull().default('75.00'),
		odIsPresent: boolean('od_is_present').notNull().default(false),
		deletedAt: timestamp('deleted_at', { withTimezone: true }),
		createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
	},
	(table) => [index('idx_courses_semester').on(table.semesterId)]
);

export const semesterAdminCourses = pgTable(
	'semester_admin_courses',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		semesterId: uuid('semester_id')
			.notNull()
			.references(() => semesters.id, { onDelete: 'cascade' }),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		courseId: uuid('course_id')
			.notNull()
			.references(() => courses.id, { onDelete: 'cascade' }),
		createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
	},
	(table) => [
		unique('semester_admin_courses_unique').on(table.semesterId, table.userId, table.courseId),
		index('idx_semester_admin_courses_sem_user').on(table.semesterId, table.userId)
	]
);

export const userCoursePreferences = pgTable(
	'user_course_preferences',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		courseId: uuid('course_id')
			.notNull()
			.references(() => courses.id, { onDelete: 'cascade' }),
		hidden: boolean('hidden').notNull().default(false),
		customName: text('custom_name'),
		customColor: text('custom_color'),
		customIconSvg: text('custom_icon_svg'),
		customThreshold: numeric('custom_threshold', { precision: 5, scale: 2 }),
		customOdIsPresent: boolean('custom_od_is_present'),
		updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull()
	},
	(table) => [
		unique('user_course_prefs_user_course_unique').on(table.userId, table.courseId),
		index('idx_user_course_prefs_user').on(table.userId)
	]
);

export const classSchedules = pgTable(
	'class_schedules',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		courseId: uuid('course_id')
			.notNull()
			.references(() => courses.id, { onDelete: 'cascade' }),
		scheduleType: scheduleTypeEnum('schedule_type').notNull().default('REPEATING'),
		day: dayOfWeekEnum('day'),
		specificDate: date('specific_date', { mode: 'string' }),
		startTime: time('start_time', { withTimezone: false }),
		endTime: time('end_time', { withTimezone: false }),
		deletedAt: timestamp('deleted_at', { withTimezone: true })
	},
	(table) => [
		index('idx_schedules_course').on(table.courseId),
		index('idx_schedules_ad_hoc_date')
			.on(table.specificDate)
			.where(sql`${table.scheduleType} = 'AD_HOC'`),
		check(
			'check_schedule_type_fields',
			sql`(${table.scheduleType} = 'REPEATING' AND ${table.day} IS NOT NULL AND ${table.specificDate} IS NULL) OR (${table.scheduleType} = 'AD_HOC' AND ${table.specificDate} IS NOT NULL AND ${table.day} IS NULL)`
		)
	]
);

export const sharedCancellations = pgTable(
	'shared_cancellations',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		semesterId: uuid('semester_id')
			.notNull()
			.references(() => semesters.id, { onDelete: 'cascade' }),
		courseId: uuid('course_id')
			.notNull()
			.references(() => courses.id, { onDelete: 'cascade' }),
		scheduleId: uuid('schedule_id')
			.notNull()
			.references(() => classSchedules.id, { onDelete: 'cascade' }),
		date: date('date', { mode: 'string' }).notNull(),
		deletedAt: timestamp('deleted_at', { withTimezone: true }),
		createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull()
	},
	(table) => [
		unique('shared_cancellations_schedule_date_unique').on(table.scheduleId, table.date),
		index('idx_shared_cancellations_sem_date').on(table.semesterId, table.date),
		index('idx_shared_cancellations_course').on(table.courseId)
	]
);

export const attendanceRecords = pgTable(
	'attendance_records',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		courseId: uuid('course_id')
			.notNull()
			.references(() => courses.id, { onDelete: 'cascade' }),
		scheduleId: uuid('schedule_id')
			.notNull()
			.references(() => classSchedules.id, { onDelete: 'cascade' }),
		date: date('date', { mode: 'string' }).notNull(),
		status: attendanceStatusEnum('status').notNull(),
		clearedOverride: boolean('cleared_override').notNull().default(false),
		deletedAt: timestamp('deleted_at', { withTimezone: true }),
		createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull()
	},
	(table) => [
		unique('attendance_records_user_schedule_date_unique').on(
			table.userId,
			table.scheduleId,
			table.date
		),
		index('idx_records_user_course_date').on(table.userId, table.courseId, table.date),
		index('idx_records_schedule').on(table.scheduleId)
	]
);

export const classNotes = pgTable(
	'class_notes',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		courseId: uuid('course_id')
			.notNull()
			.references(() => courses.id, { onDelete: 'cascade' }),
		scheduleId: uuid('schedule_id')
			.notNull()
			.references(() => classSchedules.id, { onDelete: 'cascade' }),
		date: date('date', { mode: 'string' }).notNull(),
		note: text('note').notNull(),
		deletedAt: timestamp('deleted_at', { withTimezone: true }),
		createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull()
	},
	(table) => [
		unique('class_notes_user_schedule_date_unique').on(table.userId, table.scheduleId, table.date),
		index('idx_notes_user_course_date').on(table.userId, table.courseId, table.date),
		index('idx_notes_schedule').on(table.scheduleId)
	]
);

export const dayNotes = pgTable(
	'day_notes',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		semesterId: uuid('semester_id')
			.notNull()
			.references(() => semesters.id, { onDelete: 'cascade' }),
		date: date('date', { mode: 'string' }).notNull(),
		note: text('note').notNull(),
		deletedAt: timestamp('deleted_at', { withTimezone: true }),
		createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull()
	},
	(table) => [
		unique('day_notes_user_semester_date_unique').on(table.userId, table.semesterId, table.date),
		index('idx_day_notes_user_semester_date').on(table.userId, table.semesterId, table.date)
	]
);

export const userLocationZones = pgTable(
	'user_location_zones',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		latitude: doublePrecision('latitude').notNull(),
		longitude: doublePrecision('longitude').notNull(),
		radiusMeters: integer('radius_meters').notNull().default(90),
		polygon: jsonb('polygon').$type<GeoPointDTO[] | null>(),
		deletedAt: timestamp('deleted_at', { withTimezone: true }),
		createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
		updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull()
	},
	(table) => [index('idx_user_location_zones_user').on(table.userId)]
);

export const courseLocationZones = pgTable(
	'course_location_zones',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		courseId: uuid('course_id')
			.notNull()
			.references(() => courses.id, { onDelete: 'cascade' }),
		presetKey: text('preset_key'),
		zoneId: uuid('zone_id').references(() => userLocationZones.id, { onDelete: 'cascade' }),
		createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
	},
	(table) => [
		index('idx_course_location_zones_user_course').on(table.userId, table.courseId),
		uniqueIndex('course_location_zones_preset_unique')
			.on(table.userId, table.courseId, table.presetKey)
			.where(sql`${table.presetKey} IS NOT NULL`),
		uniqueIndex('course_location_zones_zone_unique')
			.on(table.userId, table.courseId, table.zoneId)
			.where(sql`${table.zoneId} IS NOT NULL`),
		check(
			'check_course_location_target',
			sql`(${table.presetKey} IS NOT NULL AND ${table.zoneId} IS NULL) OR (${table.presetKey} IS NULL AND ${table.zoneId} IS NOT NULL)`
		)
	]
);

export const activityLogs = pgTable(
	'activity_logs',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		userId: uuid('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		actionType: text('action_type').notNull(),
		semesterId: uuid('semester_id'),
		payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
		undone: boolean('undone').notNull().default(false),
		createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
	},
	(table) => [index('idx_activity_logs_user_created').on(table.userId, table.createdAt)]
);

export const semesterTimetableImages = pgTable('semester_timetable_images', {
	semesterId: uuid('semester_id')
		.primaryKey()
		.references(() => semesters.id, { onDelete: 'cascade' }),
	mimeType: text('mime_type').notNull(),
	width: integer('width').notNull().default(0),
	height: integer('height').notNull().default(0),
	sizeBytes: integer('size_bytes').notNull(),
	version: text('version').notNull(),
	data: bytea('data').notNull(),
	updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
	updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull()
});

export type UserRow = typeof users.$inferSelect;
export type SemesterRow = typeof semesters.$inferSelect;
export type SemesterTimetableImageRow = typeof semesterTimetableImages.$inferSelect;
export type SemesterMemberRow = typeof semesterMembers.$inferSelect;
export type SemesterAdminCourseRow = typeof semesterAdminCourses.$inferSelect;
export type UserCoursePreferenceRow = typeof userCoursePreferences.$inferSelect;
export type CourseRow = typeof courses.$inferSelect;
export type ClassScheduleRow = typeof classSchedules.$inferSelect;
export type SharedCancellationRow = typeof sharedCancellations.$inferSelect;
export type AttendanceRecordRow = typeof attendanceRecords.$inferSelect;
export type ClassNoteRow = typeof classNotes.$inferSelect;
export type DayNoteRow = typeof dayNotes.$inferSelect;
export type UserLocationZoneRow = typeof userLocationZones.$inferSelect;
export type CourseLocationZoneRow = typeof courseLocationZones.$inferSelect;
export type ActivityLogRow = typeof activityLogs.$inferSelect;
