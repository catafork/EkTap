package np.ektap.conductor.data.net

import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.POST
import retrofit2.http.Path
import retrofit2.http.Query
import java.util.concurrent.TimeUnit

interface EkTapApi {
    @GET("auth/buses")
    suspend fun buses(@Query("code") code: String): List<BusDto>

    @POST("auth/device")
    suspend fun registerDevice(@Body body: DeviceLoginRequest): DeviceLoginResponse

    @POST("sync/events")
    suspend fun pushEvents(@Body body: SyncEventsRequest): SyncEventsResponse

    @GET("sync/card/{uid}")
    suspend fun card(@Path("uid") uid: String): CardDto

    @GET("sync/demo-position")
    suspend fun demoPosition(): DemoPositionResponse

    @GET("sync/state")
    suspend fun state(@Query("since") since: String?): StateResponse

    companion object {
        private const val TIMEOUT_SECONDS = 15L

        val json = Json {
            ignoreUnknownKeys = true
            isLenient = true
            explicitNulls = false
            coerceInputValues = true
        }

        /** [token] is read on every request, so a new sign-in takes effect without rebuilding. */
        fun create(baseUrl: String, token: () -> String?): EkTapApi {
            val client = OkHttpClient.Builder()
                .connectTimeout(TIMEOUT_SECONDS, TimeUnit.SECONDS)
                .readTimeout(TIMEOUT_SECONDS, TimeUnit.SECONDS)
                .addInterceptor { chain ->
                    val url = chain.request().url
                    if (!url.isHttps && !isLocalHost(url.host)) {
                        throw java.io.IOException("Plain http is only allowed to this phone or a private LAN. Use https.")
                    }
                    val request = token()?.let {
                        chain.request().newBuilder().header("Authorization", "Bearer $it").build()
                    } ?: chain.request()
                    chain.proceed(request)
                }
                .build()
            return Retrofit.Builder()
                .baseUrl(normalizeBaseUrl(baseUrl))
                .client(client)
                .addConverterFactory(json.asConverterFactory("application/json".toMediaType()))
                .build()
                .create(EkTapApi::class.java)
        }

        fun normalizeBaseUrl(url: String): String {
            val trimmed = url.trim().ifEmpty { DEFAULT_SERVER }
            val withScheme = when {
                trimmed.startsWith("http://") || trimmed.startsWith("https://") -> trimmed
                // A typed address without a scheme: plain http only to this computer or the LAN.
                isLocalHost(trimmed.substringBefore('/').substringBeforeLast(':')) -> "http://$trimmed"
                else -> "https://$trimmed"
            }
            return if (withScheme.endsWith("/")) withScheme else "$withScheme/"
        }

        /** localhost, loopback and private LAN IPv4 literals (10/8, 172.16/12, 192.168/16). No DNS lookups. */
        fun isLocalHost(host: String): Boolean {
            if (host == "localhost" || host == "::1" || host == "[::1]") return true
            val parts = host.split('.').map { it.toIntOrNull() ?: return false }
            if (parts.size != 4 || parts.any { it !in 0..255 }) return false
            val (a, b) = parts
            return a == 127 || a == 10 || (a == 172 && b in 16..31) || (a == 192 && b == 168)
        }

        /** The hosted server, the same one the website at ektap-xi.vercel.app uses. */
        const val DEFAULT_SERVER = "https://ektap-xi.vercel.app/api"

        /**
         * Servers a phone may remember from before, which this project's taps must not go to:
         * the USB-cable default, the old placeholder, and rusil-version's separate server.
         */
        val OLD_SERVERS = setOf(
            "http://127.0.0.1:3001/api",
            "https://ektap.invalid/api",
            "https://ektap-two.vercel.app/api",
        )
    }
}
