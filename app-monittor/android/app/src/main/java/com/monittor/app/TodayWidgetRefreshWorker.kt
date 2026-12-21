package com.monittor.app

import android.content.Context
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters

class TodayWidgetRefreshWorker(
    appContext: Context,
    params: WorkerParameters
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result {
        val store = LocalStore.getInstance(applicationContext)
        if (store.getAuthToken().isNullOrBlank()) {
            TodayWidgetStore.clear(applicationContext)
            TodayWidgetProvider.refreshAll(applicationContext)
            return Result.success()
        }

        val todayIso = AutoAttendanceEngine.formatTodayIso(System.currentTimeMillis())
        val raw = ApiSyncClient(store).fetchBootstrapJson(todayIso) ?: return Result.retry()
        val snapshot = TodayWidgetSnapshot.fromBootstrapJson(raw, todayIso) ?: return Result.success()
        TodayWidgetStore.saveSnapshot(applicationContext, snapshot)
        TodayWidgetProvider.refreshAll(applicationContext)
        return Result.success()
    }

    companion object {
        private const val UNIQUE_NAME = "monittor_widget_refresh"

        fun enqueue(context: Context) {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()
            val req = OneTimeWorkRequestBuilder<TodayWidgetRefreshWorker>()
                .setConstraints(constraints)
                .build()
            WorkManager.getInstance(context).enqueueUniqueWork(
                UNIQUE_NAME,
                ExistingWorkPolicy.REPLACE,
                req
            )
        }
    }
}
