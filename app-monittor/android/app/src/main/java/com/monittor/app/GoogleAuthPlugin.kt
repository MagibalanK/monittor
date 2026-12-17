package com.monittor.app

import androidx.credentials.ClearCredentialStateRequest
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import androidx.credentials.exceptions.GetCredentialUnsupportedException
import androidx.credentials.exceptions.NoCredentialException
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import com.google.android.libraries.identity.googleid.GoogleIdTokenParsingException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

@CapacitorPlugin(name = "GoogleAuth")
class GoogleAuthPlugin : Plugin() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    @PluginMethod
    fun signIn(call: PluginCall) {
        val serverClientId = call.getString("serverClientId")?.trim().orEmpty()
        val nonce = call.getString("nonce")?.trim().orEmpty()
        if (serverClientId.isEmpty() || nonce.isEmpty()) {
            call.reject("serverClientId and nonce are required", "INVALID_ARGS")
            return
        }

        val hostActivity = activity
        if (hostActivity == null) {
            call.reject("Activity unavailable for Google sign-in.", "NO_ACTIVITY")
            return
        }

        val googleOption = GetSignInWithGoogleOption.Builder(serverClientId)
            .setNonce(nonce)
            .build()
        val request = GetCredentialRequest.Builder()
            .addCredentialOption(googleOption)
            .build()
        val credentialManager = CredentialManager.create(hostActivity)

        scope.launch {
            try {
                val result = credentialManager.getCredential(
                    context = hostActivity,
                    request = request
                )
                val credential = result.credential
                if (
                    credential is CustomCredential &&
                    credential.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL
                ) {
                    val googleIdTokenCredential =
                        GoogleIdTokenCredential.createFrom(credential.data)
                    call.resolve(
                        JSObject().apply {
                            put("status", "success")
                            put("idToken", googleIdTokenCredential.idToken)
                        }
                    )
                } else {
                    call.reject("Unexpected credential type returned by Google.", "UNEXPECTED_CREDENTIAL")
                }
            } catch (_: GetCredentialCancellationException) {
                call.resolve(JSObject().apply { put("status", "cancelled") })
            } catch (_: GetCredentialUnsupportedException) {
                call.resolve(JSObject().apply { put("status", "unsupported") })
            } catch (_: NoCredentialException) {
                call.resolve(JSObject().apply { put("status", "no_credential") })
            } catch (err: GoogleIdTokenParsingException) {
                call.reject(err.message ?: "Invalid Google ID token.", "INVALID_TOKEN")
            } catch (err: GetCredentialException) {
                call.reject(err.message ?: "Google sign-in failed.", err.type)
            } catch (err: Exception) {
                call.reject(err.message ?: "Google sign-in failed.", "UNKNOWN")
            }
        }
    }

    @PluginMethod
    fun signOut(call: PluginCall) {
        val credentialManager = CredentialManager.create(context)
        scope.launch {
            runCatching {
                credentialManager.clearCredentialState(ClearCredentialStateRequest())
            }
            call.resolve()
        }
    }

    override fun handleOnDestroy() {
        scope.cancel()
        super.handleOnDestroy()
    }
}
