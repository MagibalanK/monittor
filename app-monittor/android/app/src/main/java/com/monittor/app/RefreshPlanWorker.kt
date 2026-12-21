package com.monittor.app

import android.content.Context
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters

class RefreshPlanWorker(
    appContext: Context,
    params: WorkerParameters
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result {
        val store = LocalStore.getInstance(applicationContext)
        if (store.getAuthToken().isNullOrBlank()) return Result.success()

        val timezoneId = store.loadPlan()?.timezone ?: AutoAttendancePlan.DEFAULT_TIMEZONE
        val todayIso = AutoAttendanceEngine.formatTodayIso(System.currentTimeMillis(), timezoneId)
        val rawJson = ApiSyncClient(store).fetchAutoAttendancePlan(todayIso) ?: return Result.retry()
        val parsed = AutoAttendancePlan.fromJson(rawJson) ?: return Result.success()

        store.savePlanJson(rawJson)
        ClassWindowScheduler.schedulePlan(applicationContext, store, parsed)
        return Result.success()
    }
}
