package com.monittor.app

import android.app.Activity
import android.app.UiModeManager
import android.content.Context
import android.content.res.Configuration
import android.os.Build
import android.webkit.WebView
import androidx.appcompat.app.AppCompatDelegate
import androidx.core.view.WindowCompat

data class SplashThemeColors(
    val isDark: Boolean,
    val canvasBg: Int,
    val chromeBg: Int,
    val brandColor: Int
)

data class WidgetThemeColors(
    val isDark: Boolean,
    val canvasBg: Int,
    val surface: Int,
    val surfaceMuted: Int,
    val borderSubtle: Int,
    val inkPrimary: Int,
    val inkMuted: Int,
    val presentFill: Int,
    val presentInk: Int,
    val absentFill: Int,
    val absentInk: Int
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

    fun resolveWidgetColors(
        themeMode: String?,
        darkPalette: String?,
        systemNightMode: Boolean
    ): WidgetThemeColors {
        val base = resolveThemeColors(themeMode, darkPalette, systemNightMode)
        if (!base.isDark) {
            return WidgetThemeColors(
                isDark = false,
                canvasBg = 0xFFFBFBFD.toInt(),
                surface = 0xFFFFFFFF.toInt(),
                surfaceMuted = 0xFFF4F5F8.toInt(),
                borderSubtle = 0xFFD1D5DB.toInt(),
                inkPrimary = 0xFF111827.toInt(),
                inkMuted = 0xFF4B5563.toInt(),
                presentFill = 0xFF86EFAC.toInt(),
                presentInk = 0xFF022C22.toInt(),
                absentFill = 0xFFFDA4AF.toInt(),
                absentInk = 0xFF4C0519.toInt()
            )
        }
        return when (normalizeDarkPalette(darkPalette)) {
            PALETTE_MIDNIGHT -> WidgetThemeColors(
                isDark = true,
                canvasBg = 0xFF13161F.toInt(),
                surface = 0xFF212736.toInt(),
                surfaceMuted = 0xFF272D40.toInt(),
                borderSubtle = 0xFF353D53.toInt(),
                inkPrimary = 0xFFEDF1F7.toInt(),
                inkMuted = 0xFF9BA9BD.toInt(),
                presentFill = 0xFF2B5E47.toInt(),
                presentInk = 0xFFDCFCE7.toInt(),
                absentFill = 0xFF6D3342.toInt(),
                absentInk = 0xFFFFE4E6.toInt()
            )
            PALETTE_OBSIDIAN -> WidgetThemeColors(
                isDark = true,
                canvasBg = 0xFF000000.toInt(),
                surface = 0xFF101010.toInt(),
                surfaceMuted = 0xFF181818.toInt(),
                borderSubtle = 0xFF202020.toInt(),
                inkPrimary = 0xFFF5F5F5.toInt(),
                inkMuted = 0xFF9E9E9E.toInt(),
                presentFill = 0xFF224B39.toInt(),
                presentInk = 0xFFDCFCE7.toInt(),
                absentFill = 0xFF5A2A36.toInt(),
                absentInk = 0xFFFFE4E6.toInt()
            )
            else -> WidgetThemeColors(
                isDark = true,
                canvasBg = 0xFF151515.toInt(),
                surface = 0xFF1E1E1E.toInt(),
                surfaceMuted = 0xFF242424.toInt(),
                borderSubtle = 0xFF313131.toInt(),
                inkPrimary = 0xFFF2F2F2.toInt(),
                inkMuted = 0xFFA3A3A3.toInt(),
                presentFill = 0xFF2B5E47.toInt(),
                presentInk = 0xFFDCFCE7.toInt(),
                absentFill = 0xFF6D3342.toInt(),
                absentInk = 0xFFFFE4E6.toInt()
            )
        }
    }

    fun resolveWidgetColorsForContext(context: Context): WidgetThemeColors {
        return resolveWidgetColors(
            themeMode = loadThemeMode(context),
            darkPalette = loadDarkPalette(context),
            systemNightMode = isSystemInNightMode(context)
        )
    }

    fun resolveSplashThemeResId(darkPalette: String?): Int = when (normalizeDarkPalette(darkPalette)) {
        PALETTE_MIDNIGHT -> R.style.AppTheme_NoActionBarLaunch_Midnight
        PALETTE_OBSIDIAN -> R.style.AppTheme_NoActionBarLaunch_Obsidian
        else -> R.style.AppTheme_NoActionBarLaunch
    }

    fun applySplashScreenTheme(activity: Activity, themeResId: Int) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return
        runCatching {
            activity.splashScreen.setSplashScreenTheme(themeResId)
        }
    }
}
