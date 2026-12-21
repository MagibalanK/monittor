package com.monittor.app

import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

data class LocationFix(
    val latitude: Double,
    val longitude: Double,
    val accuracyMeters: Float,
    val ageMs: Long
)

interface AutoAttendanceStorePort {
    fun loadPlan(): AutoAttendancePlan?
    fun getSlotState(slotKey: String): SlotStateRecord?
    fun recordProbeOutcome(
        slotKey: String,
        outcome: FixOutcome,
        probeTimeMs: Long,
        resolvedStatus: String? = null
    ): SlotStateRecord
    fun markSlotResolved(slotKey: String, status: String)
    fun enqueuePendingMark(slot: PlannedSlot, status: String, zoneName: String?)
    fun insertProbeLog(
        scheduleId: String,
        courseName: String,
        zoneName: String?,
        outcome: String,
        distanceMeters: Double?,
        accuracyMeters: Double?,
        note: String?
    )
}

interface LocationFixPort {
    fun hasPermission(): Boolean
    suspend fun fetchFix(highAccuracy: Boolean): LocationFix?
}

interface SlotAlarmPort {
    fun cancelSlotAlarms(slotKey: String)
}

interface NotificationPort {
    fun notifyUnverified(slot: PlannedSlot)
}

interface ClockPort {
    fun nowMs(): Long
}

data class SlotAlarmPlan(
    val slot: PlannedSlot,
    val probeTriggersMs: List<Long>,
    val immediateProbeAtMs: Long?,
    val finalizeAtMs: Long
)

data class ScheduleDecision(
    val slotKeysToCancel: Set<String>,
    val slotPlans: List<SlotAlarmPlan>,
    val activeZoneIds: Set<String>
)

/**
 * Pure Kotlin orchestration engine for Auto-Attendance scheduling, probe deduplication,
 * accuracy escalation, immediate Present resolution, and class-end finalization.
 */
