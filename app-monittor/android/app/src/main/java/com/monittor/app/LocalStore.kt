package com.monittor.app

import android.content.ContentValues
import android.content.Context
import android.content.SharedPreferences
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey

class LocalStore(context: Context) : AutoAttendanceStorePort {
    private val appContext = context.applicationContext
    private val dbHelper = DbHelper(appContext)

    private val securePrefs: SharedPreferences by lazy {
        createSecurePrefs(appContext)
    }

    private fun createSecurePrefs(context: Context): SharedPreferences {
        return try {
            val masterKey = MasterKey.Builder(context)
                .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
                .build()
            EncryptedSharedPreferences.create(
                context,
                AUTH_PREFS_NAME,
                masterKey,
                EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
            )
        } catch (_: Exception) {
            // Reset corrupted keystore prefs if OS backup restored an incompatible key
            context.deleteSharedPreferences(AUTH_PREFS_NAME)
            val masterKey = MasterKey.Builder(context)
                .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
                .build()
            EncryptedSharedPreferences.create(
                context,
                AUTH_PREFS_NAME,
                masterKey,
                EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
            )
        }
    }

    fun setAuthSession(token: String, apiBaseUrl: String) {
        securePrefs.edit()
            .putString(KEY_TOKEN, token)
            .putString(KEY_API_BASE_URL, apiBaseUrl.trimEnd('/'))
            .apply()
    }

    fun clearAuthSession() {
        securePrefs.edit()
            .remove(KEY_TOKEN)
            .apply()
        savePlanJson("")
    }

    fun getAuthToken(): String? = securePrefs.getString(KEY_TOKEN, null)?.takeIf { it.isNotBlank() }

    fun getApiBaseUrl(): String =
        securePrefs.getString(KEY_API_BASE_URL, DEFAULT_API_BASE_URL)?.takeIf { it.isNotBlank() }
            ?: DEFAULT_API_BASE_URL

    fun savePlanJson(planJson: String) {
        val db = dbHelper.writableDatabase
        val values = ContentValues().apply {
            put("key", META_PLAN_JSON)
            put("value", planJson)
        }
        db.insertWithOnConflict("meta", null, values, SQLiteDatabase.CONFLICT_REPLACE)
    }

    override fun loadPlan(): AutoAttendancePlan? {
        val db = dbHelper.readableDatabase
        db.rawQuery("SELECT value FROM meta WHERE key = ?", arrayOf(META_PLAN_JSON)).use { cursor ->
            if (!cursor.moveToFirst()) return null
            return AutoAttendancePlan.fromJson(cursor.getString(0))
        }
    }

    override fun getSlotState(slotKey: String): SlotStateRecord? {
        val db = dbHelper.readableDatabase
        db.rawQuery(
            "SELECT slot_key, inside_hits, outside_hits, resolved_status, last_probe_ms FROM slot_state WHERE slot_key = ?",
            arrayOf(slotKey)
        ).use { cursor ->
            if (!cursor.moveToFirst()) return null
            return SlotStateRecord(
                slotKey = cursor.getString(0),
                insideHits = cursor.getInt(1),
                outsideHits = cursor.getInt(2),
                resolvedStatus = if (cursor.isNull(3)) null else cursor.getString(3),
                lastProbeMs = cursor.getLong(4)
            )
        }
    }

    override fun recordProbeOutcome(
        slotKey: String,
        outcome: FixOutcome,
        probeTimeMs: Long,
        resolvedStatus: String?
    ): SlotStateRecord {
        val db = dbHelper.writableDatabase
        val current = getSlotState(slotKey)
        val nextInside = (current?.insideHits ?: 0) + if (outcome == FixOutcome.INSIDE) 1 else 0
        val nextOutside = (current?.outsideHits ?: 0) + if (outcome == FixOutcome.OUTSIDE) 1 else 0
        val nextResolved = resolvedStatus ?: current?.resolvedStatus

        val values = ContentValues().apply {
            put("slot_key", slotKey)
            put("inside_hits", nextInside)
            put("outside_hits", nextOutside)
            put("resolved_status", nextResolved)
            put("last_probe_ms", probeTimeMs)
            put("updated_ms", System.currentTimeMillis())
        }
        db.insertWithOnConflict("slot_state", null, values, SQLiteDatabase.CONFLICT_REPLACE)

        return SlotStateRecord(
            slotKey = slotKey,
            insideHits = nextInside,
            outsideHits = nextOutside,
            resolvedStatus = nextResolved,
            lastProbeMs = probeTimeMs
        )
    }

