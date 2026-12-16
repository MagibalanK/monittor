import type {
	AttendanceRecordDTO,
	RawCourseDTO,
	SemesterDTO,
	SharedCancellationDTO
} from '$lib/types';
import {
	calculatePercentage,
	computeCourseStats,
	type BunkResult,
	type CourseCounts,
	type DayOfWeek
} from './calculations';
import { DAY_LABELS, DAYS_ORDER, getDayOfWeekFromIso } from './dates';
import { projectCourseOverrides, resolveEffectiveRecords } from './sharedSemester';

export interface PercentageBin {
	from: number;
	to: number;
	label: string;
	count: number;
	sharePercent: number;
}

export interface WeekdayStat {
	day: DayOfWeek;
	label: string;
	present: number;
	conducted: number;
	percentage: number;
}

export interface SubjectStatsDTO {
	courseId: string;
	name: string;
	color: string;
	iconSvg: string;
	sharedThreshold: number;
	viewerThreshold: number;
	viewerHidden: boolean;
	repeatingSlotCount: number;
	adHocSlotCount: number;
	sharedCancellationCount: number;
	activeStudentCount: number;
	inactiveCount: number;
	average: number;
	median: number;
	minPercentage: number;
	maxPercentage: number;
	stdDev: number;
	aboveThresholdCount: number;
	atRiskCount: number;
	avgConducted: number;
	statusTotals: CourseCounts;
	bunksSummary: {
		comfortableCount: number;
		borderlineCount: number;
		recoveryCount: number;
	};
	bins5: PercentageBin[];
	bins10: PercentageBin[];
	bestDay: WeekdayStat | null;
	worstDay: WeekdayStat | null;
	viewer: {
		percentage: number | null;
		totalPresent: number;
		totalConducted: number;
		attended: number;
		absent: number;
		od: number;
		cancelled: number;
		bunks: BunkResult | null;
		deltaFromAvg: number | null;
		beatsPercent: number | null;
	};
}

export interface SharedSemesterSummaryOption {
	id: string;
	name: string;
	startDate: string;
	endDate: string;
	memberCount: number;
}

export interface SharedSemesterStatsDTO {
	semester: {
		id: string;
		name: string;
		startDate: string;
		endDate: string;
		shareCode: string | null;
		memberCount: number;
		viewerRole: 'OWNER' | 'ADMIN' | 'MEMBER';
	};
	overview: {
		totalMemberCount: number;
		activeMemberCount: number;
		totalMarksLogged: number;
		statusTotals: CourseCounts;
		sharedCancellationCount: number;
		classAverage: number;
		classMedian: number;
		minPercentage: number;
		maxPercentage: number;
		stdDev: number;
		overallGoalThreshold: number;
		aboveOverallGoalCount: number;
		allCoursesSafeCount: number;
		bins5: PercentageBin[];
		bins10: PercentageBin[];
		brackets: {
			high90Plus: number;
			steadyGoalTo90: number;
			nearEdge: number;
			belowGoal: number;
		};
		weekdayBreakdown: WeekdayStat[];
		bestDay: WeekdayStat | null;
		worstDay: WeekdayStat | null;
		highestSubject: { courseId: string; name: string; average: number } | null;
		lowestSubject: { courseId: string; name: string; average: number } | null;
		viewer: {
			percentage: number | null;
			totalPresent: number;
			totalConducted: number;
			deltaFromAvg: number | null;
			beatsPercent: number | null;
			meetingAllThresholds: boolean | null;
		};
	};
	subjects: SubjectStatsDTO[];
}

export interface SharedMemberInput {
	userId: string;
	role: 'OWNER' | 'ADMIN' | 'MEMBER';
	allowedCourseIds: readonly string[];
}

export interface SharedPreferenceInput {
	userId: string;
	courseId: string;
	hidden: boolean;
	customName: string | null;
	customColor: string | null;
	customIconSvg: string | null;
	customThreshold: number | null;
	customOdIsPresent: boolean | null;
}

export interface SharedRecordInput extends AttendanceRecordDTO {
	userId: string;
}

