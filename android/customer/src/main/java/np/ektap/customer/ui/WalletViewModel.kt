package np.ektap.customer.ui

import android.app.Application
import android.content.Context
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.clerk.api.Clerk
import com.clerk.api.network.serialization.ClerkResult
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.distinctUntilChangedBy
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import np.ektap.customer.data.Payment
import np.ektap.customer.data.SignedOutException
import np.ektap.customer.data.Wallet
import np.ektap.customer.data.WalletRepository
import np.ektap.customer.Config
import retrofit2.HttpException
import java.io.IOException
import java.util.UUID

/** null email: signed out. [ready] is false until Clerk has loaded the saved sign-in. */
data class WalletUi(
    val ready: Boolean = false,
    val email: String? = null,
    val wallet: Wallet? = null,
    val refreshing: Boolean = false,
    val loadError: String? = null,
)

data class FormUi(val busy: Boolean = false, val error: String? = null, val info: String? = null)

class WalletViewModel(app: Application) : AndroidViewModel(app) {
    private val repo = WalletRepository()

    private val _ui = MutableStateFlow(WalletUi())
    val ui: StateFlow<WalletUi> = _ui.asStateFlow()

    private val _signIn = MutableStateFlow(FormUi())
    val signIn: StateFlow<FormUi> = _signIn.asStateFlow()

    private val _linkCard = MutableStateFlow(FormUi())
    val linkCard: StateFlow<FormUi> = _linkCard.asStateFlow()

    /** The card the Add money screen is open for; null when it's closed. */
    private val _topUpCard = MutableStateFlow<String?>(null)
    val topUpCard: StateFlow<String?> = _topUpCard.asStateFlow()

    /** True while a payment is being started or checked. */
    private val _paying = MutableStateFlow(false)
    val paying: StateFlow<Boolean> = _paying.asStateFlow()

    /** How the last payment went, shown until the passenger closes it. */
    private val _payment = MutableStateFlow<Payment?>(null)
    val payment: StateFlow<Payment?> = _payment.asStateFlow()

    private val _tapBusy = MutableStateFlow(false)
    val tapBusy: StateFlow<Boolean> = _tapBusy.asStateFlow()

    /** One-off messages for the snackbar. */
    private val _messages = MutableSharedFlow<String>(extraBufferCapacity = 4)
    val messages: SharedFlow<String> = _messages

    init {
        viewModelScope.launch {
            combine(Clerk.isInitialized, Clerk.userFlow) { ready, user ->
                if (!ready) null else WalletUi(ready = true, email = user?.let { it.primaryEmailAddress?.emailAddress.orEmpty() })
            }.filterNotNull().distinctUntilChangedBy { it.email }.collect { ui ->
                _ui.value = ui
                if (ui.email != null) {
                    refresh()
                    checkPayment(returned = false)
                }
            }
        }
    }

    fun refresh() = viewModelScope.launch {
        _ui.update { it.copy(refreshing = true) }
        try {
            val wallet = repo.wallet()
            _ui.update { it.copy(wallet = wallet, loadError = null) }
        } catch (e: Exception) {
            if (e !is SignedOutException) _ui.update { it.copy(loadError = message(e)) }
        } finally {
            _ui.update { it.copy(refreshing = false) }
        }
    }

    private val prefs = app.getSharedPreferences("signIn", Context.MODE_PRIVATE)

    /** The website's sign-in page, with a fresh state the return link must carry. */
    fun webSignInUrl(createAccount: Boolean): String {
        val state = UUID.randomUUID().toString().replace("-", "")
        prefs.edit().putString(STATE_KEY, state).apply()
        return Config.WEB_SIGN_IN + "?state=$state" + if (createAccount) "&mode=signup" else ""
    }

    private var collecting: Job? = null

    /**
     * While the app is on screen and a website sign-in is pending, asks the server every
     * [POLL_MS] for the ticket the website leaves once the passenger has signed in there.
     */
    fun collectWebSignIn() {
        if (collecting?.isActive == true) return
        collecting = viewModelScope.launch {
            while (Clerk.user == null) {
                val state = prefs.getString(STATE_KEY, null) ?: return@launch
                val ticket = runCatching { repo.waitingTicket(state) }.getOrNull()
                if (ticket != null) {
                    finishWebSignIn(ticket, state).join()
                    return@launch
                }
                delay(POLL_MS)
            }
        }
    }

    fun stopCollecting() {
        collecting?.cancel()
    }

    /**
     * The website's Open EkTap button: signs in with its one-time ticket. A link this app
     * didn't ask for (wrong state) is ignored, so nobody can sign it into their account.
     */
    fun finishWebSignIn(ticket: String?, state: String?) = viewModelScope.launch {
        val expected = prefs.getString(STATE_KEY, null)
        if (ticket.isNullOrEmpty() || expected == null || state != expected) return@launch
        prefs.edit().remove(STATE_KEY).apply()
        _signIn.value = FormUi(busy = true)
        val signIn = Clerk.auth.signInWithTicket(ticket)
        val sessionId = (signIn as? ClerkResult.Success)?.value?.createdSessionId
        val active = sessionId != null && Clerk.auth.setActive(sessionId) is ClerkResult.Success
        _signIn.value = if (active) FormUi() else FormUi(error = "Sign-in didn't finish. Tap Sign in again.")
    }

    fun signOut() = viewModelScope.launch { Clerk.auth.signOut() }

