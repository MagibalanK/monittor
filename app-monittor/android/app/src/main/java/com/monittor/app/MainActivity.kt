package com.monittor.app

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.content.res.Configuration
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.animation.AccelerateInterpolator
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.core.splashscreen.SplashScreenViewProvider
import com.getcapacitor.BridgeActivity

class MainActivity : BridgeActivity() {
    private val mainHandler = Handler(Looper.getMainLooper())
    private var isWebAppReady = false
    private var activeSplashProvider: SplashScreenViewProvider? = null
    private val splashTimeoutRunnable = Runnable { markWebAppReady() }

    override fun onCreate(savedInstanceState: Bundle?) {
        val savedThemeMode = ThemeSplashPrefs.loadThemeMode(this)
        ThemeSplashPrefs.applyLegacyNightModePreCreate(savedThemeMode)
        val splashScreen = installSplashScreen()

        registerPlugin(AutoAttendancePlugin::class.java)
        registerPlugin(GoogleAuthPlugin::class.java)
        super.onCreate(savedInstanceState)

        bridge?.webView?.apply {
            isVerticalScrollBarEnabled = false
            isHorizontalScrollBarEnabled = false
        }
        applyCurrentTheme()
        mainHandler.postDelayed(splashTimeoutRunnable, SPLASH_FALLBACK_TIMEOUT_MS)

        splashScreen.setOnExitAnimationListener { provider ->
            val colors = ThemeSplashPrefs.resolveForContext(this)
            ThemeSplashPrefs.styleSplashView(provider.view, provider.iconView, colors)
            ThemeSplashPrefs.applyWindowColors(this, bridge?.webView, colors)
            if (isWebAppReady) {
                fadeOutAndRemoveSplash(provider)
            } else {
                activeSplashProvider = provider
            }
        }
    }

    override fun onStart() {
        super.onStart()
        applyCurrentTheme()
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        applyCurrentTheme()
    }

    override fun onDestroy() {
        mainHandler.removeCallbacks(splashTimeoutRunnable)
        activeSplashProvider?.let { provider ->
            activeSplashProvider = null
            runCatching { provider.remove() }
        }
        super.onDestroy()
    }

    fun applyCurrentTheme() {
        runOnUiThread {
            if (isDestroyed || isFinishing) return@runOnUiThread
            val colors = ThemeSplashPrefs.resolveForContext(this)
            ThemeSplashPrefs.applyWindowColors(this, bridge?.webView, colors)
            activeSplashProvider?.let { provider ->
                ThemeSplashPrefs.styleSplashView(provider.view, provider.iconView, colors)
            }
        }
    }

    fun markWebAppReady() {
        runOnUiThread {
            if (isWebAppReady) return@runOnUiThread
            isWebAppReady = true
            mainHandler.removeCallbacks(splashTimeoutRunnable)
            val provider = activeSplashProvider ?: return@runOnUiThread
            activeSplashProvider = null
            fadeOutAndRemoveSplash(provider)
        }
    }

    private fun fadeOutAndRemoveSplash(provider: SplashScreenViewProvider) {
        if (isDestroyed || isFinishing) {
            runCatching { provider.remove() }
            return
        }
        val colors = ThemeSplashPrefs.resolveForContext(this)
        ThemeSplashPrefs.applyWindowColors(this, bridge?.webView, colors)

        var removed = false
        val finishSplash = {
            if (!removed) {
                removed = true
                runCatching { provider.remove() }
                if (!isDestroyed && !isFinishing) {
                    ThemeSplashPrefs.applyWindowColors(
                        this,
                        bridge?.webView,
                        ThemeSplashPrefs.resolveForContext(this)
                    )
                }
            }
        }

        provider.view.animate()
            .alpha(0f)
            .setDuration(SPLASH_FADE_DURATION_MS)
            .setInterpolator(AccelerateInterpolator())
            .setListener(object : AnimatorListenerAdapter() {
                override fun onAnimationEnd(animation: Animator) {
                    finishSplash()
                }

                override fun onAnimationCancel(animation: Animator) {
                    finishSplash()
                }
            })
            .start()
    }

    companion object {
        private const val SPLASH_FALLBACK_TIMEOUT_MS = 1600L
        private const val SPLASH_FADE_DURATION_MS = 180L
    }
}
