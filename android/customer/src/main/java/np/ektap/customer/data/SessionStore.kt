package np.ektap.customer.data

import android.content.Context
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.serialization.json.Json

private val Context.sessionDataStore by preferencesDataStore("session")

/** The signed-in passenger's Supabase tokens, kept across app restarts. */
class SessionStore(private val context: Context, private val json: Json) {
    private val key = stringPreferencesKey("session")

    val session: Flow<Session?> = context.sessionDataStore.data.map { prefs ->
        prefs[key]?.let { runCatching { json.decodeFromString<Session>(it) }.getOrNull() }
    }

    suspend fun current(): Session? = session.first()

    suspend fun save(session: Session) {
        context.sessionDataStore.edit { it[key] = json.encodeToString(Session.serializer(), session) }
    }

    suspend fun clear() {
        context.sessionDataStore.edit { it.remove(key) }
    }
}
