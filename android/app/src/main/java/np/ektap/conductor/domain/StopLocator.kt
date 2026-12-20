package np.ektap.conductor.domain

import kotlin.math.asin
import kotlin.math.cos
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt

object StopLocator {
    const val MAX_DISTANCE_KM = 1.5
    private const val EARTH_RADIUS_KM = 6371.0088

    fun haversineKm(lat1: Double, lng1: Double, lat2: Double, lng2: Double): Double {
        val dLat = Math.toRadians(lat2 - lat1)
        val dLng = Math.toRadians(lng2 - lng1)
        val a = sin(dLat / 2).pow(2) +
            cos(Math.toRadians(lat1)) * cos(Math.toRadians(lat2)) * sin(dLng / 2).pow(2)
        return 2 * EARTH_RADIUS_KM * asin(sqrt(a))
    }

    /** The closest stop however far, with how far it is in km, or null with no position or stops. */
    fun closest(stops: List<Stop>, lat: Double?, lng: Double?): Pair<Stop, Double>? {
        if (lat == null || lng == null) return null
        return stops.map { it to haversineKm(lat, lng, it.lat, it.lng) }.minByOrNull { it.second }
    }

    /** Nearest stop within [MAX_DISTANCE_KM], or null. */
    fun nearest(stops: List<Stop>, lat: Double?, lng: Double?): Stop? {
        if (lat == null || lng == null) return null
        return stops
            .map { it to haversineKm(lat, lng, it.lat, it.lng) }
            .filter { it.second <= MAX_DISTANCE_KM }
            .minByOrNull { it.second }
            ?.first
    }
}
