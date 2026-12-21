package com.monittor.app

import org.junit.Assert.assertEquals
import org.junit.Test

class HapticHelperTest {
    @Test
    fun clampDurationMs_clampsToBounds() {
        assertEquals(HapticHelper.MIN_DURATION_MS, HapticHelper.clampDurationMs(-20))
        assertEquals(HapticHelper.MIN_DURATION_MS, HapticHelper.clampDurationMs(0))
        assertEquals(1, HapticHelper.clampDurationMs(1))
        assertEquals(30, HapticHelper.clampDurationMs(30))
        assertEquals(100, HapticHelper.clampDurationMs(100))
        assertEquals(HapticHelper.MAX_DURATION_MS, HapticHelper.clampDurationMs(250))
    }
}
