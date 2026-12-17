package com.monittor.app

import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialInterruptedException
import androidx.credentials.exceptions.GetCredentialProviderConfigurationException
import androidx.credentials.exceptions.GetCredentialUnsupportedException
import androidx.credentials.exceptions.NoCredentialException
import org.junit.Assert.assertEquals
import org.junit.Test

class GoogleAuthPluginTest {
    @Test
    fun `maps credential manager exceptions to expected outcomes`() {
        assertEquals(
            "cancelled",
            GoogleAuthPlugin.classifyCredentialFailure(GetCredentialCancellationException("cancelled"))
        )
        assertEquals(
            "unsupported",
            GoogleAuthPlugin.classifyCredentialFailure(GetCredentialUnsupportedException("unsupported"))
        )
        assertEquals(
            "no_credential",
            GoogleAuthPlugin.classifyCredentialFailure(NoCredentialException("none"))
        )
        assertEquals(
            "fallback",
            GoogleAuthPlugin.classifyCredentialFailure(GetCredentialProviderConfigurationException("config"))
        )
        assertEquals(
            "fallback",
            GoogleAuthPlugin.classifyCredentialFailure(GetCredentialInterruptedException("interrupted"))
        )
    }
}
