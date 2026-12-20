package np.ektap.conductor.data.net

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import np.ektap.conductor.domain.FareTable
import np.ektap.conductor.domain.Rules

@Serializable
data class BusDto(val id: String, val plate: String, val routeName: String, val operatorName: String)

@Serializable
data class DeviceLoginRequest(val code: String, val busId: String, val conductorName: String)

@Serializable
data class SessionBusDto(val id: String, val plate: String, val routeName: String)

@Serializable
data class DeviceLoginResponse(val token: String, val deviceId: String, val bus: SessionBusDto)

@Serializable
data class EventDto(
    val clientId: String,
    val type: String,
    val cardUid: String,
    val tripClientId: String,
    val odometerKm: Double,
    val lat: Double? = null,
    val lng: Double? = null,
    val deviceTs: String,
    val ts: Long,
    val fare: Long? = null,
)

@Serializable
data class SyncEventsRequest(val events: List<EventDto>)

@Serializable
data class EventResultDto(val clientId: String, val status: String, val serverFare: Long? = null)

@Serializable
data class SyncEventsResponse(val results: List<EventResultDto>, val staleClosed: JsonElement? = null)

@Serializable
data class CardDto(
    val uid: String,
    val passengerType: String,
    val passengerName: String? = null,
    val balancePaisa: Long,
    val blocked: Boolean,
    /** Linked to a passenger's account. A server from before this field sends none. */
    val linked: Boolean = true,
    val updatedAt: String,
)

@Serializable
data class StopDto(
    val id: String,
    val seq: Int,
    val name: String,
    val nameNe: String? = null,
    val lat: Double,
    val lng: Double,
    val kmFromStart: Double,
)

@Serializable
data class RouteDto(val id: String, val name: String, val stops: List<StopDto>)

@Serializable
data class StateBusDto(val id: String, val plate: String, val operatorName: String)

@Serializable
data class StateResponse(
    val serverTime: String,
    val bus: StateBusDto,
    val route: RouteDto,
    val fareTable: FareTable,
    val rules: Rules,
    val cards: List<CardDto> = emptyList(),
)

/** Where the owner dragged this bus on the website's live demo map. */
@Serializable
data class DemoPositionDto(val lat: Double, val lng: Double, val odometerMetres: Int, val updatedAt: String)

@Serializable
data class DemoPositionResponse(val position: DemoPositionDto? = null)
