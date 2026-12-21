package com.monittor.app

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationManagerCompat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

class NotificationActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val notifId = intent.getIntExtra(EXTRA_NOTIFICATION_ID, 0)
        val pendingResult = goAsync()

        CoroutineScope(Dispatchers.IO).launch {
            try {
                val store = LocalStore.getInstance(context)
                val api = ApiSyncClient(store)
                val scheduleId = intent.getStringExtra(EXTRA_SCHEDULE_ID).orEmpty()
                val date = intent.getStringExtra(EXTRA_DATE).orEmpty()
                val slotKey = if (scheduleId.isNotBlank() && date.isNotBlank()) "$scheduleId|$date" else null

                val ok = when (intent.action) {
                    ACTION_UNDO -> {
                        val activityJson = intent.getStringExtra(EXTRA_ACTIVITY_JSON).orEmpty()
                        val undone = api.undoAutoAttendance(activityJson)
                        if (undone && slotKey != null) {
                            store.markSlotResolved(slotKey, "UNDONE")
                            ClassWindowScheduler.cancelSlotAlarms(context, slotKey)
                        }
                        undone
                    }

                    ACTION_MARK_PRESENT -> markSlot(context, api, store, slotKey, scheduleId, date, "ATTENDED")

                    ACTION_MARK_ABSENT -> markSlot(context, api, store, slotKey, scheduleId, date, "ABSENT")

                    ACTION_MARK_OD -> markSlot(context, api, store, slotKey, scheduleId, date, "OD")

                    else -> false
                }
                if (ok) {
                    if (notifId != 0) {
                        NotificationManagerCompat.from(context).cancel(notifId)
                    }
                    TodayWidgetStore.markDataDirty(context, true)
                    TodayWidgetRefreshWorker.enqueue(context)
                }
            } finally {
                pendingResult.finish()
            }
        }
    }

    private fun markSlot(
        context: Context,
        api: ApiSyncClient,
        store: LocalStore,
        slotKey: String?,
        scheduleId: String,
        date: String,
        status: String
    ): Boolean {
        if (slotKey == null) return false
        val updated = api.markSlotStatus(scheduleId, date, status)
        if (updated) {
            store.markSlotResolved(slotKey, status)
            ClassWindowScheduler.cancelSlotAlarms(context, slotKey)
        }
        return updated
    }

    companion object {
        const val ACTION_UNDO = "com.monittor.app.ACTION_UNDO_AUTO_MARK"
        const val ACTION_MARK_PRESENT = "com.monittor.app.ACTION_MARK_PRESENT_AUTO_MARK"
        const val ACTION_MARK_ABSENT = "com.monittor.app.ACTION_MARK_ABSENT_AUTO_MARK"
        const val ACTION_MARK_OD = "com.monittor.app.ACTION_MARK_OD_AUTO_MARK"
        const val EXTRA_NOTIFICATION_ID = "notification_id"
        const val EXTRA_ACTIVITY_JSON = "activity_json"
        const val EXTRA_SCHEDULE_ID = "schedule_id"
        const val EXTRA_DATE = "date"
    }
}
