import type {
	AttendanceRecordDTO,
	CalendarSlotItem,
	ClassNoteDTO,
	CourseDTO,
	DayNoteDTO,
	RawCourseDTO,
	SemesterDTO,
	SharedCancellationDTO,
	SlotDisplayStatus,
	WeekColumnDTO
} from '$lib/types';
import {
	buildCumulativeTimeline,
	calculatePercentage,
	computeCourseStats
} from './calculations';
import {
	formatShortDate,
	getDayOfWeekFromIso,
	getWeekDays,
	getWeekStartMonday,
	isWeekendIso
} from './dates';
import { resolveEffectiveRecords, visibleCourses } from './sharedSemester';

function compareTimeNullable(a: string | null, b: string | null): number {
	if (!a && !b) return 0;
	if (!a) return 1;
	if (!b) return -1;
	return a.localeCompare(b);
}

/**
 * Picks the Monday ISO date for a semester's initial/default week:
 * - Current/future (or missing) semester: the week containing `todayIso`.
 * - Ended semester (`todayIso > activeSemester.endDate`): the week of its latest
 *   live attendance record, non-empty class/day note, or ad-hoc class, falling
 *   back to the week of `activeSemester.endDate` when no dated entries exist.
 */
export function resolveDefaultWeekAnchorIso(params: {
	activeSemester: SemesterDTO | null;
	rawCourses: readonly RawCourseDTO[];
	records: readonly AttendanceRecordDTO[];
	sharedCancellations?: readonly SharedCancellationDTO[];
	notes?: readonly ClassNoteDTO[];
	dayNotes?: readonly DayNoteDTO[];
	todayIso: string;
}): string {
	const {
		activeSemester,
		rawCourses,
		records,
		sharedCancellations = [],
		notes = [],
		dayNotes = [],
		todayIso
	} = params;

	if (!activeSemester || todayIso <= activeSemester.endDate) {
		return getWeekStartMonday(todayIso);
	}

	const shownCourses = visibleCourses(rawCourses);
	const effectiveRecords = resolveEffectiveRecords({
		rawCourses: shownCourses,
		records,
		sharedCancellations
	});
	const liveScheduleIds = new Set<string>();
	let latestDate: string | null = null;
	const consider = (date: string | null | undefined) => {
		if (date && (!latestDate || date > latestDate)) {
			latestDate = date;
		}
	};

	for (const course of shownCourses) {
		for (const sched of course.schedules) {
			liveScheduleIds.add(sched.id);
			if (sched.scheduleType === 'AD_HOC') {
				consider(sched.specificDate);
			}
		}
	}

	for (const rec of effectiveRecords) {
		if (liveScheduleIds.has(rec.scheduleId)) {
			consider(rec.date);
		}
	}

	for (const note of notes) {
		if (liveScheduleIds.has(note.scheduleId) && note.note.trim().length > 0) {
			consider(note.date);
		}
	}

	for (const dayNote of dayNotes) {
		if (dayNote.semesterId === activeSemester.id && dayNote.note.trim().length > 0) {
			consider(dayNote.date);
		}
	}

	return getWeekStartMonday(latestDate ?? activeSemester.endDate);
}

/**
 * Generates sorted calendar slots for a single ISO date from courses and pre-indexed lookups.
 */
export function buildSlotsForDate(params: {
	courses: readonly RawCourseDTO[];
	recordLookup: ReadonlyMap<string, AttendanceRecordDTO>;
	noteLookup: ReadonlyMap<string, ClassNoteDTO>;
	targetDate: string;
}): CalendarSlotItem[] {
	const { courses, recordLookup, noteLookup, targetDate } = params;
	const dayEnum = getDayOfWeekFromIso(targetDate);
	const slots: CalendarSlotItem[] = [];

	for (const course of courses) {
		const matchingSchedules = course.schedules.filter(
			(s) =>
				(s.scheduleType === 'REPEATING' && s.day === dayEnum) ||
				(s.scheduleType === 'AD_HOC' && s.specificDate === targetDate)
		);

		for (const sched of matchingSchedules) {
			const rec = recordLookup.get(`${sched.id}:${targetDate}`);
			const noteEntry = noteLookup.get(`${sched.id}:${targetDate}`);
			const status: SlotDisplayStatus = rec ? rec.status : 'NO_DATA';

			slots.push({
				scheduleId: sched.id,
				courseId: course.id,
				courseName: course.name,
				courseColor: course.color,
				courseIcon: course.iconSvg,
				date: targetDate,
				scheduleType: sched.scheduleType,
				startTime: sched.startTime,
				endTime: sched.endTime,
				status,
				note: noteEntry ? noteEntry.note : null,
				recordUpdatedAt: rec ? rec.updatedAt : null
			});
		}
	}

	return slots.sort(
		(a, b) =>
			compareTimeNullable(a.startTime, b.startTime) ||
			a.courseName.localeCompare(b.courseName)
	);
}

