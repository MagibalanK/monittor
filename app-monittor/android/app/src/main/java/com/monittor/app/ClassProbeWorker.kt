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
        val store = LocalStore(applicationContext)
        val plan = store.loadPlan() ?: return Result.success()
        if (!plan.enabled || plan.slots.isEmpty() || store.getAuthToken().isNullOrBlank()) {
            return Result.success()
        }

        val mode = inputData.getString(KEY_MODE) ?: MODE_PROBE
        val targetSlotKey = inputData.getString(KEY_SLOT_KEY)
        val zoneById = plan.zones.associateBy { it.id }
        val nowMs = System.currentTimeMillis()

        val activeSlots = plan.slots.filter { slot ->
            val state = store.getSlotState(slot.slotKey)
            if (state?.resolvedStatus != null) return@filter false
            val window = ClassWindowScheduler.parseWindowMillis(slot.date, slot.startTime, slot.endTime)
                ?: return@filter false
            val (startMs, endMs) = window
            if (mode == MODE_FINALIZE && slot.slotKey == targetSlotKey) {
                nowMs >= startMs
            } else {
                nowMs in startMs..(endMs + 2L * 60_000L)
            }
        }

        if (activeSlots.isEmpty()) return Result.success()

        val slotsNeedingFix = activeSlots.filter { slot ->
            if (mode == MODE_FINALIZE && slot.slotKey == targetSlotKey) return@filter true
            val lastProbeMs = store.getSlotState(slot.slotKey)?.lastProbeMs ?: 0L
            (nowMs - lastProbeMs) >= PROBE_DEDUP_MS
        }

        var locationFix: Location? = null
        if (slotsNeedingFix.isNotEmpty() && hasLocationPermission()) {
            locationFix = fetchFreshLocation(Priority.PRIORITY_BALANCED_POWER_ACCURACY)
            val needsHighAccuracy = locationFix == null ||
                computeFixAgeMs(locationFix) > LocationEvaluator.MAX_FIX_AGE_MS ||
                locationFix.accuracy > 75f
            if (needsHighAccuracy) {
                val preciseFix = fetchFreshLocation(Priority.PRIORITY_HIGH_ACCURACY)
                if (preciseFix != null && (locationFix == null || preciseFix.accuracy <= locationFix.accuracy)) {
                    locationFix = preciseFix
                }
            }
        }

        var enqueuedAnyMark = false

        for (slot in slotsNeedingFix) {
            val targetZones = slot.zoneIds.mapNotNull { zoneById[it] }
            if (targetZones.isEmpty()) continue

            if (locationFix == null) {
                store.insertProbeLog(
                    scheduleId = slot.scheduleId,
                    courseName = slot.courseName,
                    zoneName = null,
                    outcome = FixOutcome.INDETERMINATE.name,
                    distanceMeters = null,
                    accuracyMeters = null,
                    note = if (hasLocationPermission()) "No location fix" else "Permission missing"
                )
                continue
            }

            val fixAgeMs = computeFixAgeMs(locationFix)
            val eval = LocationEvaluator.evaluateFix(
                latitude = locationFix.latitude,
                longitude = locationFix.longitude,
                accuracyMeters = locationFix.accuracy,
                fixAgeMs = fixAgeMs,
                targetZones = targetZones
            )

            store.insertProbeLog(
                scheduleId = slot.scheduleId,
                courseName = slot.courseName,
                zoneName = eval.matchedZone?.name ?: eval.nearestZone?.name,
                outcome = eval.outcome.name,
                distanceMeters = eval.nearestDistanceMeters,
                accuracyMeters = locationFix.accuracy.toDouble(),
                note = mode
            )

            if (eval.outcome == FixOutcome.INSIDE) {
                val matchedName = eval.matchedZone?.name
                store.recordProbeOutcome(slot.slotKey, FixOutcome.INSIDE, nowMs, "ATTENDED")
                ClassWindowScheduler.cancelSlotAlarms(applicationContext, slot.slotKey)
                store.enqueuePendingMark(slot, "ATTENDED", matchedName)
                enqueuedAnyMark = true
            } else {
                store.recordProbeOutcome(slot.slotKey, eval.outcome, nowMs)
            }
        }

        if (mode == MODE_FINALIZE && !targetSlotKey.isNullOrBlank()) {
            val finalizeSlot = activeSlots.firstOrNull { it.slotKey == targetSlotKey }
            if (finalizeSlot != null) {
                val latestState = store.getSlotState(finalizeSlot.slotKey)
                if (latestState?.resolvedStatus == null) {
                    if ((latestState?.insideHits ?: 0) >= 1) {
                        store.markSlotResolved(finalizeSlot.slotKey, "ATTENDED")
                        store.enqueuePendingMark(finalizeSlot, "ATTENDED", null)
                        enqueuedAnyMark = true
                    } else if (plan.markAbsentOnMiss && (latestState?.outsideHits ?: 0) >= MIN_OUTSIDE_FOR_ABSENT) {
                        store.markSlotResolved(finalizeSlot.slotKey, "ABSENT")
                        store.enqueuePendingMark(finalizeSlot, "ABSENT", null)
                        enqueuedAnyMark = true
                    } else {
                        store.markSlotResolved(finalizeSlot.slotKey, "INDETERMINATE")
                        NotificationHelper.showUnverifiedNotification(
                            context = applicationContext,
                            scheduleId = finalizeSlot.scheduleId,
                            date = finalizeSlot.date,
                            courseName = finalizeSlot.courseName
                        )
                    }
                }
            }
        }

        if (enqueuedAnyMark) {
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
        const val MODE_PROBE = "PROBE"
        const val MODE_FINALIZE = "FINALIZE"
        const val MODE_GEOFENCE = "GEOFENCE"
        private const val PROBE_DEDUP_MS = 55_000L
        private const val MIN_OUTSIDE_FOR_ABSENT = 2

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
