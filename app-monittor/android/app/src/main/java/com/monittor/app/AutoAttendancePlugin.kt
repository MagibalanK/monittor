package com.monittor.app

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.location.LocationManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import androidx.core.content.ContextCompat
import androidx.core.location.LocationManagerCompat
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import com.google.android.gms.location.CurrentLocationRequest
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import com.google.android.gms.tasks.CancellationTokenSource

@CapacitorPlugin(
    name = "AutoAttendance",
    permissions = [
        Permission(
            strings = [
                Manifest.permission.ACCESS_FINE_LOCATION,
                Manifest.permission.ACCESS_COARSE_LOCATION
            ],
            alias = "location"
        ),
        Permission(
            strings = [Manifest.permission.ACCESS_BACKGROUND_LOCATION],
            alias = "backgroundLocation"
        ),
        Permission(
            strings = [Manifest.permission.POST_NOTIFICATIONS],
            alias = "notifications"
        )
    ]
)
class AutoAttendancePlugin : Plugin() {
    private val store by lazy { LocalStore.getInstance(context) }

    @PluginMethod
    fun setAuthSession(call: PluginCall) {
        val token = call.getString("token")?.trim().orEmpty()
        val apiBaseUrl = call.getString("apiBaseUrl")?.trim().orEmpty()
        if (token.isEmpty() || apiBaseUrl.isEmpty()) {
            call.reject("token and apiBaseUrl are required")
            return
        }
        store.setAuthSession(token, apiBaseUrl)
        call.resolve()
    }

    @PluginMethod
    fun clearAuthSession(call: PluginCall) {
        store.clearAuthSession()
        ClassWindowScheduler.schedulePlan(context, store, null)
        TodayWidgetStore.clear(context)
        TodayWidgetProvider.refreshAll(context)
        TimetableImageCache.clearAll(context)
        call.resolve()
    }

    @PluginMethod
    fun syncPlan(call: PluginCall) {
        val planJson = call.getString("planJson").orEmpty()
        store.savePlanJson(planJson)
        val parsed = AutoAttendancePlan.fromJson(planJson)
        val count = ClassWindowScheduler.schedulePlan(context, store, parsed)
        PendingMarksWorker.enqueue(context)
        call.resolve(JSObject().apply { put("scheduledCount", count) })
    }

    @PluginMethod
    fun getPermissionStatus(call: PluginCall) {
        call.resolve(buildPermissionStatusJson())
    }

    @PluginMethod
    fun requestForegroundLocation(call: PluginCall) {
        if (hasForegroundLocation()) {
            call.resolve(JSObject().apply { put("granted", true) })
            return
        }
        requestPermissionForAlias("location", call, "onForegroundLocationResult")
    }

    @PermissionCallback
    private fun onForegroundLocationResult(call: PluginCall) {
        call.resolve(JSObject().apply { put("granted", hasForegroundLocation()) })
    }

