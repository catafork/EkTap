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

    /** The website's sign-in for this app, left under its state; 404 until the passenger signs in. */
    @GET("app-ticket/{state}")
    suspend fun appTicket(@Path("state") state: String): AppTicket

    /** Starts an eSewa or Khalti payment; the passenger finishes it in the browser at [StartedPayment.url]. */
    @POST("wallet/payments")
    suspend fun startPayment(@Header("Authorization") auth: String, @Body body: PaymentRequest): StartedPayment

    /** Demo money: added at once, with no payment behind it. */
    @POST("wallet/topups")
    suspend fun demoTopUp(@Header("Authorization") auth: String, @Body body: DemoTopUpRequest): DemoTopUpResult

    /** How a payment went. The server asks the gateway while it is still pending. */
    @GET("wallet/payments/{id}")
    suspend fun payment(@Header("Authorization") auth: String, @Path("id") id: String): Payment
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
data class PaymentRequest(val cardId: String, val amountPaisa: Long, val provider: String)

@Serializable
data class DemoTopUpRequest(val cardId: String, val amountPaisa: Long, val requestId: String)

@Serializable
data class DemoTopUpResult(val balancePaisa: Long)

@Serializable
data class StartedPayment(val id: String, val url: String)

/** [status] is PENDING, PAID or FAILED. [provider] is ESEWA or KHALTI (DEMO for demo money). */
@Serializable
data class Payment(val id: String, val provider: String, val amountPaisa: Long, val status: String, val balancePaisa: Long)

@Serializable
data class AppTicket(val ticket: String)
