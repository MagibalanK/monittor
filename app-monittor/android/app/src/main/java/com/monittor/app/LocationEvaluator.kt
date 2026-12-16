package com.monittor.app

import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt

enum class FixOutcome {
    INSIDE,
    OUTSIDE,
    INDETERMINATE
}

data class FixEvaluation(
    val outcome: FixOutcome,
    val matchedZone: LocationZone?,
    val nearestZone: LocationZone?,
    val nearestDistanceMeters: Double?
)

object LocationEvaluator {
    private const val EARTH_RADIUS_METERS = 6_371_000.0
    const val MAX_FIX_AGE_MS = 120_000L
    private const val MAX_INSIDE_ACCURACY_METERS = 120f
    private const val MAX_OUTSIDE_ACCURACY_METERS = 100f
    private const val MAX_CIRCLE_GRACE_METERS = 25.0
    private const val MAX_POLYGON_EDGE_GRACE_METERS = 15.0

    fun distanceMeters(lat1: Double, lng1: Double, lat2: Double, lng2: Double): Double {
        val dLat = Math.toRadians(lat2 - lat1)
        val dLng = Math.toRadians(lng2 - lng1)
        val rLat1 = Math.toRadians(lat1)
        val rLat2 = Math.toRadians(lat2)

        val a = sin(dLat / 2).pow(2) +
            cos(rLat1) * cos(rLat2) * sin(dLng / 2).pow(2)
        val c = 2 * atan2(sqrt(a), sqrt(1 - a))
        return EARTH_RADIUS_METERS * c
    }

    /**
     * Distance in meters from point (lat, lng) to a closed polygon footprint:
     * 0.0 when strictly inside the polygon, otherwise shortest Euclidean distance to any edge.
     */
    fun distanceToPolygonMeters(
        latitude: Double,
        longitude: Double,
        polygon: List<GeoPoint>
    ): Double {
        if (polygon.size < 3) return Double.POSITIVE_INFINITY

        val refLatRad = Math.toRadians(latitude)
        val cosRefLat = cos(refLatRad)
        val xs = DoubleArray(polygon.size)
        val ys = DoubleArray(polygon.size)

        for (i in polygon.indices) {
            val pt = polygon[i]
            xs[i] = Math.toRadians(pt.longitude - longitude) * cosRefLat * EARTH_RADIUS_METERS
            ys[i] = Math.toRadians(pt.latitude - latitude) * EARTH_RADIUS_METERS
        }

        if (isOriginInPolygon(xs, ys)) {
            return 0.0
        }

        var minEdgeDist = Double.POSITIVE_INFINITY
        for (i in polygon.indices) {
            val j = (i + 1) % polygon.size
            val dist = distanceOriginToSegment(xs[i], ys[i], xs[j], ys[j])
            if (dist < minEdgeDist) minEdgeDist = dist
        }
        return minEdgeDist
    }

    private fun isOriginInPolygon(xs: DoubleArray, ys: DoubleArray): Boolean {
        var inside = false
        var j = xs.size - 1
        for (i in xs.indices) {
            val yi = ys[i]
            val yj = ys[j]
            val xi = xs[i]
            val xj = xs[j]

            val intersects = ((yi > 0.0) != (yj > 0.0)) &&
                (0.0 < (xj - xi) * (-yi) / (yj - yi) + xi)
            if (intersects) inside = !inside
            j = i
        }
        return inside
    }

    private fun distanceOriginToSegment(ax: Double, ay: Double, bx: Double, by: Double): Double {
        val abx = bx - ax
        val aby = by - ay
        val abLenSq = abx * abx + aby * aby
        if (abLenSq <= 1e-9) {
            return sqrt(ax * ax + ay * ay)
        }
        val t = (-(ax * abx + ay * aby) / abLenSq).coerceIn(0.0, 1.0)
        val projX = ax + t * abx
        val projY = ay + t * aby
        return sqrt(projX * projX + projY * projY)
    }

    fun evaluateFix(
        latitude: Double,
        longitude: Double,
        accuracyMeters: Float,
        fixAgeMs: Long,
        targetZones: List<LocationZone>
    ): FixEvaluation {
        if (targetZones.isEmpty() || fixAgeMs > MAX_FIX_AGE_MS || accuracyMeters <= 0f) {
            return FixEvaluation(FixOutcome.INDETERMINATE, null, null, null)
        }

        var nearestZone: LocationZone? = null
        var nearestDistance = Double.POSITIVE_INFINITY
        var allStrictlyOutside = accuracyMeters <= MAX_OUTSIDE_ACCURACY_METERS

        for (zone in targetZones) {
            if (zone.polygon.size >= 3) {
                val edgeDist = distanceToPolygonMeters(latitude, longitude, zone.polygon)
                if (edgeDist < nearestDistance) {
                    nearestDistance = edgeDist
                    nearestZone = zone
                }

                if (accuracyMeters <= MAX_INSIDE_ACCURACY_METERS) {
                    val grace = min(accuracyMeters.toDouble(), MAX_POLYGON_EDGE_GRACE_METERS)
                    if (edgeDist <= grace) {
                        return FixEvaluation(
                            outcome = FixOutcome.INSIDE,
                            matchedZone = zone,
                            nearestZone = zone,
                            nearestDistanceMeters = edgeDist
                        )
                    }
                }

                if (!allStrictlyOutside || (edgeDist - accuracyMeters.toDouble()) <= 0.0) {
                    allStrictlyOutside = false
                }
            } else {
                val dist = distanceMeters(latitude, longitude, zone.latitude, zone.longitude)
                if (dist < nearestDistance) {
                    nearestDistance = dist
                    nearestZone = zone
                }

                if (accuracyMeters <= MAX_INSIDE_ACCURACY_METERS) {
                    val grace = min(accuracyMeters.toDouble(), MAX_CIRCLE_GRACE_METERS)
                    if (dist <= zone.radiusMeters + grace) {
                        return FixEvaluation(
                            outcome = FixOutcome.INSIDE,
                            matchedZone = zone,
                            nearestZone = zone,
                            nearestDistanceMeters = dist
                        )
                    }
                }

                if (!allStrictlyOutside || (dist - accuracyMeters.toDouble()) <= zone.radiusMeters) {
                    allStrictlyOutside = false
                }
            }
        }

        val outcome = if (allStrictlyOutside) FixOutcome.OUTSIDE else FixOutcome.INDETERMINATE
        return FixEvaluation(
            outcome = outcome,
            matchedZone = null,
            nearestZone = nearestZone,
            nearestDistanceMeters = if (nearestDistance.isFinite()) nearestDistance else null
        )
    }
}
