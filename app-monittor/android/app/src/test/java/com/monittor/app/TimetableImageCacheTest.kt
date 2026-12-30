package com.monittor.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class TimetableImageCacheTest {
    @Test
    fun sanitizeKey_stripsUnsafeCharacters() {
        assertEquals("abc123", TimetableImageCache.sanitizeKey("../abc_123/!"))
        assertEquals("abc-123", TimetableImageCache.sanitizeKey("../abc-123/!"))
        assertEquals("", TimetableImageCache.sanitizeKey("../.."))
    }

    @Test
    fun fileNameAndMimeRoundTrip() {
        assertEquals(
            "sem-1_ver123.webp",
            TimetableImageCache.fileNameFor("sem-1", "ver123", "image/webp")
        )
        assertEquals(
            "sem-1_ver123.jpg",
            TimetableImageCache.fileNameFor("sem-1", "ver123", "image/jpeg")
        )
        assertEquals("image/png", TimetableImageCache.mimeForFileName("sem-1_ver123.png"))
        assertEquals("image/jpeg", TimetableImageCache.mimeForFileName("sem-1_ver123.jpg"))
        assertEquals("image/webp", TimetableImageCache.mimeForFileName("sem-1_ver123.webp"))
        assertNull(TimetableImageCache.fileNameFor("", "ver123", "image/webp"))
        assertNull(TimetableImageCache.fileNameFor("sem-1", "../..", "image/webp"))
    }
}
