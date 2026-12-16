package com.monittor.app

import android.content.Context
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

class RefreshPlanWorker(
    appContext: Context,
    params: WorkerParameters
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result {
        val store = LocalStore(applicationContext)
        if (store.getAuthToken().isNullOrBlank()) return Result.success()

        val todayIso = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())
        val rawJson = ApiSyncClient(store).fetchAutoAttendancePlan(todayIso) ?: return Result.retry()
        val parsed = AutoAttendancePlan.fromJson(rawJson) ?: return Result.success()

        store.savePlanJson(rawJson)
        ClassWindowScheduler.schedulePlan(applicationContext, store, parsed)
        return Result.success()
    }
}
