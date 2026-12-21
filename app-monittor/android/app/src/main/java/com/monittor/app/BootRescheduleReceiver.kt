package com.monittor.app

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

class BootRescheduleReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        ClassWindowScheduler.rescheduleFromStore(context)
        PendingMarksWorker.enqueue(context)
        TodayWidgetProvider.refreshAll(context)
        TodayWidgetProvider.scheduleMidnightRefresh(context)
    }
}
