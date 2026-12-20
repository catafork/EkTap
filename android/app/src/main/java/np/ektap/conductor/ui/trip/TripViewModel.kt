package np.ektap.conductor.ui.trip

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import np.ektap.conductor.data.BalanceResult
import np.ektap.conductor.data.EkTapRepository
import np.ektap.conductor.data.SessionState
import np.ektap.conductor.data.TapResult
import np.ektap.conductor.domain.StopLocator
import np.ektap.conductor.domain.TapOutcome

enum class Mode { CHARGE, CHECK }

sealed interface TripResult {
    val id: Long

    data class Tap(override val id: Long, val outcome: TapOutcome) : TripResult
    data class Balance(override val id: Long, val result: BalanceResult) : TripResult
}

sealed interface TripMessage {
    data object NotReady : TripMessage
    data class TripEnded(val rides: Int, val totalPaisa: Long) : TripMessage
    data object EndShiftBlocked : TripMessage
    data object ShiftEnded : TripMessage
}

class TripViewModel(private val repo: EkTapRepository) : ViewModel() {
    private val signedIn = repo.session.map { (it as? SessionState.SignedIn)?.session }

    val plate = signedIn.map { it?.plate.orEmpty() }.state("")
    val routeName = signedIn.map { it?.routeName.orEmpty() }.state("")
    val revoked = signedIn.map { it?.revoked == true }.state(false)
    val online = repo.online
    val position = repo.position
    val demo = repo.demo
    val pending = repo.pendingCount
    val onBoard = repo.openRideCount
    val syncing = repo.syncing
    val ready = repo.ready.state(true)
    val followingWebsite = repo.followingWebsite

    /** Where the bus is, by its closest stop: at it within [AT_STOP_KM], else near it. */
    val place = combine(repo.position, repo.stops) { p, stops ->
        StopLocator.closest(stops, p.lat, p.lng)?.let { (stop, km) -> Place(stop.name, stop.nameNe, km <= AT_STOP_KM) }
    }.state(null)
    val nearStop = combine(repo.position, repo.stops) { p, stops -> StopLocator.nearest(stops, p.lat, p.lng)?.name }.state(null)

    private val _mode = MutableStateFlow(Mode.CHARGE)
    val mode: StateFlow<Mode> = _mode.asStateFlow()

    private val _result = MutableStateFlow<TripResult?>(null)
    val result: StateFlow<TripResult?> = _result.asStateFlow()
    private var nextId = 0L

    private val _messages = Channel<TripMessage>(Channel.BUFFERED)
    val messages: Flow<TripMessage> = _messages.receiveAsFlow()

    fun setMode(mode: Mode) {
        _mode.value = mode
    }

    /** Called from the NFC binder thread. */
    fun onTag(uid: String) {
        viewModelScope.launch {
            if (_mode.value == Mode.CHECK) {
                _result.value = TripResult.Balance(++nextId, repo.checkBalance(uid))
                return@launch
            }
            when (val r = repo.tap(uid)) {
                TapResult.NotReady -> _messages.send(TripMessage.NotReady)
                is TapResult.Done -> if (r.outcome != TapOutcome.Ignored) _result.value = TripResult.Tap(++nextId, r.outcome)
            }
        }
    }

    fun dismissResult(id: Long) {
        if (_result.value?.id == id) _result.value = null
    }

    fun endTrip() {
        viewModelScope.launch {
            val r = repo.endTrip()
            _messages.send(TripMessage.TripEnded(r.rides, r.totalPaisa))
        }
    }

    fun endShift() {
        viewModelScope.launch {
            _messages.send(if (repo.endShift()) TripMessage.ShiftEnded else TripMessage.EndShiftBlocked)
        }
    }

    fun syncNow() = repo.requestSync()

    fun setDemo(enabled: Boolean) = repo.setDemo(enabled)

    private fun <T> Flow<T>.state(initial: T): StateFlow<T> = stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), initial)
}

/** The closest stop to the bus, and whether the bus is at it. */
data class Place(val name: String, val nameNe: String?, val atStop: Boolean)

/** Within this of a stop, the bus is at it. */
private const val AT_STOP_KM = 0.15
