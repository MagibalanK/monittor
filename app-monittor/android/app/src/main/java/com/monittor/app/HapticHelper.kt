package com.monittor.app

import android.content.Context
import android.os.Build
import android.os.VibrationAttributes
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager

object HapticHelper {
    private const val PREFS_NAME = "monittor_ui_prefs"
    private const val KEY_ENABLED = "haptics_enabled"
    private const val KEY_DURATION_MS = "haptics_duration_ms"

    const val DEFAULT_ENABLED = true
    const val DEFAULT_DURATION_MS = 30
    const val MIN_DURATION_MS = 1
    const val MAX_DURATION_MS = 100

    fun clampDurationMs(raw: Int): Int = raw.coerceIn(MIN_DURATION_MS, MAX_DURATION_MS)

    fun savePrefs(context: Context, enabled: Boolean, durationMs: Int) {
        context.applicationContext
            .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putBoolean(KEY_ENABLED, enabled)
            .putInt(KEY_DURATION_MS, clampDurationMs(durationMs))
            .apply()
    }

    fun isEnabled(context: Context): Boolean =
        context.applicationContext
            .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getBoolean(KEY_ENABLED, DEFAULT_ENABLED)

    fun getDurationMs(context: Context): Int {
        val raw = context.applicationContext
            .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getInt(KEY_DURATION_MS, DEFAULT_DURATION_MS)
        return clampDurationMs(raw)
    }

    fun vibrate(context: Context, durationMs: Int) {
        val ms = clampDurationMs(durationMs).toLong()
        val vibrator = resolveVibrator(context.applicationContext) ?: return
        if (!vibrator.hasVibrator()) return
        runCatching {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val effect = VibrationEffect.createOneShot(ms, VibrationEffect.DEFAULT_AMPLITUDE)
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    val attrs = VibrationAttributes.Builder()
                        .setUsage(VibrationAttributes.USAGE_TOUCH)
                        .build()
                    vibrator.vibrate(effect, attrs)
                } else {
                    vibrator.vibrate(effect)
                }
            } else {
                @Suppress("DEPRECATION")
                vibrator.vibrate(ms)
            }
        }
    }

    @Suppress("DEPRECATION")
    private fun resolveVibrator(context: Context): Vibrator? {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            context.getSystemService(VibratorManager::class.java)?.defaultVibrator
        } else {
            context.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
        }
    }
}
