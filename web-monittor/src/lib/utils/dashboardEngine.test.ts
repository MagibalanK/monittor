import { describe, expect, it } from 'vitest';
import { computeDashboardView, resolveDefaultWeekAnchorIso } from './dashboardEngine';

describe('computeDashboardView', () => {
	const semester = {
		id: 'sem-1',
		name: 'Odd 2026',
		startDate: '2026-08-01',
		endDate: '2026-12-15'
	};

	const rawCourses = [
		{
			id: 'c-1',
			semesterId: 'sem-1',
			name: 'OS',
			color: '#86EFAC',
			iconSvg: 'cpu',
			threshold: 75,
			odIsPresent: true,
			schedules: [
				{
					id: 's-mon',
					courseId: 'c-1',
					scheduleType: 'REPEATING' as const,
					day: 'MON' as const,
					specificDate: null,
					startTime: '09:00',
					endTime: '09:50'
				},
				{
					id: 's-wed',
					courseId: 'c-1',
					scheduleType: 'REPEATING' as const,
					day: 'WED' as const,
					specificDate: null,
					startTime: '10:00',
					endTime: '10:50'
				},
				{
					id: 's-sat-comp',
					courseId: 'c-1',
					scheduleType: 'AD_HOC' as const,
					day: null,
					specificDate: '2026-11-28',
					startTime: '14:00',
					endTime: '15:00'
				}
			]
		}
	];

	it('generates sparse NO_DATA slots and reveals Saturday only when an AD_HOC comp exists', () => {
		const view = computeDashboardView({
			activeSemester: semester,
			rawCourses,
			records: [
				{
					courseId: 'c-1',
					scheduleId: 's-mon',
					date: '2026-11-23',
					status: 'ATTENDED',
					updatedAt: '2026-11-23T09:00:00Z'
				}
			],
			todayIso: '2026-11-25',
			weekAnchorIso: '2026-11-25',
			excludeWeekends: true
		});

		expect(view.weekColumns.map((c) => c.day)).toEqual(['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT']);
		expect(view.todayClasses).toHaveLength(1);
		expect(view.todayClasses[0].status).toBe('NO_DATA');
		expect(view.courses[0].stats.percentage).toBe(100);
		expect(view.timetableSlots['c-1:2026-11-28'][0].scheduleType).toBe('AD_HOC');
	});

	it('recomputes stats and today classes instantly when excludeWeekends or records change', () => {
		const view = computeDashboardView({
			activeSemester: semester,
			rawCourses,
			records: [
				{
					courseId: 'c-1',
					scheduleId: 's-mon',
					date: '2026-11-23',
					status: 'ATTENDED',
					updatedAt: '2026-11-23T09:00:00Z'
				},
				{
					courseId: 'c-1',
					scheduleId: 's-wed',
					date: '2026-11-25',
					status: 'ABSENT',
					updatedAt: '2026-11-25T10:00:00Z'
				}
			],
			todayIso: '2026-11-25',
			weekAnchorIso: '2026-11-25',
			excludeWeekends: false
		});

		expect(view.weekColumns.map((c) => c.day)).toEqual([
			'MON',
			'TUE',
			'WED',
			'THU',
			'FRI',
			'SAT',
			'SUN'
		]);
		expect(view.todayClasses[0].status).toBe('ABSENT');
		expect(view.globalStats.percentage).toBe(50);
	});

	it('attaches class notes to matching slots and ignores notes for missing schedules', () => {
		const view = computeDashboardView({
			activeSemester: semester,
			rawCourses,
			records: [],
			notes: [
				{
					courseId: 'c-1',
					scheduleId: 's-wed',
					date: '2026-11-25',
					note: 'Quiz on deadlocks',
					updatedAt: '2026-11-25T08:00:00Z'
				},
				{
					courseId: 'c-1',
					scheduleId: 's-deleted',
					date: '2026-11-25',
					note: 'Stale note',
					updatedAt: '2026-11-25T08:00:00Z'
				}
			],
			todayIso: '2026-11-25',
			weekAnchorIso: '2026-11-25',
			excludeWeekends: true
		});

		expect(view.todayClasses[0].status).toBe('NO_DATA');
		expect(view.todayClasses[0].note).toBe('Quiz on deadlocks');
		expect(view.timetableSlots['c-1:2026-11-25'][0].note).toBe('Quiz on deadlocks');
		expect(view.timetableSlots['c-1:2026-11-23'][0].note).toBeNull();
	});

	it('maps day notes by date and reveals a weekend column when a weekend has a day note', () => {
		const view = computeDashboardView({
			activeSemester: semester,
			rawCourses,
			records: [],
			dayNotes: [
				{
					semesterId: 'sem-1',
					date: '2026-11-29',
					note: 'Hackathon prep',
					updatedAt: '2026-11-29T08:00:00Z'
				},
				{
					semesterId: 'other-sem',
					date: '2026-11-24',
					note: 'Wrong semester note',
					updatedAt: '2026-11-24T08:00:00Z'
				}
			],
			todayIso: '2026-11-25',
			weekAnchorIso: '2026-11-25',
			excludeWeekends: true
		});

		expect(view.dayNotesByDate).toEqual({ '2026-11-29': 'Hackathon prep' });
		expect(view.weekColumns.map((c) => c.day)).toEqual(['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN']);
	});

	it('caps course stats, timelines, and globalStats at cutoffDate while keeping todayClasses and timetableSlots intact', () => {
		const baseParams = {
			activeSemester: semester,
			rawCourses,
			records: [
				{
					courseId: 'c-1',
					scheduleId: 's-mon',
					date: '2026-11-23',
					status: 'ATTENDED' as const,
					updatedAt: '2026-11-23T09:00:00Z'
				},
				{
					courseId: 'c-1',
					scheduleId: 's-wed',
					date: '2026-11-25',
					status: 'ABSENT' as const,
					updatedAt: '2026-11-25T10:00:00Z'
				},
				{
					courseId: 'c-1',
					scheduleId: 's-sat-comp',
					date: '2026-11-28',
					status: 'OD' as const,
					updatedAt: '2026-11-28T14:00:00Z'
				}
			],
			todayIso: '2026-11-25',
			weekAnchorIso: '2026-11-25',
			excludeWeekends: true
		};

		// Before first record: 0 conducted, but timetable and today remain intact
		const beforeAny = computeDashboardView({ ...baseParams, cutoffDate: '2026-11-22' });
		expect(beforeAny.globalStats).toEqual({ totalPresent: 0, totalConducted: 0, percentage: 0 });
		expect(beforeAny.courses[0].timeline).toEqual([]);
		expect(beforeAny.todayClasses[0].status).toBe('ABSENT');
		expect(beforeAny.timetableSlots['c-1:2026-11-25'][0].status).toBe('ABSENT');

		// Inclusive on Mon 2026-11-23, disregards Wed 25 and Sat 28 in stats/timeline
		const upToMon = computeDashboardView({ ...baseParams, cutoffDate: '2026-11-23' });
		expect(upToMon.globalStats).toEqual({ totalPresent: 1, totalConducted: 1, percentage: 100 });
		expect(upToMon.courses[0].stats.absent).toBe(0);
		expect(upToMon.courses[0].stats.od).toBe(0);
		expect(upToMon.courses[0].timeline).toHaveLength(1);
		expect(upToMon.courses[0].timeline[0].date).toBe('2026-11-23');
		expect(upToMon.todayClasses[0].status).toBe('ABSENT');
		expect(upToMon.timetableSlots['c-1:2026-11-28'][0].status).toBe('OD');

		// Up to Wed 2026-11-25: includes Mon + Wed, excludes Sat OD
		const upToWed = computeDashboardView({ ...baseParams, cutoffDate: '2026-11-25' });
		expect(upToWed.globalStats).toEqual({ totalPresent: 1, totalConducted: 2, percentage: 50 });
		expect(upToWed.courses[0].timeline.map((p) => p.date)).toEqual(['2026-11-23', '2026-11-25']);
	});

	it('excludes hidden courses from stats, todayClasses, and timetableSlots and enforces sharedCancellations for non-editors', () => {
		const hiddenCourse = {
			...rawCourses[0],
			id: 'c-hidden',
			hidden: true,
			schedules: [
				{
					...rawCourses[0].schedules[0],
					id: 's-hidden-mon',
					courseId: 'c-hidden'
				}
			]
		};

		const view = computeDashboardView({
			activeSemester: { ...semester, isShared: true, isOwner: false, isAdmin: false },
			rawCourses: [...rawCourses, hiddenCourse],
			records: [
				{
					courseId: 'c-1',
					scheduleId: 's-mon',
					date: '2026-11-23',
					status: 'ATTENDED',
					updatedAt: '2026-11-23T09:00:00Z'
				},
				{
					courseId: 'c-1',
					scheduleId: 's-wed',
					date: '2026-11-25',
					status: 'CANCELLED',
					clearedOverride: true,
					updatedAt: '2026-11-25T10:00:00Z'
				}
			],
			sharedCancellations: [
				// Non-editor cannot override shared cancellation with ATTENDED
				{
					courseId: 'c-1',
					scheduleId: 's-mon',
					date: '2026-11-23',
					updatedAt: '2026-11-23T08:00:00Z'
				},
				// Legacy clearedOverride marker cannot suppress shared cancellation
				{
					courseId: 'c-1',
					scheduleId: 's-wed',
					date: '2026-11-25',
					updatedAt: '2026-11-25T08:00:00Z'
				},
				// Unoverridden -> shows CANCELLED
				{
					courseId: 'c-1',
					scheduleId: 's-sat-comp',
					date: '2026-11-28',
					updatedAt: '2026-11-28T08:00:00Z'
				}
			],
			todayIso: '2026-11-25',
			weekAnchorIso: '2026-11-25',
			excludeWeekends: true
		});

		expect(view.courses.map((c) => c.id)).toEqual(['c-1']);
		expect(view.timetableSlots['c-hidden:2026-11-23']).toBeUndefined();
		expect(view.timetableSlots['c-1:2026-11-23'][0].status).toBe('CANCELLED');
		expect(view.timetableSlots['c-1:2026-11-25'][0].status).toBe('CANCELLED');
		expect(view.timetableSlots['c-1:2026-11-28'][0].status).toBe('CANCELLED');
		expect(view.globalStats).toEqual({ totalPresent: 0, totalConducted: 0, percentage: 0 });
	});

	it('temporarily reveals SAT and SUN columns via showTimetableWeekends without altering timeline or todayClasses', () => {
		const satRepeatingCourse = {
			...rawCourses[0],
			schedules: [
				rawCourses[0].schedules[0],
				{
					id: 's-sat-repeat',
					courseId: 'c-1',
					scheduleType: 'REPEATING' as const,
					day: 'SAT' as const,
					specificDate: null,
					startTime: '11:00',
					endTime: '12:00'
				}
			]
		};

		const view = computeDashboardView({
			activeSemester: semester,
			rawCourses: [satRepeatingCourse],
			records: [
				{
					courseId: 'c-1',
					scheduleId: 's-mon',
					date: '2026-11-23',
					status: 'ATTENDED',
					updatedAt: '2026-11-23T09:00:00Z'
				},
				{
					courseId: 'c-1',
					scheduleId: 's-sat-repeat',
					date: '2026-11-28',
					status: 'ABSENT',
					updatedAt: '2026-11-28T11:00:00Z'
				}
			],
			todayIso: '2026-11-28',
			weekAnchorIso: '2026-11-25',
			excludeWeekends: true,
			showTimetableWeekends: true
		});

		expect(view.weekColumns.map((c) => c.day)).toEqual([
			'MON',
			'TUE',
			'WED',
			'THU',
			'FRI',
			'SAT',
			'SUN'
		]);
		expect(view.timetableSlots['c-1:2026-11-28'][0].status).toBe('ABSENT');
		expect(view.todayClasses).toEqual([]);
		expect(view.courses[0].timeline.map((p) => p.date)).toEqual(['2026-11-23']);
	});
});

