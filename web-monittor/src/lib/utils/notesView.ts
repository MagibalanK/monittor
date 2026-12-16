import type {
	AttendanceRecordDTO,
	CalendarSlotItem,
	ClassNoteDTO,
	DayNoteDTO,
	RawCourseDTO,
	SlotDisplayStatus
} from '$lib/types';
import { buildSlotsForDate } from './dashboardEngine';
import {
	DAY_FULL_LABELS,
	formatShortDate,
	getDayOfWeekFromIso,
	getWeekStartMonday
} from './dates';

export interface ClassNoteEntry {
	kind: 'class';
	id: string;
	date: string;
	note: string;
	updatedAt: string;
	weekMondayIso: string;
	slot: CalendarSlotItem;
}

export type NoteListEntry = ClassNoteEntry;

export interface DayNoteEntry {
	kind: 'day';
	id: string;
	semesterId: string;
	date: string;
	note: string;
	updatedAt: string;
	weekMondayIso: string;
	slots: CalendarSlotItem[];
}

export type NoteListItem = ClassNoteEntry | DayNoteEntry;

export interface CourseNoteCount {
	courseId: string;
	courseName: string;
	courseColor: string;
	courseIcon: string;
	count: number;
}

export interface GroupedCourseNotes {
	courseId: string;
	courseName: string;
	courseColor: string;
	courseIcon: string;
	entries: ClassNoteEntry[];
}

export interface DateNoteGroup {
	date: string;
	entries: NoteListItem[];
}

export function slotStatusBadge(status: SlotDisplayStatus): {
	label: string;
	classes: string;
} {
	switch (status) {
		case 'ATTENDED':
			return { label: 'Present', classes: 'bg-present text-present-ink' };
		case 'ABSENT':
			return { label: 'Absent', classes: 'bg-absent text-absent-ink' };
		case 'OD':
			return { label: 'On Duty', classes: 'bg-od text-od-ink' };
		case 'CANCELLED':
			return { label: 'Cancelled', classes: 'striped-cancelled text-ink-strong' };
		default:
			return { label: 'No Data', classes: 'bg-surface-subtle-hover text-ink-muted' };
	}
}

export function dayStatusBadge(slots: readonly CalendarSlotItem[]): {
	label: string;
	classes: string;
} {
	if (slots.length === 0) {
		return { label: 'No classes', classes: 'bg-surface-subtle-hover text-ink-muted' };
	}
	const first = slots[0].status;
	if (first !== 'NO_DATA' && slots.every((s) => s.status === first)) {
		switch (first) {
			case 'ATTENDED':
				return { label: 'All Present', classes: 'bg-present text-present-ink' };
			case 'ABSENT':
				return { label: 'All Absent', classes: 'bg-absent text-absent-ink' };
			case 'OD':
				return { label: 'All OD', classes: 'bg-od text-od-ink' };
			case 'CANCELLED':
				return { label: 'All Cancelled', classes: 'striped-cancelled text-ink-strong' };
		}
	}
	const markedCount = slots.filter((s) => s.status !== 'NO_DATA').length;
	return {
		label: `${markedCount}/${slots.length} marked`,
		classes: 'bg-surface-subtle-hover text-ink-muted'
	};
}

function createLookups(
	rawCourses: readonly RawCourseDTO[],
	records: readonly AttendanceRecordDTO[],
	notes: readonly ClassNoteDTO[]
) {
	const courseById = new Map<string, RawCourseDTO>();
	const scheduleById = new Map<string, RawCourseDTO['schedules'][number]>();
	for (const course of rawCourses) {
		courseById.set(course.id, course);
		for (const sched of course.schedules) {
			scheduleById.set(sched.id, sched);
		}
	}

	const recordLookup = new Map<string, AttendanceRecordDTO>();
	for (const rec of records) {
		if (!scheduleById.has(rec.scheduleId)) continue;
		recordLookup.set(`${rec.scheduleId}:${rec.date}`, rec);
	}

	const noteLookup = new Map<string, ClassNoteDTO>();
	for (const entry of notes) {
		if (!scheduleById.has(entry.scheduleId)) continue;
		noteLookup.set(`${entry.scheduleId}:${entry.date}`, entry);
	}

	return { courseById, scheduleById, recordLookup, noteLookup };
}

