package com.monittor.app

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.location.Location
import android.os.Build
import android.os.SystemClock
import androidx.core.content.ContextCompat
import androidx.work.CoroutineWorker
import androidx.work.Data
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.OutOfQuotaPolicy
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.google.android.gms.location.CurrentLocationRequest
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import com.google.android.gms.tasks.CancellationTokenSource
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlin.coroutines.resume

class ClassProbeWorker(
    appContext: Context,
    params: WorkerParameters
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result {
        val store = LocalStore.getInstance(applicationContext)
        if (store.getAuthToken().isNullOrBlank()) return Result.success()

        val engine = AutoAttendanceEngine(
            store = store,
            location = object : LocationFixPort {
                override fun hasPermission(): Boolean = hasLocationPermission()

                override suspend fun fetchFix(highAccuracy: Boolean): LocationFix? {
                    val priority = if (highAccuracy) {
                        Priority.PRIORITY_HIGH_ACCURACY
                    } else {
                        Priority.PRIORITY_BALANCED_POWER_ACCURACY
                    }
                    val loc = fetchFreshLocation(priority) ?: return null
                    return LocationFix(
                        latitude = loc.latitude,
                        longitude = loc.longitude,
                        accuracyMeters = loc.accuracy,
                        ageMs = computeFixAgeMs(loc)
                    )
                }
            },
            alarms = object : SlotAlarmPort {
                override fun cancelSlotAlarms(slotKey: String) {
                    ClassWindowScheduler.cancelSlotAlarms(applicationContext, slotKey)
                }
            },
            notifier = object : NotificationPort {
                override fun notifyUnverified(slot: PlannedSlot) {
                    NotificationHelper.showUnverifiedNotification(
                        context = applicationContext,
                        scheduleId = slot.scheduleId,
                        date = slot.date,
                        courseName = slot.courseName,
                        courseIcon = slot.courseIcon,
                        courseColor = slot.courseColor
                    )
                }
            }
        )

        val mode = inputData.getString(KEY_MODE) ?: MODE_PROBE
        val targetSlotKey = inputData.getString(KEY_SLOT_KEY)
        if (engine.processTrigger(mode, targetSlotKey)) {
            PendingMarksWorker.enqueue(applicationContext)
        }
        return Result.success()
    }

    private fun hasLocationPermission(): Boolean {
        val fine = ContextCompat.checkSelfPermission(
            applicationContext,
            Manifest.permission.ACCESS_FINE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED
        val coarse = ContextCompat.checkSelfPermission(
            applicationContext,
            Manifest.permission.ACCESS_COARSE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED
        val bg = Build.VERSION.SDK_INT < Build.VERSION_CODES.Q ||
            ContextCompat.checkSelfPermission(
                applicationContext,
                Manifest.permission.ACCESS_BACKGROUND_LOCATION
            ) == PackageManager.PERMISSION_GRANTED
        return (fine || coarse) && bg
    }

    private fun computeFixAgeMs(location: Location): Long {
        val elapsedNowNs = SystemClock.elapsedRealtimeNanos()
        val ageFromElapsed = (elapsedNowNs - location.elapsedRealtimeNanos) / 1_000_000L
        if (ageFromElapsed >= 0L) return ageFromElapsed
        return maxOf(0L, System.currentTimeMillis() - location.time)
    }

    @SuppressLint("MissingPermission")
    private suspend fun fetchFreshLocation(priority: Int): Location? {
        if (!hasLocationPermission()) return null
        val client = LocationServices.getFusedLocationProviderClient(applicationContext)
        val request = CurrentLocationRequest.Builder()
            .setPriority(priority)
            .setMaxUpdateAgeMillis(60_000L)
            .setDurationMillis(10_000L)
            .build()

        val cts = CancellationTokenSource()
        return suspendCancellableCoroutine { cont ->
            cont.invokeOnCancellation { cts.cancel() }
            client.getCurrentLocation(request, cts.token)
                .addOnSuccessListener { loc ->
                    if (cont.isActive) cont.resume(loc)
                }
                .addOnFailureListener {
                    if (cont.isActive) cont.resume(null)
                }
                .addOnCanceledListener {
                    if (cont.isActive) cont.resume(null)
                }
        }
    }

    companion object {
        const val KEY_MODE = "mode"
        const val KEY_SLOT_KEY = "slot_key"
        const val MODE_PROBE = AutoAttendanceEngine.MODE_PROBE
        const val MODE_FINALIZE = AutoAttendanceEngine.MODE_FINALIZE
        const val MODE_GEOFENCE = AutoAttendanceEngine.MODE_GEOFENCE

        fun enqueue(context: Context, mode: String, slotKey: String?) {
            val data = Data.Builder()
                .putString(KEY_MODE, mode)
                .apply {
                    if (!slotKey.isNullOrBlank()) putString(KEY_SLOT_KEY, slotKey)
                }
                .build()

            val uniqueName = if (mode == MODE_FINALIZE && !slotKey.isNullOrBlank()) {
                "monittor_finalize_$slotKey"
            } else {
                "monittor_probe_${slotKey ?: "geofence"}"
            }

            val req = OneTimeWorkRequestBuilder<ClassProbeWorker>()
                .setInputData(data)
                .setExpedited(OutOfQuotaPolicy.RUN_AS_NON_EXPEDITED_WORK_REQUEST)
                .build()

            WorkManager.getInstance(context).enqueueUniqueWork(
                uniqueName,
                ExistingWorkPolicy.REPLACE,
                req
            )
        }
    }
}