function roundOneDecimal(value: number): number {
	return Math.round(value * 10) / 10;
}

/**
 * Partitions `[0, 100]` attendance percentages into fixed-width bins where the
 * top bucket includes `100%` cleanly (`[95, 100]` or `[90, 100]`).
 */
export function buildPercentageHistogram(
	percentages: readonly number[],
	bucketSize: 5 | 10
): PercentageBin[] {
	const bucketCount = Math.round(100 / bucketSize);
	const counts = new Array<number>(bucketCount).fill(0);

	for (const raw of percentages) {
		if (!Number.isFinite(raw)) continue;
		const clamped = Math.min(100, Math.max(0, raw));
		const idx = Math.min(bucketCount - 1, Math.max(0, Math.floor(clamped / bucketSize)));
		counts[idx] += 1;
	}

	const total = percentages.length;
	return counts.map((count, idx) => {
		const from = idx * bucketSize;
		const to = from + bucketSize;
		return {
			from,
			to,
			label: `${from}–${to}%`,
			count,
			sharePercent: total > 0 ? Math.round((count / total) * 100) : 0
		};
	});
}

export function summarizePercentages(percentages: readonly number[]): {
	average: number;
	median: number;
	min: number;
	max: number;
	stdDev: number;
} {
	if (percentages.length === 0) {
		return { average: 0, median: 0, min: 0, max: 0, stdDev: 0 };
	}

	const sorted = [...percentages].sort((a, b) => a - b);
	const n = sorted.length;
	const sum = sorted.reduce((acc, v) => acc + v, 0);
	const average = roundOneDecimal(sum / n);
	const rawMedian =
		n % 2 === 1 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
	const median = roundOneDecimal(rawMedian);
	const variance = sorted.reduce((acc, v) => acc + (v - sum / n) ** 2, 0) / n;
	const stdDev = roundOneDecimal(Math.sqrt(variance));

	return {
		average,
		median,
		min: roundOneDecimal(sorted[0]),
		max: roundOneDecimal(sorted[n - 1]),
		stdDev
	};
}

export function computeBeatsPercent(
	peerPercentages: readonly number[],
	viewerPercentage: number | null
): number | null {
	if (viewerPercentage === null || peerPercentages.length < 3) return null;
	const totalOthers = peerPercentages.length - 1;
	if (totalOthers <= 0) return null;

	// Subtract 1 self entry matching viewerPercentage (within rounding tolerance) so we compare strictly against other peers
	let excludedSelf = false;
	let strictlyBelow = 0;
	for (const pct of peerPercentages) {
		if (!excludedSelf && Math.abs(pct - viewerPercentage) < 1e-6) {
			excludedSelf = true;
			continue;
		}
		if (pct < viewerPercentage - 1e-6) {
			strictlyBelow += 1;
		}
	}
	return Math.round((strictlyBelow / totalOthers) * 100);
}

function buildWeekdayBreakdown(
	dayTallies: ReadonlyMap<DayOfWeek, { present: number; conducted: number }>
): {
	breakdown: WeekdayStat[];
	bestDay: WeekdayStat | null;
	worstDay: WeekdayStat | null;
} {
	const breakdown: WeekdayStat[] = [];
	let maxConducted = 0;

	for (const day of DAYS_ORDER) {
		const tally = dayTallies.get(day);
		if (!tally || tally.conducted === 0) continue;
		if (tally.conducted > maxConducted) maxConducted = tally.conducted;
		breakdown.push({
			day,
			label: DAY_LABELS[day],
			present: tally.present,
			conducted: tally.conducted,
			percentage: roundOneDecimal(calculatePercentage(tally.present, tally.conducted))
		});
	}

	if (breakdown.length < 2) {
		return { breakdown, bestDay: null, worstDay: null };
	}

	const minSampleThreshold = Math.max(1, Math.floor(maxConducted * 0.15));
	const representative = breakdown.filter((d) => d.conducted >= minSampleThreshold);
	const pool = representative.length >= 2 ? representative : breakdown;

	let bestDay = pool[0];
	let worstDay = pool[0];
	for (const entry of pool) {
		if (
			entry.percentage > bestDay.percentage ||
			(entry.percentage === bestDay.percentage && entry.conducted > bestDay.conducted)
		) {
			bestDay = entry;
		}
		if (
			entry.percentage < worstDay.percentage ||
			(entry.percentage === worstDay.percentage && entry.conducted > worstDay.conducted)
		) {
			worstDay = entry;
		}
	}

	return {
		breakdown,
		bestDay: bestDay.day === worstDay.day && bestDay.percentage === worstDay.percentage ? null : bestDay,
		worstDay: bestDay.day === worstDay.day && bestDay.percentage === worstDay.percentage ? null : worstDay
	};
}

