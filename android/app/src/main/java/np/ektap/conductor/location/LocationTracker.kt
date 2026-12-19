package np.ektap.conductor.location

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.os.Looper
import androidx.core.content.ContextCompat
import com.google.android.gms.location.LocationCallback
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationResult
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import np.ektap.conductor.domain.Fix
import np.ektap.conductor.domain.Odometer
import np.ektap.conductor.domain.Position
import np.ektap.conductor.domain.Stop

/** GPS odometer. Real fixes come from the fused provider; demo mode drives along the route instead. */
class LocationTracker(private val context: Context, private val scope: CoroutineScope) {
    private val client = LocationServices.getFusedLocationProviderClient(context)
    private val odometer = Odometer()
    private val lock = Any()
    private val _position = MutableStateFlow(Position())
    val position: StateFlow<Position> = _position.asStateFlow()

    private val _demo = MutableStateFlow(false)
    val demo: StateFlow<Boolean> = _demo.asStateFlow()
    private var demoJob: Job? = null
    private var tracking = false

    private val callback = object : LocationCallback() {
        override fun onLocationResult(result: LocationResult) {
            if (_demo.value) return
            for (loc in result.locations) {
                val fix = Fix(loc.latitude, loc.longitude, if (loc.hasAccuracy()) loc.accuracy else Float.MAX_VALUE, loc.time)
                synchronized(lock) {
                    if (odometer.accept(fix)) {
                        _position.value = Position(fix.lat, fix.lng, odometer.km, hasFix = true)
                    }
                }
            }
        }
    }

    fun hasPermission(): Boolean =
        ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED

    @SuppressLint("MissingPermission")
    fun start() {
        if (tracking || !hasPermission()) return
        tracking = true
        val request = LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, INTERVAL_MS)
            .setMinUpdateIntervalMillis(INTERVAL_MS / 2)
            .build()
        client.requestLocationUpdates(request, callback, Looper.getMainLooper())
    }

    fun stop() {
        if (!tracking) return
        tracking = false
        client.removeLocationUpdates(callback)
    }

    /** Restores the shift odometer after a process restart. */
    fun restore(km: Double) = synchronized(lock) {
        odometer.reset()
        odometer.add(km)
        _position.value = _position.value.copy(odometerKm = km)
    }

    fun resetShift() {
        setDemo(false, emptyList())
        restore(0.0)
        _position.value = Position()
    }

    fun setDemo(enabled: Boolean, stops: List<Stop>) {
        _demo.value = enabled
        demoJob?.cancel()
        demoJob = null
        if (enabled) demoJob = scope.launch { demoDrive(stops.sortedBy { it.seq }) }
    }

    /** Ping-pongs along the route's stops, [DEMO_KM_PER_TICK] per tick. */
    private suspend fun demoDrive(stops: List<Stop>) {
        var leg = 0
        var forward = true
        var progressKm = 0.0
        while (scope.isActive) {
            delay(DEMO_TICK_MS)
            if (stops.size < 2) {
                synchronized(lock) {
                    odometer.add(DEMO_KM_PER_TICK)
                    _position.value = _position.value.copy(odometerKm = odometer.km, hasFix = true)
                }
                continue
            }
            val from = if (forward) stops[leg] else stops[stops.size - 1 - leg]
            val to = if (forward) stops[leg + 1] else stops[stops.size - 2 - leg]
            val legKm = maxOf(0.01, np.ektap.conductor.domain.StopLocator.haversineKm(from.lat, from.lng, to.lat, to.lng))
            val step = minOf(DEMO_KM_PER_TICK, legKm - progressKm)
            progressKm += step
            val t = progressKm / legKm
            synchronized(lock) {
                odometer.add(step)
                _position.value = Position(
                    lat = from.lat + (to.lat - from.lat) * t,
                    lng = from.lng + (to.lng - from.lng) * t,
                    odometerKm = odometer.km,
                    hasFix = true,
                )
            }
            if (progressKm >= legKm - 1e-9) {
                progressKm = 0.0
                leg++
                if (leg >= stops.size - 1) {
                    leg = 0
                    forward = !forward
                }
            }
        }
    }

    companion object {
        const val INTERVAL_MS = 2_000L
        const val DEMO_TICK_MS = 1_000L
        const val DEMO_KM_PER_TICK = 0.2
    }
}
