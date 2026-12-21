package com.monittor.app

import android.content.Context
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import java.util.concurrent.TimeUnit

class PendingMarksWorker(
    appContext: Context,
    params: WorkerParameters
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result {
        val store = LocalStore.getInstance(applicationContext)
        val pending = store.getPendingMarks()
        if (pending.isEmpty()) return Result.success()

        val slotsByKey = store.loadPlan()?.slots?.associateBy { it.slotKey }.orEmpty()
        val api = ApiSyncClient(store)
        var shouldRetry = false

        for (item in pending) {
            when (val res = api.postAutoAttendance(item.scheduleId, item.date, item.status)) {
                is AutoMarkApiResult.Applied -> {
                    store.deletePendingMark(item.slotKey)
                    val slot = slotsByKey[item.slotKey]
                    TodayWidgetStore.markDataDirty(applicationContext, true)
                    TodayWidgetRefreshWorker.enqueue(applicationContext)
                    NotificationHelper.showAutoMarkedNotification(
                        context = applicationContext,
                        scheduleId = item.scheduleId,
                        date = item.date,
                        courseName = res.courseName,
                        status = item.status,
                        zoneName = item.zoneName,
                        activityJson = res.activityJson,
                        courseIcon = slot?.courseIcon,
                        courseColor = slot?.courseColor
                    )
                }

                is AutoMarkApiResult.Skipped -> {
                    store.deletePendingMark(item.slotKey)
                }

                AutoMarkApiResult.Unauthorized -> {
                    return Result.failure()
                }

                AutoMarkApiResult.RetryableError -> {
                    store.incrementPendingAttempt(item.slotKey)
                    if (item.attempts >= 12) {
                        store.deletePendingMark(item.slotKey)
                    } else {
                        shouldRetry = true
                    }
                }
            }
        }

        return if (shouldRetry) Result.retry() else Result.success()
    }

    companion object {
        private const val UNIQUE_NAME = "monittor_flush_pending_marks"

        fun enqueue(context: Context) {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()
            val req = OneTimeWorkRequestBuilder<PendingMarksWorker>()
                .setConstraints(constraints)
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
                .build()
            WorkManager.getInstance(context).enqueueUniqueWork(
                UNIQUE_NAME,
                ExistingWorkPolicy.APPEND_OR_REPLACE,
                req
            )
        }
    }
}
