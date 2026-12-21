package com.monittor.app

import android.content.Context
import android.content.Intent
import android.view.View
import android.widget.RemoteViews
import android.widget.RemoteViewsService

class TodayWidgetService : RemoteViewsService() {
    override fun onGetViewFactory(intent: Intent): RemoteViewsFactory {
        return TodayWidgetViewsFactory(applicationContext)
    }
}

private class TodayWidgetViewsFactory(
    private val context: Context
) : RemoteViewsService.RemoteViewsFactory {
    private var slots: List<TodayWidgetSlot> = emptyList()
    private var colors: WidgetThemeColors = ThemeSplashPrefs.resolveWidgetColorsForContext(context)
    private var isSignedIn = false

    override fun onCreate() {
        loadData()
    }

    override fun onDataSetChanged() {
        loadData()
    }

    private fun loadData() {
        colors = ThemeSplashPrefs.resolveWidgetColorsForContext(context)
        isSignedIn = !LocalStore.getInstance(context).getAuthToken().isNullOrBlank()
        if (!isSignedIn) {
            slots = emptyList()
            return
        }
        val todayIso = AutoAttendanceEngine.formatTodayIso(System.currentTimeMillis())
        val snapshot = TodayWidgetStore.loadSnapshot(context)
        slots = if (snapshot != null && snapshot.todayIso == todayIso) {
            snapshot.slots
        } else {
            emptyList()
        }
    }

    override fun onDestroy() {
        slots = emptyList()
    }

    override fun getCount(): Int = slots.size

    override fun getViewAt(position: Int): RemoteViews {
        val views = RemoteViews(context.packageName, R.layout.widget_today_class_item)
        val slot = slots.getOrNull(position) ?: return views

        views.setInt(R.id.widget_item_bg, "setColorFilter", colors.surface)
        views.setInt(R.id.widget_item_border, "setColorFilter", colors.borderSubtle)
        views.setTextViewText(R.id.widget_item_name, slot.courseName)
        views.setTextColor(R.id.widget_item_name, colors.inkPrimary)

        val timeText = TodayWidgetSnapshot.formatTimeRange(slot.startTime, slot.endTime)
        val metaText = when (slot.status) {
            TodayWidgetSnapshot.STATUS_OD -> "$timeText • OD"
            TodayWidgetSnapshot.STATUS_CANCELLED -> "$timeText • Cancelled"
            else -> timeText
        }
        views.setTextViewText(R.id.widget_item_meta, metaText)
        views.setTextColor(R.id.widget_item_meta, colors.inkMuted)

        val openFill = Intent().apply {
            putExtra(TodayWidgetProvider.EXTRA_CLICK_KIND, TodayWidgetProvider.CLICK_OPEN_APP)
        }
        views.setOnClickFillInIntent(R.id.widget_item_root, openFill)

        if (slot.locked) {
            views.setViewVisibility(R.id.widget_item_actions, View.GONE)
            views.setViewVisibility(R.id.widget_item_locked, View.VISIBLE)
            views.setTextColor(R.id.widget_item_locked, colors.inkMuted)
        } else {
            views.setViewVisibility(R.id.widget_item_actions, View.VISIBLE)
            views.setViewVisibility(R.id.widget_item_locked, View.GONE)

            val isPresent = slot.status == TodayWidgetSnapshot.STATUS_ATTENDED
            val isAbsent = slot.status == TodayWidgetSnapshot.STATUS_ABSENT

            views.setInt(
                R.id.widget_btn_present_bg,
                "setColorFilter",
                if (isPresent) colors.presentFill else colors.surfaceMuted
            )
            views.setInt(
                R.id.widget_btn_present_border,
                "setColorFilter",
                if (isPresent) colors.presentFill else colors.borderSubtle
            )
            views.setTextColor(
                R.id.widget_btn_present_label,
                if (isPresent) colors.presentInk else colors.inkMuted
            )

            views.setInt(
                R.id.widget_btn_absent_bg,
                "setColorFilter",
                if (isAbsent) colors.absentFill else colors.surfaceMuted
            )
            views.setInt(
                R.id.widget_btn_absent_border,
                "setColorFilter",
                if (isAbsent) colors.absentFill else colors.borderSubtle
            )
            views.setTextColor(
                R.id.widget_btn_absent_label,
                if (isAbsent) colors.absentInk else colors.inkMuted
            )

            val presentFill = Intent().apply {
                putExtra(TodayWidgetProvider.EXTRA_CLICK_KIND, TodayWidgetProvider.CLICK_MARK_STATUS)
                putExtra(TodayWidgetProvider.EXTRA_SCHEDULE_ID, slot.scheduleId)
                putExtra(TodayWidgetProvider.EXTRA_DATE, slot.date)
                putExtra(TodayWidgetProvider.EXTRA_STATUS, TodayWidgetSnapshot.STATUS_ATTENDED)
            }
            views.setOnClickFillInIntent(R.id.widget_btn_present, presentFill)

            val absentFill = Intent().apply {
                putExtra(TodayWidgetProvider.EXTRA_CLICK_KIND, TodayWidgetProvider.CLICK_MARK_STATUS)
                putExtra(TodayWidgetProvider.EXTRA_SCHEDULE_ID, slot.scheduleId)
                putExtra(TodayWidgetProvider.EXTRA_DATE, slot.date)
                putExtra(TodayWidgetProvider.EXTRA_STATUS, TodayWidgetSnapshot.STATUS_ABSENT)
            }
            views.setOnClickFillInIntent(R.id.widget_btn_absent, absentFill)
        }

        return views
    }

    override fun getLoadingView(): RemoteViews? = null

    override fun getViewTypeCount(): Int = 1

    override fun getItemId(position: Int): Long {
        val slot = slots.getOrNull(position) ?: return position.toLong()
        return ("${slot.scheduleId}|${slot.date}").hashCode().toLong()
    }

    override fun hasStableIds(): Boolean = true
}
