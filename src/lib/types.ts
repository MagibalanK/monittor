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
	activeSemesterId: string | null;
}

export type SlotDisplayStatus = AttendanceStatus | 'NO_DATA';

export interface SemesterDTO {
	id: string;
	name: string;
	startDate: string;
	endDate: string;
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
	color: string;
	iconSvg: string;
	threshold: number;
	odIsPresent: boolean;
	schedules: ScheduleSlotDTO[];
}

export interface AttendanceRecordDTO {
	courseId: string;
	scheduleId: string;
	date: string;
	status: AttendanceStatus;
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
	notes: ClassNoteDTO[];
	dayNotes?: DayNoteDTO[];
}