    override fun markSlotResolved(slotKey: String, status: String) {
        val db = dbHelper.writableDatabase
        val current = getSlotState(slotKey)
        val values = ContentValues().apply {
            put("slot_key", slotKey)
            put("inside_hits", current?.insideHits ?: 0)
            put("outside_hits", current?.outsideHits ?: 0)
            put("resolved_status", status)
            put("last_probe_ms", current?.lastProbeMs ?: System.currentTimeMillis())
            put("updated_ms", System.currentTimeMillis())
        }
        db.insertWithOnConflict("slot_state", null, values, SQLiteDatabase.CONFLICT_REPLACE)
    }

    override fun enqueuePendingMark(
        slot: PlannedSlot,
        status: String,
        zoneName: String?
    ) {
        val db = dbHelper.writableDatabase
        val values = ContentValues().apply {
            put("slot_key", slot.slotKey)
            put("schedule_id", slot.scheduleId)
            put("course_name", slot.courseName)
            put("date", slot.date)
            put("status", status)
            put("zone_name", zoneName)
            put("created_ms", System.currentTimeMillis())
            put("attempts", 0)
        }
        db.insertWithOnConflict("pending_marks", null, values, SQLiteDatabase.CONFLICT_REPLACE)
    }

    fun getPendingMarks(): List<PendingMarkRecord> {
        val db = dbHelper.readableDatabase
        val items = mutableListOf<PendingMarkRecord>()
        db.rawQuery(
            "SELECT slot_key, schedule_id, course_name, date, status, zone_name, created_ms, attempts FROM pending_marks ORDER BY created_ms ASC",
            null
        ).use { cursor ->
            while (cursor.moveToNext()) {
                items.add(
                    PendingMarkRecord(
                        slotKey = cursor.getString(0),
                        scheduleId = cursor.getString(1),
                        courseName = cursor.getString(2),
                        date = cursor.getString(3),
                        status = cursor.getString(4),
                        zoneName = if (cursor.isNull(5)) null else cursor.getString(5),
                        createdMs = cursor.getLong(6),
                        attempts = cursor.getInt(7)
                    )
                )
            }
        }
        return items
    }

    fun deletePendingMark(slotKey: String) {
        val db = dbHelper.writableDatabase
        db.delete("pending_marks", "slot_key = ?", arrayOf(slotKey))
    }

    fun incrementPendingAttempt(slotKey: String) {
        val db = dbHelper.writableDatabase
        db.execSQL("UPDATE pending_marks SET attempts = attempts + 1 WHERE slot_key = ?", arrayOf(slotKey))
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
        val db = dbHelper.writableDatabase
        val now = System.currentTimeMillis()
        val values = ContentValues().apply {
            put("timestamp_ms", now)
            put("schedule_id", scheduleId)
            put("course_name", courseName)
            put("zone_name", zoneName)
            put("outcome", outcome)
            if (distanceMeters != null) put("distance_meters", distanceMeters) else putNull("distance_meters")
            if (accuracyMeters != null) put("accuracy_meters", accuracyMeters) else putNull("accuracy_meters")
            put("note", note)
        }
        db.insert("probe_logs", null, values)

        val cutoff = now - LOG_RETENTION_MS
        db.delete("probe_logs", "timestamp_ms < ?", arrayOf(cutoff.toString()))
        db.execSQL(
            "DELETE FROM probe_logs WHERE id NOT IN (SELECT id FROM probe_logs ORDER BY timestamp_ms DESC LIMIT ?)",
            arrayOf(MAX_LOG_ROWS.toString())
        )
    }

    fun pruneOldSlotStates(nowMs: Long = System.currentTimeMillis()) {
        val cutoff = nowMs - LOG_RETENTION_MS
        dbHelper.writableDatabase.delete("slot_state", "updated_ms < ?", arrayOf(cutoff.toString()))
    }

    fun getScheduledSlotKeys(): Set<String> {
        val db = dbHelper.readableDatabase
        return db.rawQuery(
            "SELECT value FROM meta WHERE key = ?",
            arrayOf(META_SCHEDULED_SLOT_KEYS)
        ).use { cursor ->
            if (!cursor.moveToFirst()) {
                emptySet()
            } else {
                cursor.getString(0)
                    .split('\n')
                    .map { it.trim() }
                    .filter { it.isNotEmpty() }
                    .toSet()
            }
        }
    }

