package np.ektap.conductor.domain

import java.time.Instant
import java.util.UUID

enum class RejectReason { UNREGISTERED, BLOCKED, LOW_BALANCE, OFFLINE_CAP }

/** Everything the processor needs to decide about one tap of one card. */
data class TapState(
    val card: Card?,
    val openRide: OpenRide?,
    val lastTapAtMs: Long?,
    val unsyncedRidesToday: Int,
    val tripClientId: String,
    val stopName: String?,
    val fareTable: FareTable,
    val rules: Rules,
)

sealed interface TapOutcome {
    data object Ignored : TapOutcome

    data class Rejected(val reason: RejectReason, val card: Card?) : TapOutcome

    data class Boarded(
        val card: Card,
        val ride: OpenRide,
        val event: TapEvent,
        val lowBalance: Boolean,
    ) : TapOutcome

    data class Paid(
        val card: Card,
        val ride: OpenRide,
        val event: TapEvent,
        val farePaisa: Long,
        val km: Double,
        val discountPct: Int,
        val toStopName: String?,
        val lowBalance: Boolean,
    ) : TapOutcome
}

data class RideClosure(
    val card: Card?,
    val ride: OpenRide,
    val event: TapEvent,
    val farePaisa: Long,
)

/** Pure fare rules. No IO, no clocks, no randomness except the injectable [newId]. */
class TapProcessor(private val newId: () -> String = { UUID.randomUUID().toString() }) {

    fun isDebounced(lastTapAtMs: Long?, nowMs: Long, rules: Rules): Boolean =
        lastTapAtMs != null && nowMs - lastTapAtMs in 0 until rules.debounceSeconds * 1000L

    fun tap(uid: String, position: Position, nowMs: Long, state: TapState): TapOutcome {
        if (isDebounced(state.lastTapAtMs, nowMs, state.rules)) return TapOutcome.Ignored
        val ride = state.openRide
        return if (ride == null) tapOn(uid, position, nowMs, state) else tapOff(ride, position, nowMs, state)
    }

    private fun tapOn(uid: String, position: Position, nowMs: Long, state: TapState): TapOutcome {
        val card = state.card ?: return TapOutcome.Rejected(RejectReason.UNREGISTERED, null)
        if (card.blocked) return TapOutcome.Rejected(RejectReason.BLOCKED, card)
        val table = state.fareTable
        if (card.balancePaisa - table.minFare(card.type) < -state.rules.negativeLimitPaisa) {
            return TapOutcome.Rejected(RejectReason.LOW_BALANCE, card)
        }
        if (state.unsyncedRidesToday >= state.rules.offlineRideCapPerDay) {
            return TapOutcome.Rejected(RejectReason.OFFLINE_CAP, card)
        }
        val ride = OpenRide(
            cardUid = uid,
            tripClientId = state.tripClientId,
            passengerType = card.type,
            boardedAtMs = nowMs,
            odometerKm = position.odometerKm,
            lat = position.lat,
            lng = position.lng,
            stopName = state.stopName,
        )
        return TapOutcome.Boarded(
            card = card,
            ride = ride,
            event = event(EventType.ON, uid, state.tripClientId, position, nowMs, null),
            lowBalance = card.balancePaisa < table.maxFare(card.type),
        )
    }

    private fun tapOff(ride: OpenRide, position: Position, nowMs: Long, state: TapState): TapOutcome {
        val closure = close(ride, state.card, position, nowMs, EventType.OFF, state.fareTable)
        val card = closure.card ?: return TapOutcome.Rejected(RejectReason.UNREGISTERED, null)
        return TapOutcome.Paid(
            card = card,
            ride = ride,
            event = closure.event,
            farePaisa = closure.farePaisa,
            km = rideKm(ride, position),
            discountPct = state.fareTable.discountPct(ride.passengerType),
            toStopName = state.stopName,
            lowBalance = card.balancePaisa < 0,
        )
    }

    /** Closes every open ride at the current odometer with event type END. */
    fun endTrip(
        rides: List<OpenRide>,
        cards: Map<String, Card>,
        position: Position,
        nowMs: Long,
        fareTable: FareTable,
    ): List<RideClosure> = rides.map { close(it, cards[it.cardUid], position, nowMs, EventType.END, fareTable) }

    private fun close(
        ride: OpenRide,
        card: Card?,
        position: Position,
        nowMs: Long,
        type: EventType,
        fareTable: FareTable,
    ): RideClosure {
        val fare = fareTable.fare(rideKm(ride, position), ride.passengerType)
        return RideClosure(
            card = card?.copy(balancePaisa = card.balancePaisa - fare),
            ride = ride,
            event = event(type, ride.cardUid, ride.tripClientId, position, nowMs, fare),
            farePaisa = fare,
        )
    }

    private fun rideKm(ride: OpenRide, position: Position) = maxOf(0.0, position.odometerKm - ride.odometerKm)

    private fun event(
        type: EventType,
        uid: String,
        tripClientId: String,
        position: Position,
        nowMs: Long,
        fare: Long?,
    ) = TapEvent(
        clientId = newId(),
        type = type,
        cardUid = uid,
        tripClientId = tripClientId,
        odometerKm = position.odometerKm,
        lat = position.lat,
        lng = position.lng,
        deviceTs = Instant.ofEpochMilli(nowMs).toString(),
        ts = nowMs,
        farePaisa = fare,
    )
}