    @PluginMethod
    fun requestBackgroundLocation(call: PluginCall) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            call.resolve(JSObject().apply { put("granted", hasForegroundLocation()) })
            return
        }
        if (hasBackgroundLocation()) {
            call.resolve(JSObject().apply { put("granted", true) })
            return
        }
        if (!hasForegroundLocation()) {
            call.resolve(JSObject().apply { put("granted", false) })
            return
        }
        requestPermissionForAlias("backgroundLocation", call, "onBackgroundLocationResult")
    }

    @PermissionCallback
    private fun onBackgroundLocationResult(call: PluginCall) {
        call.resolve(JSObject().apply { put("granted", hasBackgroundLocation()) })
    }

    @PluginMethod
    fun requestNotificationPermission(call: PluginCall) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU || hasNotifications()) {
            call.resolve(JSObject().apply { put("granted", true) })
            return
        }
        requestPermissionForAlias("notifications", call, "onNotificationResult")
    }

    @PermissionCallback
    private fun onNotificationResult(call: PluginCall) {
        call.resolve(JSObject().apply { put("granted", hasNotifications()) })
    }

    @PluginMethod
    fun openAppSettings(call: PluginCall) {
        val intent = Intent(
            Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
            Uri.fromParts("package", context.packageName, null)
        ).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
        call.resolve()
    }

    @PluginMethod
    fun openBatteryOptimizationSettings(call: PluginCall) {
        val powerManager = context.getSystemService(Context.POWER_SERVICE) as PowerManager
        if (powerManager.isIgnoringBatteryOptimizations(context.packageName)) {
            call.resolve()
            return
        }
        val pkgUri = Uri.fromParts("package", context.packageName, null)
        val candidates = listOf(
            Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, pkgUri),
            Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, pkgUri),
            Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
        )
        for (intent in candidates) {
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            try {
                context.startActivity(intent)
                call.resolve()
                return
            } catch (_: Exception) {
                // Fall back to the next settings screen on OEMs that block direct prompts
            }
        }
        call.reject("Could not open battery optimization settings.")
    }

    @SuppressLint("MissingPermission")
    @PluginMethod
    fun getCurrentPositionOnce(call: PluginCall) {
        if (!hasForegroundLocation()) {
            call.reject("Location permission is required.")
            return
        }
        val client = LocationServices.getFusedLocationProviderClient(context)
        val request = CurrentLocationRequest.Builder()
            .setPriority(Priority.PRIORITY_HIGH_ACCURACY)
            .setMaxUpdateAgeMillis(15_000L)
            .setDurationMillis(12_000L)
            .build()
        val cts = CancellationTokenSource()
        client.getCurrentLocation(request, cts.token)
            .addOnSuccessListener { loc ->
                if (loc == null) {
                    call.reject("Could not read GPS location. Make sure Location Services are on.")
                } else {
                    call.resolve(
                        JSObject().apply {
                            put("latitude", loc.latitude)
                            put("longitude", loc.longitude)
                            put("accuracyMeters", loc.accuracy.toDouble())
                        }
                    )
                }
            }
            .addOnFailureListener { err ->
                call.reject(err.message ?: "Location request failed.")
            }
    }

    @PluginMethod
    fun getLocalLogs(call: PluginCall) {
        val logs = store.getProbeLogs()
        val arr = JSArray()
        for (entry in logs) {
            arr.put(
                JSObject().apply {
                    put("id", entry.id)
                    put("timestampMs", entry.timestampMs)
                    put("scheduleId", entry.scheduleId)
                    put("courseName", entry.courseName)
                    put("zoneName", entry.zoneName)
                    put("outcome", entry.outcome)
                    put("distanceMeters", entry.distanceMeters)
                    put("accuracyMeters", entry.accuracyMeters)
                    put("note", entry.note)
                }
            )
        }
        call.resolve(JSObject().apply { put("logs", arr) })
    }

    @PluginMethod
    fun clearLocalLogs(call: PluginCall) {
        store.clearProbeLogs()
        call.resolve()
    }

    @PluginMethod
    fun setThemePreference(call: PluginCall) {
        val themeMode = call.getString("themeMode")
        val darkPalette = call.getString("darkPalette")
        ThemeSplashPrefs.saveThemePreference(context, themeMode, darkPalette)
        ThemeSplashPrefs.applySystemNightMode(context, themeMode)
        TodayWidgetProvider.refreshAll(context)
        (activity as? MainActivity)?.applyCurrentTheme()
        call.resolve()
    }

    @PluginMethod
    fun notifyAppReady(call: PluginCall) {
        (activity as? MainActivity)?.markWebAppReady()
        call.resolve()
    }

    @PluginMethod
    fun consumePendingNavTab(call: PluginCall) {
        val tab = (activity as? MainActivity)?.consumePendingNavTab()
        call.resolve(JSObject().apply {
            if (tab != null) put("tab", tab)
        })
    }

    @PluginMethod
    fun syncTodayWidget(call: PluginCall) {
        val snapshotJson = call.getString("snapshotJson").orEmpty()
        if (snapshotJson.isNotBlank()) {
            TodayWidgetStore.saveSnapshotJson(context, snapshotJson)
        }
        TodayWidgetProvider.refreshAll(context)
        TodayWidgetProvider.scheduleMidnightRefresh(context)
        call.resolve()
    }

    @PluginMethod
    fun consumeWidgetDataDirty(call: PluginCall) {
        val dirty = TodayWidgetStore.consumeDataDirty(context)
        call.resolve(JSObject().apply { put("dirty", dirty) })
    }

    @PluginMethod
    fun setHapticsPreference(call: PluginCall) {
        val enabled = call.getBoolean("enabled", HapticHelper.DEFAULT_ENABLED) ?: HapticHelper.DEFAULT_ENABLED
        val durationMs = call.getInt("durationMs", HapticHelper.DEFAULT_DURATION_MS) ?: HapticHelper.DEFAULT_DURATION_MS
        HapticHelper.savePrefs(context, enabled, durationMs)
        call.resolve()
    }

    @PluginMethod
    fun vibrate(call: PluginCall) {
        val durationMs = call.getInt("durationMs", HapticHelper.getDurationMs(context))
            ?: HapticHelper.getDurationMs(context)
        HapticHelper.vibrate(context, durationMs)
        call.resolve()
    }

    @PluginMethod
    fun getCachedTimetableImage(call: PluginCall) {
        val semesterId = call.getString("semesterId")?.trim().orEmpty()
        val version = call.getString("version")?.trim().orEmpty()
        val cached = TimetableImageCache.get(context, semesterId, version)
        if (cached == null) {
            call.resolve(JSObject().apply { put("found", false) })
            return
        }
        call.resolve(
            JSObject().apply {
                put("found", true)
                put("mimeType", cached.mimeType)
                put("dataBase64", cached.dataBase64)
            }
        )
    }

    @PluginMethod
    fun saveCachedTimetableImage(call: PluginCall) {
        val semesterId = call.getString("semesterId")?.trim().orEmpty()
        val version = call.getString("version")?.trim().orEmpty()
        val mimeType = call.getString("mimeType")?.trim().orEmpty().ifEmpty { "image/webp" }
        val dataBase64 = call.getString("dataBase64").orEmpty()
        val saved = TimetableImageCache.save(context, semesterId, version, mimeType, dataBase64)
        call.resolve(JSObject().apply { put("saved", saved) })
    }

    @PluginMethod
    fun deleteCachedTimetableImage(call: PluginCall) {
        val semesterId = call.getString("semesterId")?.trim().orEmpty()
        TimetableImageCache.delete(context, semesterId)
        call.resolve()
    }

    private fun hasForegroundLocation(): Boolean {
        val fine = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.ACCESS_FINE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED
        val coarse = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.ACCESS_COARSE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED
        return fine || coarse || getPermissionState("location") == PermissionState.GRANTED
    }

    private fun hasBackgroundLocation(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return hasForegroundLocation()
        return ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.ACCESS_BACKGROUND_LOCATION
        ) == PackageManager.PERMISSION_GRANTED ||
            getPermissionState("backgroundLocation") == PermissionState.GRANTED
    }

    private fun hasNotifications(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return true
        return ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.POST_NOTIFICATIONS
        ) == PackageManager.PERMISSION_GRANTED
    }

    private fun isIgnoringBatteryOptimizations(): Boolean {
        val pm = context.getSystemService(Context.POWER_SERVICE) as? PowerManager ?: return true
        return pm.isIgnoringBatteryOptimizations(context.packageName)
    }

    private fun isLocationServicesEnabled(): Boolean {
        val lm = context.getSystemService(Context.LOCATION_SERVICE) as? LocationManager ?: return false
        return LocationManagerCompat.isLocationEnabled(lm)
    }

    private fun buildPermissionStatusJson(): JSObject {
        return JSObject().apply {
            put("foregroundLocation", hasForegroundLocation())
            put("backgroundLocation", hasBackgroundLocation())
            put("notifications", hasNotifications())
            put("ignoringBatteryOptimizations", isIgnoringBatteryOptimizations())
            put("locationServicesEnabled", isLocationServicesEnabled())
        }
    }
}
