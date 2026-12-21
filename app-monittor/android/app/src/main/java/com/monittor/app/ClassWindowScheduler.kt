package com.monittor.app

import android.Manifest
import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import androidx.core.content.ContextCompat
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import com.google.android.gms.location.Geofence
import com.google.android.gms.location.GeofencingRequest
import com.google.android.gms.location.LocationServices
import java.util.concurrent.TimeUnit

object ClassWindowScheduler {
    private const val PROBE_FRACTIONS = AutoAttendanceEngine.PROBE_FRACTIONS
    private const val REFRESH_WORK_NAME = "monittor_refresh_auto_attendance_plan"

    fun parseWindowMillis(
        dateIso: String,
        startHm: String,
        endHm: String,
        timezoneId: String = AutoAttendancePlan.DEFAULT_TIMEZONE
    ): Pair<Long, Long>? = AutoAttendanceEngine.parseWindowMillis(dateIso, startHm, endHm, timezoneId)

    fun rescheduleFromStore(context: Context): Int {
        val store = LocalStore.getInstance(context)
        val plan = store.loadPlan()
        return schedulePlan(context, store, plan)
    }

    fun schedulePlan(context: Context, store: LocalStore, plan: AutoAttendancePlan?): Int {
        val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        cancelAllGeofences(context)

        val nowMs = System.currentTimeMillis()
        store.pruneOldSlotStates(nowMs)

        val previousKeys = store.getScheduledSlotKeys()
        val decision = AutoAttendanceEngine.computeSchedulePlan(
            plan = plan,
            getSlotState = { store.getSlotState(it) },
            nowMs = nowMs,
            previousSlotKeys = previousKeys
        )

        for (staleKey in decision.slotKeysToCancel) {
            cancelSlotAlarms(context, staleKey)
        }

        if (plan == null || !plan.enabled || plan.slots.isEmpty()) {
            store.saveScheduledSlotKeys(emptySet())
            WorkManager.getInstance(context).cancelUniqueWork(REFRESH_WORK_NAME)
            return 0
        }

        schedulePeriodicPlanRefresh(context)

        val scheduledKeys = mutableSetOf<String>()
        for (slotPlan in decision.slotPlans) {
            val slotKey = slotPlan.slot.slotKey
            scheduledKeys.add(slotKey)

            slotPlan.probeTriggersMs.forEachIndexed { index, triggerAt ->
                val pending = buildAlarmPendingIntent(
                    context = context,
                    slotKey = slotKey,
                    index = index,
                    action = ProbeAlarmReceiver.ACTION_PROBE
                )
                alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pending)
            }

            slotPlan.immediateProbeAtMs?.let { triggerAt ->
                val pending = buildAlarmPendingIntent(
                    context = context,
                    slotKey = slotKey,
                    index = PROBE_FRACTIONS + 1,
                    action = ProbeAlarmReceiver.ACTION_PROBE
                )
                alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pending)
            }

            val finalizePending = buildAlarmPendingIntent(
                context = context,
                slotKey = slotKey,
                index = PROBE_FRACTIONS,
                action = ProbeAlarmReceiver.ACTION_FINALIZE
            )
            alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, slotPlan.finalizeAtMs, finalizePending)
        }

        store.saveScheduledSlotKeys(scheduledKeys)
        val activeZones = plan.zones.filter { decision.activeZoneIds.contains(it.id) }
        registerGeofencesIfPermitted(context, activeZones)

        return decision.slotPlans.size
    }

    fun cancelSlotAlarms(context: Context, slotKey: String) {
        val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        for (i in 0..PROBE_FRACTIONS + 1) {
            val action = if (i == PROBE_FRACTIONS) {
                ProbeAlarmReceiver.ACTION_FINALIZE
            } else {
                ProbeAlarmReceiver.ACTION_PROBE
            }
            val pending = buildAlarmPendingIntent(context, slotKey, i, action)
            alarmManager.cancel(pending)
            pending.cancel()
        }
    }

    private fun buildAlarmPendingIntent(
        context: Context,
        slotKey: String,
        index: Int,
        action: String
    ): PendingIntent {
        val intent = Intent(context, ProbeAlarmReceiver::class.java).apply {
            this.action = action
            // Unique URI guarantees PendingIntent identity even if two slotKeys hash-collide.
            data = Uri.Builder()
                .scheme("monittor")
                .authority("alarm")
                .appendPath(slotKey)
                .appendPath(index.toString())
                .build()
            putExtra(ProbeAlarmReceiver.EXTRA_SLOT_KEY, slotKey)
        }
        val requestCode = (slotKey.hashCode() * 31) + index
        return PendingIntent.getBroadcast(
            context,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
    }

    private fun schedulePeriodicPlanRefresh(context: Context) {
        val constraints = Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .build()
        val request = PeriodicWorkRequestBuilder<RefreshPlanWorker>(12, TimeUnit.HOURS)
            .setConstraints(constraints)
            .build()
        WorkManager.getInstance(context).enqueueUniquePeriodicWork(
            REFRESH_WORK_NAME,
            ExistingPeriodicWorkPolicy.KEEP,
            request
        )
    }

    private fun geofencePendingIntent(context: Context): PendingIntent {
        val intent = Intent(context, GeofenceTransitionReceiver::class.java)
        val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
        } else {
            PendingIntent.FLAG_UPDATE_CURRENT
        }
        return PendingIntent.getBroadcast(context, 4201, intent, flags)
    }

    private fun cancelAllGeofences(context: Context) {
        try {
            LocationServices.getGeofencingClient(context)
                .removeGeofences(geofencePendingIntent(context))
        } catch (_: Exception) {
            // Ignore when Play Services is unavailable
        }
    }

    private fun registerGeofencesIfPermitted(context: Context, zones: List<LocationZone>) {
        if (zones.isEmpty()) return
        val hasFine = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.ACCESS_FINE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED
        val hasBg = Build.VERSION.SDK_INT < Build.VERSION_CODES.Q ||
            ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.ACCESS_BACKGROUND_LOCATION
            ) == PackageManager.PERMISSION_GRANTED

        if (!hasFine || !hasBg) return

        val geofences = zones.take(90).map { zone ->
            Geofence.Builder()
                .setRequestId(zone.id)
                .setCircularRegion(zone.latitude, zone.longitude, zone.radiusMeters.toFloat())
                .setExpirationDuration(7L * 24L * 60L * 60L * 1000L)
                .setTransitionTypes(Geofence.GEOFENCE_TRANSITION_ENTER)
                .build()
        }

        if (geofences.isEmpty()) return

        val request = GeofencingRequest.Builder()
            .setInitialTrigger(GeofencingRequest.INITIAL_TRIGGER_ENTER)
            .addGeofences(geofences)
            .build()

        try {
            LocationServices.getGeofencingClient(context)
                .addGeofences(request, geofencePendingIntent(context))
        } catch (_: SecurityException) {
            // Permission revoked concurrently
        }
    }
}
