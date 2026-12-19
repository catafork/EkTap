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
import java.net.URLEncoder
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Base64

@Serializable
data class Session(val accessToken: String, val refreshToken: String, val email: String)

/** Supabase refused: [code] is its error code, such as invalid_credentials or email_not_confirmed. */
class AuthException(val code: String) : Exception(code)

/** A PKCE pair: the verifier stays on the phone, the challenge goes to Google sign-in. */
data class Pkce(val verifier: String, val challenge: String) {
    companion object {
        private val encoder = Base64.getUrlEncoder().withoutPadding()

        fun create(): Pkce {
            val verifier = encoder.encodeToString(ByteArray(32).also { SecureRandom().nextBytes(it) })
            return Pkce(verifier, challengeFor(verifier))
        }

        /** S256: base64url of the verifier's SHA-256, without padding. */
        fun challengeFor(verifier: String): String =
            encoder.encodeToString(MessageDigest.getInstance("SHA-256").digest(verifier.toByteArray()))
    }
}

/** Supabase Auth over its REST API: email and password or Google, as on the website. */
class SupabaseAuth(private val http: OkHttpClient, private val json: Json) {

    suspend fun signIn(email: String, password: String): Session =
        post("token?grant_type=password", buildJsonObject { put("email", email); put("password", password) })
            .toSession() ?: throw AuthException("no_session")

    /** Null when Supabase sends a confirmation email first. */
    suspend fun signUp(email: String, password: String): Session? =
        post("signup", buildJsonObject { put("email", email); put("password", password) }).toSession()

    /** Whether Google sign-in is switched on in Supabase. */
    suspend fun googleEnabled(): Boolean = withContext(Dispatchers.IO) {
        val request = Request.Builder()
            .url("${Config.SUPABASE_URL}/auth/v1/settings")
            .header("apikey", Config.SUPABASE_PUBLISHABLE_KEY)
            .build()
        http.newCall(request).execute().use { response ->
            val settings = json.parseToJsonElement(response.body?.string().orEmpty()).jsonObject
            settings["external"]?.jsonObject?.text("google") == "true"
        }
    }

    /** The page that signs in with Google, then sends a code to [Config.GOOGLE_REDIRECT] (PKCE). */
    fun googleUrl(challenge: String): String =
        "${Config.SUPABASE_URL}/auth/v1/authorize?provider=google" +
            "&redirect_to=${URLEncoder.encode(Config.GOOGLE_REDIRECT, "UTF-8")}" +
            "&code_challenge=$challenge&code_challenge_method=s256"

    /** Swaps the code Google sign-in returned for a session. */
    suspend fun exchangeCode(code: String, verifier: String): Session =
        post("token?grant_type=pkce", buildJsonObject { put("auth_code", code); put("code_verifier", verifier) })
            .toSession() ?: throw AuthException("no_session")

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