function compareNoteItems(a: NoteListItem, b: NoteListItem): number {
	const dateCmp = b.date.localeCompare(a.date);
	if (dateCmp !== 0) return dateCmp;
	if (a.kind !== b.kind) return a.kind === 'day' ? -1 : 1;
	if (a.kind === 'class' && b.kind === 'class') {
		return (
			(b.slot.startTime ?? '').localeCompare(a.slot.startTime ?? '') ||
			b.updatedAt.localeCompare(a.updatedAt) ||
			a.slot.courseName.localeCompare(b.slot.courseName)
		);
	}
	return b.updatedAt.localeCompare(a.updatedAt);
}

function buildClassEntriesFromLookups(
	notes: readonly ClassNoteDTO[],
	lookups: ReturnType<typeof createLookups>
): ClassNoteEntry[] {
	const entries: ClassNoteEntry[] = [];
	for (const item of notes) {
		const trimmed = item.note.trim();
		if (!trimmed) continue;

		const course = lookups.courseById.get(item.courseId);
		const schedule = lookups.scheduleById.get(item.scheduleId);
		if (!course || !schedule || schedule.courseId !== course.id) continue;

		const key = `${item.scheduleId}:${item.date}`;
		const rec = lookups.recordLookup.get(key);
		const status: SlotDisplayStatus = rec ? rec.status : 'NO_DATA';

		entries.push({
			kind: 'class',
			id: key,
			date: item.date,
			note: trimmed,
			updatedAt: item.updatedAt,
			weekMondayIso: getWeekStartMonday(item.date),
			slot: {
				scheduleId: schedule.id,
				courseId: course.id,
				courseName: course.name,
				courseColor: course.color,
				courseIcon: course.iconSvg,
				date: item.date,
				scheduleType: schedule.scheduleType,
				startTime: schedule.startTime,
				endTime: schedule.endTime,
				status,
				note: trimmed,
				recordUpdatedAt: rec ? rec.updatedAt : null
			}
		});
	}
	return entries;
}

function buildDayEntriesFromLookups(
	semesterId: string | null,
	dayNotes: readonly DayNoteDTO[],
	rawCourses: readonly RawCourseDTO[],
	lookups: ReturnType<typeof createLookups>
): DayNoteEntry[] {
	if (!semesterId) return [];
	const entries: DayNoteEntry[] = [];
	const slotsByDate = new Map<string, CalendarSlotItem[]>();

	for (const item of dayNotes) {
		if (item.semesterId !== semesterId) continue;
		const trimmed = item.note.trim();
		if (!trimmed) continue;

		let slots = slotsByDate.get(item.date);
		if (!slots) {
			slots = buildSlotsForDate({
				courses: rawCourses,
				recordLookup: lookups.recordLookup,
				noteLookup: lookups.noteLookup,
				targetDate: item.date
			});
			slotsByDate.set(item.date, slots);
		}

		entries.push({
			kind: 'day',
			id: `day:${item.semesterId}:${item.date}`,
			semesterId: item.semesterId,
			date: item.date,
			note: trimmed,
			updatedAt: item.updatedAt,
			weekMondayIso: getWeekStartMonday(item.date),
			slots
		});
	}
	return entries;
}

export function buildNoteEntries(
	rawCourses: readonly RawCourseDTO[],
	records: readonly AttendanceRecordDTO[],
	notes: readonly ClassNoteDTO[]
): ClassNoteEntry[] {
	const lookups = createLookups(rawCourses, records, notes);
	return buildClassEntriesFromLookups(notes, lookups).sort(compareNoteItems);
}

export function buildDayNoteEntries(params: {
	semesterId: string | null;
	dayNotes: readonly DayNoteDTO[];
	rawCourses: readonly RawCourseDTO[];
	records: readonly AttendanceRecordDTO[];
	notes?: readonly ClassNoteDTO[];
}): DayNoteEntry[] {
	const { semesterId, dayNotes, rawCourses, records, notes = [] } = params;
	const lookups = createLookups(rawCourses, records, notes);
	return buildDayEntriesFromLookups(semesterId, dayNotes, rawCourses, lookups).sort(
		compareNoteItems
	);
}

