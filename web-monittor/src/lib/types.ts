import type {
	AttendanceStatus,
	CourseStats,
	DayOfWeek,
	ScheduleType,
	TimelinePoint
} from './utils/calculations';

export type OverviewViewMode = 'donut' | 'detailed';
export type ThemeMode = 'system' | 'light' | 'dark';
export type DarkPaletteId = 'midnight' | 'graphite' | 'obsidian';

export interface AuthUser {
	id: string;
	email: string;
	name: string | null;
	avatarUrl: string | null;
	rollNumber: string | null;
	department: string | null;
	excludeWeekends: boolean;
	defaultThreshold: number;
	defaultOdIsPresent: boolean;
	compactMode: boolean;
	launchOverviewView: OverviewViewMode;
	themeMode: ThemeMode;
	darkPalette: DarkPaletteId;
	todaySwipeAction: boolean;
	autoAttendanceEnabled: boolean;
	autoMarkAbsentOnMiss: boolean;
	activeSemesterId: string | null;
	isDauthUser?: boolean;
}

export interface GeoPointDTO {
	latitude: number;
	longitude: number;
}

export interface LocationZoneDTO {
	id: string;
	name: string;
	latitude: number;
	longitude: number;
	radiusMeters: number;
	polygon: GeoPointDTO[] | null;
	isPreset: boolean;
	presetKey?: string | null;
	editable: boolean;
	deletable: boolean;
}

export interface LocationsStateDTO {
	presets: LocationZoneDTO[];
	customZones: LocationZoneDTO[];
	courseZoneMap: Record<string, string[]>;
	autoAttendanceEnabled: boolean;
	autoMarkAbsentOnMiss: boolean;
}

export interface AutoAttendanceSlotDTO {
	scheduleId: string;
	courseId: string;
	courseName: string;
	courseIcon?: string;
	courseColor?: string;
	date: string;
	startTime: string;
	endTime: string;
	zoneIds: string[];
}

export interface AutoAttendancePlanDTO {
	enabled: boolean;
	markAbsentOnMiss: boolean;
	excludeWeekends: boolean;
	/** IANA timezone used to interpret class dates and HH:mm start/end times. */
	timezone?: string;
	generatedAt: string;
	semester: {
		id: string;
		name: string;
		startDate: string;
		endDate: string;
	} | null;
	zones: LocationZoneDTO[];
	slots: AutoAttendanceSlotDTO[];
}

export type SlotDisplayStatus = AttendanceStatus | 'NO_DATA';

export interface SemesterOwnerDTO {
	userId: string;
	email: string;
	name: string | null;
}

export interface SemesterAdminDTO {
	userId: string;
	email: string;
	name: string | null;
	allowedCourseIds: string[];
	isSelf?: boolean;
}

export interface SemesterMemberDTO {
	userId: string;
	email: string;
	name: string | null;
	role: 'OWNER' | 'ADMIN' | 'MEMBER';
	isSelf?: boolean;
}

export interface SemesterSharingDetailsDTO {
	semesterId: string;
	isShared: boolean;
	isOwner: boolean;
	isAdmin: boolean;
	shareCode: string | null;
	shareCodeLocked?: boolean;
	memberCount: number;
	owner?: SemesterOwnerDTO | null;
	admins: SemesterAdminDTO[];
	members?: SemesterMemberDTO[];
	courses: Array<{
		id: string;
		name: string;
		color: string;
		iconSvg: string;
		hidden: boolean;
	}>;
}

export interface SemesterDTO {
	id: string;
	name: string;
	startDate: string;
	endDate: string;
	isShared?: boolean;
	isOwner?: boolean;
	isAdmin?: boolean;
	shareCode?: string | null;
	shareCodeLocked?: boolean;
	memberCount?: number;
	allowedCourseIds?: string[];
	syncVersion?: number;
	timetableImageVersion?: string | null;
}

export interface ScheduleSlotDTO {
	id: string;
	courseId: string;
	scheduleType: ScheduleType;
	day: DayOfWeek | null;
	specificDate: string | null;
	startTime: string | null;
	endTime: string | null;
}

export interface RawCourseDTO {
	id: string;
	semesterId: string;
	name: string;
	description?: string | null;
	color: string;
	iconSvg: string;
	threshold: number;
	odIsPresent: boolean;
	schedules: ScheduleSlotDTO[];
	hidden?: boolean;
	canEditShared?: boolean;
	isCustomized?: boolean;
	sharedName?: string;
	sharedColor?: string;
	sharedIconSvg?: string;
	sharedThreshold?: number;
	sharedOdIsPresent?: boolean;
}

export interface AttendanceRecordDTO {
	courseId: string;
	scheduleId: string;
	date: string;
	status: AttendanceStatus;
	clearedOverride?: boolean;
	updatedAt: string;
}

export interface SharedCancellationDTO {
	courseId: string;
	scheduleId: string;
	date: string;
	updatedAt: string;
}

export interface ClassNoteDTO {
	courseId: string;
	scheduleId: string;
	date: string;
	note: string;
	updatedAt: string;
}

export interface DayNoteDTO {
	semesterId: string;
	date: string;
	note: string;
	updatedAt: string;
}

export interface CalendarSlotItem {
	scheduleId: string;
	courseId: string;
	courseName: string;
	courseColor: string;
	courseIcon: string;
	date: string;
	scheduleType: ScheduleType;
	startTime: string | null;
	endTime: string | null;
	status: SlotDisplayStatus;
	note: string | null;
	recordUpdatedAt: string | null;
}

export interface CourseDTO extends RawCourseDTO {
	stats: CourseStats;
	timeline: TimelinePoint[];
}

export interface WeekColumnDTO {
	day: DayOfWeek;
	date: string;
	isWeekend: boolean;
	isToday: boolean;
	isOutsideSemester: boolean;
}

export interface DashboardPayload {
	todayIso: string;
	weekMondayIso: string;
	semesters: SemesterDTO[];
	activeSemesterId: string | null;
	rawCourses: RawCourseDTO[];
	records: AttendanceRecordDTO[];
	sharedCancellations?: SharedCancellationDTO[];
	notes: ClassNoteDTO[];
	dayNotes?: DayNoteDTO[];
}
