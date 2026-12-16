package com.monittor.app

import android.Manifest
import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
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
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.concurrent.TimeUnit

object ClassWindowScheduler {
    private const val PROBE_FRACTIONS = 5
    private val PROBE_FRACTION_STEPS = doubleArrayOf(0.10, 0.30, 0.50, 0.70, 0.90)
    private const val FINALIZE_GRACE_MS = 3L * 60L * 1000L
    private const val STALE_WINDOW_GRACE_MS = 30L * 60L * 1000L
    private const val REFRESH_WORK_NAME = "monittor_refresh_auto_attendance_plan"

    fun parseWindowMillis(dateIso: String, startHm: String, endHm: String): Pair<Long, Long>? {
        return try {
            val fmt = SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.US).apply {
                isLenient = false
            }
            val start = fmt.parse("$dateIso $startHm")?.time ?: return null
            val end = fmt.parse("$dateIso $endHm")?.time ?: return null
            if (end <= start) return null
            start to end
        } catch (_: Exception) {
            null
        }
    }

    fun rescheduleFromStore(context: Context): Int {
        val store = LocalStore(context)
        val plan = store.loadPlan()
        return schedulePlan(context, store, plan)
    }

    fun schedulePlan(context: Context, store: LocalStore, plan: AutoAttendancePlan?): Int {
        val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        cancelAllGeofences(context)

        if (plan == null || !plan.enabled || plan.slots.isEmpty()) {
            WorkManager.getInstance(context).cancelUniqueWork(REFRESH_WORK_NAME)
            return 0
        }

        schedulePeriodicPlanRefresh(context)

        val nowMs = System.currentTimeMillis()
        var scheduledSlots = 0
        val activeZoneIds = mutableSetOf<String>()

        for (slot in plan.slots) {
            val state = store.getSlotState(slot.slotKey)
            if (state?.resolvedStatus != null) continue

            val window = parseWindowMillis(slot.date, slot.startTime, slot.endTime) ?: continue
            val (startMs, endMs) = window
            val finalizeMs = endMs + FINALIZE_GRACE_MS
            if (nowMs > finalizeMs + STALE_WINDOW_GRACE_MS) continue

            scheduledSlots += 1
            activeZoneIds.addAll(slot.zoneIds)

            val duration = endMs - startMs
            var scheduledAnyProbe = false

            for (i in 0 until PROBE_FRACTIONS) {
                val triggerAt = startMs + (duration * PROBE_FRACTION_STEPS[i]).toLong()
                if (triggerAt <= nowMs) continue
                scheduledAnyProbe = true
                val pending = buildAlarmPendingIntent(
                    context = context,
                    slotKey = slot.slotKey,
                    index = i,
                    action = ProbeAlarmReceiver.ACTION_PROBE
                )
                alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pending)
            }

            // If we are already inside the class window and no recent probe ran, probe soon
            if (nowMs in startMs..endMs && (!scheduledAnyProbe || (nowMs - (state?.lastProbeMs ?: 0L)) > 3L * 60_000L)) {
                val pending = buildAlarmPendingIntent(
                    context = context,
                    slotKey = slot.slotKey,
                    index = PROBE_FRACTIONS + 1,
                    action = ProbeAlarmReceiver.ACTION_PROBE
                )
                alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, nowMs + 5_000L, pending)
            }

            val finalizeAt = maxOf(finalizeMs, nowMs + 10_000L)
            val finalizePending = buildAlarmPendingIntent(
                context = context,
                slotKey = slot.slotKey,
                index = PROBE_FRACTIONS,
                action = ProbeAlarmReceiver.ACTION_FINALIZE
            )
            alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, finalizeAt, finalizePending)
        }

        val activeZones = plan.zones.filter { activeZoneIds.contains(it.id) }
        registerGeofencesIfPermitted(context, activeZones)

        return scheduledSlots
    }

    fun cancelSlotAlarms(context: Context, slotKey: String) {
        val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        for (i in 0..PROBE_FRACTIONS + 1) {
            val action = if (i == PROBE_FRACTIONS) ProbeAlarmReceiver.ACTION_FINALIZE else ProbeAlarmReceiver.ACTION_PROBE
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
