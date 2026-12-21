package com.monittor.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ThemeSplashPrefsTest {
    @Test
    fun `resolves light theme colors when light mode selected or system is light`() {
        val explicitLight = ThemeSplashPrefs.resolveThemeColors(
            themeMode = "light",
            darkPalette = "obsidian",
            systemNightMode = true
        )
        assertFalse(explicitLight.isDark)
        assertEquals(0xFFFBFBFD.toInt(), explicitLight.canvasBg)
        assertEquals(0xFFFBFBFD.toInt(), explicitLight.chromeBg)
        assertEquals(0xFF25D366.toInt(), explicitLight.brandColor)

        val systemLight = ThemeSplashPrefs.resolveThemeColors(
            themeMode = "system",
            darkPalette = "midnight",
            systemNightMode = false
        )
        assertFalse(systemLight.isDark)
        assertEquals(0xFFFBFBFD.toInt(), systemLight.canvasBg)
        assertEquals(0xFF25D366.toInt(), systemLight.brandColor)
    }

    @Test
    fun `resolves graphite midnight and obsidian dark palette colors accurately`() {
        val graphite = ThemeSplashPrefs.resolveThemeColors(
            themeMode = "dark",
            darkPalette = "graphite",
            systemNightMode = false
        )
        assertTrue(graphite.isDark)
        assertEquals(0xFF151515.toInt(), graphite.canvasBg)
        assertEquals(0xFF0D0D0D.toInt(), graphite.chromeBg)
        assertEquals(0xFF1DAA64.toInt(), graphite.brandColor)

        val midnight = ThemeSplashPrefs.resolveThemeColors(
            themeMode = "system",
            darkPalette = "midnight",
            systemNightMode = true
        )
        assertTrue(midnight.isDark)
        assertEquals(0xFF13161F.toInt(), midnight.canvasBg)
        assertEquals(0xFF13161F.toInt(), midnight.chromeBg)
        assertEquals(0xFF1DAA64.toInt(), midnight.brandColor)

        val obsidian = ThemeSplashPrefs.resolveThemeColors(
            themeMode = "dark",
            darkPalette = "obsidian",
            systemNightMode = false
        )
        assertTrue(obsidian.isDark)
        assertEquals(0xFF000000.toInt(), obsidian.canvasBg)
        assertEquals(0xFF000000.toInt(), obsidian.chromeBg)
        assertEquals(0xFF1DAA64.toInt(), obsidian.brandColor)
    }

    @Test
    fun `falls back cleanly for missing or unknown theme preferences`() {
        val fallbackLight = ThemeSplashPrefs.resolveThemeColors(
            themeMode = null,
            darkPalette = null,
            systemNightMode = false
        )
        assertFalse(fallbackLight.isDark)
        assertEquals(0xFFFBFBFD.toInt(), fallbackLight.canvasBg)

        val fallbackDark = ThemeSplashPrefs.resolveThemeColors(
            themeMode = "unexpected",
            darkPalette = "unknown",
            systemNightMode = true
        )
        assertTrue(fallbackDark.isDark)
        assertEquals(0xFF151515.toInt(), fallbackDark.canvasBg)
        assertEquals(0xFF0D0D0D.toInt(), fallbackDark.chromeBg)
    }

    @Test
    fun `resolves matching splash theme resource for each dark palette`() {
        assertEquals(
            R.style.AppTheme_NoActionBarLaunch,
            ThemeSplashPrefs.resolveSplashThemeResId("graphite")
        )
        assertEquals(
            R.style.AppTheme_NoActionBarLaunch_Midnight,
            ThemeSplashPrefs.resolveSplashThemeResId("midnight")
        )
        assertEquals(
            R.style.AppTheme_NoActionBarLaunch_Obsidian,
            ThemeSplashPrefs.resolveSplashThemeResId("obsidian")
        )
        assertEquals(
            R.style.AppTheme_NoActionBarLaunch,
            ThemeSplashPrefs.resolveSplashThemeResId(null)
        )
    }
}
