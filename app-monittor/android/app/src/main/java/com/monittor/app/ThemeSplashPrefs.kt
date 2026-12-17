package com.monittor.app

import android.app.Activity
import android.app.UiModeManager
import android.content.Context
import android.content.res.Configuration
import android.os.Build
import android.view.View
import android.webkit.WebView
import android.widget.ImageView
import androidx.appcompat.app.AppCompatDelegate
import androidx.core.graphics.drawable.DrawableCompat
import androidx.core.view.WindowCompat

data class SplashThemeColors(
    val isDark: Boolean,
    val canvasBg: Int,
    val chromeBg: Int,
    val brandColor: Int
)

object ThemeSplashPrefs {
    private const val PREFS_NAME = "monittor_ui_prefs"
    private const val KEY_THEME_MODE = "theme_mode"
    private const val KEY_DARK_PALETTE = "dark_palette"

    const val MODE_SYSTEM = "system"
    const val MODE_LIGHT = "light"
    const val MODE_DARK = "dark"

    const val PALETTE_GRAPHITE = "graphite"
    const val PALETTE_MIDNIGHT = "midnight"
    const val PALETTE_OBSIDIAN = "obsidian"

    // Exact hex tokens mirrored from web-monittor/src/lib/theme.ts
    const val COLOR_LIGHT_CANVAS = 0xFFFBFBFD.toInt()
    const val COLOR_GRAPHITE_CANVAS = 0xFF151515.toInt()
    const val COLOR_GRAPHITE_CHROME = 0xFF0D0D0D.toInt()
    const val COLOR_MIDNIGHT_CANVAS = 0xFF13161F.toInt()
    const val COLOR_OBSIDIAN_CANVAS = 0xFF000000.toInt()
    const val COLOR_BRAND_LIGHT = 0xFF25D366.toInt()
    const val COLOR_BRAND_DARK = 0xFF1DAA64.toInt()

    fun normalizeThemeMode(raw: String?): String = when (raw?.trim()?.lowercase()) {
        MODE_LIGHT -> MODE_LIGHT
        MODE_DARK -> MODE_DARK
        else -> MODE_SYSTEM
    }

    fun normalizeDarkPalette(raw: String?): String = when (raw?.trim()?.lowercase()) {
        PALETTE_MIDNIGHT -> PALETTE_MIDNIGHT
        PALETTE_OBSIDIAN -> PALETTE_OBSIDIAN
        else -> PALETTE_GRAPHITE
    }

    fun resolveThemeColors(
        themeMode: String?,
        darkPalette: String?,
        systemNightMode: Boolean
    ): SplashThemeColors {
        val normalizedMode = normalizeThemeMode(themeMode)
        val isDark = when (normalizedMode) {
            MODE_DARK -> true
            MODE_LIGHT -> false
            else -> systemNightMode
        }
        if (!isDark) {
            return SplashThemeColors(
                isDark = false,
                canvasBg = COLOR_LIGHT_CANVAS,
                chromeBg = COLOR_LIGHT_CANVAS,
                brandColor = COLOR_BRAND_LIGHT
            )
        }
        return when (normalizeDarkPalette(darkPalette)) {
            PALETTE_MIDNIGHT -> SplashThemeColors(
                isDark = true,
                canvasBg = COLOR_MIDNIGHT_CANVAS,
                chromeBg = COLOR_MIDNIGHT_CANVAS,
                brandColor = COLOR_BRAND_DARK
            )
            PALETTE_OBSIDIAN -> SplashThemeColors(
                isDark = true,
                canvasBg = COLOR_OBSIDIAN_CANVAS,
                chromeBg = COLOR_OBSIDIAN_CANVAS,
                brandColor = COLOR_BRAND_DARK
            )
            else -> SplashThemeColors(
                isDark = true,
                canvasBg = COLOR_GRAPHITE_CANVAS,
                chromeBg = COLOR_GRAPHITE_CHROME,
                brandColor = COLOR_BRAND_DARK
            )
        }
    }

    fun saveThemePreference(context: Context, themeMode: String?, darkPalette: String?) {
        val normalizedMode = normalizeThemeMode(themeMode)
        val normalizedPalette = normalizeDarkPalette(darkPalette)
        context.applicationContext
            .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_THEME_MODE, normalizedMode)
            .putString(KEY_DARK_PALETTE, normalizedPalette)
            .apply()
    }

    fun loadThemeMode(context: Context): String {
        val raw = context.applicationContext
            .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getString(KEY_THEME_MODE, MODE_SYSTEM)
        return normalizeThemeMode(raw)
    }

    fun loadDarkPalette(context: Context): String {
        val raw = context.applicationContext
            .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getString(KEY_DARK_PALETTE, PALETTE_GRAPHITE)
        return normalizeDarkPalette(raw)
    }

    fun isSystemInNightMode(context: Context): Boolean {
        val nightMask = context.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK
        return nightMask == Configuration.UI_MODE_NIGHT_YES
    }

    fun resolveForContext(context: Context): SplashThemeColors {
        return resolveThemeColors(
            themeMode = loadThemeMode(context),
            darkPalette = loadDarkPalette(context),
            systemNightMode = isSystemInNightMode(context)
        )
    }

    fun applyLegacyNightModePreCreate(themeMode: String) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) return
        val mode = when (normalizeThemeMode(themeMode)) {
            MODE_DARK -> AppCompatDelegate.MODE_NIGHT_YES
            MODE_LIGHT -> AppCompatDelegate.MODE_NIGHT_NO
            else -> AppCompatDelegate.MODE_NIGHT_FOLLOW_SYSTEM
        }
        if (AppCompatDelegate.getDefaultNightMode() != mode) {
            AppCompatDelegate.setDefaultNightMode(mode)
        }
    }

    fun applySystemNightMode(context: Context, themeMode: String?) {
        val normalized = normalizeThemeMode(themeMode)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val uiModeManager = context.getSystemService(UiModeManager::class.java) ?: return
            val target = when (normalized) {
                MODE_DARK -> UiModeManager.MODE_NIGHT_YES
                MODE_LIGHT -> UiModeManager.MODE_NIGHT_NO
                else -> UiModeManager.MODE_NIGHT_AUTO
            }
            runCatching { uiModeManager.setApplicationNightMode(target) }
        } else {
            applyLegacyNightModePreCreate(normalized)
        }
    }

    fun applyWindowColors(activity: Activity, webView: WebView?, colors: SplashThemeColors) {
        val window = activity.window
        window.decorView.setBackgroundColor(colors.canvasBg)
        webView?.setBackgroundColor(colors.canvasBg)
        val insetsController = WindowCompat.getInsetsController(window, window.decorView)
        insetsController.isAppearanceLightStatusBars = !colors.isDark
        insetsController.isAppearanceLightNavigationBars = !colors.isDark
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM) {
            @Suppress("DEPRECATION")
            run {
                window.statusBarColor = colors.chromeBg
                window.navigationBarColor = colors.canvasBg
            }
        }
    }

    fun styleSplashView(splashView: View, iconView: View?, colors: SplashThemeColors) {
        splashView.setBackgroundColor(colors.canvasBg)
        if (iconView is ImageView) {
            iconView.drawable?.mutate()?.let { DrawableCompat.setTint(it, colors.brandColor) }
        } else if (iconView != null) {
            iconView.background?.mutate()?.let { DrawableCompat.setTint(it, colors.brandColor) }
        }
    }
}
