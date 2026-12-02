import type {
	AttendanceRecordDTO,
	ClassNoteDTO,
	DayNoteDTO,
	RawCourseDTO,
	ScheduleSlotDTO,
	SemesterDTO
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
	  }
	| {
			id: string;
			type: 'DAY_BULK_ATTENDANCE';
			semesterId: string;
			date: string;
			changes: Array<{
				courseId: string;
				scheduleId: string;
				date: string;
				before: AttendanceRecordDTO | null;
				after: AttendanceRecordDTO | null;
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
	  };
