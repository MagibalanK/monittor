import type {
	AttendanceRecordDTO,
	ClassNoteDTO,
	DayNoteDTO,
	LocationZoneDTO,
	RawCourseDTO,
	ScheduleSlotDTO,
	SemesterDTO,
	SharedCancellationDTO
} from '$lib/types';

export type ActivityDirection = 'undo' | 'redo';

export type UndoableActivity =
	| {
			id: string;
			type: 'ATTENDANCE';
			semesterId: string;
			courseId: string;
			scheduleId: string;
			date: string;
			before: AttendanceRecordDTO | null;
			after: AttendanceRecordDTO | null;
			isSharedCancellation?: boolean;
			sharedBefore?: SharedCancellationDTO | null;
			sharedAfter?: SharedCancellationDTO | null;
	  }
	| {
			id: string;
			type: 'DAY_BULK_ATTENDANCE';
			semesterId: string;
			date: string;
			isSharedCancellation?: boolean;
			changes: Array<{
				courseId: string;
				scheduleId: string;
				date: string;
				before: AttendanceRecordDTO | null;
				after: AttendanceRecordDTO | null;
				sharedBefore?: SharedCancellationDTO | null;
				sharedAfter?: SharedCancellationDTO | null;
			}>;
	  }
	| {
			id: string;
			type: 'HOLIDAYS';
			semesterId: string;
			startDate: string;
			endDate: string;
			isSharedCancellation?: boolean;
			changes: Array<{
				courseId: string;
				scheduleId: string;
				date: string;
				before: AttendanceRecordDTO | null;
				after: AttendanceRecordDTO;
				alreadySharedCancelled?: boolean;
			}>;
	  }
	| {
			id: string;
			type: 'CLASS_NOTE';
			semesterId: string;
			courseId: string;
			scheduleId: string;
			date: string;
			before: ClassNoteDTO | null;
			after: ClassNoteDTO | null;
	  }
	| {
			id: string;
			type: 'DAY_NOTE';
			semesterId: string;
			date: string;
			before: DayNoteDTO | null;
			after: DayNoteDTO | null;
	  }
	| {
			id: string;
			type: 'RESCHEDULE';
			semesterId: string;
			cancelledBefore: AttendanceRecordDTO | null;
			cancelledAfter: AttendanceRecordDTO;
			isSharedCancellation?: boolean;
			sharedBefore?: SharedCancellationDTO | null;
			sharedAfter?: SharedCancellationDTO | null;
			compSchedule: ScheduleSlotDTO;
	  }
	| {
			id: string;
			type: 'COMP_ADD' | 'COMP_DELETE';
			semesterId: string;
			schedule: ScheduleSlotDTO;
			records: AttendanceRecordDTO[];
			notes?: ClassNoteDTO[];
	  }
	| {
			id: string;
			type: 'COURSE_CREATE' | 'COURSE_UPDATE' | 'COURSE_DELETE';
			semesterId: string;
			beforeCourse: RawCourseDTO | null;
			afterCourse: RawCourseDTO | null;
			droppedRecords: AttendanceRecordDTO[];
			droppedNotes?: ClassNoteDTO[];
	  }
	| {
			id: string;
			type: 'COURSES_IMPORT';
			semesterId: string;
			courses: RawCourseDTO[];
	  }
	| {
			id: string;
			type: 'SEMESTER_CREATE' | 'SEMESTER_UPDATE' | 'SEMESTER_ACTIVATE' | 'SEMESTER_DELETE';
			beforeSemester: SemesterDTO | null;
			afterSemester: SemesterDTO | null;
			prevActiveSemesterId: string | null;
			nextActiveSemesterId: string | null;
	  }
	| {
			id: string;
			type: 'LOCATION_ZONE_CREATE' | 'LOCATION_ZONE_UPDATE' | 'LOCATION_ZONE_DELETE';
			beforeZone: LocationZoneDTO | null;
			afterZone: LocationZoneDTO | null;
			droppedCourseIds?: string[];
	  }
	| {
			id: string;
			type: 'COURSE_LOCATION_ZONES_UPDATE';
			semesterId: string;
			courseId: string;
			courseName?: string;
			beforeZoneIds: string[];
			afterZoneIds: string[];
			addedZoneNames?: string[];
			removedZoneNames?: string[];
	  };
