package np.ektap.conductor.data

import android.content.Context
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map

data class Session(
    val serverUrl: String,
    val token: String,
    val deviceId: String,
    val busId: String,
    val plate: String,
    val routeName: String,
    val conductorName: String,
    val revoked: Boolean,
)

private val Context.sessionDataStore by preferencesDataStore(name = "session")

class SessionStore(private val context: Context) {
    private object Keys {
        val serverUrl = stringPreferencesKey("serverUrl")
        val token = stringPreferencesKey("token")
        val deviceId = stringPreferencesKey("deviceId")
        val busId = stringPreferencesKey("busId")
        val plate = stringPreferencesKey("plate")
        val routeName = stringPreferencesKey("routeName")
        val conductorName = stringPreferencesKey("conductorName")
        val revoked = booleanPreferencesKey("revoked")
        val lastServerUrl = stringPreferencesKey("lastServerUrl")
    }

    val session: Flow<Session?> = context.sessionDataStore.data.map { it.toSession() }

    /** Server address the conductor typed last time, kept across shifts. */
    val lastServerUrl: Flow<String?> = context.sessionDataStore.data.map { it[Keys.lastServerUrl] }

    suspend fun save(session: Session) {
        context.sessionDataStore.edit {
            it[Keys.serverUrl] = session.serverUrl
            it[Keys.lastServerUrl] = session.serverUrl
            it[Keys.token] = session.token
            it[Keys.deviceId] = session.deviceId
            it[Keys.busId] = session.busId
            it[Keys.plate] = session.plate
            it[Keys.routeName] = session.routeName
            it[Keys.conductorName] = session.conductorName
            it[Keys.revoked] = false
        }
    }

    suspend fun markRevoked() {
        context.sessionDataStore.edit { it[Keys.revoked] = true }
    }

    suspend fun clear() {
        context.sessionDataStore.edit { prefs ->
            val last = prefs[Keys.lastServerUrl]
            prefs.clear()
            if (last != null) prefs[Keys.lastServerUrl] = last
        }
    }

    private fun Preferences.toSession(): Session? {
        val token = this[Keys.token] ?: return null
        return Session(
            serverUrl = this[Keys.serverUrl] ?: return null,
            token = token,
            deviceId = this[Keys.deviceId].orEmpty(),
            busId = this[Keys.busId].orEmpty(),
            plate = this[Keys.plate].orEmpty(),
            routeName = this[Keys.routeName].orEmpty(),
            conductorName = this[Keys.conductorName].orEmpty(),
            revoked = this[Keys.revoked] ?: false,
        )
    }
}
