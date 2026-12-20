package np.ektap.customer.data

import kotlinx.serialization.Serializable
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.Header
import retrofit2.http.POST
import retrofit2.http.Path

/** /api/wallet on the EkTap server, the same calls the website's Wallet page makes. */
interface WalletApi {
    @GET("wallet")
    suspend fun wallet(@Header("Authorization") auth: String): Wallet

    @POST("wallet/cards")
    suspend fun linkCard(@Header("Authorization") auth: String, @Body body: LinkCardRequest): LinkedCard

    /** Demo money: only on a server in demo mode (MOCK in [Wallet.providers]). No payment behind it. */
    @POST("wallet/topups")
    suspend fun topUp(@Header("Authorization") auth: String, @Body body: TopUpRequest): TopUpResult

    /** Starts an eSewa (or other provider's) top-up; the passenger pays on [StartedTopUp.checkout]. */
    @POST("wallet/topups")
    suspend fun startTopUp(@Header("Authorization") auth: String, @Body body: StartTopUpRequest): StartedTopUp

    /** How a top-up went. The server asks the provider while it is still pending. */
    @POST("wallet/topups/{id}/check")
    suspend fun checkTopUp(@Header("Authorization") auth: String, @Path("id") id: String): TopUpState
}

/** [providers]: the ways to pay the server has switched on, such as ESEWA; MOCK means demo mode. */
@Serializable
data class Wallet(
    val topUpLimits: TopUpLimits,
    val providers: List<String> = emptyList(),
    val cards: List<Card>,
    val trips: List<Trip>,
    val topUps: List<TopUp>,
)

@Serializable
data class TopUpLimits(val minPaisa: Long, val maxPaisa: Long)

@Serializable
data class Card(val id: String, val number: String, val tier: String, val blocked: Boolean, val balancePaisa: Long)

@Serializable
data class Trip(
    val id: String,
    val cardId: String,
    val status: String,
    val startedAt: String,
    val endedAt: String? = null,
    val farePaisa: Long? = null,
    val routeName: String,
    val operatorName: String,
)

@Serializable
data class TopUp(val cardId: String, val amountPaisa: Long, val at: String)

@Serializable
data class LinkCardRequest(val number: String)

@Serializable
data class LinkedCard(val id: String, val number: String, val replacedOldCard: Boolean = false)

@Serializable
data class TopUpRequest(val cardId: String, val amountPaisa: Long, val requestId: String)

@Serializable
data class TopUpResult(val balancePaisa: Long)

@Serializable
data class StartTopUpRequest(val cardUid: String, val amountPaisa: Long, val provider: String)

/** Where to send the passenger to pay: a page to open, or a form to post. */
@Serializable
data class Checkout(val url: String, val method: String, val fields: Map<String, String>)

@Serializable
data class StartedTopUp(val topUp: TopUpState, val checkout: Checkout)

/** [status] is PENDING, PAID or FAILED. [held]: paid, but the card was full, so EkTap holds the money. */
@Serializable
data class TopUpState(val id: String, val amountPaisa: Long, val provider: String, val status: String, val held: Boolean = false)
