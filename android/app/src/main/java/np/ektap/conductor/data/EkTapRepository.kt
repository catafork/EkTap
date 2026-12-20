package np.ektap.conductor.data

import android.content.Context
import androidx.room.withTransaction
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.FlowPreview
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.sample
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.SerializationException
import np.ektap.conductor.data.db.AppDatabase
import np.ektap.conductor.data.db.CardEntity
import np.ektap.conductor.data.db.MetaEntity
import np.ektap.conductor.data.db.OpenRideEntity
import np.ektap.conductor.data.db.OutboxEventEntity
import np.ektap.conductor.data.db.StopEntity
import np.ektap.conductor.data.net.BusDto
import np.ektap.conductor.data.net.CardDto
import np.ektap.conductor.data.net.DemoPositionDto
import np.ektap.conductor.data.net.DeviceLoginRequest
import np.ektap.conductor.data.net.EkTapApi
import np.ektap.conductor.data.net.EventDto
import np.ektap.conductor.data.net.SyncEventsRequest
import np.ektap.conductor.domain.Card
import np.ektap.conductor.domain.FareTable
import np.ektap.conductor.domain.PassengerType
import np.ektap.conductor.domain.Rules
import np.ektap.conductor.domain.Stop
import np.ektap.conductor.domain.StopLocator
import np.ektap.conductor.domain.TapOutcome
import np.ektap.conductor.domain.TapProcessor
import np.ektap.conductor.domain.TapState
import np.ektap.conductor.location.LocationTracker
import np.ektap.conductor.net.ConnectivityMonitor
import np.ektap.conductor.sync.SyncScheduler
import retrofit2.HttpException
import java.io.IOException
import java.time.LocalDate
import java.time.ZoneId
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

sealed interface SessionState {
    data object Loading : SessionState
    data object SignedOut : SessionState
    data class SignedIn(val session: Session) : SessionState
}

sealed interface TapResult {
    data object NotReady : TapResult
    data class Done(val outcome: TapOutcome) : TapResult
}

/** [card] is null when the card is not registered. */
data class BalanceResult(val uid: String, val card: Card?)

data class EndTripResult(val rides: Int, val totalPaisa: Long)

enum class SyncOutcome { OK, FAILED, REVOKED, NO_SESSION }

