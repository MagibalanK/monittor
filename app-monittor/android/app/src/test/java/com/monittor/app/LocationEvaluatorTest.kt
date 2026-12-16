package com.monittor.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class LocationEvaluatorTest {
    private val orionPolygon = listOf(
        GeoPoint(10.760508309577233, 78.81060624536542),
        GeoPoint(10.760514593906326, 78.81091649063418),
        GeoPoint(10.760099827904886, 78.81113718056764),
        GeoPoint(10.75991129771559, 78.81107001406616),
        GeoPoint(10.759521668284147, 78.81108280768548),
        GeoPoint(10.75937712820575, 78.81115956940148),
        GeoPoint(10.758924654468869, 78.81094847468252),
        GeoPoint(10.75892151228777, 78.81067661027174),
        GeoPoint(10.759345706440401, 78.81045592033828),
        GeoPoint(10.759697630025215, 78.8106222373896),
        GeoPoint(10.760055837537925, 78.81044952352863)
    )

    private val logosPolygon = listOf(
        GeoPoint(10.760711030259218, 78.81422999650033),
        GeoPoint(10.760560256997348, 78.81408703632552),
        GeoPoint(10.760609826297248, 78.81404078450426),
        GeoPoint(10.760512753077316, 78.8138894149074),
        GeoPoint(10.760969203477723, 78.81341428256167),
        GeoPoint(10.7611241073027, 78.81343110140577),
        GeoPoint(10.761446307003686, 78.81380952539793),
        GeoPoint(10.76138847631348, 78.8138536748637),
        GeoPoint(10.761502072301594, 78.813994532683),
        GeoPoint(10.761435980095538, 78.81406601277041),
        GeoPoint(10.761466960818929, 78.81413328814679),
        GeoPoint(10.761301730257376, 78.81425732712201)
    )

    private val orion = LocationZone(
        id = "preset:nitt_orion",
        name = "Orion",
        latitude = 10.759718,
        longitude = 78.810805,
        radiusMeters = 122,
        isPreset = true,
        polygon = orionPolygon
    )

    private val logos = LocationZone(
        id = "preset:nitt_logos",
        name = "Logos",
        latitude = 10.761007,
        longitude = 78.813836,
        radiusMeters = 100,
        isPreset = true,
        polygon = logosPolygon
    )

    @Test
    fun `returns INSIDE when fix falls within Orion or Logos polygon footprint`() {
        val insideLogos = LocationEvaluator.evaluateFix(
            latitude = 10.761030678016581,
            longitude = 78.81388630903189,
            accuracyMeters = 18f,
            fixAgeMs = 5_000L,
            targetZones = listOf(orion, logos)
        )
        assertEquals(FixOutcome.INSIDE, insideLogos.outcome)
        assertNotNull(insideLogos.matchedZone)
        assertEquals("Logos", insideLogos.matchedZone?.name)
        assertEquals(0.0, insideLogos.nearestDistanceMeters ?: -1.0, 0.001)

        val insideOrionSouthWing = LocationEvaluator.evaluateFix(
            latitude = 10.75912,
            longitude = 78.81080,
            accuracyMeters = 20f,
            fixAgeMs = 4_000L,
            targetZones = listOf(orion)
        )
        assertEquals(FixOutcome.INSIDE, insideOrionSouthWing.outcome)
        assertEquals("Orion", insideOrionSouthWing.matchedZone?.name)
    }

    @Test
    fun `returns OUTSIDE for neighboring building just outside Logos polygon edge`() {
        // ~40m west-southwest of Logos edge — would overlap a naive 90m circle, but outside polygon
        val neighboringBuilding = LocationEvaluator.evaluateFix(
            latitude = 10.76065,
            longitude = 78.81320,
            accuracyMeters = 12f,
            fixAgeMs = 5_000L,
            targetZones = listOf(logos)
        )
        assertEquals(FixOutcome.OUTSIDE, neighboringBuilding.outcome)
        assertNull(neighboringBuilding.matchedZone)
        assertTrue((neighboringBuilding.nearestDistanceMeters ?: 0.0) > 25.0)
    }

    @Test
    fun `parses polygon vertices from plan JSON`() {
        val json = """
            {
              "enabled": true,
              "markAbsentOnMiss": true,
              "excludeWeekends": true,
              "generatedAt": "2026-12-16T00:00:00Z",
              "zones": [
                {
                  "id": "preset:nitt_logos",
                  "name": "Logos",
                  "latitude": 10.761007,
                  "longitude": 78.813836,
                  "radiusMeters": 100,
                  "isPreset": true,
                  "polygon": [
                    {"latitude": 10.760711, "longitude": 78.814230},
                    {"latitude": 10.760969, "longitude": 78.813414},
                    {"latitude": 10.761502, "longitude": 78.813995}
                  ]
                }
              ],
              "slots": []
            }
        """.trimIndent()
        val parsed = AutoAttendancePlan.fromJson(json)
        assertNotNull(parsed)
        assertEquals(3, parsed?.zones?.firstOrNull()?.polygon?.size)
    }

    @Test
    fun `returns INDETERMINATE for stale or ultra-coarse fixes to prevent false absents`() {
        val stale = LocationEvaluator.evaluateFix(
            latitude = 10.7680,
            longitude = 78.8220,
            accuracyMeters = 20f,
            fixAgeMs = 180_000L,
            targetZones = listOf(orion)
        )
        assertEquals(FixOutcome.INDETERMINATE, stale.outcome)

        val coarse = LocationEvaluator.evaluateFix(
            latitude = 10.7602,
            longitude = 78.8112,
            accuracyMeters = 350f,
            fixAgeMs = 2_000L,
            targetZones = listOf(orion)
        )
        assertEquals(FixOutcome.INDETERMINATE, coarse.outcome)
    }
}
