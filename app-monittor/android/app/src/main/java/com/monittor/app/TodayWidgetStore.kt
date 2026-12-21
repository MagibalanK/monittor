package com.monittor.app

import android.content.Context

object TodayWidgetStore {
    private const val PREFS_NAME = "monittor_widget_prefs"
    private const val KEY_SNAPSHOT_JSON = "snapshot_json"
    private const val KEY_DATA_DIRTY = "data_dirty"

    private fun prefs(context: Context) =
        context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    fun saveSnapshotJson(context: Context, json: String?) {
        prefs(context).edit().apply {
            if (json.isNullOrBlank()) remove(KEY_SNAPSHOT_JSON) else putString(KEY_SNAPSHOT_JSON, json)
            apply()
        }
    }

    fun saveSnapshot(context: Context, snapshot: TodayWidgetSnapshot) {
        saveSnapshotJson(context, snapshot.toJson())
    }

    fun loadSnapshot(context: Context): TodayWidgetSnapshot? {
        return TodayWidgetSnapshot.fromJson(prefs(context).getString(KEY_SNAPSHOT_JSON, null))
    }

    fun clear(context: Context) {
        prefs(context).edit()
            .remove(KEY_SNAPSHOT_JSON)
            .remove(KEY_DATA_DIRTY)
            .apply()
    }

    fun markDataDirty(context: Context, dirty: Boolean = true) {
        prefs(context).edit().putBoolean(KEY_DATA_DIRTY, dirty).apply()
    }

    fun consumeDataDirty(context: Context): Boolean {
        val p = prefs(context)
        val dirty = p.getBoolean(KEY_DATA_DIRTY, false)
        if (dirty) {
            p.edit().putBoolean(KEY_DATA_DIRTY, false).apply()
        }
        return dirty
    }
}
