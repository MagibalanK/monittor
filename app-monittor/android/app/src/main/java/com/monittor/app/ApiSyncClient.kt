package com.monittor.app

import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.util.concurrent.TimeUnit

sealed class AutoMarkApiResult {
    data class Applied(
        val courseName: String,
        val activityJson: String
    ) : AutoMarkApiResult()

    data class Skipped(val reason: String) : AutoMarkApiResult()
    data object Unauthorized : AutoMarkApiResult()
    data object RetryableError : AutoMarkApiResult()
}

class ApiSyncClient(private val store: LocalStore) {
    private val client = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(20, TimeUnit.SECONDS)
        .build()

    private val jsonMediaType = "application/json; charset=utf-8".toMediaType()

    fun postAutoAttendance(
        scheduleId: String,
        date: String,
        status: String
    ): AutoMarkApiResult {
        val token = store.getAuthToken() ?: return AutoMarkApiResult.Unauthorized
        val baseUrl = store.getApiBaseUrl()

        val payload = JSONObject().apply {
            put("scheduleId", scheduleId)
            put("date", date)
            put("status", status)
        }

        val request = Request.Builder()
            .url("$baseUrl/api/attendance/auto")
            .header("Authorization", "Bearer $token")
            .post(payload.toString().toRequestBody(jsonMediaType))
            .build()

        return try {
            client.newCall(request).execute().use { response ->
                if (response.code == 401) return AutoMarkApiResult.Unauthorized
                if (response.code in 400..499) {
                    return AutoMarkApiResult.Skipped("http_${response.code}")
                }
                if (!response.isSuccessful) {
                    return AutoMarkApiResult.RetryableError
                }

                val body = response.body?.string().orEmpty()
                val json = JSONObject(body)
                if (json.optBoolean("applied", false)) {
                    val activityObj = json.optJSONObject("activity")
                    AutoMarkApiResult.Applied(
                        courseName = json.optString("courseName", "Class"),
                        activityJson = activityObj?.toString() ?: ""
                    )
                } else {
                    AutoMarkApiResult.Skipped(json.optString("reason", "skipped"))
                }
            }
        } catch (_: Exception) {
            AutoMarkApiResult.RetryableError
        }
    }

    fun undoAutoAttendance(activityJson: String): Boolean {
        if (activityJson.isBlank()) return false
        val token = store.getAuthToken() ?: return false
        val baseUrl = store.getApiBaseUrl()

        val payload = JSONObject().apply {
            put("activity", JSONObject(activityJson))
            put("direction", "undo")
        }

        val request = Request.Builder()
            .url("$baseUrl/api/history")
            .header("Authorization", "Bearer $token")
            .put(payload.toString().toRequestBody(jsonMediaType))
            .build()

        return try {
            client.newCall(request).execute().use { it.isSuccessful }
        } catch (_: Exception) {
            false
        }
    }

    fun markSlotStatus(scheduleId: String, date: String, status: String): Boolean {
        val token = store.getAuthToken() ?: return false
        val baseUrl = store.getApiBaseUrl()

        val payload = JSONObject().apply {
            put("scheduleId", scheduleId)
            put("date", date)
            put("status", status)
        }

        val request = Request.Builder()
            .url("$baseUrl/api/attendance")
            .header("Authorization", "Bearer $token")
            .put(payload.toString().toRequestBody(jsonMediaType))
            .build()

        return try {
            client.newCall(request).execute().use { it.isSuccessful }
        } catch (_: Exception) {
            false
        }
    }

    fun clearSlotStatus(scheduleId: String, date: String): Boolean {
        val token = store.getAuthToken() ?: return false
        val baseUrl = store.getApiBaseUrl()

        val payload = JSONObject().apply {
            put("scheduleId", scheduleId)
            put("date", date)
        }

        val request = Request.Builder()
            .url("$baseUrl/api/attendance")
            .header("Authorization", "Bearer $token")
            .delete(payload.toString().toRequestBody(jsonMediaType))
            .build()

        return try {
            client.newCall(request).execute().use { it.isSuccessful }
        } catch (_: Exception) {
            false
        }
    }

    fun fetchBootstrapJson(todayIso: String): String? {
        val token = store.getAuthToken() ?: return null
        val baseUrl = store.getApiBaseUrl()

        val request = Request.Builder()
            .url("$baseUrl/api/bootstrap?today=$todayIso")
            .header("Authorization", "Bearer $token")
            .get()
            .build()

        return try {
            client.newCall(request).execute().use { response ->
                if (!response.isSuccessful) return null
                response.body?.string()
            }
        } catch (_: Exception) {
            null
        }
    }

    fun fetchAutoAttendancePlan(todayIso: String): String? {
        val token = store.getAuthToken() ?: return null
        val baseUrl = store.getApiBaseUrl()

        val request = Request.Builder()
            .url("$baseUrl/api/mobile/auto-attendance-plan?today=$todayIso")
            .header("Authorization", "Bearer $token")
            .get()
            .build()

        return try {
            client.newCall(request).execute().use { response ->
                if (!response.isSuccessful) return null
                response.body?.string()
            }
        } catch (_: Exception) {
            null
        }
    }
}
