package com.monittor.app

import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.TimeZone

class AutoAttendanceEngineTest {
    private val orionZone = LocationZone(
        id = "preset:orion",
        name = "Orion",
        latitude = 10.7597,
        longitude = 78.8108,
        radiusMeters = 100,
        isPreset = true
    )

    private val slot = PlannedSlot(
        scheduleId = "sched-1",
        courseId = "course-1",
        courseName = "OS",
        date = "2026-12-21",
        startTime = "09:00",
        endTime = "09:50",
        zoneIds = listOf("preset:orion")
    )

    private fun plan(
        enabled: Boolean = true,
        markAbsentOnMiss: Boolean = true,
        slots: List<PlannedSlot> = listOf(slot),
        timezone: String = "Asia/Kolkata"
    ) = AutoAttendancePlan(
        enabled = enabled,
        markAbsentOnMiss = markAbsentOnMiss,
        excludeWeekends = true,
        generatedAt = "2026-12-21T03:00:00.000Z",
        zones = listOf(orionZone),
        slots = slots,
        timezone = timezone
    )

    private class FakeStore(var currentPlan: AutoAttendancePlan?) : AutoAttendanceStorePort {
        val states = mutableMapOf<String, SlotStateRecord>()
        val pendingMarks = mutableListOf<Triple<PlannedSlot, String, String?>>()
        val logs = mutableListOf<String>()

        override fun loadPlan(): AutoAttendancePlan? = currentPlan

        override fun getSlotState(slotKey: String): SlotStateRecord? = states[slotKey]

        override fun recordProbeOutcome(
            slotKey: String,
            outcome: FixOutcome,
            probeTimeMs: Long,
            resolvedStatus: String?
        ): SlotStateRecord {
            val prev = states[slotKey]
            val next = SlotStateRecord(
                slotKey = slotKey,
                insideHits = (prev?.insideHits ?: 0) + if (outcome == FixOutcome.INSIDE) 1 else 0,
                outsideHits = (prev?.outsideHits ?: 0) + if (outcome == FixOutcome.OUTSIDE) 1 else 0,
                resolvedStatus = resolvedStatus ?: prev?.resolvedStatus,
                lastProbeMs = probeTimeMs
            )
            states[slotKey] = next
            return next
        }

        override fun markSlotResolved(slotKey: String, status: String) {
            val prev = states[slotKey]
            states[slotKey] = SlotStateRecord(
                slotKey = slotKey,
                insideHits = prev?.insideHits ?: 0,
                outsideHits = prev?.outsideHits ?: 0,
                resolvedStatus = status,
                lastProbeMs = prev?.lastProbeMs ?: 0L
            )
        }

        override fun enqueuePendingMark(slot: PlannedSlot, status: String, zoneName: String?) {
            pendingMarks.add(Triple(slot, status, zoneName))
        }

        override fun insertProbeLog(
            scheduleId: String,
            courseName: String,
            zoneName: String?,
            outcome: String,
            distanceMeters: Double?,
            accuracyMeters: Double?,
            note: String?
        ) {
            logs.add("$outcome:${note.orEmpty()}")
        }
    }

    private fun istMs(date: String, hm: String): Long =
        AutoAttendanceEngine.parseWindowMillis(date, hm, "23:59", "Asia/Kolkata")!!.first

