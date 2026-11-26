import type {
	AttendanceRecordDTO,
	CalendarSlotItem,
	CourseDTO,
	RawCourseDTO,
	SemesterDTO,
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

function compareTimeNullable(a: string | null, b: string | null): number {
	if (!a && !b) return 0;
	if (!a) return 1;
	if (!b) return -1;
	return a.localeCompare(b);
}

export interface ComputedDashboardView {
	weekMondayIso: string;
	courses: CourseDTO[];
	todayClasses: CalendarSlotItem[];
	weekColumns: WeekColumnDTO[];
	timetableSlots: Record<string, CalendarSlotItem[]>;
	globalStats: {
		totalPresent: number;
		totalConducted: number;
		percentage: number;
	};
}

/**
 * Pure sparse-matrix view generator; the page module is its sole caller.
 */
export function computeDashboardView(params: {
	activeSemester: SemesterDTO | null;
	rawCourses: RawCourseDTO[];
	records: AttendanceRecordDTO[];
	todayIso: string;
	weekAnchorIso: string;
	excludeWeekends: boolean;
}): ComputedDashboardView {
	const { activeSemester, rawCourses, records, todayIso, weekAnchorIso, excludeWeekends } = params;
	const weekMondayIso = getWeekStartMonday(weekAnchorIso);
	const allDays = getWeekDays(weekMondayIso);

	if (!activeSemester || rawCourses.length === 0) {
		const weekColumns: WeekColumnDTO[] = allDays
			.filter(({ day }) => !excludeWeekends || (day !== 'SAT' && day !== 'SUN'))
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
			courses: rawCourses.map((c) => ({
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
			globalStats: {
				totalPresent: 0,
				totalConducted: 0,
				percentage: 0
			}
		};
	}

	const scheduleById = new Map<string, RawCourseDTO['schedules'][number]>();
	for (const course of rawCourses) {
		for (const sched of course.schedules) {
			scheduleById.set(sched.id, sched);
		}
	}

	const recordsByCourse = new Map<string, AttendanceRecordDTO[]>();
	const recordLookup = new Map<string, AttendanceRecordDTO>();

	for (const rec of records) {
		const sched = scheduleById.get(rec.scheduleId);
		if (!sched) continue;
		const list = recordsByCourse.get(rec.courseId) ?? [];
		list.push(rec);
		recordsByCourse.set(rec.courseId, list);
		recordLookup.set(`${rec.scheduleId}:${rec.date}`, rec);
	}

	let globalPresent = 0;
	let globalConducted = 0;

	const courses: CourseDTO[] = rawCourses.map((course) => {
		const courseRecords = recordsByCourse.get(course.id) ?? [];

		let attended = 0;
		let absent = 0;
		let od = 0;
		let cancelled = 0;

		for (const rec of courseRecords) {
			if (rec.status === 'ATTENDED') attended += 1;
			else if (rec.status === 'ABSENT') absent += 1;
			else if (rec.status === 'OD') od += 1;
			else if (rec.status === 'CANCELLED') cancelled += 1;
		}

		const stats = computeCourseStats(
			{ attended, absent, od, cancelled },
			course.threshold,
			course.odIsPresent
		);

		globalPresent += stats.totalPresent;
		globalConducted += stats.totalConducted;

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

	const generateSlotsForDate = (targetDate: string): CalendarSlotItem[] => {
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
					recordUpdatedAt: rec ? rec.updatedAt : null
				});
			}
		}

		return slots.sort(
			(a, b) =>
				compareTimeNullable(a.startTime, b.startTime) ||
				a.courseName.localeCompare(b.courseName)
		);
	};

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
			if ((day === 'SAT' || day === 'SUN') && slot.status !== 'NO_DATA') {
				weekendHasSlots.add(date);
			}
		}
	}

	const weekColumns: WeekColumnDTO[] = allDays
		.filter(({ day, date }) => {
			if (!excludeWeekends) return true;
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
		globalStats: {
			totalPresent: globalPresent,
			totalConducted: globalConducted,
			percentage: calculatePercentage(globalPresent, globalConducted)
		}
	};
}
