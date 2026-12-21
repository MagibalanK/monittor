package com.monittor.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

class TodayWidgetModelsTest {
    @Test
    fun `round-trips snapshot JSON and toggles attendance status cleanly`() {
        val original = TodayWidgetSnapshot(
            todayIso = "2026-12-20",
            semesterName = "Winter 26-27",
            updatedAtMs = 123456L,
            slots = listOf(
                TodayWidgetSlot(
                    scheduleId = "s1",
                    date = "2026-12-20",
                    courseName = "Mathematics",
                    courseIcon = "calculator",
                    courseColor = "#93C5FD",
                    startTime = "09:00",
                    endTime = "09:50",
                    status = TodayWidgetSnapshot.STATUS_UNMARKED,
                    locked = false
                )
            )
        )

        val parsed = TodayWidgetSnapshot.fromJson(original.toJson())
        assertNotNull(parsed)
        assertEquals(original, parsed)

        assertEquals(
            TodayWidgetSnapshot.STATUS_ATTENDED,
            TodayWidgetSnapshot.resolveToggleStatus("UNMARKED", "ATTENDED")
        )
        assertEquals(
            TodayWidgetSnapshot.STATUS_UNMARKED,
            TodayWidgetSnapshot.resolveToggleStatus("ATTENDED", "ATTENDED")
        )
        assertEquals(
            TodayWidgetSnapshot.STATUS_ABSENT,
            TodayWidgetSnapshot.resolveToggleStatus("ATTENDED", "ABSENT")
        )
        assertEquals("09:00 – 09:50", TodayWidgetSnapshot.formatTimeRange("09:00", "09:50"))
        assertEquals("Sun, 20 Dec", TodayWidgetSnapshot.formatShortDateLabel("2026-12-20"))
    }

    @Test
    fun `builds snapshot from bootstrap JSON respecting hidden courses weekends and shared locks`() {
        val json = """
            {
              "user": { "excludeWeekends": true },
              "dashboard": {
                "todayIso": "2026-12-21",
                "activeSemesterId": "sem1",
                "semesters": [
                  {
                    "id": "sem1",
                    "name": "Winter",
                    "isShared": true,
                    "isOwner": false,
                    "isAdmin": false,
                    "allowedCourseIds": []
                  }
                ],
                "rawCourses": [
                  {
                    "id": "c1",
                    "name": "Physics",
                    "iconSvg": "atom",
                    "color": "#FDA4AF",
                    "hidden": false,
                    "canEditShared": false,
                    "schedules": [
                      { "id": "sch1", "scheduleType": "REPEATING", "day": "MON", "startTime": "10:00:00", "endTime": "10:50:00" }
                    ]
                  },
                  {
                    "id": "c2",
                    "name": "Hidden Course",
                    "hidden": true,
                    "schedules": [
                      { "id": "sch2", "scheduleType": "REPEATING", "day": "MON", "startTime": "09:00", "endTime": "09:50" }
                    ]
                  },
                  {
                    "id": "c3",
                    "name": "Cancelled Class",
                    "iconSvg": "flask-conical",
                    "color": "#FDE047",
                    "hidden": false,
                    "canEditShared": false,
                    "schedules": [
                      { "id": "sch3", "scheduleType": "REPEATING", "day": "MON", "startTime": "08:00", "endTime": "08:50" }
                    ]
                  }
                ],
                "records": [
                  { "scheduleId": "sch1", "date": "2026-12-21", "status": "ATTENDED" }
                ],
                "sharedCancellations": [
                  { "scheduleId": "sch3", "date": "2026-12-21" }
                ]
              }
            }
        """.trimIndent()

        val snapshot = TodayWidgetSnapshot.fromBootstrapJson(json, "2026-12-21", nowMs = 999L)
        assertNotNull(snapshot)
        assertEquals("Winter", snapshot!!.semesterName)
        assertEquals(2, snapshot.slots.size)

        val first = snapshot.slots[0]
        assertEquals("Cancelled Class", first.courseName)
        assertEquals(TodayWidgetSnapshot.STATUS_CANCELLED, first.status)
        assertTrue(first.locked)
        assertEquals("flask-conical", first.courseIcon)
        assertEquals("#FDE047", first.courseColor)

        val second = snapshot.slots[1]
        assertEquals("Physics", second.courseName)
        assertEquals(TodayWidgetSnapshot.STATUS_ATTENDED, second.status)
        assertFalse(second.locked)
    }

    @Test
    fun `resolves widget theme colors for light graphite midnight and obsidian`() {
        val light = ThemeSplashPrefs.resolveWidgetColors("light", "obsidian", true)
        assertFalse(light.isDark)
        assertEquals(0xFFFBFBFD.toInt(), light.canvasBg)

        val graphite = ThemeSplashPrefs.resolveWidgetColors("dark", "graphite", false)
        assertTrue(graphite.isDark)
        assertEquals(0xFF151515.toInt(), graphite.canvasBg)

        val midnight = ThemeSplashPrefs.resolveWidgetColors("dark", "midnight", false)
        assertEquals(0xFF13161F.toInt(), midnight.canvasBg)

        val obsidian = ThemeSplashPrefs.resolveWidgetColors("dark", "obsidian", false)
        assertEquals(0xFF000000.toInt(), obsidian.canvasBg)
    }
}
