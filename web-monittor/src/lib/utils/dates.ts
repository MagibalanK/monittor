import type { DayOfWeek } from './calculations';

export const DAYS_ORDER: DayOfWeek[] = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];
export const DEFAULT_APP_TIMEZONE = 'Asia/Kolkata';

export const DAY_LABELS: Record<DayOfWeek, string> = {
	MON: 'Mon',
	TUE: 'Tue',
	WED: 'Wed',
	THU: 'Thu',
	FRI: 'Fri',
	SAT: 'Sat',
	SUN: 'Sun'
};

export const DAY_FULL_LABELS: Record<DayOfWeek, string> = {
	MON: 'Monday',
	TUE: 'Tuesday',
	WED: 'Wednesday',
	THU: 'Thursday',
	FRI: 'Friday',
	SAT: 'Saturday',
	SUN: 'Sunday'
};

const MONTH_SHORT_LABELS = [
	'Jan',
	'Feb',
	'Mar',
	'Apr',
	'May',
	'Jun',
	'Jul',
	'Aug',
	'Sep',
	'Oct',
	'Nov',
	'Dec'
] as const;

export const MONTH_FULL_LABELS = [
	'January',
	'February',
	'March',
	'April',
	'May',
	'June',
	'July',
	'August',
	'September',
	'October',
	'November',
	'December'
] as const;

/**
 * Parses YYYY-MM-DD strictly in UTC midnight so date arithmetic never shifts across timezones.
 */
export function parseIsoDateUTC(isoDate: string): Date {
	const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
	if (!match) {
		throw new Error(`Invalid ISO date: ${isoDate}`);
	}
	const year = Number(match[1]);
	const month = Number(match[2]) - 1;
	const day = Number(match[3]);
	return new Date(Date.UTC(year, month, day));
}

export function formatIsoDateUTC(date: Date): string {
	const y = date.getUTCFullYear();
	const m = String(date.getUTCMonth() + 1).padStart(2, '0');
	const d = String(date.getUTCDate()).padStart(2, '0');
	return `${y}-${m}-${d}`;
}

/**
 * True only for strict YYYY-MM-DD strings that are real calendar dates.
 * Round-tripping rejects overflows such as 2026-02-30 that the regex accepts.
 */
export function isValidIsoDate(isoDate: string): boolean {
	return /^\d{4}-\d{2}-\d{2}$/.test(isoDate) && formatIsoDateUTC(parseIsoDateUTC(isoDate)) === isoDate;
}

export function addDaysIso(isoDate: string, days: number): string {
	const d = parseIsoDateUTC(isoDate);
	d.setUTCDate(d.getUTCDate() + days);
	return formatIsoDateUTC(d);
}

export function getDayOfWeekFromIso(isoDate: string): DayOfWeek {
	const utcDay = parseIsoDateUTC(isoDate).getUTCDay(); // 0=Sun..6=Sat
	const map: DayOfWeek[] = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
	return map[utcDay];
}

export function isWeekendIso(isoDate: string): boolean {
	const day = getDayOfWeekFromIso(isoDate);
	return day === 'SAT' || day === 'SUN';
}

/**
 * Returns the Monday ISO date for the week containing `isoDate`.
 */
export function getWeekStartMonday(isoDate: string): string {
	const d = parseIsoDateUTC(isoDate);
	const utcDay = d.getUTCDay(); // 0=Sun..6=Sat
	const offsetToMonday = utcDay === 0 ? -6 : 1 - utcDay;
	d.setUTCDate(d.getUTCDate() + offsetToMonday);
	return formatIsoDateUTC(d);
}

/**
 * Returns the 7 ISO dates (MON..SUN) for the week starting at `mondayIso`.
 */
export function getWeekDays(mondayIso: string): { day: DayOfWeek; date: string }[] {
	return DAYS_ORDER.map((day, idx) => ({
		day,
		date: addDaysIso(mondayIso, idx)
	}));
}

