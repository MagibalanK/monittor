package com.monittor.app

import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Locale
import java.util.TimeZone

data class TodayWidgetSlot(
    val scheduleId: String,
    val date: String,
    val courseName: String,
    val courseIcon: String,
    val courseColor: String,
    val startTime: String?,
    val endTime: String?,
    val status: String, // ATTENDED | ABSENT | OD | CANCELLED | UNMARKED
    val locked: Boolean
)

data class TodayWidgetSnapshot(
    val todayIso: String,
    val semesterName: String?,
    val updatedAtMs: Long,
    val slots: List<TodayWidgetSlot>
) {
    fun toJson(): String {
        val arr = JSONArray()
        for (slot in slots) {
            arr.put(
                JSONObject().apply {
                    put("scheduleId", slot.scheduleId)
                    put("date", slot.date)
                    put("courseName", slot.courseName)
                    put("courseIcon", slot.courseIcon)
                    put("courseColor", slot.courseColor)
                    if (slot.startTime != null) put("startTime", slot.startTime) else put("startTime", JSONObject.NULL)
                    if (slot.endTime != null) put("endTime", slot.endTime) else put("endTime", JSONObject.NULL)
                    put("status", slot.status)
                    put("locked", slot.locked)
                }
            )
        }
        return JSONObject().apply {
            put("todayIso", todayIso)
            if (semesterName != null) put("semesterName", semesterName) else put("semesterName", JSONObject.NULL)
            put("updatedAtMs", updatedAtMs)
            put("slots", arr)
        }.toString()
    }

    fun withSlotStatus(scheduleId: String, date: String, nextStatus: String): TodayWidgetSnapshot {
        return copy(
            slots = slots.map { slot ->
                if (slot.scheduleId == scheduleId && slot.date == date) {
                    slot.copy(status = nextStatus)
                } else {
                    slot
                }
            }
        )
    }

    companion object {
        const val STATUS_ATTENDED = "ATTENDED"
        const val STATUS_ABSENT = "ABSENT"
        const val STATUS_OD = "OD"
        const val STATUS_CANCELLED = "CANCELLED"
        const val STATUS_UNMARKED = "UNMARKED"

        fun fromJson(raw: String?): TodayWidgetSnapshot? {
            if (raw.isNullOrBlank()) return null
            return try {
                val obj = JSONObject(raw)
                val todayIso = obj.optString("todayIso").takeIf { it.isNotBlank() } ?: return null
                val semesterName = if (obj.isNull("semesterName")) null else obj.optString("semesterName").takeIf { it.isNotBlank() }
                val updatedAtMs = obj.optLong("updatedAtMs", 0L)
                val arr = obj.optJSONArray("slots") ?: JSONArray()
                val slots = buildList {
                    for (i in 0 until arr.length()) {
                        val s = arr.optJSONObject(i) ?: continue
                        val scheduleId = s.optString("scheduleId")
                        val date = s.optString("date")
                        val courseName = s.optString("courseName")
                        if (scheduleId.isBlank() || date.isBlank() || courseName.isBlank()) continue
                        add(
                            TodayWidgetSlot(
                                scheduleId = scheduleId,
                                date = date,
                                courseName = courseName,
                                courseIcon = s.optString("courseIcon").ifBlank { "book-open" },
                                courseColor = s.optString("courseColor").ifBlank { "#86EFAC" },
                                startTime = if (s.isNull("startTime")) null else s.optString("startTime").takeIf { it.isNotBlank() },
                                endTime = if (s.isNull("endTime")) null else s.optString("endTime").takeIf { it.isNotBlank() },
                                status = normalizeStatus(s.optString("status")),
                                locked = s.optBoolean("locked", false)
                            )
                        )
                    }
                }
                TodayWidgetSnapshot(
                    todayIso = todayIso,
                    semesterName = semesterName,
                    updatedAtMs = updatedAtMs,
                    slots = slots
                )
            } catch (_: Exception) {
                null
            }
        }

        fun normalizeStatus(raw: String?): String = when (raw?.trim()?.uppercase(Locale.US)) {
            STATUS_ATTENDED -> STATUS_ATTENDED
            STATUS_ABSENT -> STATUS_ABSENT
            STATUS_OD -> STATUS_OD
            STATUS_CANCELLED -> STATUS_CANCELLED
            else -> STATUS_UNMARKED
        }

        fun resolveToggleStatus(currentStatus: String, requestedStatus: String): String {
            return if (currentStatus == requestedStatus) STATUS_UNMARKED else requestedStatus
        }

        fun formatShortDateLabel(todayIso: String): String {
            return try {
                val parser = SimpleDateFormat("yyyy-MM-dd", Locale.US).apply {
                    isLenient = false
                    timeZone = TimeZone.getTimeZone(AutoAttendancePlan.DEFAULT_TIMEZONE)
                }
                val date = parser.parse(todayIso) ?: return todayIso
                SimpleDateFormat("EEE, d MMM", Locale.US).apply {
                    timeZone = TimeZone.getTimeZone(AutoAttendancePlan.DEFAULT_TIMEZONE)
                }.format(date)
            } catch (_: Exception) {
                todayIso
            }
        }

        fun formatTimeRange(startTime: String?, endTime: String?): String {
            val s = startTime?.trim()?.take(5).orEmpty()
            val e = endTime?.trim()?.take(5).orEmpty()
            return when {
                s.isNotEmpty() && e.isNotEmpty() -> "$s – $e"
                s.isNotEmpty() -> s
                e.isNotEmpty() -> e
                else -> "Unscheduled"
            }
        }

        fun dayOfWeekCode(dateIso: String): String? {
            return try {
                val parser = SimpleDateFormat("yyyy-MM-dd", Locale.US).apply {
                    isLenient = false
                    timeZone = TimeZone.getTimeZone(AutoAttendancePlan.DEFAULT_TIMEZONE)
                }
                val date = parser.parse(dateIso) ?: return null
                val cal = Calendar.getInstance(TimeZone.getTimeZone(AutoAttendancePlan.DEFAULT_TIMEZONE)).apply {
                    time = date
                }
                when (cal.get(Calendar.DAY_OF_WEEK)) {
                    Calendar.MONDAY -> "MON"
                    Calendar.TUESDAY -> "TUE"
                    Calendar.WEDNESDAY -> "WED"
                    Calendar.THURSDAY -> "THU"
                    Calendar.FRIDAY -> "FRI"
                    Calendar.SATURDAY -> "SAT"
                    Calendar.SUNDAY -> "SUN"
                    else -> null
                }
            } catch (_: Exception) {
                null
            }
        }

        /** Builds a TodayWidgetSnapshot from a GET /api/bootstrap JSON response. */
        fun fromBootstrapJson(raw: String?, requestedTodayIso: String, nowMs: Long = System.currentTimeMillis()): TodayWidgetSnapshot? {
            if (raw.isNullOrBlank()) return null
            return try {
                val root = JSONObject(raw)
                val user = root.optJSONObject("user")
                val excludeWeekends = user?.optBoolean("excludeWeekends", true) ?: true
                val dashboard = root.optJSONObject("dashboard") ?: return null
                val todayIso = dashboard.optString("todayIso").ifBlank { requestedTodayIso }
                val activeSemesterId = if (dashboard.isNull("activeSemesterId")) null else dashboard.optString("activeSemesterId").takeIf { it.isNotBlank() }

                val semestersArr = dashboard.optJSONArray("semesters") ?: JSONArray()
                var activeSemester: JSONObject? = null
                if (activeSemesterId != null) {
                    for (i in 0 until semestersArr.length()) {
                        val s = semestersArr.optJSONObject(i) ?: continue
                        if (s.optString("id") == activeSemesterId) {
                            activeSemester = s
                            break
                        }
                    }
                }
                if (activeSemester == null) {
                    return TodayWidgetSnapshot(
                        todayIso = todayIso,
                        semesterName = null,
                        updatedAtMs = nowMs,
                        slots = emptyList()
                    )
                }

                val semesterName = activeSemester.optString("name").takeIf { it.isNotBlank() }
                val isShared = activeSemester.optBoolean("isShared", false)
                val isOwner = if (activeSemester.has("isOwner")) activeSemester.optBoolean("isOwner", true) else true
                val isAdmin = activeSemester.optBoolean("isAdmin", false)
                val allowedCourseIds = buildSet {
                    val allowedArr = activeSemester.optJSONArray("allowedCourseIds")
                    if (allowedArr != null) {
                        for (i in 0 until allowedArr.length()) {
                            allowedArr.optString(i).takeIf { it.isNotBlank() }?.let(::add)
                        }
                    }
                }

                val recordsByKey = mutableMapOf<String, String>()
                val recordsArr = dashboard.optJSONArray("records") ?: JSONArray()
                for (i in 0 until recordsArr.length()) {
                    val r = recordsArr.optJSONObject(i) ?: continue
                    val schedId = r.optString("scheduleId")
                    val date = r.optString("date")
                    if (schedId.isNotBlank() && date == todayIso) {
                        recordsByKey["$schedId|$date"] = normalizeStatus(r.optString("status"))
                    }
                }

                val sharedCancelKeys = mutableSetOf<String>()
                val cancelsArr = dashboard.optJSONArray("sharedCancellations") ?: JSONArray()
                for (i in 0 until cancelsArr.length()) {
                    val sc = cancelsArr.optJSONObject(i) ?: continue
                    val schedId = sc.optString("scheduleId")
                    val date = sc.optString("date")
                    if (schedId.isNotBlank() && date == todayIso) {
                        sharedCancelKeys.add("$schedId|$date")
                    }
                }

                val todayDay = dayOfWeekCode(todayIso)
                val isWeekend = todayDay == "SAT" || todayDay == "SUN"
                val coursesArr = dashboard.optJSONArray("rawCourses") ?: JSONArray()
                val slots = mutableListOf<TodayWidgetSlot>()

                for (i in 0 until coursesArr.length()) {
                    val course = coursesArr.optJSONObject(i) ?: continue
                    if (course.optBoolean("hidden", false)) continue
                    val courseId = course.optString("id")
                    val courseName = course.optString("name")
                    val courseIcon = course.optString("iconSvg").ifBlank { "book-open" }
                    val courseColor = course.optString("color").ifBlank { "#86EFAC" }
                    val canEditShared = when {
                        course.has("canEditShared") -> course.optBoolean("canEditShared", false)
                        isOwner -> true
                        isShared && isAdmin -> allowedCourseIds.contains(courseId)
                        else -> false
                    }

                    val schedulesArr = course.optJSONArray("schedules") ?: JSONArray()
                    for (j in 0 until schedulesArr.length()) {
                        val sched = schedulesArr.optJSONObject(j) ?: continue
                        val scheduleId = sched.optString("id")
                        if (scheduleId.isBlank()) continue
                        val schedType = sched.optString("scheduleType")
                        val matches = if (schedType == "AD_HOC") {
                            sched.optString("specificDate") == todayIso
                        } else {
                            (!excludeWeekends || !isWeekend) && sched.optString("day") == todayDay
                        }
                        if (!matches) continue

                        val startTime = if (sched.isNull("startTime")) null else sched.optString("startTime").takeIf { it.isNotBlank() }?.take(5)
                        val endTime = if (sched.isNull("endTime")) null else sched.optString("endTime").takeIf { it.isNotBlank() }?.take(5)
                        val key = "$scheduleId|$todayIso"
                        val isSharedCancelled = sharedCancelKeys.contains(key)
                        val recordStatus = recordsByKey[key]
                        val status = when {
                            isSharedCancelled && recordStatus == null -> STATUS_CANCELLED
                            recordStatus != null -> recordStatus
                            else -> STATUS_UNMARKED
                        }
                        val locked = isShared && isSharedCancelled && !canEditShared

                        slots.add(
                            TodayWidgetSlot(
                                scheduleId = scheduleId,
                                date = todayIso,
                                courseName = courseName,
                                courseIcon = courseIcon,
                                courseColor = courseColor,
                                startTime = startTime,
                                endTime = endTime,
                                status = status,
                                locked = locked
                            )
                        )
                    }
                }

                slots.sortWith(
                    compareBy<TodayWidgetSlot>(
                        { it.startTime ?: "99:99" },
                        { it.courseName.lowercase(Locale.US) }
                    )
                )

                TodayWidgetSnapshot(
                    todayIso = todayIso,
                    semesterName = semesterName,
                    updatedAtMs = nowMs,
                    slots = slots
                )
            } catch (_: Exception) {
                null
            }
        }
    }
}