export interface ComputedDashboardView {
	weekMondayIso: string;
	courses: CourseDTO[];
	todayClasses: CalendarSlotItem[];
	weekColumns: WeekColumnDTO[];
	timetableSlots: Record<string, CalendarSlotItem[]>;
	dayNotesByDate: Record<string, string>;
	globalStats: {
		totalPresent: number;
		totalConducted: number;
		percentage: number;
	};
	thisWeekStats: {
		conducted: number;
		attended: number;
		missed: number;
	};
}

/**
 * Pure sparse-matrix view generator; the page module is its sole caller.
 */
export function computeDashboardView(params: {
	activeSemester: SemesterDTO | null;
	rawCourses: RawCourseDTO[];
	records: AttendanceRecordDTO[];
	sharedCancellations?: SharedCancellationDTO[];
	notes?: ClassNoteDTO[];
	dayNotes?: DayNoteDTO[];
	todayIso: string;
	weekAnchorIso: string;
	excludeWeekends: boolean;
	/** Temporarily reveals Saturday and Sunday columns in the timetable without changing chart/today weekend rules. */
	showTimetableWeekends?: boolean;
	/** Optional inclusive ISO date cap (`YYYY-MM-DD`) applied only to course/global stats and timelines. */
	cutoffDate?: string | null;
}): ComputedDashboardView {
	const {
		activeSemester,
		rawCourses,
		records,
		sharedCancellations = [],
		notes = [],
		dayNotes = [],
		todayIso,
		weekAnchorIso,
		excludeWeekends,
		showTimetableWeekends = false,
		cutoffDate = null
	} = params;
	const includeTimetableWeekends = !excludeWeekends || showTimetableWeekends;
	const shownRawCourses = visibleCourses(rawCourses);
	const weekMondayIso = getWeekStartMonday(weekAnchorIso);
	const allDays = getWeekDays(weekMondayIso);
	const dayNotesByDate: Record<string, string> = {};
	for (const entry of dayNotes) {
		if (activeSemester && entry.semesterId !== activeSemester.id) continue;
		dayNotesByDate[entry.date] = entry.note;
	}

	if (!activeSemester || shownRawCourses.length === 0) {
		const weekColumns: WeekColumnDTO[] = allDays
			.filter(
				({ day, date }) =>
					includeTimetableWeekends ||
					(day !== 'SAT' && day !== 'SUN') ||
					Boolean(dayNotesByDate[date])
			)
			.map(({ day, date }) => ({
				day,
				date,
				isWeekend: day === 'SAT' || day === 'SUN',
				isToday: date === todayIso,
				isOutsideSemester: activeSemester
					? date < activeSemester.startDate || date > activeSemester.endDate
					: false
			}));

		return {
			weekMondayIso,
			courses: shownRawCourses.map((c) => ({
				...c,
				stats: computeCourseStats(
					{ attended: 0, absent: 0, od: 0, cancelled: 0 },
					c.threshold,
					c.odIsPresent
				),
				timeline: []
			})),
			todayClasses: [],
			weekColumns,
			timetableSlots: {},
			dayNotesByDate,
			globalStats: {
				totalPresent: 0,
				totalConducted: 0,
				percentage: 0
			},
			thisWeekStats: {
				conducted: 0,
				attended: 0,
				missed: 0
			}
		};
	}

	const scheduleById = new Map<string, RawCourseDTO['schedules'][number]>();
	for (const course of shownRawCourses) {
		for (const sched of course.schedules) {
			scheduleById.set(sched.id, sched);
		}
	}

	const effectiveRecords = resolveEffectiveRecords({
		rawCourses: shownRawCourses,
		records,
		sharedCancellations,
		semester: activeSemester
	});

	const recordsByCourse = new Map<string, AttendanceRecordDTO[]>();
	const recordLookup = new Map<string, AttendanceRecordDTO>();

	for (const rec of effectiveRecords) {
		const sched = scheduleById.get(rec.scheduleId);
		if (!sched) continue;
		if (!cutoffDate || rec.date <= cutoffDate) {
			const list = recordsByCourse.get(rec.courseId) ?? [];
			list.push(rec);
			recordsByCourse.set(rec.courseId, list);
		}
		recordLookup.set(`${rec.scheduleId}:${rec.date}`, rec);
	}

	const noteLookup = new Map<string, ClassNoteDTO>();
	for (const entry of notes) {
		if (!scheduleById.has(entry.scheduleId)) continue;
		noteLookup.set(`${entry.scheduleId}:${entry.date}`, entry);
	}

	const currentWeekMondayIso = getWeekStartMonday(todayIso);
	const currentWeekSundayIso = getWeekDays(currentWeekMondayIso)[6]!.date;

	let globalPresent = 0;
	let globalConducted = 0;
	let thisWeekConducted = 0;
	let thisWeekAttended = 0;
	let thisWeekMissed = 0;

	const courses: CourseDTO[] = shownRawCourses.map((course) => {
		const courseRecords = recordsByCourse.get(course.id) ?? [];

		let attended = 0;
		let absent = 0;
		let od = 0;
		let cancelled = 0;
		let weekAttended = 0;
		let weekAbsent = 0;
		let weekOd = 0;
		let weekCancelled = 0;

		for (const rec of courseRecords) {
			const inThisWeek =
				rec.date >= currentWeekMondayIso && rec.date <= currentWeekSundayIso;
			if (rec.status === 'ATTENDED') {
				attended += 1;
				if (inThisWeek) weekAttended += 1;
			} else if (rec.status === 'ABSENT') {
				absent += 1;
				if (inThisWeek) weekAbsent += 1;
			} else if (rec.status === 'OD') {
				od += 1;
				if (inThisWeek) weekOd += 1;
			} else if (rec.status === 'CANCELLED') {
				cancelled += 1;
				if (inThisWeek) weekCancelled += 1;
			}
		}

		const stats = computeCourseStats(
			{ attended, absent, od, cancelled },
			course.threshold,
			course.odIsPresent
		);
		const weekStats = computeCourseStats(
			{
				attended: weekAttended,
				absent: weekAbsent,
				od: weekOd,
				cancelled: weekCancelled
			},
			course.threshold,
			course.odIsPresent
		);

		globalPresent += stats.totalPresent;
		globalConducted += stats.totalConducted;
		thisWeekConducted += weekStats.totalConducted;
		thisWeekAttended += weekStats.totalPresent;
		thisWeekMissed += weekStats.totalConducted - weekStats.totalPresent;

		const timeline = buildCumulativeTimeline(
			courseRecords.map((r) => ({
				date: r.date,
				status: r.status,
				isAdHoc: scheduleById.get(r.scheduleId)?.scheduleType === 'AD_HOC'
			})),
			course.odIsPresent,
			excludeWeekends,
			isWeekendIso,
			formatShortDate
		);

		return {
			...course,
			stats,
			timeline
		};
	});

	const generateSlotsForDate = (targetDate: string): CalendarSlotItem[] =>
		buildSlotsForDate({ courses, recordLookup, noteLookup, targetDate });

	const timetableSlots: Record<string, CalendarSlotItem[]> = {};
	const weekendHasSlots = new Set<string>();

	for (const { day, date } of allDays) {
		const daySlots = generateSlotsForDate(date);
		for (const slot of daySlots) {
			const key = `${slot.courseId}:${date}`;
			const arr = timetableSlots[key] ?? [];
			arr.push(slot);
			timetableSlots[key] = arr;

			if ((day === 'SAT' || day === 'SUN') && (slot.scheduleType === 'AD_HOC' || !excludeWeekends)) {
				weekendHasSlots.add(date);
			}
			if ((day === 'SAT' || day === 'SUN') && (slot.status !== 'NO_DATA' || slot.note !== null)) {
				weekendHasSlots.add(date);
			}
		}
	}

	for (const { day, date } of allDays) {
		if ((day === 'SAT' || day === 'SUN') && dayNotesByDate[date]) {
			weekendHasSlots.add(date);
		}
	}

	const weekColumns: WeekColumnDTO[] = allDays
		.filter(({ day, date }) => {
			if (includeTimetableWeekends) return true;
			if (day !== 'SAT' && day !== 'SUN') return true;
			return weekendHasSlots.has(date);
		})
		.map(({ day, date }) => ({
			day,
			date,
			isWeekend: day === 'SAT' || day === 'SUN',
			isToday: date === todayIso,
			isOutsideSemester:
				date < activeSemester.startDate || date > activeSemester.endDate
		}));

	const rawTodaySlots = generateSlotsForDate(todayIso);
	const todayIsWeekend = isWeekendIso(todayIso);
	const todayClasses =
		excludeWeekends && todayIsWeekend
			? rawTodaySlots.filter((s) => s.scheduleType === 'AD_HOC')
			: rawTodaySlots;

	return {
		weekMondayIso,
		courses,
		todayClasses,
		weekColumns,
		timetableSlots,
		dayNotesByDate,
		globalStats: {
			totalPresent: globalPresent,
			totalConducted: globalConducted,
			percentage: calculatePercentage(globalPresent, globalConducted)
		},
		thisWeekStats: {
			conducted: thisWeekConducted,
			attended: thisWeekAttended,
			missed: thisWeekMissed
		}
	};
}