    fun saveScheduledSlotKeys(keys: Set<String>) {
        val db = dbHelper.writableDatabase
        val values = ContentValues().apply {
            put("key", META_SCHEDULED_SLOT_KEYS)
            put("value", keys.sorted().joinToString("\n"))
        }
        db.insertWithOnConflict("meta", null, values, SQLiteDatabase.CONFLICT_REPLACE)
    }

    fun getProbeLogs(): List<ProbeLogEntry> {
        val db = dbHelper.readableDatabase
        val list = mutableListOf<ProbeLogEntry>()
        db.rawQuery(
            "SELECT id, timestamp_ms, schedule_id, course_name, zone_name, outcome, distance_meters, accuracy_meters, note FROM probe_logs ORDER BY timestamp_ms DESC LIMIT 100",
            null
        ).use { cursor ->
            while (cursor.moveToNext()) {
                list.add(
                    ProbeLogEntry(
                        id = cursor.getLong(0),
                        timestampMs = cursor.getLong(1),
                        scheduleId = cursor.getString(2),
                        courseName = cursor.getString(3),
                        zoneName = if (cursor.isNull(4)) null else cursor.getString(4),
                        outcome = cursor.getString(5),
                        distanceMeters = if (cursor.isNull(6)) null else cursor.getDouble(6),
                        accuracyMeters = if (cursor.isNull(7)) null else cursor.getDouble(7),
                        note = if (cursor.isNull(8)) null else cursor.getString(8)
                    )
                )
            }
        }
        return list
    }

    fun clearProbeLogs() {
        val db = dbHelper.writableDatabase
        db.delete("probe_logs", null, null)
    }

    private class DbHelper(context: Context) : SQLiteOpenHelper(context, DB_NAME, null, DB_VERSION) {
        override fun onCreate(db: SQLiteDatabase) {
            db.execSQL(
                """
                CREATE TABLE meta (
                    key TEXT PRIMARY KEY,
                    value TEXT NOT NULL
                )
                """.trimIndent()
            )
            db.execSQL(
                """
                CREATE TABLE slot_state (
                    slot_key TEXT PRIMARY KEY,
                    inside_hits INTEGER NOT NULL DEFAULT 0,
                    outside_hits INTEGER NOT NULL DEFAULT 0,
                    resolved_status TEXT,
                    last_probe_ms INTEGER NOT NULL DEFAULT 0,
                    updated_ms INTEGER NOT NULL DEFAULT 0
                )
                """.trimIndent()
            )
            db.execSQL(
                """
                CREATE TABLE pending_marks (
                    slot_key TEXT PRIMARY KEY,
                    schedule_id TEXT NOT NULL,
                    course_name TEXT NOT NULL,
                    date TEXT NOT NULL,
                    status TEXT NOT NULL,
                    zone_name TEXT,
                    created_ms INTEGER NOT NULL,
                    attempts INTEGER NOT NULL DEFAULT 0
                )
                """.trimIndent()
            )
            db.execSQL(
                """
                CREATE TABLE probe_logs (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    timestamp_ms INTEGER NOT NULL,
                    schedule_id TEXT NOT NULL,
                    course_name TEXT NOT NULL,
                    zone_name TEXT,
                    outcome TEXT NOT NULL,
                    distance_meters REAL,
                    accuracy_meters REAL,
                    note TEXT
                )
                """.trimIndent()
            )
        }

        override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) = Unit
    }

    companion object {
        @Volatile
        private var instance: LocalStore? = null

        fun getInstance(context: Context): LocalStore {
            return instance ?: synchronized(this) {
                instance ?: LocalStore(context.applicationContext).also { instance = it }
            }
        }

        private const val AUTH_PREFS_NAME = "monittor_auth_secure_prefs"
        private const val KEY_TOKEN = "bearer_token"
        private const val KEY_API_BASE_URL = "api_base_url"
        private const val DEFAULT_API_BASE_URL = "https://monittor.vercel.app"
        private const val DB_NAME = "monittor_auto_attendance.db"
        private const val DB_VERSION = 1
        private const val META_PLAN_JSON = "plan_json"
        private const val META_SCHEDULED_SLOT_KEYS = "scheduled_slot_keys"
        private const val MAX_LOG_ROWS = 200
        private const val LOG_RETENTION_MS = 14L * 24L * 60L * 60L * 1000L
    }
}