/**
 * Computes anonymized cohort + subject-level statistics for a shared Semester.
 * Peer user identities are consumed only during aggregation and never emitted.
 */
export function computeSharedSemesterStats(params: {
	semester: {
		id: string;
		name: string;
		startDate: string;
		endDate: string;
		shareCode: string | null;
	};
	viewerUserId: string;
	members: readonly SharedMemberInput[];
	baseCourses: readonly RawCourseDTO[];
	preferences: readonly SharedPreferenceInput[];
	records: readonly SharedRecordInput[];
	sharedCancellations: readonly SharedCancellationDTO[];
}): SharedSemesterStatsDTO {
	const {
		semester,
		viewerUserId,
		members,
		baseCourses,
		preferences,
		records,
		sharedCancellations
	} = params;

	const viewerMember = members.find((m) => m.userId === viewerUserId);
	const viewerRole = viewerMember?.role ?? 'MEMBER';

	const prefLookup = new Map<string, SharedPreferenceInput>();
	for (const pref of preferences) {
		prefLookup.set(`${pref.userId}:${pref.courseId}`, pref);
	}

	const recordsByUser = new Map<string, AttendanceRecordDTO[]>();
	for (const rec of records) {
		const list = recordsByUser.get(rec.userId) ?? [];
		list.push(rec);
		recordsByUser.set(rec.userId, list);
	}

	const baseCourseById = new Map(baseCourses.map((b) => [b.id, b]));
	const liveScheduleIds = new Set<string>();
	const cancelsByCourseCount = new Map<string, number>();
	for (const course of baseCourses) {
		for (const sched of course.schedules) {
			liveScheduleIds.add(sched.id);
		}
	}

	let liveSharedCancellationCount = 0;
	for (const sc of sharedCancellations) {
		if (!liveScheduleIds.has(sc.scheduleId)) continue;
		liveSharedCancellationCount += 1;
		cancelsByCourseCount.set(sc.courseId, (cancelsByCourseCount.get(sc.courseId) ?? 0) + 1);
	}

	interface SubjectAccumulator {
		percentages: number[];
		inactiveCount: number;
		conductedSum: number;
		aboveThresholdCount: number;
		atRiskCount: number;
		comfortableCount: number;
		borderlineCount: number;
		recoveryCount: number;
		statusTotals: CourseCounts;
		dayTallies: Map<DayOfWeek, { present: number; conducted: number }>;
		viewerStats: {
			percentage: number | null;
			totalPresent: number;
			totalConducted: number;
			attended: number;
			absent: number;
			od: number;
			cancelled: number;
			bunks: BunkResult | null;
		};
	}

	const subjectAccs = new Map<string, SubjectAccumulator>();
	for (const course of baseCourses) {
		subjectAccs.set(course.id, {
			percentages: [],
			inactiveCount: 0,
			conductedSum: 0,
			aboveThresholdCount: 0,
			atRiskCount: 0,
			comfortableCount: 0,
			borderlineCount: 0,
			recoveryCount: 0,
			statusTotals: { attended: 0, absent: 0, od: 0, cancelled: 0 },
			dayTallies: new Map(),
			viewerStats: {
				percentage: null,
				totalPresent: 0,
				totalConducted: 0,
				attended: 0,
				absent: 0,
				od: 0,
				cancelled: 0,
				bunks: null
			}
		});
	}

	const overallGoalThreshold =
		baseCourses.length > 0
			? Math.round(
					baseCourses.reduce((acc, c) => acc + c.threshold, 0) / baseCourses.length
				)
			: 75;

	const overallPercentages: number[] = [];
	const globalStatusTotals: CourseCounts = { attended: 0, absent: 0, od: 0, cancelled: 0 };
	const globalDayTallies = new Map<DayOfWeek, { present: number; conducted: number }>();
	let aboveOverallGoalCount = 0;
	let allCoursesSafeCount = 0;
	let totalMarksLogged = 0;
	let viewerOverall: {
		percentage: number | null;
		totalPresent: number;
		totalConducted: number;
		meetingAllThresholds: boolean | null;
	} = {
		percentage: null,
		totalPresent: 0,
		totalConducted: 0,
		meetingAllThresholds: null
	};

	for (const member of members) {
		const isOwner = member.role === 'OWNER';
		const isAdmin = member.role === 'ADMIN';
		const allowedSet = new Set(member.allowedCourseIds);

		const semCtx: SemesterDTO = {
			id: semester.id,
			name: semester.name,
			startDate: semester.startDate,
			endDate: semester.endDate,
			isShared: true,
			isOwner,
			isAdmin,
			allowedCourseIds: [...member.allowedCourseIds]
		};

		const memberVisibleCourses: RawCourseDTO[] = [];
		const hiddenCourseIds = new Set<string>();

		for (const base of baseCourses) {
			const pref = prefLookup.get(`${member.userId}:${base.id}`);
			const projected = projectCourseOverrides(
				{
					name: base.name,
					color: base.color,
					iconSvg: base.iconSvg,
					threshold: base.threshold,
					odIsPresent: base.odIsPresent
				},
				pref
			);

			if (projected.hidden) {
				hiddenCourseIds.add(base.id);
				const acc = subjectAccs.get(base.id);
				if (acc) acc.inactiveCount += 1;
				continue;
			}

			memberVisibleCourses.push({
				...base,
				threshold: projected.threshold,
				odIsPresent: projected.odIsPresent,
				canEditShared: isOwner || (isAdmin && allowedSet.has(base.id))
			});
		}

		const effective = resolveEffectiveRecords({
			rawCourses: memberVisibleCourses,
			records: recordsByUser.get(member.userId) ?? [],
			sharedCancellations,
			semester: semCtx
		});

		const effectiveByCourse = new Map<string, AttendanceRecordDTO[]>();
		for (const rec of effective) {
			if (hiddenCourseIds.has(rec.courseId)) continue;
			const list = effectiveByCourse.get(rec.courseId) ?? [];
			list.push(rec);
			effectiveByCourse.set(rec.courseId, list);
		}

		let memberPresent = 0;
		let memberConducted = 0;
		let memberAllThresholdsMet = true;
		let memberHasActiveCourse = false;

		for (const course of memberVisibleCourses) {
			const acc = subjectAccs.get(course.id);
			if (!acc) continue;

			const baseCourse = baseCourseById.get(course.id);
			const sharedThreshold = baseCourse?.threshold ?? course.threshold;
			const courseRecords = effectiveByCourse.get(course.id) ?? [];

			let attended = 0;
			let absent = 0;
			let od = 0;
			let cancelled = 0;

			for (const rec of courseRecords) {
				if (rec.status === 'ATTENDED') attended += 1;
				else if (rec.status === 'ABSENT') absent += 1;
				else if (rec.status === 'OD') od += 1;
				else if (rec.status === 'CANCELLED') cancelled += 1;

				if (rec.status !== 'CANCELLED') {
					const day = getDayOfWeekFromIso(rec.date);
					const presentInc =
						rec.status === 'ATTENDED' || (rec.status === 'OD' && course.odIsPresent) ? 1 : 0;

					const subjTally = acc.dayTallies.get(day) ?? { present: 0, conducted: 0 };
					subjTally.present += presentInc;
					subjTally.conducted += 1;
					acc.dayTallies.set(day, subjTally);

					const globalTally = globalDayTallies.get(day) ?? { present: 0, conducted: 0 };
					globalTally.present += presentInc;
					globalTally.conducted += 1;
					globalDayTallies.set(day, globalTally);
				}
			}

			acc.statusTotals.attended += attended;
			acc.statusTotals.absent += absent;
			acc.statusTotals.od += od;
			acc.statusTotals.cancelled += cancelled;

			globalStatusTotals.attended += attended;
			globalStatusTotals.absent += absent;
			globalStatusTotals.od += od;
			globalStatusTotals.cancelled += cancelled;
			totalMarksLogged += attended + absent + od + cancelled;

			const sharedStats = computeCourseStats(
				{ attended, absent, od, cancelled },
				sharedThreshold,
				course.odIsPresent
			);

			if (member.userId === viewerUserId) {
				const viewerStats = computeCourseStats(
					{ attended, absent, od, cancelled },
					course.threshold,
					course.odIsPresent
				);
				acc.viewerStats = {
					percentage: viewerStats.totalConducted > 0 ? viewerStats.percentage : null,
					totalPresent: viewerStats.totalPresent,
					totalConducted: viewerStats.totalConducted,
					attended,
					absent,
					od,
					cancelled,
					bunks: viewerStats.totalConducted > 0 ? viewerStats.bunks : null
				};
			}

			if (sharedStats.totalConducted === 0) {
				acc.inactiveCount += 1;
				continue;
			}

			memberHasActiveCourse = true;
			memberPresent += sharedStats.totalPresent;
			memberConducted += sharedStats.totalConducted;

			acc.percentages.push(sharedStats.percentage);
			acc.conductedSum += sharedStats.totalConducted;

			if (sharedStats.percentage >= sharedThreshold - 1e-9) {
				acc.aboveThresholdCount += 1;
			} else {
				acc.atRiskCount += 1;
				memberAllThresholdsMet = false;
			}

			if (sharedStats.bunks.type === 'to_recover') {
				acc.recoveryCount += 1;
			} else if (sharedStats.bunks.count >= 2) {
				acc.comfortableCount += 1;
			} else {
				acc.borderlineCount += 1;
			}
		}

		if (memberHasActiveCourse && memberConducted > 0) {
			const pct = calculatePercentage(memberPresent, memberConducted);
			overallPercentages.push(pct);
			if (pct >= overallGoalThreshold - 1e-9) {
				aboveOverallGoalCount += 1;
			}
			if (memberAllThresholdsMet) {
				allCoursesSafeCount += 1;
			}

			if (member.userId === viewerUserId) {
				viewerOverall = {
					percentage: pct,
					totalPresent: memberPresent,
					totalConducted: memberConducted,
					meetingAllThresholds: memberAllThresholdsMet
				};
			}
		} else if (member.userId === viewerUserId) {
			viewerOverall = {
				percentage: null,
				totalPresent: 0,
				totalConducted: 0,
				meetingAllThresholds: null
			};
		}
	}

	const overallSummary = summarizePercentages(overallPercentages);
	const globalDays = buildWeekdayBreakdown(globalDayTallies);

	const brackets = {
		high90Plus: overallPercentages.filter((p) => p >= 90).length,
		steadyGoalTo90: overallPercentages.filter((p) => p >= overallGoalThreshold && p < 90).length,
		nearEdge: overallPercentages.filter(
			(p) => p >= overallGoalThreshold && p < overallGoalThreshold + 5
		).length,
		belowGoal: overallPercentages.filter((p) => p < overallGoalThreshold).length
	};

	const subjects: SubjectStatsDTO[] = baseCourses.map((base) => {
		const viewerPref = prefLookup.get(`${viewerUserId}:${base.id}`);
		const viewerProj = projectCourseOverrides(
			{
				name: base.name,
				color: base.color,
				iconSvg: base.iconSvg,
				threshold: base.threshold,
				odIsPresent: base.odIsPresent
			},
			viewerPref
		);

		const acc = subjectAccs.get(base.id)!;
		const summary = summarizePercentages(acc.percentages);
		const days = buildWeekdayBreakdown(acc.dayTallies);
		const activeCount = acc.percentages.length;

		return {
			courseId: base.id,
			name: viewerProj.name,
			color: viewerProj.color,
			iconSvg: viewerProj.iconSvg,
			sharedThreshold: base.threshold,
			viewerThreshold: viewerProj.threshold,
			viewerHidden: viewerProj.hidden,
			repeatingSlotCount: base.schedules.filter((s) => s.scheduleType === 'REPEATING').length,
			adHocSlotCount: base.schedules.filter((s) => s.scheduleType === 'AD_HOC').length,
			sharedCancellationCount: cancelsByCourseCount.get(base.id) ?? 0,
			activeStudentCount: activeCount,
			inactiveCount: acc.inactiveCount,
			average: summary.average,
			median: summary.median,
			minPercentage: summary.min,
			maxPercentage: summary.max,
			stdDev: summary.stdDev,
			aboveThresholdCount: acc.aboveThresholdCount,
			atRiskCount: acc.atRiskCount,
			avgConducted: activeCount > 0 ? roundOneDecimal(acc.conductedSum / activeCount) : 0,
			statusTotals: acc.statusTotals,
			bunksSummary: {
				comfortableCount: acc.comfortableCount,
				borderlineCount: acc.borderlineCount,
				recoveryCount: acc.recoveryCount
			},
			bins5: buildPercentageHistogram(acc.percentages, 5),
			bins10: buildPercentageHistogram(acc.percentages, 10),
			bestDay: days.bestDay,
			worstDay: days.worstDay,
			viewer: {
				...acc.viewerStats,
				deltaFromAvg:
					acc.viewerStats.percentage !== null && activeCount > 0
						? roundOneDecimal(acc.viewerStats.percentage - summary.average)
						: null,
				beatsPercent: computeBeatsPercent(acc.percentages, acc.viewerStats.percentage)
			}
		};
	});

	const rankedSubjects = subjects
		.filter((s) => !s.viewerHidden && s.activeStudentCount > 0)
		.sort((a, b) => b.average - a.average || a.name.localeCompare(b.name));
	const allRankedFallback =
		rankedSubjects.length > 0
			? rankedSubjects
			: subjects
					.filter((s) => s.activeStudentCount > 0)
					.sort((a, b) => b.average - a.average || a.name.localeCompare(b.name));

	const highestSubject =
		allRankedFallback.length > 0
			? {
					courseId: allRankedFallback[0].courseId,
					name: allRankedFallback[0].name,
					average: allRankedFallback[0].average
				}
			: null;
	const lowestSubject =
		allRankedFallback.length > 1
			? {
					courseId: allRankedFallback[allRankedFallback.length - 1].courseId,
					name: allRankedFallback[allRankedFallback.length - 1].name,
					average: allRankedFallback[allRankedFallback.length - 1].average
				}
			: null;

	return {
		semester: {
			id: semester.id,
			name: semester.name,
			startDate: semester.startDate,
			endDate: semester.endDate,
			shareCode: semester.shareCode,
			memberCount: members.length,
			viewerRole
		},
		overview: {
			totalMemberCount: members.length,
			activeMemberCount: overallPercentages.length,
			totalMarksLogged,
			statusTotals: globalStatusTotals,
			sharedCancellationCount: liveSharedCancellationCount,
			classAverage: overallSummary.average,
			classMedian: overallSummary.median,
			minPercentage: overallSummary.min,
			maxPercentage: overallSummary.max,
			stdDev: overallSummary.stdDev,
			overallGoalThreshold,
			aboveOverallGoalCount,
			allCoursesSafeCount,
			bins5: buildPercentageHistogram(overallPercentages, 5),
			bins10: buildPercentageHistogram(overallPercentages, 10),
			brackets,
			weekdayBreakdown: globalDays.breakdown,
			bestDay: globalDays.bestDay,
			worstDay: globalDays.worstDay,
			highestSubject,
			lowestSubject,
			viewer: {
				...viewerOverall,
				deltaFromAvg:
					viewerOverall.percentage !== null && overallPercentages.length > 0
						? roundOneDecimal(viewerOverall.percentage - overallSummary.average)
						: null,
				beatsPercent: computeBeatsPercent(overallPercentages, viewerOverall.percentage)
			}
		},
		subjects
	};
}