    /** Returns through [onDone] only when the card was linked. */
    fun submitLinkCard(number: String, onDone: () -> Unit) = viewModelScope.launch {
        _linkCard.value = FormUi(busy = true)
        try {
            val linked = repo.linkCard(number)
            _linkCard.value = FormUi()
            refresh().join()
            _messages.emit(linkedMessage(linked.replacedOldCard))
            onDone()
        } catch (e: Exception) {
            _linkCard.value = FormUi(error = message(e))
        }
    }

    /**
     * A card was tapped on the phone: only its built-in number was read. A card already in the
     * wallet opens for a top-up; a new one is linked to this account first.
     */
    fun onCardTapped(number: String) = viewModelScope.launch {
        if (_ui.value.email == null || _tapBusy.value) return@launch
        val known = _ui.value.wallet?.cards?.firstOrNull { it.number == number }
        if (known != null) {
            _topUpCard.value = known.id
            return@launch
        }
        _tapBusy.value = true
        try {
            val linked = repo.linkCard(number)
            refresh().join()
            _messages.emit(linkedMessage(linked.replacedOldCard))
            _topUpCard.value = linked.id
        } catch (e: Exception) {
            _messages.emit(message(e))
        } finally {
            _tapBusy.value = false
        }
    }

    /** One card per account: a new card takes the old one's place. */
    private fun linkedMessage(replacedOldCard: Boolean) =
        if (replacedOldCard) "New card linked. Your old card is off this account." else "Card linked to your account"

    fun openTopUp(cardId: String) {
        _topUpCard.value = cardId
    }

    fun closeTopUp() {
        _topUpCard.value = null
    }

    fun clearLinkCardError() = _linkCard.update { FormUi() }

    /**
     * Starts an eSewa or Khalti payment and hands its page to [open]. The id is kept, so
     * coming back to the app (by the gateway's link or any other way) finds out how it went.
     */
    fun pay(cardId: String, amountPaisa: Long, provider: String, open: (String) -> Unit) = viewModelScope.launch {
        if (_paying.value) return@launch
        _paying.value = true
        try {
            val started = repo.startPayment(cardId, amountPaisa, provider)
            prefs.edit().putString(PAYMENT_KEY, started.id).apply()
            open(started.url)
        } catch (e: Exception) {
            _messages.emit(message(e))
        } finally {
            _paying.value = false
        }
    }

    /**
     * Demo money: added straight to the card through the server's demo top-up, with no
     * gateway. Shown the same way as a paid top-up, so the app can be tried end to end.
     */
    fun addDemoMoney(cardId: String, amountPaisa: Long) = viewModelScope.launch {
        if (_paying.value) return@launch
        _paying.value = true
        try {
            val balance = repo.demoTopUp(cardId, amountPaisa)
            _topUpCard.value = null
            _payment.value = Payment("demo", "DEMO", amountPaisa, "PAID", balance)
            refresh()
        } catch (e: Exception) {
            _messages.emit(message(e))
        } finally {
            _paying.value = false
        }
    }

    private var checking: Job? = null

    /**
     * How the payment the passenger left to make went. [returned]: the gateway's page sent
     * them back here, so wait up to [PAYMENT_POLLS] polls for it to confirm, then always say
     * how it stands. Otherwise (the app just came back on screen) ask once, and stay quiet
     * while it's still pending.
     */
    fun checkPayment(returned: Boolean) {
        val id = prefs.getString(PAYMENT_KEY, null) ?: return
        if (_ui.value.email == null || checking?.isActive == true) return
        checking = viewModelScope.launch {
            if (returned) _paying.value = true
            var last: Payment? = null
            for (i in 0 until if (returned) PAYMENT_POLLS else 1) {
                if (i > 0) delay(POLL_MS)
                last = runCatching { repo.payment(id) }.getOrNull() ?: last
                if (last != null && last.status != "PENDING") break
            }
            _paying.value = false
            val result = last ?: return@launch
            if (result.status != "PENDING") prefs.edit().remove(PAYMENT_KEY).apply()
            if (result.status == "PENDING" && !returned) return@launch
            if (result.status == "PAID") {
                _topUpCard.value = null
                refresh()
            }
            _payment.value = result
        }
    }

    fun closePayment() {
        _payment.value = null
    }

    private fun message(e: Exception): String = when (e) {
        is IOException -> "No internet connection. Try again."
        is SignedOutException -> "Please sign in again."
        is HttpException -> when (repo.errorCode(e)) {
            "WRONG_ROLE" -> "This app is for passengers. Bus owners and admins use the website."
            "BAD_CARD_NUMBER" -> "That doesn't look like a card number."
            "CARD_TAKEN" -> "This card is linked to another account."
            "CARD_BLOCKED" -> "This card is blocked. Ask EkTap for help."
            "BAD_TOP_UP" -> "Choose a whole amount from Rs 10 to Rs 5,000."
            "GATEWAY_DOWN" -> "That wallet isn't answering. Try the other one, or try again soon."
            "NOT_YOUR_CARD" -> "That card isn't linked to your account."
            else -> "Something went wrong. Try again."
        }
        else -> "Something went wrong. Try again."
    }
}

private const val STATE_KEY = "state"
private const val PAYMENT_KEY = "payment"
private const val POLL_MS = 2_000L
/** About 20 seconds for the gateway to confirm. */
private const val PAYMENT_POLLS = 10
