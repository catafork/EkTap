package np.ektap.customer.data

import kotlinx.serialization.Serializable
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.Header
import retrofit2.http.POST

/** /api/wallet on the EkTap server, the same calls the website's Wallet page makes. */
interface WalletApi {
    @GET("wallet")
    suspend fun wallet(@Header("Authorization") auth: String): Wallet

    @POST("wallet/cards")
    suspend fun linkCard(@Header("Authorization") auth: String, @Body body: LinkCardRequest): LinkedCard

    @POST("wallet/topups")
    suspend fun topUp(@Header("Authorization") auth: String, @Body body: TopUpRequest): TopUpResult
}

@Serializable
data class Wallet(
    val topUpLimits: TopUpLimits,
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
