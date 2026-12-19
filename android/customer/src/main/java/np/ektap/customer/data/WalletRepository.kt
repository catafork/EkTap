package np.ektap.customer.data

import com.clerk.api.Clerk
import com.clerk.api.network.serialization.ClerkResult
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
import java.io.IOException
import java.util.UUID
import java.util.concurrent.TimeUnit

/** Nobody is signed in any more. */
class SignedOutException : Exception()

class WalletRepository {
    private val json = Json { ignoreUnknownKeys = true; explicitNulls = false }
    private val http = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .build()
    private val api: WalletApi = Retrofit.Builder()
        .baseUrl(Config.API_URL)
        .client(http)
        .addConverterFactory(json.asConverterFactory("application/json".toMediaType()))
        .build()
        .create(WalletApi::class.java)

    suspend fun wallet(): Wallet = signedIn { api.wallet(it) }

    suspend fun linkCard(number: String): LinkedCard = signedIn { api.linkCard(it, LinkCardRequest(number)) }

    /** One request id per tap, so a retry never adds the money twice. */
    suspend fun topUp(cardId: String, amountPaisa: Long, requestId: String = UUID.randomUUID().toString()): Long =
        signedIn { api.topUp(it, TopUpRequest(cardId, amountPaisa, requestId)) }.balancePaisa

    /** Calls with the signed-in passenger's Clerk session token. */
    private suspend fun <T> signedIn(call: suspend (String) -> T): T {
        val token = when (val result = Clerk.auth.getToken()) {
            is ClerkResult.Success -> result.value
            is ClerkResult.Failure -> throw if (Clerk.session == null) SignedOutException() else IOException("no token")
        }
        return call("Bearer $token")
    }

    /** The server's error code, such as UNKNOWN_CARD, from an error response. */
    fun errorCode(e: HttpException): String? = runCatching {
        e.response()?.errorBody()?.string()?.let { json.parseToJsonElement(it).jsonObject["error"]?.jsonPrimitive?.contentOrNull }
    }.getOrNull()
}
