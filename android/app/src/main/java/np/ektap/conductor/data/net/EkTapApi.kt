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
            val withScheme = if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) trimmed else "http://$trimmed"
            return if (withScheme.endsWith("/")) withScheme else "$withScheme/"
        }

        const val DEFAULT_SERVER = "http://127.0.0.1:3000"
    }
}