/** The one place that touches the database, the API and sync. */
@OptIn(FlowPreview::class)
class EkTapRepository(
    private val context: Context,
    private val db: AppDatabase,
    private val sessionStore: SessionStore,
    private val connectivity: ConnectivityMonitor,
    private val location: LocationTracker,
    private val scope: CoroutineScope,
) {
    private val processor = TapProcessor()
    private val tapMutex = Mutex()
    private val syncMutex = Mutex()
    private val lastTaps = ConcurrentHashMap<String, Long>()
    private var cachedApi: Pair<String, EkTapApi>? = null

    val session: StateFlow<SessionState> = sessionStore.session
        .map { if (it == null) SessionState.SignedOut else SessionState.SignedIn(it) }
        .stateIn(scope, SharingStarted.Eagerly, SessionState.Loading)

    val lastServerUrl: Flow<String?> = sessionStore.lastServerUrl

    val online: StateFlow<Boolean> = connectivity.online
    val position = location.position
    val demo = location.demo
    val followingWebsite = location.following

    val stops: StateFlow<List<Stop>> = db.stops().observeAll()
        .map { list -> list.map { it.toDomain() } }
        .stateIn(scope, SharingStarted.Eagerly, emptyList())

    val pendingCount: StateFlow<Int> = db.outbox().observePendingCount().stateIn(scope, SharingStarted.Eagerly, 0)
    val openRideCount: StateFlow<Int> = db.openRides().observeCount().stateIn(scope, SharingStarted.Eagerly, 0)

    private val _syncing = MutableStateFlow(false)
    val syncing: StateFlow<Boolean> = _syncing.asStateFlow()

    /** Device time (epoch ms) of the last successful sync, or null if never synced this shift. */
    val lastSyncAtMs: Flow<Long?> = db.meta().observe(KEY_LAST_SYNC_AT).map { it?.toLongOrNull() }

    /** Fares can only be taken once the fare table, rules and cards have been pulled at least once. */
    val ready: Flow<Boolean> = lastSyncAtMs.map { it != null }

    init {
        scope.launch {
            db.meta().get(KEY_ODOMETER)?.toDoubleOrNull()?.let(location::restore)
            location.position.sample(ODOMETER_SAVE_MS).collect {
                db.meta().put(MetaEntity(KEY_ODOMETER, it.odometerKm.toString()))
            }
        }
        scope.launch {
            session.collect { if (it is SessionState.SignedIn && !it.session.revoked) SyncScheduler.schedulePeriodic(context) }
        }
    }

    private fun currentSession(): Session? = (session.value as? SessionState.SignedIn)?.session

    private fun api(serverUrl: String): EkTapApi {
        cachedApi?.let { (url, api) -> if (url == serverUrl) return api }
        return EkTapApi.create(serverUrl) { currentSession()?.token }.also { cachedApi = serverUrl to it }
    }

    // ---- Shift ----

    suspend fun findBuses(serverUrl: String, code: String): List<BusDto> = api(serverUrl).buses(code)

    suspend fun startShift(serverUrl: String, code: String, bus: BusDto, conductorName: String) {
        val res = api(serverUrl).registerDevice(DeviceLoginRequest(code, bus.id, conductorName))
        clearLocalData()
        location.resetShift()
        db.meta().put(MetaEntity(KEY_TRIP_ID, UUID.randomUUID().toString()))
        sessionStore.save(
            Session(
                serverUrl = serverUrl,
                token = res.token,
                deviceId = res.deviceId,
                busId = res.bus.id,
                plate = res.bus.plate,
                routeName = res.bus.routeName,
                conductorName = conductorName,
                revoked = false,
            ),
        )
        session.first { it is SessionState.SignedIn }
        SyncScheduler.syncNow(context)
    }

    /** Returns false (and does nothing) while taps are still waiting to sync. */
    suspend fun endShift(): Boolean {
        if (db.outbox().pendingCount() > 0) return false
        SyncScheduler.cancelAll(context)
        location.resetShift()
        clearLocalData()
        sessionStore.clear()
        return true
    }

    private suspend fun clearLocalData() {
        db.withTransaction {
            db.cards().clear()
            db.stops().clear()
            db.openRides().clear()
            db.outbox().clear()
            db.meta().clear()
        }
        lastTaps.clear()
    }

    fun setDemo(enabled: Boolean) = location.setDemo(enabled, stops.value, ::websiteDemoPosition)

    /** Where the owner put the bus on the website's demo map, or null when offline or never. */
    private suspend fun websiteDemoPosition(): DemoPositionDto? {
        val s = currentSession() ?: return null
        if (!online.value || s.revoked) return null
        return try {
            api(s.serverUrl).demoPosition().position
        } catch (e: HttpException) {
            null
        } catch (e: IOException) {
            null
        } catch (e: SerializationException) {
            null
        }
    }

    fun requestSync() = SyncScheduler.syncNow(context)

    // ---- Taps ----

    suspend fun tap(uid: String): TapResult = tapMutex.withLock {
        if (!ready.first()) return TapResult.NotReady
        val now = System.currentTimeMillis()
        val rules = rules()
        if (processor.isDebounced(lastTaps[uid], now, rules)) return TapResult.Done(TapOutcome.Ignored)

        val ride = db.openRides().get(uid)?.toDomain()
        val card = if (ride == null) cardOrFetch(uid) else db.cards().get(uid)?.toDomain()
        val pos = location.position.value
        val state = TapState(
            card = card,
            openRide = ride,
            lastTapAtMs = lastTaps[uid],
            unsyncedRidesToday = db.outbox().unsyncedRidesSince(uid, startOfToday()),
            tripClientId = tripClientId(),
            stopName = StopLocator.nearest(stops.value, pos.lat, pos.lng)?.name,
            fareTable = fareTable(),
            rules = rules,
        )
        val outcome = processor.tap(uid, pos, now, state)
        if (outcome != TapOutcome.Ignored) lastTaps[uid] = now
        when (outcome) {
            is TapOutcome.Boarded -> db.withTransaction {
                db.openRides().upsert(OpenRideEntity.from(outcome.ride))
                db.outbox().insert(listOf(OutboxEventEntity.from(outcome.event)))
            }
            is TapOutcome.Paid -> db.withTransaction {
                db.openRides().delete(uid)
                db.cards().upsert(listOf(CardEntity.from(outcome.card)))
                db.outbox().insert(listOf(OutboxEventEntity.from(outcome.event)))
            }
            else -> Unit
        }
        if (outcome is TapOutcome.Boarded || outcome is TapOutcome.Paid) SyncScheduler.syncNow(context)
        TapResult.Done(outcome)
    }

    /** Never charges and never records an event. */
    suspend fun checkBalance(uid: String): BalanceResult = BalanceResult(uid, cardOrFetch(uid))

    suspend fun endTrip(): EndTripResult = tapMutex.withLock {
        val rides = db.openRides().all().map { it.toDomain() }
        val cards = db.cards().getAll(rides.map { it.cardUid }).associate { it.uid to it.toDomain() }
        val closed = processor.endTrip(rides, cards, location.position.value, System.currentTimeMillis(), fareTable())
        db.withTransaction {
            db.openRides().clear()
            db.cards().upsert(closed.mapNotNull { it.card }.map(CardEntity::from))
            db.outbox().insert(closed.map { OutboxEventEntity.from(it.event) })
            db.meta().put(MetaEntity(KEY_TRIP_ID, UUID.randomUUID().toString()))
        }
        if (closed.isNotEmpty()) SyncScheduler.syncNow(context)
        EndTripResult(closed.size, closed.sumOf { it.farePaisa })
    }

    /** Unknown card while online: ask the server first (short timeout) so a just-registered card works. */
    private suspend fun cardOrFetch(uid: String): Card? {
        db.cards().get(uid)?.let { return it.toDomain() }
        val s = currentSession() ?: return null
        if (!online.value || s.revoked) return null
        val dto = withTimeoutOrNull(CARD_LOOKUP_TIMEOUT_MS) {
            try {
                api(s.serverUrl).card(uid)
            } catch (e: HttpException) {
                if (e.code() == 401 || e.code() == 403) sessionStore.markRevoked()
                null
            } catch (e: IOException) {
                null
            } catch (e: SerializationException) {
                null
            }
        } ?: return null
        val entity = dto.toEntity()
        db.cards().upsert(listOf(entity))
        return entity.toDomain()
    }

    // ---- Earnings ----

    fun faresSince(sinceMs: Long) = db.outbox().observeFaresSince(sinceMs)

    // ---- Sync ----

    /** Pushes the outbox, then pulls state. A 401/403 marks the device revoked and stops. */
    suspend fun sync(): SyncOutcome = syncMutex.withLock {
        val s = currentSession() ?: return SyncOutcome.NO_SESSION
        if (s.revoked) return SyncOutcome.REVOKED
        _syncing.value = true
        try {
            val api = api(s.serverUrl)
            pushOutbox(api)
            val state = api.state(db.meta().get(KEY_SINCE))
            db.withTransaction {
                db.meta().put(MetaEntity(KEY_FARE_TABLE, EkTapApi.json.encodeToString(FareTable.serializer(), state.fareTable)))
                db.meta().put(MetaEntity(KEY_RULES, EkTapApi.json.encodeToString(Rules.serializer(), state.rules)))
                db.stops().clear()
                db.stops().upsert(state.route.stops.map { StopEntity(it.id, it.seq, it.name, it.nameNe, it.lat, it.lng, it.kmFromStart) })
                // A card nobody holds takes no ride, so the phone forgets it, as an unknown card.
                // A rider already on board keeps theirs until they get off: the server charges that ride.
                val (linked, unlinked) = state.cards.partition { it.linked }
                db.cards().upsert(linked.map { it.toEntity() })
                val onBoard = db.openRides().all().map { it.cardUid }.toSet()
                db.cards().delete(unlinked.map { it.uid }.filterNot { it in onBoard })
                db.meta().put(MetaEntity(KEY_SINCE, state.serverTime))
                db.meta().put(MetaEntity(KEY_LAST_SYNC_AT, System.currentTimeMillis().toString()))
            }
            // Taps that arrived while we were pulling.
            pushOutbox(api)
            SyncOutcome.OK
        } catch (e: HttpException) {
            if (e.code() == 401 || e.code() == 403) {
                sessionStore.markRevoked()
                SyncScheduler.cancelAll(context)
                SyncOutcome.REVOKED
            } else {
                SyncOutcome.FAILED
            }
        } catch (e: IOException) {
            SyncOutcome.FAILED
        } catch (e: SerializationException) {
            SyncOutcome.FAILED
        } finally {
            _syncing.value = false
        }
    }

    private suspend fun pushOutbox(api: EkTapApi) {
        while (true) {
            val batch = db.outbox().unsynced(PUSH_BATCH)
            if (batch.isEmpty()) return
            val res = api.pushEvents(SyncEventsRequest(batch.map { it.toDto() }))
            val ids = batch.map { it.clientId }.toSet()
            val acked = res.results.filter { it.clientId in ids }
            db.withTransaction {
                acked.forEach { r ->
                    db.outbox().markSynced(r.clientId)
                    r.serverFare?.let { db.outbox().setFare(r.clientId, it) }
                }
            }
            if (acked.isEmpty()) return
        }
    }

    // ---- Meta ----

    private suspend fun fareTable(): FareTable =
        db.meta().get(KEY_FARE_TABLE)?.let { EkTapApi.json.decodeFromString(FareTable.serializer(), it) } ?: FareTable.DEFAULT

    private suspend fun rules(): Rules =
        db.meta().get(KEY_RULES)?.let { EkTapApi.json.decodeFromString(Rules.serializer(), it) } ?: Rules.DEFAULT

    private suspend fun tripClientId(): String =
        db.meta().get(KEY_TRIP_ID) ?: UUID.randomUUID().toString().also { db.meta().put(MetaEntity(KEY_TRIP_ID, it)) }

    private fun CardDto.toEntity() =
        CardEntity(uid, PassengerType.fromWire(passengerType).wire, passengerName, balancePaisa, blocked, updatedAt)

    private fun OutboxEventEntity.toDto() =
        EventDto(clientId, type, cardUid, tripClientId, odometerKm, lat, lng, deviceTs, ts, farePaisa)

    companion object {
        const val CARD_LOOKUP_TIMEOUT_MS = 2_500L
        private const val PUSH_BATCH = 100
        private const val ODOMETER_SAVE_MS = 5_000L
        private const val KEY_FARE_TABLE = "fareTable"
        private const val KEY_RULES = "rules"
        private const val KEY_SINCE = "lastSync"
        private const val KEY_LAST_SYNC_AT = "lastSyncAt"
        private const val KEY_TRIP_ID = "tripClientId"
        private const val KEY_ODOMETER = "odometerKm"

        fun startOfToday(): Long =
            LocalDate.now().atStartOfDay(ZoneId.systemDefault()).toInstant().toEpochMilli()
    }
}
