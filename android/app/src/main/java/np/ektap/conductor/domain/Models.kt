package np.ektap.conductor.domain

data class Card(
    val uid: String,
    val type: PassengerType,
    val name: String?,
    val balancePaisa: Long,
    val blocked: Boolean,
    val updatedAt: String,
)

data class Stop(
    val id: String,
    val seq: Int,
    val name: String,
    val nameNe: String?,
    val lat: Double,
    val lng: Double,
    val kmFromStart: Double,
)

/** Where the bus is now. [odometerKm] is road distance driven this shift. */
data class Position(
    val lat: Double? = null,
    val lng: Double? = null,
    val odometerKm: Double = 0.0,
    val hasFix: Boolean = false,
)

data class OpenRide(
    val cardUid: String,
    val tripClientId: String,
    val passengerType: PassengerType,
    val boardedAtMs: Long,
    val odometerKm: Double,
    val lat: Double?,
    val lng: Double?,
    val stopName: String?,
)

enum class EventType { ON, OFF, END, CANCEL }

data class TapEvent(
    val clientId: String,
    val type: EventType,
    val cardUid: String,
    val tripClientId: String,
    val odometerKm: Double,
    val lat: Double?,
    val lng: Double?,
    val deviceTs: String,
    val ts: Long,
    val farePaisa: Long?,
)
