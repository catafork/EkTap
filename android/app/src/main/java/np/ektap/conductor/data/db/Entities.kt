package np.ektap.conductor.data.db

import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey
import np.ektap.conductor.domain.Card
import np.ektap.conductor.domain.EventType
import np.ektap.conductor.domain.OpenRide
import np.ektap.conductor.domain.PassengerType
import np.ektap.conductor.domain.Stop
import np.ektap.conductor.domain.TapEvent

@Entity(tableName = "cards")
data class CardEntity(
    @PrimaryKey val uid: String,
    val type: String,
    val name: String?,
    val balancePaisa: Long,
    val blocked: Boolean,
    val updatedAt: String,
) {
    fun toDomain() = Card(uid, PassengerType.fromWire(type), name, balancePaisa, blocked, updatedAt)

    companion object {
        fun from(c: Card) = CardEntity(c.uid, c.type.wire, c.name, c.balancePaisa, c.blocked, c.updatedAt)
    }
}

@Entity(tableName = "stops")
data class StopEntity(
    @PrimaryKey val id: String,
    val seq: Int,
    val name: String,
    val nameNe: String?,
    val lat: Double,
    val lng: Double,
    val kmFromStart: Double,
) {
    fun toDomain() = Stop(id, seq, name, nameNe, lat, lng, kmFromStart)
}

@Entity(tableName = "open_rides")
data class OpenRideEntity(
    @PrimaryKey val cardUid: String,
    val tripClientId: String,
    val passengerType: String,
    val boardedAtMs: Long,
    val odometerKm: Double,
    val lat: Double?,
    val lng: Double?,
    val stopName: String?,
) {
    fun toDomain() = OpenRide(
        cardUid, tripClientId, PassengerType.fromWire(passengerType), boardedAtMs, odometerKm, lat, lng, stopName,
    )

    companion object {
        fun from(r: OpenRide) = OpenRideEntity(
            r.cardUid, r.tripClientId, r.passengerType.wire, r.boardedAtMs, r.odometerKm, r.lat, r.lng, r.stopName,
        )
    }
}

@Entity(tableName = "outbox_events", indices = [Index("synced"), Index("ts")])
data class OutboxEventEntity(
    @PrimaryKey val clientId: String,
    val type: String,
    val cardUid: String,
    val tripClientId: String,
    val odometerKm: Double,
    val lat: Double?,
    val lng: Double?,
    val deviceTs: String,
    val ts: Long,
    val farePaisa: Long?,
    val synced: Boolean = false,
) {
    fun toDomain() = TapEvent(
        clientId, EventType.valueOf(type), cardUid, tripClientId, odometerKm, lat, lng, deviceTs, ts, farePaisa,
    )

    companion object {
        fun from(e: TapEvent) = OutboxEventEntity(
            e.clientId, e.type.name, e.cardUid, e.tripClientId, e.odometerKm, e.lat, e.lng, e.deviceTs, e.ts, e.farePaisa,
        )
    }
}

/** Small key/value store: fare table, rules, bus, route name, trip id, odometer, last sync. */
@Entity(tableName = "meta")
data class MetaEntity(@PrimaryKey val key: String, val value: String)