export function buildAllNoteEntries(params: {
	semesterId: string | null;
	rawCourses: readonly RawCourseDTO[];
	records: readonly AttendanceRecordDTO[];
	notes: readonly ClassNoteDTO[];
	dayNotes: readonly DayNoteDTO[];
}): NoteListItem[] {
	const { semesterId, rawCourses, records, notes, dayNotes } = params;
	const lookups = createLookups(rawCourses, records, notes);
	return [
		...buildClassEntriesFromLookups(notes, lookups),
		...buildDayEntriesFromLookups(semesterId, dayNotes, rawCourses, lookups)
	].sort(compareNoteItems);
}

export function summarizeCoursesWithNotes(
	entries: readonly NoteListItem[],
	rawCourses: readonly RawCourseDTO[]
): CourseNoteCount[] {
	const counts = new Map<string, number>();
	for (const entry of entries) {
		if (entry.kind !== 'class') continue;
		counts.set(entry.slot.courseId, (counts.get(entry.slot.courseId) ?? 0) + 1);
	}

	const result: CourseNoteCount[] = [];
	for (const course of rawCourses) {
		const count = counts.get(course.id) ?? 0;
		if (count === 0) continue;
		result.push({
			courseId: course.id,
			courseName: course.name,
			courseColor: course.color,
			courseIcon: course.iconSvg,
			count
		});
	}
	return result;
}

export function filterNoteEntries<T extends NoteListItem>(
	entries: readonly T[],
	options: { filter?: string | null; courseId?: string | null; query?: string }
): T[] {
	const rawScope = options.filter ?? options.courseId ?? 'ALL';
	const scope = rawScope && rawScope !== 'ALL' ? rawScope : null;
	const q = options.query?.trim().toLowerCase() ?? '';

	return entries.filter((entry) => {
		if (scope === 'DAY') {
			if (entry.kind !== 'day') return false;
		} else if (scope) {
			if (entry.kind !== 'class' || entry.slot.courseId !== scope) return false;
		}
		if (!q) return true;

		const formattedDate = formatShortDate(entry.date).toLowerCase();
		const dayName = DAY_FULL_LABELS[getDayOfWeekFromIso(entry.date)].toLowerCase();
		const baseMatch =
			entry.note.toLowerCase().includes(q) ||
			formattedDate.includes(q) ||
			entry.date.includes(q) ||
			dayName.includes(q);
		if (baseMatch) return true;
		if (entry.kind === 'class') {
			return entry.slot.courseName.toLowerCase().includes(q);
		}
		return false;
	});
}

export function groupNotesByCourse(
	entries: readonly NoteListItem[],
	rawCourses: readonly RawCourseDTO[]
): GroupedCourseNotes[] {
	const byCourse = new Map<string, ClassNoteEntry[]>();
	for (const entry of entries) {
		if (entry.kind !== 'class') continue;
		const arr = byCourse.get(entry.slot.courseId) ?? [];
		arr.push(entry);
		byCourse.set(entry.slot.courseId, arr);
	}

	const groups: GroupedCourseNotes[] = [];
	for (const course of rawCourses) {
		const list = byCourse.get(course.id);
		if (!list || list.length === 0) continue;
		groups.push({
			courseId: course.id,
			courseName: course.name,
			courseColor: course.color,
			courseIcon: course.iconSvg,
			entries: list
		});
	}
	return groups;
}

export function groupNotesByDate(entries: readonly NoteListItem[]): DateNoteGroup[] {
	const byDate = new Map<string, NoteListItem[]>();
	for (const entry of entries) {
		const list = byDate.get(entry.date);
		if (list) {
			list.push(entry);
		} else {
			byDate.set(entry.date, [entry]);
		}
	}

	return Array.from(byDate.entries())
		.sort(([dateA], [dateB]) => dateB.localeCompare(dateA))
		.map(([date, groupEntries]) => ({
			date,
			entries: groupEntries
		}));
}