describe('resolveDefaultWeekAnchorIso', () => {
	const oldSemester = {
		id: 'sem-old',
		name: 'Even 2026',
		startDate: '2026-01-05',
		endDate: '2026-05-15'
	};

	const rawCourses = [
		{
			id: 'c-1',
			semesterId: 'sem-old',
			name: 'OS',
			color: '#86EFAC',
			iconSvg: 'cpu',
			threshold: 75,
			odIsPresent: true,
			schedules: [
				{
					id: 's-mon',
					courseId: 'c-1',
					scheduleType: 'REPEATING' as const,
					day: 'MON' as const,
					specificDate: null,
					startTime: '09:00',
					endTime: '09:50'
				},
				{
					id: 's-comp',
					courseId: 'c-1',
					scheduleType: 'AD_HOC' as const,
					day: null,
					specificDate: '2026-05-08',
					startTime: '14:00',
					endTime: '15:00'
				}
			]
		}
	];

	it('anchors current, future, or missing semesters to todayIso week', () => {
		expect(
			resolveDefaultWeekAnchorIso({
				activeSemester: null,
				rawCourses: [],
				records: [],
				todayIso: '2026-12-02'
			})
		).toBe('2026-11-30');

		expect(
			resolveDefaultWeekAnchorIso({
				activeSemester: {
					id: 'sem-cur',
					name: 'Odd 2026',
					startDate: '2026-08-01',
					endDate: '2026-12-15'
				},
				rawCourses,
				records: [
					{
						courseId: 'c-1',
						scheduleId: 's-mon',
						date: '2026-08-10',
						status: 'ATTENDED',
						updatedAt: '2026-08-10T09:00:00Z'
					}
				],
				todayIso: '2026-12-02'
			})
		).toBe('2026-11-30');
	});

	it('anchors an ended semester to the latest live entry week, ignoring orphaned or blank entries', () => {
		expect(
			resolveDefaultWeekAnchorIso({
				activeSemester: oldSemester,
				rawCourses: [
					{
						...rawCourses[0],
						schedules: [rawCourses[0].schedules[0]]
					}
				],
				records: [
					{
						courseId: 'c-1',
						scheduleId: 's-mon',
						date: '2026-04-20',
						status: 'ATTENDED',
						updatedAt: '2026-04-20T09:00:00Z'
					},
					{
						courseId: 'c-1',
						scheduleId: 's-deleted',
						date: '2026-05-11',
						status: 'ATTENDED',
						updatedAt: '2026-05-11T09:00:00Z'
					}
				],
				notes: [
					{
						courseId: 'c-1',
						scheduleId: 's-mon',
						date: '2026-05-04',
						note: 'Revision class',
						updatedAt: '2026-05-04T09:00:00Z'
					},
					{
						courseId: 'c-1',
						scheduleId: 's-mon',
						date: '2026-05-12',
						note: '   ',
						updatedAt: '2026-05-12T09:00:00Z'
					}
				],
				dayNotes: [
					{
						semesterId: 'sem-other',
						date: '2026-05-14',
						note: 'Wrong semester',
						updatedAt: '2026-05-14T09:00:00Z'
					}
				],
				todayIso: '2026-12-02'
			})
		).toBe('2026-05-04');

		// An AD_HOC comp class or non-empty day note in the active old semester can advance the week further.
		expect(
			resolveDefaultWeekAnchorIso({
				activeSemester: oldSemester,
				rawCourses,
				records: [],
				dayNotes: [
					{
						semesterId: 'sem-old',
						date: '2026-05-09',
						note: 'Final practical',
						updatedAt: '2026-05-09T09:00:00Z'
					}
				],
				todayIso: '2026-12-02'
			})
		).toBe('2026-05-04');
	});

	it('falls back to the semester endDate week when an ended semester has no dated entries', () => {
		expect(
			resolveDefaultWeekAnchorIso({
				activeSemester: oldSemester,
				rawCourses: [
					{
						...rawCourses[0],
						schedules: [rawCourses[0].schedules[0]]
					}
				],
				records: [],
				notes: [],
				dayNotes: [],
				todayIso: '2026-12-02'
			})
		).toBe('2026-05-11');
	});
});