/**
 * Formats YYYY-MM-DD as "DD-MM-YYYY" in UTC.
 */
export function formatDateDDMMYYYY(isoDate: string): string {
	const d = parseIsoDateUTC(isoDate);
	const dd = String(d.getUTCDate()).padStart(2, '0');
	const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
	const yyyy = d.getUTCFullYear();
	return `${dd}-${mm}-${yyyy}`;
}

/**
 * Formats YYYY-MM-DD as "DD-MM" in UTC.
 */
export function formatDateDDMM(isoDate: string): string {
	return formatDateDDMMYYYY(isoDate).slice(0, 5);
}

/**
 * Formats YYYY-MM-DD as "DD-MM-YYYY" across the UI.
 */
export function formatShortDate(isoDate: string): string {
	return formatDateDDMMYYYY(isoDate);
}

/**
 * Parses a user-entered "DD-MM-YYYY" (also accepting "/" or "." separators or 8 digits)
 * into a calendar-valid "YYYY-MM-DD" string within `[1970, 2100]`, or returns null.
 */
export function parseDateDDMMYYYY(input: string): string | null {
	const trimmed = input.trim();
	let dayStr: string;
	let monthStr: string;
	let yearStr: string;

	const sepMatch = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(trimmed);
	if (sepMatch) {
		[, dayStr, monthStr, yearStr] = sepMatch;
	} else {
		const compactMatch = /^(\d{2})(\d{2})(\d{4})$/.exec(trimmed);
		if (!compactMatch) return null;
		[, dayStr, monthStr, yearStr] = compactMatch;
	}

	const yearNum = Number(yearStr);
	if (yearNum < 1970 || yearNum > 2100) return null;

	const iso = `${yearStr}-${monthStr.padStart(2, '0')}-${dayStr.padStart(2, '0')}`;
	return isValidIsoDate(iso) ? iso : null;
}

export interface CalendarGridCell {
	iso: string;
	day: number;
	inCurrentMonth: boolean;
}

/**
 * Builds a Monday-first 6-week (42-cell) calendar grid for `(year, monthIndex0)` in UTC.
 */
export function getCalendarMonthGrid(year: number, monthIndex0: number): CalendarGridCell[] {
	const firstOfMonth = new Date(Date.UTC(year, monthIndex0, 1));
	const utcDay = firstOfMonth.getUTCDay(); // 0=Sun..6=Sat
	const offsetToMonday = utcDay === 0 ? -6 : 1 - utcDay;
	const gridStart = new Date(Date.UTC(year, monthIndex0, 1 + offsetToMonday));

	return Array.from({ length: 42 }, (_, idx) => {
		const cellDate = new Date(gridStart.getTime());
		cellDate.setUTCDate(gridStart.getUTCDate() + idx);
		return {
			iso: formatIsoDateUTC(cellDate),
			day: cellDate.getUTCDate(),
			inCurrentMonth: cellDate.getUTCMonth() === monthIndex0 && cellDate.getUTCFullYear() === year
		};
	});
}

/**
 * Appends English ordinal suffix to a day of month (e.g. 1 -> "1st", 13 -> "13th").
 */
export function formatOrdinalDay(day: number): string {
	const mod100 = day % 100;
	if (mod100 >= 11 && mod100 <= 13) return `${day}th`;
	switch (day % 10) {
		case 1:
			return `${day}st`;
		case 2:
			return `${day}nd`;
		case 3:
			return `${day}rd`;
		default:
			return `${day}th`;
	}
}

/**
 * Formats YYYY-MM-DD as e.g. "7th Dec" or "13th Dec" in UTC.
 */
export function formatOrdinalDayMonth(isoDate: string): string {
	const d = parseIsoDateUTC(isoDate);
	const day = formatOrdinalDay(d.getUTCDate());
	const month = MONTH_SHORT_LABELS[d.getUTCMonth()];
	return `${day} ${month}`;
}

