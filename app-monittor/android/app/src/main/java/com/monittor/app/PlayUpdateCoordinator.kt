package com.monittor.app

import android.app.Activity
import android.util.Log
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.IntentSenderRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.Lifecycle
import com.google.android.play.core.appupdate.AppUpdateInfo
import com.google.android.play.core.appupdate.AppUpdateManager
import com.google.android.play.core.appupdate.AppUpdateManagerFactory
import com.google.android.play.core.appupdate.AppUpdateOptions
import com.google.android.play.core.install.InstallStateUpdatedListener
import com.google.android.play.core.install.model.AppUpdateType
import com.google.android.play.core.install.model.InstallStatus
import com.google.android.play.core.install.model.UpdateAvailability

internal enum class PlayUpdateAction {
    NONE,
    START_FLEXIBLE_FLOW,
    PROMPT_COMPLETE_UPDATE
}

internal data class PlayUpdateSessionState(
    val isActivityResumed: Boolean,
    val isWebAppReady: Boolean,
    val isFlowInFlight: Boolean = false,
    val flowStartedInSession: Boolean = false,
    val userDeclinedFlowInSession: Boolean = false,
    val isRestartDialogShowing: Boolean = false,
    val restartDismissedInSession: Boolean = false
)

internal fun decidePlayUpdateAction(
    updateAvailability: Int,
    installStatus: Int,
    isFlexibleAllowed: Boolean,
    state: PlayUpdateSessionState
): PlayUpdateAction {
    if (!state.isActivityResumed || !state.isWebAppReady) {
        return PlayUpdateAction.NONE
    }

    if (installStatus == InstallStatus.DOWNLOADED) {
        return if (!state.isRestartDialogShowing && !state.restartDismissedInSession) {
            PlayUpdateAction.PROMPT_COMPLETE_UPDATE
        } else {
            PlayUpdateAction.NONE
        }
    }

    if (
        installStatus == InstallStatus.PENDING ||
        installStatus == InstallStatus.DOWNLOADING ||
        installStatus == InstallStatus.INSTALLING
    ) {
        return PlayUpdateAction.NONE
    }

    if (
        state.isFlowInFlight ||
        state.flowStartedInSession ||
        state.userDeclinedFlowInSession
    ) {
        return PlayUpdateAction.NONE
    }

    if (updateAvailability == UpdateAvailability.UPDATE_AVAILABLE && isFlexibleAllowed) {
        return PlayUpdateAction.START_FLEXIBLE_FLOW
    }

    return PlayUpdateAction.NONE
}

internal fun shouldQueryPlayUpdateInfo(
    isCheckInFlight: Boolean,
    state: PlayUpdateSessionState
): Boolean {
    if (!state.isActivityResumed || !state.isWebAppReady) return false
    if (isCheckInFlight || state.isFlowInFlight || state.isRestartDialogShowing) return false
    if (state.userDeclinedFlowInSession || state.restartDismissedInSession) return false
    return true
}

