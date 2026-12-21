package com.monittor.app

import org.json.JSONArray
import org.json.JSONObject

data class GeoPoint(
    val latitude: Double,
    val longitude: Double
)

data class LocationZone(
    val id: String,
    val name: String,
    val latitude: Double,
    val longitude: Double,
    val radiusMeters: Int,
    val isPreset: Boolean,
    val polygon: List<GeoPoint> = emptyList()
)

data class PlannedSlot(
    val scheduleId: String,
    val courseId: String,
    val courseName: String,
    val date: String,
    val startTime: String,
    val endTime: String,
    val zoneIds: List<String>,
    val courseIcon: String? = null,
    val courseColor: String? = null
) {
    val slotKey: String get() = "$scheduleId|$date"
}

data class AutoAttendancePlan(
    val enabled: Boolean,
    val markAbsentOnMiss: Boolean,
    val excludeWeekends: Boolean,
    val generatedAt: String,
    val zones: List<LocationZone>,
    val slots: List<PlannedSlot>,
    val timezone: String = DEFAULT_TIMEZONE
) {
    companion object {
        const val DEFAULT_TIMEZONE = "Asia/Kolkata"

        fun fromJson(raw: String?): AutoAttendancePlan? {
            if (raw.isNullOrBlank()) return null
            return try {
                val obj = JSONObject(raw)
                val zonesArr = obj.optJSONArray("zones") ?: JSONArray()
                val zones = buildList {
                    for (i in 0 until zonesArr.length()) {
                        val z = zonesArr.optJSONObject(i) ?: continue
                        val id = z.optString("id")
                        val name = z.optString("name")
                        if (id.isBlank() || name.isBlank()) continue
                        val polyArr = z.optJSONArray("polygon")
                        val polygon = buildList {
                            if (polyArr != null) {
                                for (pIdx in 0 until polyArr.length()) {
                                    val pt = polyArr.optJSONObject(pIdx) ?: continue
                                    val lat = pt.optDouble("latitude", Double.NaN)
                                    val lng = pt.optDouble("longitude", Double.NaN)
                                    if (!lat.isNaN() && !lng.isNaN()) {
                                        add(GeoPoint(lat, lng))
                                    }
                                }
                            }
                        }
                        add(
                            LocationZone(
                                id = id,
                                name = name,
                                latitude = z.optDouble("latitude", 0.0),
                                longitude = z.optDouble("longitude", 0.0),
                                radiusMeters = z.optInt("radiusMeters", 90),
                                isPreset = z.optBoolean("isPreset", false),
                                polygon = if (polygon.size >= 3) polygon else emptyList()
                            )
                        )
                    }
                }
                val slotsArr = obj.optJSONArray("slots") ?: JSONArray()
                val slots = buildList {
                    for (i in 0 until slotsArr.length()) {
                        val s = slotsArr.optJSONObject(i) ?: continue
                        val scheduleId = s.optString("scheduleId")
                        val courseId = s.optString("courseId")
                        val courseName = s.optString("courseName")
                        val date = s.optString("date")
                        val startTime = s.optString("startTime")
                        val endTime = s.optString("endTime")
                        if (scheduleId.isBlank() || date.isBlank() || startTime.isBlank() || endTime.isBlank()) {
                            continue
                        }
                        val zIdsArr = s.optJSONArray("zoneIds") ?: JSONArray()
                        val zoneIds = buildList {
                            for (j in 0 until zIdsArr.length()) {
                                val zId = zIdsArr.optString(j)
                                if (zId.isNotBlank()) add(zId)
                            }
                        }
                        if (zoneIds.isEmpty()) continue
                        add(
                            PlannedSlot(
                                scheduleId = scheduleId,
                                courseId = courseId,
                                courseName = courseName,
                                date = date,
                                startTime = startTime,
                                endTime = endTime,
                                zoneIds = zoneIds,
                                courseIcon = s.optString("courseIcon").takeIf { it.isNotBlank() },
                                courseColor = s.optString("courseColor").takeIf { it.isNotBlank() }
                            )
                        )
                    }
                }
                val tz = obj.optString("timezone").trim().ifBlank { DEFAULT_TIMEZONE }
                AutoAttendancePlan(
                    enabled = obj.optBoolean("enabled", false),
                    markAbsentOnMiss = obj.optBoolean("markAbsentOnMiss", true),
                    excludeWeekends = obj.optBoolean("excludeWeekends", true),
                    generatedAt = obj.optString("generatedAt", ""),
                    zones = zones,
                    slots = slots,
                    timezone = tz
                )
            } catch (_: Exception) {
                null
            }
        }
    }
}

data class SlotStateRecord(
    val slotKey: String,
    val insideHits: Int,
    val outsideHits: Int,
    val resolvedStatus: String?,
    val lastProbeMs: Long
)

data class PendingMarkRecord(
    val slotKey: String,
    val scheduleId: String,
    val courseName: String,
    val date: String,
    val status: String,
    val zoneName: String?,
    val createdMs: Long,
    val attempts: Int
)

data class ProbeLogEntry(
    val id: Long,
    val timestampMs: Long,
    val scheduleId: String,
    val courseName: String,
    val zoneName: String?,
    val outcome: String,
    val distanceMeters: Double?,
    val accuracyMeters: Double?,
    val note: String?
)