describe('thisWeekStats', () => {
	it('counts only conducted classes in the current week and excludes cancelled, unmarked, and other weeks', () => {
		const sem = {
			id: 'sem-1',
			name: 'Odd 2026',
			startDate: '2026-08-01',
			endDate: '2026-12-30'
		};
		const c1 = {
			id: 'c-1',
			semesterId: 'sem-1',
			name: 'OS',
			color: '#86EFAC',
			iconSvg: 'cpu',
			threshold: 75,
			odIsPresent: true,
			schedules: [
				{
					id: 's-mon',
					courseId: 'c-1',
					scheduleType: 'REPEATING' as const,
					day: 'MON' as const,
					specificDate: null,
					startTime: '09:00',
					endTime: '09:50'
				},
				{
					id: 's-tue',
					courseId: 'c-1',
					scheduleType: 'REPEATING' as const,
					day: 'TUE' as const,
					specificDate: null,
					startTime: '09:00',
					endTime: '09:50'
				},
				{
					id: 's-wed',
					courseId: 'c-1',
					scheduleType: 'REPEATING' as const,
					day: 'WED' as const,
					specificDate: null,
					startTime: '09:00',
					endTime: '09:50'
				},
				{
					id: 's-thu',
					courseId: 'c-1',
					scheduleType: 'REPEATING' as const,
					day: 'THU' as const,
					specificDate: null,
					startTime: '09:00',
					endTime: '09:50'
				}
			]
		};

		// todayIso is Wednesday 2026-12-02 -> current week is 2026-11-30..2026-12-06
		// weekAnchorIso is shifted to an earlier week to verify thisWeekStats stays on todayIso's week.
		const view = computeDashboardView({
			activeSemester: sem,
			rawCourses: [c1],
			records: [
				{
					courseId: 'c-1',
					scheduleId: 's-mon',
					date: '2026-11-23',
					status: 'ATTENDED',
					updatedAt: '2026-11-23T09:00:00Z'
				},
				{
					courseId: 'c-1',
					scheduleId: 's-mon',
					date: '2026-11-30',
					status: 'ATTENDED',
					updatedAt: '2026-11-30T09:00:00Z'
				},
				{
					courseId: 'c-1',
					scheduleId: 's-tue',
					date: '2026-12-01',
					status: 'ABSENT',
					updatedAt: '2026-12-01T09:00:00Z'
				},
				{
					courseId: 'c-1',
					scheduleId: 's-wed',
					date: '2026-12-02',
					status: 'OD',
					updatedAt: '2026-12-02T09:00:00Z'
				},
				{
					courseId: 'c-1',
					scheduleId: 's-thu',
					date: '2026-12-03',
					status: 'CANCELLED',
					updatedAt: '2026-12-03T09:00:00Z'
				}
			],
			todayIso: '2026-12-02',
			weekAnchorIso: '2026-11-23',
			excludeWeekends: true
		});

		expect(view.thisWeekStats).toEqual({
			conducted: 3,
			attended: 2,
			missed: 1
		});
	});
});
