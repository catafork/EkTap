package np.ektap.conductor.ui.earnings

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import np.ektap.conductor.data.EkTapRepository
import java.time.Instant
import java.time.ZoneId

data class EarningsUi(
    val totalPaisa: Long = 0,
    val rides: Int = 0,
    val byHourPaisa: List<Long> = List(24) { 0L },
) {
    val averagePaisa: Long get() = if (rides == 0) 0 else totalPaisa / rides
}

class EarningsViewModel(private val repo: EkTapRepository) : ViewModel() {
    val ui: StateFlow<EarningsUi> = repo.faresSince(EkTapRepository.startOfToday())
        .map { events ->
            val zone = ZoneId.systemDefault()
            val byHour = LongArray(24)
            events.forEach { byHour[Instant.ofEpochMilli(it.ts).atZone(zone).hour] += it.farePaisa ?: 0 }
            EarningsUi(totalPaisa = byHour.sum(), rides = events.size, byHourPaisa = byHour.toList())
        }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), EarningsUi())

    val lastSyncAtMs = repo.lastSyncAtMs.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), null)
    val syncing = repo.syncing

    fun refresh() = repo.requestSync()
}