/**
 * Formats YYYY-MM-DD as e.g. "Sunday, 13th Dec 2026" in UTC.
 */
export function formatFullOrdinalDate(isoDate: string): string {
	const d = parseIsoDateUTC(isoDate);
	const weekday = DAY_FULL_LABELS[getDayOfWeekFromIso(isoDate)];
	return `${weekday}, ${formatOrdinalDayMonth(isoDate)} ${d.getUTCFullYear()}`;
}

export function formatWeekRange(mondayIso: string): string {
	const sundayIso = addDaysIso(mondayIso, 6);
	return `${formatOrdinalDayMonth(mondayIso)} - ${formatOrdinalDayMonth(sundayIso)}`;
}

/**
 * Formats HH:MM:SS or HH:MM into clean 12-hour or 24-hour display e.g. "09:30 AM".
 */
export function formatTimeShort(timeStr: string | null | undefined): string {
	if (!timeStr) return '';
	const parts = timeStr.split(':');
	if (parts.length < 2) return timeStr;
	const hours = Number(parts[0]);
	const minutes = parts[1];
	if (Number.isNaN(hours)) return timeStr;
	const suffix = hours >= 12 ? 'PM' : 'AM';
	const hour12 = hours % 12 === 0 ? 12 : hours % 12;
	return `${hour12}:${minutes} ${suffix}`;
}

/**
 * Formats an ISO timestamp into "DD-MM-YYYY" or "DD-MM-YYYY, h:mm AM/PM".
 */
export function formatTimestampDDMMYYYY(
	isoTimestamp: string | null | undefined,
	options: { timeZone?: string; includeTime?: boolean } = {}
): string {
	if (!isoTimestamp) return '—';
	const date = new Date(isoTimestamp);
	if (Number.isNaN(date.getTime())) return '—';

	const parts = new Intl.DateTimeFormat('en-GB', {
		...(options.timeZone ? { timeZone: options.timeZone } : {}),
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
		hour: '2-digit',
		minute: '2-digit',
		hour12: false
	}).formatToParts(date);

	const get = (type: Intl.DateTimeFormatPartTypes) =>
		parts.find((part) => part.type === type)?.value ?? '';
	const datePart = `${get('day')}-${get('month')}-${get('year')}`;
	if (options.includeTime === false) return datePart;

	const hour = get('hour');
	const minute = get('minute');
	return `${datePart}, ${formatTimeShort(`${hour}:${minute}`)}`;
}

/**
 * Returns today's YYYY-MM-DD string for a given IANA timezone (defaults to Asia/Kolkata for NIT Trichy).
 */
export function getTodayIso(timeZone = 'Asia/Kolkata'): string {
	try {
		return new Intl.DateTimeFormat('en-CA', {
			timeZone,
			year: 'numeric',
			month: '2-digit',
			day: '2-digit'
		}).format(new Date());
	} catch {
		return new Intl.DateTimeFormat('en-CA', {
			timeZone: 'Asia/Kolkata',
			year: 'numeric',
			month: '2-digit',
			day: '2-digit'
		}).format(new Date());
	}
}

export interface CourseDaySummary {
	day: DayOfWeek;
	label: string;
	count: number;
}

/**
 * Counts REPEATING schedule slots per weekday in Mon–Sun order (ignoring AD_HOC / dayless slots).
 */
export function summarizeCourseScheduleDays(
	schedules: readonly { scheduleType: string; day: DayOfWeek | null }[]
): CourseDaySummary[] {
	const counts = new Map<DayOfWeek, number>();
	for (const s of schedules) {
		if (s.scheduleType !== 'REPEATING' || !s.day) continue;
		counts.set(s.day, (counts.get(s.day) ?? 0) + 1);
	}
	return DAYS_ORDER.filter((day) => counts.has(day)).map((day) => ({
		day,
		label: DAY_LABELS[day],
		count: counts.get(day)!
	}));
}