class AutoAttendanceEngine(
    private val store: AutoAttendanceStorePort,
    private val location: LocationFixPort,
    private val alarms: SlotAlarmPort,
    private val notifier: NotificationPort,
    private val clock: ClockPort = object : ClockPort {
        override fun nowMs(): Long = System.currentTimeMillis()
    }
) {
    suspend fun processTrigger(mode: String, targetSlotKey: String?): Boolean {
        val plan = store.loadPlan() ?: return false
        if (!plan.enabled || plan.slots.isEmpty()) return false

        val zoneById = plan.zones.associateBy { it.id }
        val nowMs = clock.nowMs()

        val activeSlots = plan.slots.filter { slot ->
            val state = store.getSlotState(slot.slotKey)
            if (state?.resolvedStatus != null) return@filter false
            val window = parseWindowMillis(slot.date, slot.startTime, slot.endTime, plan.timezone)
                ?: return@filter false
            val (startMs, endMs) = window
            if (mode == MODE_FINALIZE && slot.slotKey == targetSlotKey) {
                nowMs >= startMs
            } else {
                nowMs in startMs..(endMs + 2L * 60_000L)
            }
        }

        if (activeSlots.isEmpty()) return false

        val slotsNeedingFix = activeSlots.filter { slot ->
            if (mode == MODE_FINALIZE && slot.slotKey == targetSlotKey) return@filter true
            val lastProbeMs = store.getSlotState(slot.slotKey)?.lastProbeMs ?: 0L
            (nowMs - lastProbeMs) >= PROBE_DEDUP_MS
        }

        val permitted = location.hasPermission()
        var fix: LocationFix? = null
        if (slotsNeedingFix.isNotEmpty() && permitted) {
            fix = location.fetchFix(highAccuracy = false)
            val needsHighAccuracy = fix == null ||
                fix.ageMs > LocationEvaluator.MAX_FIX_AGE_MS ||
                fix.accuracyMeters > HIGH_ACCURACY_THRESHOLD_METERS
            if (needsHighAccuracy) {
                val preciseFix = location.fetchFix(highAccuracy = true)
                if (preciseFix != null && (fix == null || preciseFix.accuracyMeters <= fix.accuracyMeters)) {
                    fix = preciseFix
                }
            }
        }

        var enqueuedAnyMark = false

        for (slot in slotsNeedingFix) {
            val targetZones = slot.zoneIds.mapNotNull { zoneById[it] }
            if (targetZones.isEmpty()) continue

            if (fix == null) {
                store.insertProbeLog(
                    scheduleId = slot.scheduleId,
                    courseName = slot.courseName,
                    zoneName = null,
                    outcome = FixOutcome.INDETERMINATE.name,
                    distanceMeters = null,
                    accuracyMeters = null,
                    note = if (permitted) "No location fix" else "Permission missing"
                )
                continue
            }

            val eval = LocationEvaluator.evaluateFix(
                latitude = fix.latitude,
                longitude = fix.longitude,
                accuracyMeters = fix.accuracyMeters,
                fixAgeMs = fix.ageMs,
                targetZones = targetZones
            )

            store.insertProbeLog(
                scheduleId = slot.scheduleId,
                courseName = slot.courseName,
                zoneName = eval.matchedZone?.name ?: eval.nearestZone?.name,
                outcome = eval.outcome.name,
                distanceMeters = eval.nearestDistanceMeters,
                accuracyMeters = fix.accuracyMeters.toDouble(),
                note = mode
            )

            if (eval.outcome == FixOutcome.INSIDE) {
                store.recordProbeOutcome(slot.slotKey, FixOutcome.INSIDE, nowMs, "ATTENDED")
                alarms.cancelSlotAlarms(slot.slotKey)
                store.enqueuePendingMark(slot, "ATTENDED", eval.matchedZone?.name)
                enqueuedAnyMark = true
            } else {
                store.recordProbeOutcome(slot.slotKey, eval.outcome, nowMs)
            }
        }

        if (mode == MODE_FINALIZE && !targetSlotKey.isNullOrBlank()) {
            val finalizeSlot = activeSlots.firstOrNull { it.slotKey == targetSlotKey }
            if (finalizeSlot != null) {
                val latestState = store.getSlotState(finalizeSlot.slotKey)
                if (latestState?.resolvedStatus == null) {
                    if ((latestState?.insideHits ?: 0) >= 1) {
                        store.markSlotResolved(finalizeSlot.slotKey, "ATTENDED")
                        alarms.cancelSlotAlarms(finalizeSlot.slotKey)
                        store.enqueuePendingMark(finalizeSlot, "ATTENDED", null)
                        enqueuedAnyMark = true
                    } else if (plan.markAbsentOnMiss && (latestState?.outsideHits ?: 0) >= MIN_OUTSIDE_FOR_ABSENT) {
                        store.markSlotResolved(finalizeSlot.slotKey, "ABSENT")
                        store.enqueuePendingMark(finalizeSlot, "ABSENT", null)
                        enqueuedAnyMark = true
                    } else {
                        store.markSlotResolved(finalizeSlot.slotKey, "INDETERMINATE")
                        notifier.notifyUnverified(finalizeSlot)
                    }
                }
            }
        }

        return enqueuedAnyMark
    }

    companion object {
        const val MODE_PROBE = "PROBE"
        const val MODE_FINALIZE = "FINALIZE"
        const val MODE_GEOFENCE = "GEOFENCE"
        const val PROBE_FRACTIONS = 5
        private val PROBE_FRACTION_STEPS = doubleArrayOf(0.10, 0.30, 0.50, 0.70, 0.90)
        private const val FINALIZE_GRACE_MS = 3L * 60L * 1000L
        private const val STALE_WINDOW_GRACE_MS = 30L * 60L * 1000L
        private const val PROBE_DEDUP_MS = 55_000L
        private const val MIN_OUTSIDE_FOR_ABSENT = 2
        private const val HIGH_ACCURACY_THRESHOLD_METERS = 75f

        fun parseWindowMillis(
            dateIso: String,
            startHm: String,
            endHm: String,
            timezoneId: String = AutoAttendancePlan.DEFAULT_TIMEZONE
        ): Pair<Long, Long>? {
            return try {
                val tz = resolveTimeZone(timezoneId)
                val fmt = SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.US).apply {
                    isLenient = false
                    timeZone = tz
                }
                val start = fmt.parse("$dateIso $startHm")?.time ?: return null
                val end = fmt.parse("$dateIso $endHm")?.time ?: return null
                if (end <= start) return null
                start to end
            } catch (_: Exception) {
                null
            }
        }

        fun formatTodayIso(
            nowMs: Long,
            timezoneId: String = AutoAttendancePlan.DEFAULT_TIMEZONE
        ): String {
            val fmt = SimpleDateFormat("yyyy-MM-dd", Locale.US).apply {
                timeZone = resolveTimeZone(timezoneId)
            }
            return fmt.format(Date(nowMs))
        }

        private fun resolveTimeZone(rawId: String?): TimeZone {
            val id = rawId?.trim().orEmpty()
            return if (id.isNotEmpty()) TimeZone.getTimeZone(id) else TimeZone.getTimeZone(AutoAttendancePlan.DEFAULT_TIMEZONE)
        }

        fun computeSchedulePlan(
            plan: AutoAttendancePlan?,
            getSlotState: (slotKey: String) -> SlotStateRecord?,
            nowMs: Long,
            previousSlotKeys: Set<String>
        ): ScheduleDecision {
            if (plan == null || !plan.enabled || plan.slots.isEmpty()) {
                return ScheduleDecision(
                    slotKeysToCancel = previousSlotKeys,
                    slotPlans = emptyList(),
                    activeZoneIds = emptySet()
                )
            }

            val slotPlans = mutableListOf<SlotAlarmPlan>()
            val activeZoneIds = mutableSetOf<String>()
            val keptSlotKeys = mutableSetOf<String>()

            for (slot in plan.slots) {
                val state = getSlotState(slot.slotKey)
                if (state?.resolvedStatus != null) continue

                val window = parseWindowMillis(slot.date, slot.startTime, slot.endTime, plan.timezone)
                    ?: continue
                val (startMs, endMs) = window
                val finalizeMs = endMs + FINALIZE_GRACE_MS
                if (nowMs > finalizeMs + STALE_WINDOW_GRACE_MS) continue

                keptSlotKeys.add(slot.slotKey)
                activeZoneIds.addAll(slot.zoneIds)

                val duration = endMs - startMs
                val probeTriggers = buildList {
                    for (i in 0 until PROBE_FRACTIONS) {
                        val triggerAt = startMs + (duration * PROBE_FRACTION_STEPS[i]).toLong()
                        if (triggerAt > nowMs) add(triggerAt)
                    }
                }

                val needsImmediate = nowMs in startMs..endMs &&
                    (probeTriggers.isEmpty() || (nowMs - (state?.lastProbeMs ?: 0L)) > 3L * 60_000L)

                slotPlans.add(
                    SlotAlarmPlan(
                        slot = slot,
                        probeTriggersMs = probeTriggers,
                        immediateProbeAtMs = if (needsImmediate) nowMs + 5_000L else null,
                        finalizeAtMs = maxOf(finalizeMs, nowMs + 10_000L)
                    )
                )
            }

            return ScheduleDecision(
                slotKeysToCancel = previousSlotKeys - keptSlotKeys,
                slotPlans = slotPlans,
                activeZoneIds = activeZoneIds
            )
        }
    }
}
