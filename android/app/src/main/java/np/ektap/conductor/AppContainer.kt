package np.ektap.conductor

import android.content.Context
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import np.ektap.conductor.data.EkTapRepository
import np.ektap.conductor.data.SessionStore
import np.ektap.conductor.data.db.AppDatabase
import np.ektap.conductor.location.LocationTracker
import np.ektap.conductor.net.ConnectivityMonitor

/** Manual dependency container (no DI framework). One per process. */
class AppContainer(context: Context) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    val location = LocationTracker(context, scope)
    val repository = EkTapRepository(
        context = context,
        db = AppDatabase.create(context),
        sessionStore = SessionStore(context),
        connectivity = ConnectivityMonitor(context),
        location = location,
        scope = scope,
    )
}
