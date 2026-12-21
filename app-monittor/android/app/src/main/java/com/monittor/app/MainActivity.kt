package com.monittor.app

import android.content.Intent
import android.content.res.Configuration
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import com.getcapacitor.BridgeActivity

class MainActivity : BridgeActivity() {
    private val mainHandler = Handler(Looper.getMainLooper())
    private var isWebAppReady = false
    private var isSplashMinElapsed = Build.VERSION.SDK_INT < Build.VERSION_CODES.S
    private var splashTimedOut = false
    private var lastAppliedSplashThemeResId = 0
    private var pendingNavTab: String? = null
    private val splashMinDurationRunnable = Runnable { isSplashMinElapsed = true }
    private val splashTimeoutRunnable = Runnable {
        splashTimedOut = true
        markWebAppReady()
    }
    private lateinit var playUpdateCoordinator: PlayUpdateCoordinator

    override fun onCreate(savedInstanceState: Bundle?) {
        val savedThemeMode = ThemeSplashPrefs.loadThemeMode(this)
        ThemeSplashPrefs.applyLegacyNightModePreCreate(savedThemeMode)
        val splashScreen = installSplashScreen()

        registerPlugin(AutoAttendancePlugin::class.java)
        registerPlugin(GoogleAuthPlugin::class.java)
        super.onCreate(savedInstanceState)

        playUpdateCoordinator = PlayUpdateCoordinator(this) { isWebAppReady }

        // Hold the single native starting window until both the WebView renders its
        // first frames and one cycle of the eye animation completes on Android 12+.
        // Avoid setOnExitAnimationListener so Android <12 does not inflate a second
        // splash overlay and Android 12+ does not repaint/hold a handoff view.
        splashScreen.setKeepOnScreenCondition {
            !(isWebAppReady && isSplashMinElapsed) && !splashTimedOut
        }

        bridge?.webView?.apply {
            isVerticalScrollBarEnabled = false
            isHorizontalScrollBarEnabled = false
        }
        applyCurrentTheme()
        captureNavIntent(intent)
        if (!isSplashMinElapsed) {
            mainHandler.postDelayed(splashMinDurationRunnable, SPLASH_ANIM_DURATION_MS)
        }
        mainHandler.postDelayed(splashTimeoutRunnable, SPLASH_FALLBACK_TIMEOUT_MS)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        captureNavIntent(intent)
    }

    override fun onStart() {
        super.onStart()
        applyCurrentTheme()
    }

    override fun onResume() {
        super.onResume()
        if (isWebAppReady) {
            playUpdateCoordinator.checkForUpdate()
        }
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        applyCurrentTheme()
    }

    override fun onDestroy() {
        mainHandler.removeCallbacks(splashMinDurationRunnable)
        mainHandler.removeCallbacks(splashTimeoutRunnable)
        if (::playUpdateCoordinator.isInitialized) {
            playUpdateCoordinator.dispose()
        }
        super.onDestroy()
    }

    fun applyCurrentTheme() {
        runOnUiThread {
            if (isDestroyed || isFinishing) return@runOnUiThread
            val colors = ThemeSplashPrefs.resolveForContext(this)
            ThemeSplashPrefs.applyWindowColors(this, bridge?.webView, colors)
            val splashThemeResId =
                ThemeSplashPrefs.resolveSplashThemeResId(ThemeSplashPrefs.loadDarkPalette(this))
            if (splashThemeResId != lastAppliedSplashThemeResId) {
                lastAppliedSplashThemeResId = splashThemeResId
                ThemeSplashPrefs.applySplashScreenTheme(this, splashThemeResId)
            }
        }
    }

    fun markWebAppReady() {
        runOnUiThread {
            if (isWebAppReady) return@runOnUiThread
            isWebAppReady = true
            mainHandler.removeCallbacks(splashTimeoutRunnable)
            if (::playUpdateCoordinator.isInitialized) {
                playUpdateCoordinator.checkForUpdate()
            }
        }
    }

    private fun captureNavIntent(intent: Intent?) {
        val tab = intent?.getStringExtra(EXTRA_NAV_TAB)?.takeIf { it.isNotBlank() } ?: return
        pendingNavTab = tab
        intent.removeExtra(EXTRA_NAV_TAB)
        if (isWebAppReady) {
            bridge?.webView?.post {
                bridge?.webView?.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('monittor:navigate-tab'));",
                    null
                )
            }
        }
    }

    fun consumePendingNavTab(): String? {
        val tab = pendingNavTab
        pendingNavTab = null
        return tab
    }

    companion object {
        private const val SPLASH_ANIM_DURATION_MS = 1700L
        private const val SPLASH_FALLBACK_TIMEOUT_MS = 5000L
        const val EXTRA_NAV_TAB = "nav_tab"
        const val NAV_TAB_HOME = "home"
        const val NAV_TAB_TIMETABLE = "timetable"
    }
}
