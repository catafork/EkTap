package np.ektap.conductor.domain

data class Fix(val lat: Double, val lng: Double, val accuracyM: Float, val timeMs: Long)

/**
 * Accumulates road distance from consecutive GPS fixes. Ignores inaccurate fixes,
 * physically impossible jumps and sub-[MIN_STEP_M] jitter while standing still.
 */
class Odometer(km: Double = 0.0) {
    var km: Double = km
        private set
    private var anchor: Fix? = null
    private var rejectedInARow = 0

    /** Returns true if the fix was usable (accurate enough), whether or not distance was added. */
    fun accept(fix: Fix): Boolean {
        if (fix.accuracyM > MAX_ACCURACY_M) return false
        val last = anchor
        if (last == null) {
            anchor = fix
            return true
        }
        val dt = (fix.timeMs - last.timeMs) / 1000.0
        if (dt <= 0) return false
        val meters = StopLocator.haversineKm(last.lat, last.lng, fix.lat, fix.lng) * 1000
        if (meters / dt > MAX_SPEED_MPS) {
            // A run of "impossible" fixes means the anchor itself was bad: re-anchor without counting.
            if (++rejectedInARow >= REANCHOR_AFTER) {
                anchor = fix
                rejectedInARow = 0
            }
            return false
        }
        rejectedInARow = 0
        if (meters >= MIN_STEP_M) {
            km += meters / 1000
            anchor = fix
        }
        return true
    }

    fun add(deltaKm: Double) {
        km += deltaKm
    }

    fun reset() {
        km = 0.0
        anchor = null
        rejectedInARow = 0
    }

    companion object {
        const val MAX_ACCURACY_M = 50f
        const val MAX_SPEED_MPS = 40.0 // 144 km/h: no Nepali bus does this
        const val MIN_STEP_M = 10.0
        const val REANCHOR_AFTER = 5
    }
}