class PlayUpdateCoordinator(
    private val activity: AppCompatActivity,
    private val isWebAppReady: () -> Boolean
) {
    private val appUpdateManager: AppUpdateManager = AppUpdateManagerFactory.create(activity)
    private var isCheckInFlight = false
    private var isFlowInFlight = false
    private var flowStartedInSession = false
    private var userDeclinedFlowInSession = false
    private var restartDismissedInSession = false
    private var restartDialog: AlertDialog? = null

    private val updateLauncher: ActivityResultLauncher<IntentSenderRequest> =
        activity.registerForActivityResult(
            ActivityResultContracts.StartIntentSenderForResult()
        ) { result ->
            isFlowInFlight = false
            if (result.resultCode == Activity.RESULT_OK) {
                flowStartedInSession = true
                Log.d(TAG, "Flexible update flow accepted by user")
            } else {
                userDeclinedFlowInSession = true
                Log.d(TAG, "Flexible update flow dismissed or failed (resultCode=${result.resultCode})")
            }
        }

    private val installStateListener = InstallStateUpdatedListener { state ->
        if (state.installStatus() == InstallStatus.DOWNLOADED) {
            if (
                currentState().let {
                    it.isActivityResumed &&
                        it.isWebAppReady &&
                        !it.isRestartDialogShowing &&
                        !it.restartDismissedInSession
                }
            ) {
                showRestartDialog()
            }
        }
    }

    init {
        appUpdateManager.registerListener(installStateListener)
    }

    fun checkForUpdate() {
        val state = currentState()
        if (!shouldQueryPlayUpdateInfo(isCheckInFlight, state)) return

        isCheckInFlight = true
        appUpdateManager.appUpdateInfo
            .addOnSuccessListener { info ->
                isCheckInFlight = false
                handleUpdateInfo(info)
            }
            .addOnFailureListener { error ->
                isCheckInFlight = false
                Log.d(TAG, "In-app update check unavailable: ${error.message}")
            }
    }

    fun dispose() {
        appUpdateManager.unregisterListener(installStateListener)
        restartDialog?.dismiss()
        restartDialog = null
    }

    private fun handleUpdateInfo(info: AppUpdateInfo) {
        val action = decidePlayUpdateAction(
            updateAvailability = info.updateAvailability(),
            installStatus = info.installStatus(),
            isFlexibleAllowed = info.isUpdateTypeAllowed(AppUpdateType.FLEXIBLE),
            state = currentState()
        )
        when (action) {
            PlayUpdateAction.START_FLEXIBLE_FLOW -> startFlexibleUpdate(info)
            PlayUpdateAction.PROMPT_COMPLETE_UPDATE -> showRestartDialog()
            PlayUpdateAction.NONE -> Unit
        }
    }

    private fun startFlexibleUpdate(info: AppUpdateInfo) {
        isFlowInFlight = true
        try {
            val started = appUpdateManager.startUpdateFlowForResult(
                info,
                updateLauncher,
                AppUpdateOptions.newBuilder(AppUpdateType.FLEXIBLE).build()
            )
            if (!started) {
                isFlowInFlight = false
                userDeclinedFlowInSession = true
                Log.w(TAG, "Play Store declined to start flexible update flow")
            }
        } catch (e: Exception) {
            isFlowInFlight = false
            userDeclinedFlowInSession = true
            Log.w(TAG, "Failed to launch flexible update flow: ${e.message}")
        }
    }

    private fun showRestartDialog() {
        if (activity.isFinishing || activity.isDestroyed) return
        if (restartDialog?.isShowing == true) return

        val appName = activity.getString(R.string.app_name)
        val dialog = AlertDialog.Builder(activity)
            .setTitle("Update ready")
            .setMessage(
                "The latest version of $appName has finished downloading. Restart to finish installing."
            )
            .setPositiveButton("Restart") { _, _ ->
                restartDialog = null
                appUpdateManager.completeUpdate()
            }
            .setNegativeButton("Later") { _, _ ->
                restartDismissedInSession = true
                restartDialog = null
            }
            .setOnCancelListener {
                restartDismissedInSession = true
                restartDialog = null
            }
            .create()

        restartDialog = dialog
        dialog.show()
    }

    private fun currentState(): PlayUpdateSessionState {
        val isResumed = !activity.isFinishing &&
            !activity.isDestroyed &&
            activity.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)
        return PlayUpdateSessionState(
            isActivityResumed = isResumed,
            isWebAppReady = isWebAppReady(),
            isFlowInFlight = isFlowInFlight,
            flowStartedInSession = flowStartedInSession,
            userDeclinedFlowInSession = userDeclinedFlowInSession,
            isRestartDialogShowing = restartDialog?.isShowing == true,
            restartDismissedInSession = restartDismissedInSession
        )
    }

    companion object {
        private const val TAG = "PlayUpdateCoordinator"
    }
}