    @Test
    fun insideFixMarksAttendedImmediatelyAndCancelsAlarms() = runBlocking {
        val store = FakeStore(plan())
        val cancelled = mutableListOf<String>()
        var fixCalls = 0
        val now = istMs("2026-12-21", "09:10")
        val engine = AutoAttendanceEngine(
            store = store,
            location = object : LocationFixPort {
                override fun hasPermission() = true
                override suspend fun fetchFix(highAccuracy: Boolean): LocationFix {
                    fixCalls += 1
                    return LocationFix(10.7597, 78.8108, 12f, 2_000L)
                }
            },
            alarms = object : SlotAlarmPort {
                override fun cancelSlotAlarms(slotKey: String) {
                    cancelled.add(slotKey)
                }
            },
            notifier = object : NotificationPort {
                override fun notifyUnverified(slot: PlannedSlot) = Unit
            },
            clock = object : ClockPort {
                override fun nowMs() = now
            }
        )

        val enqueued = engine.processTrigger(AutoAttendanceEngine.MODE_PROBE, slot.slotKey)
        assertTrue(enqueued)
        assertEquals(1, fixCalls)
        assertEquals("ATTENDED", store.states[slot.slotKey]?.resolvedStatus)
        assertEquals(listOf(slot.slotKey), cancelled)
        assertEquals(listOf(Triple(slot, "ATTENDED", "Orion")), store.pendingMarks)
    }

    @Test
    fun probeDeduplicationSkipsFixWithin55Seconds() = runBlocking {
        val store = FakeStore(plan())
        val firstTime = istMs("2026-12-21", "09:10")
        store.states[slot.slotKey] = SlotStateRecord(slot.slotKey, 0, 1, null, firstTime)
        var fixCalls = 0
        val engine = AutoAttendanceEngine(
            store = store,
            location = object : LocationFixPort {
                override fun hasPermission() = true
                override suspend fun fetchFix(highAccuracy: Boolean): LocationFix {
                    fixCalls += 1
                    return LocationFix(10.7597, 78.8108, 10f, 1_000L)
                }
            },
            alarms = object : SlotAlarmPort {
                override fun cancelSlotAlarms(slotKey: String) = Unit
            },
            notifier = object : NotificationPort {
                override fun notifyUnverified(slot: PlannedSlot) = Unit
            },
            clock = object : ClockPort {
                override fun nowMs() = firstTime + 30_000L
            }
        )

        assertFalse(engine.processTrigger(AutoAttendanceEngine.MODE_PROBE, slot.slotKey))
        assertEquals(0, fixCalls)
    }

    @Test
    fun escalatesToHighAccuracyWhenBalancedFixIsCoarse() = runBlocking {
        val store = FakeStore(plan())
        val calls = mutableListOf<Boolean>()
        val engine = AutoAttendanceEngine(
            store = store,
            location = object : LocationFixPort {
                override fun hasPermission() = true
                override suspend fun fetchFix(highAccuracy: Boolean): LocationFix {
                    calls.add(highAccuracy)
                    return if (highAccuracy) {
                        LocationFix(10.7597, 78.8108, 10f, 1_000L)
                    } else {
                        LocationFix(10.7500, 78.8000, 120f, 1_000L)
                    }
                }
            },
            alarms = object : SlotAlarmPort {
                override fun cancelSlotAlarms(slotKey: String) = Unit
            },
            notifier = object : NotificationPort {
                override fun notifyUnverified(slot: PlannedSlot) = Unit
            },
            clock = object : ClockPort {
                override fun nowMs() = istMs("2026-12-21", "09:15")
            }
        )

        assertTrue(engine.processTrigger(AutoAttendanceEngine.MODE_PROBE, slot.slotKey))
        assertEquals(listOf(false, true), calls)
        assertEquals("ATTENDED", store.states[slot.slotKey]?.resolvedStatus)
    }

