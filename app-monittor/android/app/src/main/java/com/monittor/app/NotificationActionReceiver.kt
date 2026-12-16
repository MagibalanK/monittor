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
                val api = ApiSyncClient(LocalStore(context))
                val ok = when (intent.action) {
                    ACTION_UNDO -> {
                        val activityJson = intent.getStringExtra(EXTRA_ACTIVITY_JSON).orEmpty()
                        api.undoAutoAttendance(activityJson)
                    }

                    ACTION_MARK_OD -> {
                        val scheduleId = intent.getStringExtra(EXTRA_SCHEDULE_ID).orEmpty()
                        val date = intent.getStringExtra(EXTRA_DATE).orEmpty()
                        if (scheduleId.isNotBlank() && date.isNotBlank()) {
                            api.markSlotOd(scheduleId, date)
                        } else {
                            false
                        }
                    }

                    else -> false
                }
                if (ok && notifId != 0) {
                    NotificationManagerCompat.from(context).cancel(notifId)
                }
            } finally {
                pendingResult.finish()
            }
        }
    }

    companion object {
        const val ACTION_UNDO = "com.monittor.app.ACTION_UNDO_AUTO_MARK"
        const val ACTION_MARK_OD = "com.monittor.app.ACTION_MARK_OD_AUTO_MARK"
        const val EXTRA_NOTIFICATION_ID = "notification_id"
        const val EXTRA_ACTIVITY_JSON = "activity_json"
        const val EXTRA_SCHEDULE_ID = "schedule_id"
        const val EXTRA_DATE = "date"
    }
}
