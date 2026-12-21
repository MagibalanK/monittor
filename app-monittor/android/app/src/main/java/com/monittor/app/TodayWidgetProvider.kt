package com.monittor.app

import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.widget.RemoteViews
import android.widget.Toast
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import java.util.Calendar
import java.util.TimeZone

class TodayWidgetProvider : AppWidgetProvider() {

    override fun onUpdate(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray
    ) {
        updateWidgets(context, appWidgetManager, appWidgetIds)
        scheduleMidnightRefresh(context)
        val todayIso = AutoAttendanceEngine.formatTodayIso(System.currentTimeMillis())
        val snapshot = TodayWidgetStore.loadSnapshot(context)
        val signedIn = !LocalStore.getInstance(context).getAuthToken().isNullOrBlank()
        if (signedIn && (snapshot == null || snapshot.todayIso != todayIso)) {
            TodayWidgetRefreshWorker.enqueue(context)
        }
    }

    override fun onEnabled(context: Context) {
        super.onEnabled(context)
        scheduleMidnightRefresh(context)
        TodayWidgetRefreshWorker.enqueue(context)
    }

    override fun onDisabled(context: Context) {
        super.onDisabled(context)
        cancelMidnightRefresh(context)
    }

    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)
        when (intent.action) {
            ACTION_REFRESH -> {
                refreshAll(context)
                TodayWidgetRefreshWorker.enqueue(context)
            }

            ACTION_MIDNIGHT_ROLLOVER -> {
                refreshAll(context)
                TodayWidgetRefreshWorker.enqueue(context)
                scheduleMidnightRefresh(context)
            }

            ACTION_ROW_CLICK -> {
                val kind = intent.getStringExtra(EXTRA_CLICK_KIND)
                if (kind == CLICK_MARK_STATUS) {
                    handleMarkClick(context, intent)
                } else {
                    openApp(context)
                }
            }
        }
    }

    private fun openApp(context: Context) {
        val openIntent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
            putExtra(MainActivity.EXTRA_NAV_TAB, MainActivity.NAV_TAB_HOME)
        }
        runCatching { context.startActivity(openIntent) }
    }

    private fun handleMarkClick(context: Context, intent: Intent) {
        val scheduleId = intent.getStringExtra(EXTRA_SCHEDULE_ID).orEmpty()
        val date = intent.getStringExtra(EXTRA_DATE).orEmpty()
        val requestedStatus = intent.getStringExtra(EXTRA_STATUS).orEmpty()
        if (scheduleId.isBlank() || date.isBlank() || requestedStatus.isBlank()) return

        val store = LocalStore.getInstance(context)
        if (store.getAuthToken().isNullOrBlank()) {
            openApp(context)
            return
        }

        val snapshot = TodayWidgetStore.loadSnapshot(context) ?: return
        val slot = snapshot.slots.firstOrNull { it.scheduleId == scheduleId && it.date == date } ?: return
        if (slot.locked) return

        val previousStatus = slot.status
        val nextStatus = TodayWidgetSnapshot.resolveToggleStatus(previousStatus, requestedStatus)

        // Optimistic instant update in the widget list
        TodayWidgetStore.saveSnapshot(context, snapshot.withSlotStatus(scheduleId, date, nextStatus))
        refreshAll(context)

        val pendingResult = goAsync()
        CoroutineScope(Dispatchers.IO).launch {
            try {
                val api = ApiSyncClient(store)
                val ok = if (nextStatus == TodayWidgetSnapshot.STATUS_UNMARKED) {
                    api.clearSlotStatus(scheduleId, date)
                } else {
                    api.markSlotStatus(scheduleId, date, nextStatus)
                }
                if (ok) {
                    TodayWidgetStore.markDataDirty(context, true)
                    val slotKey = "$scheduleId|$date"
                    if (nextStatus != TodayWidgetSnapshot.STATUS_UNMARKED) {
                        store.markSlotResolved(slotKey, nextStatus)
                        ClassWindowScheduler.cancelSlotAlarms(context, slotKey)
                    } else {
                        store.markSlotResolved(slotKey, "UNDONE")
                    }
                } else {
                    val latest = TodayWidgetStore.loadSnapshot(context)
                    if (latest != null) {
                        TodayWidgetStore.saveSnapshot(
                            context,
                            latest.withSlotStatus(scheduleId, date, previousStatus)
                        )
                    }
                    refreshAll(context)
                    Handler(Looper.getMainLooper()).post {
                        Toast.makeText(
                            context.applicationContext,
                            "Couldn't update attendance. Check your connection.",
                            Toast.LENGTH_SHORT
                        ).show()
                    }
                }
            } finally {
                pendingResult.finish()
            }
        }
    }

    companion object {
        const val ACTION_REFRESH = "com.monittor.app.WIDGET_REFRESH"
        const val ACTION_ROW_CLICK = "com.monittor.app.WIDGET_ROW_CLICK"
        const val ACTION_MIDNIGHT_ROLLOVER = "com.monittor.app.WIDGET_MIDNIGHT_ROLLOVER"
        const val EXTRA_CLICK_KIND = "click_kind"
        const val EXTRA_SCHEDULE_ID = "schedule_id"
        const val EXTRA_DATE = "date"
        const val EXTRA_STATUS = "status"
        const val CLICK_OPEN_APP = "open_app"
        const val CLICK_MARK_STATUS = "mark_status"
        private const val MIDNIGHT_REQUEST_CODE = 771001

        fun refreshAll(context: Context) {
            val manager = AppWidgetManager.getInstance(context)
            val ids = manager.getAppWidgetIds(ComponentName(context, TodayWidgetProvider::class.java))
            if (ids.isEmpty()) return
            updateWidgets(context, manager, ids)
        }

        private fun updateWidgets(
            context: Context,
            manager: AppWidgetManager,
            appWidgetIds: IntArray
        ) {
            val colors = ThemeSplashPrefs.resolveWidgetColorsForContext(context)
            val signedIn = !LocalStore.getInstance(context).getAuthToken().isNullOrBlank()
            val todayIso = AutoAttendanceEngine.formatTodayIso(System.currentTimeMillis())
            val snapshot = TodayWidgetStore.loadSnapshot(context)
            val isStale = snapshot != null && snapshot.todayIso != todayIso
            val emptyMessage = when {
                !signedIn -> "Sign in to view today's classes"
                snapshot == null || isStale -> "Tap refresh to load today's classes"
                snapshot.semesterName == null -> "No active semester"
                else -> "No classes today! Enjoy ^o^"
            }

            for (widgetId in appWidgetIds) {
                val views = RemoteViews(context.packageName, R.layout.widget_today_classes)

                views.setInt(R.id.widget_bg, "setColorFilter", colors.canvasBg)
                views.setInt(R.id.widget_bg_border, "setColorFilter", colors.borderSubtle)
                views.setInt(R.id.widget_divider, "setColorFilter", colors.borderSubtle)
                views.setTextColor(R.id.widget_title, colors.inkPrimary)
                views.setInt(R.id.widget_refresh, "setColorFilter", colors.inkMuted)
                views.setTextColor(R.id.widget_empty, colors.inkMuted)
                views.setTextViewText(R.id.widget_empty, emptyMessage)

                val openIntent = Intent(context, MainActivity::class.java).apply {
                    flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
                    putExtra(MainActivity.EXTRA_NAV_TAB, MainActivity.NAV_TAB_HOME)
                }
                val openPending = PendingIntent.getActivity(
                    context,
                    widgetId,
                    openIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                )
                views.setOnClickPendingIntent(R.id.widget_header, openPending)
                views.setOnClickPendingIntent(R.id.widget_empty, openPending)

                val refreshIntent = Intent(context, TodayWidgetProvider::class.java).apply {
                    action = ACTION_REFRESH
                }
                val refreshPending = PendingIntent.getBroadcast(
                    context,
                    widgetId + 10000,
                    refreshIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                )
                views.setOnClickPendingIntent(R.id.widget_refresh, refreshPending)

                val serviceIntent = Intent(context, TodayWidgetService::class.java).apply {
                    putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId)
                    data = Uri.parse(toUri(Intent.URI_INTENT_SCHEME))
                }
                views.setRemoteAdapter(R.id.widget_list, serviceIntent)
                views.setEmptyView(R.id.widget_list, R.id.widget_empty)

                val rowTemplateIntent = Intent(context, TodayWidgetProvider::class.java).apply {
                    action = ACTION_ROW_CLICK
                }
                val rowTemplateFlags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
                } else {
                    PendingIntent.FLAG_UPDATE_CURRENT
                }
                val rowTemplatePending = PendingIntent.getBroadcast(
                    context,
                    widgetId + 20000,
                    rowTemplateIntent,
                    rowTemplateFlags
                )
                views.setPendingIntentTemplate(R.id.widget_list, rowTemplatePending)

                manager.updateAppWidget(widgetId, views)
                manager.notifyAppWidgetViewDataChanged(widgetId, R.id.widget_list)
            }
        }

        fun scheduleMidnightRefresh(context: Context) {
            val manager = AppWidgetManager.getInstance(context)
            val ids = manager.getAppWidgetIds(ComponentName(context, TodayWidgetProvider::class.java))
            if (ids.isEmpty()) return

            val alarmManager = context.getSystemService(AlarmManager::class.java) ?: return
            val cal = Calendar.getInstance(TimeZone.getTimeZone(AutoAttendancePlan.DEFAULT_TIMEZONE)).apply {
                add(Calendar.DAY_OF_YEAR, 1)
                set(Calendar.HOUR_OF_DAY, 0)
                set(Calendar.MINUTE, 1)
                set(Calendar.SECOND, 0)
                set(Calendar.MILLISECOND, 0)
            }
            val intent = Intent(context, TodayWidgetProvider::class.java).apply {
                action = ACTION_MIDNIGHT_ROLLOVER
            }
            val pending = PendingIntent.getBroadcast(
                context,
                MIDNIGHT_REQUEST_CODE,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, cal.timeInMillis, pending)
        }

        private fun cancelMidnightRefresh(context: Context) {
            val alarmManager = context.getSystemService(AlarmManager::class.java) ?: return
            val intent = Intent(context, TodayWidgetProvider::class.java).apply {
                action = ACTION_MIDNIGHT_ROLLOVER
            }
            val pending = PendingIntent.getBroadcast(
                context,
                MIDNIGHT_REQUEST_CODE,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            alarmManager.cancel(pending)
        }
    }
}
