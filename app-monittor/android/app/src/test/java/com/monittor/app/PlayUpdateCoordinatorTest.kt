package com.monittor.app

import com.google.android.play.core.install.model.InstallStatus
import com.google.android.play.core.install.model.UpdateAvailability
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PlayUpdateCoordinatorTest {

    private fun readyState(
        isActivityResumed: Boolean = true,
        isWebAppReady: Boolean = true,
        isFlowInFlight: Boolean = false,
        flowStartedInSession: Boolean = false,
        userDeclinedFlowInSession: Boolean = false,
        isRestartDialogShowing: Boolean = false,
        restartDismissedInSession: Boolean = false
    ) = PlayUpdateSessionState(
        isActivityResumed = isActivityResumed,
        isWebAppReady = isWebAppReady,
        isFlowInFlight = isFlowInFlight,
        flowStartedInSession = flowStartedInSession,
        userDeclinedFlowInSession = userDeclinedFlowInSession,
        isRestartDialogShowing = isRestartDialogShowing,
        restartDismissedInSession = restartDismissedInSession
    )

    @Test
    fun startsFlexibleFlowWhenUpdateAvailableAndReady() {
        val action = decidePlayUpdateAction(
            updateAvailability = UpdateAvailability.UPDATE_AVAILABLE,
            installStatus = InstallStatus.UNKNOWN,
            isFlexibleAllowed = true,
            state = readyState()
        )
        assertEquals(PlayUpdateAction.START_FLEXIBLE_FLOW, action)
    }

    @Test
    fun waitsUntilSplashDismissedAndActivityResumed() {
        assertEquals(
            PlayUpdateAction.NONE,
            decidePlayUpdateAction(
                updateAvailability = UpdateAvailability.UPDATE_AVAILABLE,
                installStatus = InstallStatus.UNKNOWN,
                isFlexibleAllowed = true,
                state = readyState(isWebAppReady = false)
            )
        )
        assertEquals(
            PlayUpdateAction.NONE,
            decidePlayUpdateAction(
                updateAvailability = UpdateAvailability.UPDATE_AVAILABLE,
                installStatus = InstallStatus.UNKNOWN,
                isFlexibleAllowed = true,
                state = readyState(isActivityResumed = false)
            )
        )
    }

    @Test
    fun doesNotRepromptAfterUserDeclinesOrFlowStarts() {
        assertEquals(
            PlayUpdateAction.NONE,
            decidePlayUpdateAction(
                updateAvailability = UpdateAvailability.UPDATE_AVAILABLE,
                installStatus = InstallStatus.UNKNOWN,
                isFlexibleAllowed = true,
                state = readyState(userDeclinedFlowInSession = true)
            )
        )
        assertEquals(
            PlayUpdateAction.NONE,
            decidePlayUpdateAction(
                updateAvailability = UpdateAvailability.UPDATE_AVAILABLE,
                installStatus = InstallStatus.UNKNOWN,
                isFlexibleAllowed = true,
                state = readyState(flowStartedInSession = true)
            )
        )
    }

    @Test
    fun doesNotStartFlowWhenFlexibleNotAllowedOrAlreadyDownloading() {
        assertEquals(
            PlayUpdateAction.NONE,
            decidePlayUpdateAction(
                updateAvailability = UpdateAvailability.UPDATE_AVAILABLE,
                installStatus = InstallStatus.UNKNOWN,
                isFlexibleAllowed = false,
                state = readyState()
            )
        )
        assertEquals(
            PlayUpdateAction.NONE,
            decidePlayUpdateAction(
                updateAvailability = UpdateAvailability.UPDATE_AVAILABLE,
                installStatus = InstallStatus.DOWNLOADING,
                isFlexibleAllowed = true,
                state = readyState()
            )
        )
        assertEquals(
            PlayUpdateAction.NONE,
            decidePlayUpdateAction(
                updateAvailability = UpdateAvailability.UPDATE_AVAILABLE,
                installStatus = InstallStatus.PENDING,
                isFlexibleAllowed = true,
                state = readyState()
            )
        )
    }

    @Test
    fun promptsToCompleteUpdateOnceDownloaded() {
        assertEquals(
            PlayUpdateAction.PROMPT_COMPLETE_UPDATE,
            decidePlayUpdateAction(
                updateAvailability = UpdateAvailability.UPDATE_NOT_AVAILABLE,
                installStatus = InstallStatus.DOWNLOADED,
                isFlexibleAllowed = false,
                state = readyState(flowStartedInSession = true)
            )
        )
        assertEquals(
            PlayUpdateAction.NONE,
            decidePlayUpdateAction(
                updateAvailability = UpdateAvailability.UPDATE_NOT_AVAILABLE,
                installStatus = InstallStatus.DOWNLOADED,
                isFlexibleAllowed = false,
                state = readyState(isRestartDialogShowing = true)
            )
        )
        assertEquals(
            PlayUpdateAction.NONE,
            decidePlayUpdateAction(
                updateAvailability = UpdateAvailability.UPDATE_NOT_AVAILABLE,
                installStatus = InstallStatus.DOWNLOADED,
                isFlexibleAllowed = false,
                state = readyState(restartDismissedInSession = true)
            )
        )
    }

    @Test
    fun queryGuardSkipsWhenBusyOrDismissedButAllowsCheckingWhileDownloadStarted() {
        assertTrue(shouldQueryPlayUpdateInfo(isCheckInFlight = false, state = readyState()))
        assertTrue(
            shouldQueryPlayUpdateInfo(
                isCheckInFlight = false,
                state = readyState(flowStartedInSession = true)
            )
        )
        assertFalse(shouldQueryPlayUpdateInfo(isCheckInFlight = true, state = readyState()))
        assertFalse(
            shouldQueryPlayUpdateInfo(
                isCheckInFlight = false,
                state = readyState(isFlowInFlight = true)
            )
        )
        assertFalse(
            shouldQueryPlayUpdateInfo(
                isCheckInFlight = false,
                state = readyState(userDeclinedFlowInSession = true)
            )
        )
        assertFalse(
            shouldQueryPlayUpdateInfo(
                isCheckInFlight = false,
                state = readyState(restartDismissedInSession = true)
            )
        )
        assertFalse(
            shouldQueryPlayUpdateInfo(
                isCheckInFlight = false,
                state = readyState(isRestartDialogShowing = true)
            )
        )
        assertFalse(
            shouldQueryPlayUpdateInfo(
                isCheckInFlight = false,
                state = readyState(isWebAppReady = false)
            )
        )
    }
}
