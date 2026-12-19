package np.ektap.conductor.domain

import kotlinx.serialization.Serializable

@Serializable
data class FareSlab(val upToKm: Double, val farePaisa: Long)

@Serializable
data class FareTable(
    val slabs: List<FareSlab>,
    val studentDiscountPct: Int,
    val seniorDiscountPct: Int,
) {
    init {
        require(slabs.isNotEmpty()) { "Fare table needs at least one slab" }
    }

    /** Base fare: first slab where km <= upToKm, otherwise the last slab. Never below the first slab. */
    fun baseFare(km: Double): Long {
        val sorted = slabs.sortedBy { it.upToKm }
        val slab = sorted.firstOrNull { km <= it.upToKm } ?: sorted.last()
        return maxOf(slab.farePaisa, sorted.first().farePaisa)
    }

    fun discountPct(type: PassengerType): Int = when (type) {
        PassengerType.STUDENT -> studentDiscountPct
        PassengerType.SENIOR -> seniorDiscountPct
        PassengerType.REGULAR, PassengerType.ANONYMOUS -> 0
    }

    /** Fare for [km] driven, discounted for [type], rounded to the whole rupee (half up). */
    fun fare(km: Double, type: PassengerType): Long = discounted(baseFare(km), discountPct(type))

    fun minFare(type: PassengerType): Long = fare(0.0, type)

    fun maxFare(type: PassengerType): Long = fare(Double.MAX_VALUE, type)

    companion object {
        /** ((base * (100 - pct) + 5000) / 10000) * 100 — whole rupees, half up. */
        fun discounted(basePaisa: Long, pct: Int): Long =
            ((basePaisa * (100 - pct) + 5000) / 10000) * 100

        val DEFAULT = FareTable(
            slabs = listOf(
                FareSlab(5.0, 2000),
                FareSlab(10.0, 2500),
                FareSlab(15.0, 3000),
                FareSlab(20.0, 3500),
                FareSlab(25.0, 4000),
                FareSlab(30.0, 4500),
                FareSlab(35.0, 5000),
            ),
            studentDiscountPct = 45,
            seniorDiscountPct = 50,
        )
    }
}

@Serializable
data class Rules(
    val negativeLimitPaisa: Long,
    val offlineRideCapPerDay: Int,
    val debounceSeconds: Int,
) {
    companion object {
        val DEFAULT = Rules(negativeLimitPaisa = 5000, offlineRideCapPerDay = 4, debounceSeconds = 5)
    }
}
