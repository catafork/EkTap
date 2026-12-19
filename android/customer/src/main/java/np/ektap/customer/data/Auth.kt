package np.ektap.customer.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import np.ektap.customer.Config
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody

@Serializable
data class Session(val accessToken: String, val refreshToken: String, val email: String)

/** Supabase refused: [code] is its error code, such as invalid_credentials or email_not_confirmed. */
class AuthException(val code: String) : Exception(code)

/** Supabase Auth over its REST API: email and password, as on the website. */
class SupabaseAuth(private val http: OkHttpClient, private val json: Json) {

    suspend fun signIn(email: String, password: String): Session =
        post("token?grant_type=password", buildJsonObject { put("email", email); put("password", password) })
            .toSession() ?: throw AuthException("no_session")

    /** Null when Supabase sends a confirmation email first. */
    suspend fun signUp(email: String, password: String): Session? =
        post("signup", buildJsonObject { put("email", email); put("password", password) }).toSession()

    suspend fun refresh(refreshToken: String): Session =
        post("token?grant_type=refresh_token", buildJsonObject { put("refresh_token", refreshToken) })
            .toSession() ?: throw AuthException("no_session")

    private suspend fun post(path: String, body: JsonObject): JsonObject = withContext(Dispatchers.IO) {
        val request = Request.Builder()
            .url("${Config.SUPABASE_URL}/auth/v1/$path")
            .header("apikey", Config.SUPABASE_PUBLISHABLE_KEY)
            .post(body.toString().toRequestBody("application/json".toMediaType()))
            .build()
        http.newCall(request).execute().use { response ->
            val text = response.body?.string().orEmpty()
            val obj = runCatching { json.parseToJsonElement(text).jsonObject }.getOrElse { JsonObject(emptyMap()) }
            if (!response.isSuccessful) {
                throw AuthException(obj.text("error_code") ?: obj.text("error") ?: "http_${response.code}")
            }
            obj
        }
    }

    private fun JsonObject.text(key: String): String? = this[key]?.jsonPrimitive?.contentOrNull

    private fun JsonObject.toSession(): Session? {
        val access = text("access_token") ?: return null
        val refresh = text("refresh_token") ?: return null
        val email = this["user"]?.jsonObject?.text("email").orEmpty()
        return Session(access, refresh, email)
    }
}
