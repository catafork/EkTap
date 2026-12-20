package np.ektap.customer.data

import android.content.Context
import kotlinx.coroutines.flow.Flow
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import np.ektap.customer.Config
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import retrofit2.HttpException
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import java.util.UUID
import java.util.concurrent.TimeUnit

/** The sign-in has ended (signed out elsewhere, or the refresh token expired). */
class SignedOutException : Exception()

class WalletRepository(context: Context) {
    private val json = Json { ignoreUnknownKeys = true; explicitNulls = false }
    private val http = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .build()
    private val auth = SupabaseAuth(http, json)
    private val store = SessionStore(context, json)
    private val api: WalletApi = Retrofit.Builder()
        .baseUrl(Config.API_URL)
        .client(http)
        .addConverterFactory(json.asConverterFactory("application/json".toMediaType()))
        .build()
        .create(WalletApi::class.java)

    val session: Flow<Session?> = store.session

    suspend fun signIn(email: String, password: String) = store.save(auth.signIn(email, password))

    /** False when Supabase wants the email confirmed before the first sign-in. */
    suspend fun signUp(email: String, password: String): Boolean {
        val session = auth.signUp(email, password) ?: return false
        store.save(session)
        return true
    }

    suspend fun googleEnabled(): Boolean = auth.googleEnabled()

    /** The URL to open in the browser for Google sign-in. */
    suspend fun startGoogle(): String {
        val pkce = Pkce.create()
        store.saveVerifier(pkce.verifier)
        return auth.googleUrl(pkce.challenge)
    }

    suspend fun finishGoogle(code: String) {
        val verifier = store.takeVerifier() ?: throw AuthException("flow_state_not_found")
        store.save(auth.exchangeCode(code, verifier))
    }

    suspend fun signOut() = store.clear()

    suspend fun wallet(): Wallet = signedIn { api.wallet(it) }

    suspend fun linkCard(number: String): LinkedCard = signedIn { api.linkCard(it, LinkCardRequest(number)) }

    /** One request id per tap, so a retry never adds the money twice. */
    suspend fun topUp(cardId: String, amountPaisa: Long, requestId: String = UUID.randomUUID().toString()): Long =
        signedIn { api.topUp(it, TopUpRequest(cardId, amountPaisa, requestId)) }.balancePaisa

    suspend fun startTopUp(cardUid: String, amountPaisa: Long, provider: String): StartedTopUp =
        signedIn { api.startTopUp(it, StartTopUpRequest(cardUid, amountPaisa, provider)) }

    suspend fun checkTopUp(id: String): TopUpState = signedIn { api.checkTopUp(it, id) }

    /** Calls with the access token; on 401 refreshes it once and calls again. */
    private suspend fun <T> signedIn(call: suspend (String) -> T): T {
        val session = store.current() ?: throw SignedOutException()
        try {
            return call("Bearer ${session.accessToken}")
        } catch (e: HttpException) {
            if (e.code() != 401) throw e
        }
        val fresh = try {
            auth.refresh(session.refreshToken)
        } catch (e: AuthException) {
            store.clear()
            throw SignedOutException()
        }
        store.save(fresh.copy(email = fresh.email.ifEmpty { session.email }))
        return call("Bearer ${fresh.accessToken}")
    }

    /** The server's error code, such as UNKNOWN_CARD, from an error response. */
    fun errorCode(e: HttpException): String? = runCatching {
        e.response()?.errorBody()?.string()?.let { json.parseToJsonElement(it).jsonObject["error"]?.jsonPrimitive?.contentOrNull }
    }.getOrNull()
}