    @Test
    fun finalizeMarksAbsentOnlyWithTwoOutsideHitsOtherwiseNotifiesUnverified() = runBlocking {
        val outsideFix = LocationFix(10.7700, 78.8200, 15f, 1_000L)
        val finalizeTime = istMs("2026-12-21", "09:53")

        val storeOneOutside = FakeStore(plan())
        val unverified = mutableListOf<String>()
        val engineInsufficient = AutoAttendanceEngine(
            store = storeOneOutside,
            location = object : LocationFixPort {
                override fun hasPermission() = true
                override suspend fun fetchFix(highAccuracy: Boolean) = outsideFix
            },
            alarms = object : SlotAlarmPort {
                override fun cancelSlotAlarms(slotKey: String) = Unit
            },
            notifier = object : NotificationPort {
                override fun notifyUnverified(slot: PlannedSlot) {
                    unverified.add(slot.slotKey)
                }
            },
            clock = object : ClockPort {
                override fun nowMs() = finalizeTime
            }
        )
        assertFalse(engineInsufficient.processTrigger(AutoAttendanceEngine.MODE_FINALIZE, slot.slotKey))
        assertEquals("INDETERMINATE", storeOneOutside.states[slot.slotKey]?.resolvedStatus)
        assertEquals(listOf(slot.slotKey), unverified)

        val storeTwoOutside = FakeStore(plan())
        storeTwoOutside.states[slot.slotKey] = SlotStateRecord(slot.slotKey, 0, 1, null, finalizeTime - 600_000L)
        val engineAbsent = AutoAttendanceEngine(
            store = storeTwoOutside,
            location = object : LocationFixPort {
                override fun hasPermission() = true
                override suspend fun fetchFix(highAccuracy: Boolean) = outsideFix
            },
            alarms = object : SlotAlarmPort {
                override fun cancelSlotAlarms(slotKey: String) = Unit
            },
            notifier = object : NotificationPort {
                override fun notifyUnverified(slot: PlannedSlot) = Unit
            },
            clock = object : ClockPort {
                override fun nowMs() = finalizeTime
            }
        )
        assertTrue(engineAbsent.processTrigger(AutoAttendanceEngine.MODE_FINALIZE, slot.slotKey))
        assertEquals("ABSENT", storeTwoOutside.states[slot.slotKey]?.resolvedStatus)
        assertEquals("ABSENT", storeTwoOutside.pendingMarks.single().second)
    }

    @Test
    fun schedulePlanCancelsRemovedAndResolvedSlotsAndUsesExplicitTimezone() {
        val prevTz = TimeZone.getDefault()
        try {
            TimeZone.setDefault(TimeZone.getTimeZone("UTC"))
            val parsed = AutoAttendancePlan.fromJson(
                """
                {
                  "enabled": true,
                  "markAbsentOnMiss": true,
                  "excludeWeekends": true,
                  "timezone": "Asia/Kolkata",
                  "generatedAt": "2026-12-21T00:00:00.000Z",
                  "zones": [{"id":"preset:orion","name":"Orion","latitude":10.7597,"longitude":78.8108,"radiusMeters":100}],
                  "slots": [{"scheduleId":"sched-1","courseId":"c1","courseName":"OS","date":"2026-12-21","startTime":"09:00","endTime":"09:50","zoneIds":["preset:orion"]}]
                }
                """.trimIndent()
            )
            assertNotNull(parsed)
            assertEquals("Asia/Kolkata", parsed!!.timezone)

            val istWindow = AutoAttendanceEngine.parseWindowMillis("2026-12-21", "09:00", "09:50", parsed.timezone)!!
            val utcWindow = AutoAttendanceEngine.parseWindowMillis("2026-12-21", "09:00", "09:50", "UTC")!!
            // IST is UTC+05:30, so 09:00 IST occurs 330 minutes before 09:00 UTC
            assertEquals(330L * 60_000L, utcWindow.first - istWindow.first)

            val decision = AutoAttendanceEngine.computeSchedulePlan(
                plan = parsed,
                getSlotState = { null },
                nowMs = istWindow.first - 600_000L,
                previousSlotKeys = setOf("sched-1|2026-12-21", "old-sched|2026-12-20")
            )
            assertEquals(setOf("old-sched|2026-12-20"), decision.slotKeysToCancel)
            assertEquals(1, decision.slotPlans.size)
            assertEquals(5, decision.slotPlans.single().probeTriggersMs.size)
            assertEquals(setOf("preset:orion"), decision.activeZoneIds)
        } finally {
            TimeZone.setDefault(prevTz)
        }
    }
}
