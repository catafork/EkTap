package np.ektap.conductor.ui.login

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import np.ektap.conductor.data.EkTapRepository
import np.ektap.conductor.data.net.BusDto
import np.ektap.conductor.data.net.EkTapApi
import retrofit2.HttpException

/** Marker for a network failure; the screen shows a translated "cannot reach the server" message. */
const val UNREACHABLE = "unreachable"

data class LoginUi(
    val code: String = "",
    val name: String = "",
    val server: String = EkTapApi.DEFAULT_SERVER,
    val buses: List<BusDto>? = null,
    val selectedBusId: String? = null,
    val busy: Boolean = false,
    val error: String? = null,
) {
    val canFind get() = code.isNotBlank() && !busy
    val canStart get() = selectedBusId != null && name.isNotBlank() && !busy
}

class LoginViewModel(private val repo: EkTapRepository) : ViewModel() {
    private val _ui = MutableStateFlow(LoginUi())
    val ui: StateFlow<LoginUi> = _ui.asStateFlow()

    init {
        viewModelScope.launch {
            repo.lastServerUrl.first()
                ?.takeIf { it != EkTapApi.OLD_LOCAL_DEFAULT }
                ?.let { url -> _ui.update { it.copy(server = url) } }
        }
    }

    fun setCode(v: String) = _ui.update { it.copy(error = null, code = v.uppercase().filter { c -> !c.isWhitespace() }, buses = null, selectedBusId = null) }
    fun setName(v: String) = _ui.update { it.copy(name = v) }
    fun setServer(v: String) = _ui.update { it.copy(server = v, error = null) }
    fun selectBus(id: String) = _ui.update { it.copy(selectedBusId = id) }

    fun findBuses() = run {
        val s = _ui.value
        val buses = repo.findBuses(s.server, s.code)
        _ui.update { it.copy(buses = buses, selectedBusId = buses.singleOrNull()?.id) }
    }

    fun startShift() = run {
        val s = _ui.value
        val bus = s.buses?.firstOrNull { it.id == s.selectedBusId } ?: return@run
        repo.startShift(s.server, s.code, bus, s.name.trim())
    }

    private fun run(block: suspend () -> Unit) {
        if (_ui.value.busy) return
        _ui.update { it.copy(busy = true, error = null) }
        viewModelScope.launch {
            try {
                block()
            } catch (e: HttpException) {
                _ui.update { it.copy(error = "HTTP ${e.code()}") }
            } catch (e: java.io.IOException) {
                _ui.update { it.copy(error = UNREACHABLE) }
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                _ui.update { it.copy(error = e.message ?: e.javaClass.simpleName) }
            } finally {
                _ui.update { it.copy(busy = false) }
            }
        }
    }
}
