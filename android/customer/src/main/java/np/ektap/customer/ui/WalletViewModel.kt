package np.ektap.customer.ui

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.distinctUntilChangedBy
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.delay
import np.ektap.customer.data.AuthException
import np.ektap.customer.data.Checkout
import np.ektap.customer.data.TopUpState
import np.ektap.customer.data.SignedOutException
import np.ektap.customer.data.Wallet
import np.ektap.customer.data.WalletRepository
import retrofit2.HttpException
import java.io.IOException

/** A provider's payment page for one top-up. */
data class PaymentPage(val topUpId: String, val checkout: Checkout)

/** How a top-up went. [provider] is ESEWA, KHALTI or MOCK; [status] PENDING, PAID or FAILED. */
data class PaymentResult(val provider: String, val amountPaisa: Long, val status: String, val held: Boolean, val balancePaisa: Long?)

/** null email: signed out. [ready] is false until the saved sign-in has been read. */
data class WalletUi(
    val ready: Boolean = false,
    val email: String? = null,
    val wallet: Wallet? = null,
    val refreshing: Boolean = false,
    val loadError: String? = null,
)

data class FormUi(val busy: Boolean = false, val error: String? = null, val info: String? = null)

class WalletViewModel(app: Application) : AndroidViewModel(app) {
    private val repo = WalletRepository(app)

    private val _ui = MutableStateFlow(WalletUi())
    val ui: StateFlow<WalletUi> = _ui.asStateFlow()

    private val _signIn = MutableStateFlow(FormUi())
    val signIn: StateFlow<FormUi> = _signIn.asStateFlow()

    private val _googleEnabled = MutableStateFlow(false)
    val googleEnabled: StateFlow<Boolean> = _googleEnabled.asStateFlow()

    /** A URL to open in the browser (Google sign-in). */
    private val _openUrl = MutableSharedFlow<String>(extraBufferCapacity = 1)
    val openUrl: SharedFlow<String> = _openUrl

    private val _linkCard = MutableStateFlow(FormUi())
    val linkCard: StateFlow<FormUi> = _linkCard.asStateFlow()

    /** The card the Add money screen is open for; null when it's closed. */
    private val _topUpCard = MutableStateFlow<String?>(null)
    val topUpCard: StateFlow<String?> = _topUpCard.asStateFlow()

    /** True while a top-up is being started or checked. */
    private val _paying = MutableStateFlow(false)
    val paying: StateFlow<Boolean> = _paying.asStateFlow()

    /** The provider's payment page, open in the app; null when none is. */
    private val _paymentPage = MutableStateFlow<PaymentPage?>(null)
    val paymentPage: StateFlow<PaymentPage?> = _paymentPage.asStateFlow()

    /** How the last top-up went, shown until the passenger closes it. */
    private val _payment = MutableStateFlow<PaymentResult?>(null)
    val payment: StateFlow<PaymentResult?> = _payment.asStateFlow()

    private val _tapBusy = MutableStateFlow(false)
    val tapBusy: StateFlow<Boolean> = _tapBusy.asStateFlow()

    /** A card that was used before, so it links only with a code from EkTap; null when none. */
    private val _needsCode = MutableStateFlow<String?>(null)
    val needsCode: StateFlow<String?> = _needsCode.asStateFlow()

    /** One-off messages for the snackbar. */
    private val _messages = MutableSharedFlow<String>(extraBufferCapacity = 4)
    val messages: SharedFlow<String> = _messages

    init {
        viewModelScope.launch { _googleEnabled.value = runCatching { repo.googleEnabled() }.getOrDefault(false) }
        viewModelScope.launch {
            repo.session.distinctUntilChangedBy { it?.email }.collect { session ->
                _ui.value = WalletUi(ready = true, email = session?.email)
                if (session != null) refresh()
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

    fun submitSignIn(email: String, password: String, createAccount: Boolean) = viewModelScope.launch {
        _signIn.value = FormUi(busy = true)
        val address = email.trim()
        try {
            if (createAccount) {
                if (repo.signUp(address, password)) {
                    _signIn.value = FormUi()
                } else {
                    _signIn.value = FormUi(info = "We sent a link to $address. Open it, then sign in here.")
                }
            } else {
                repo.signIn(address, password)
                _signIn.value = FormUi()
            }
        } catch (e: Exception) {
            _signIn.value = FormUi(error = message(e))
        }
    }

    /** True from opening Google sign-in until the app hears back. */
    private var awaitingGoogle = false

    fun startGoogle() = viewModelScope.launch {
        _signIn.value = FormUi(busy = true)
        awaitingGoogle = true
        try {
            _openUrl.emit(repo.startGoogle())
        } catch (e: Exception) {
            _signIn.value = FormUi(error = message(e))
        }
    }

    /** The browser came back from Google sign-in with a code, or an error. */
    fun finishGoogle(code: String?, error: String?) = viewModelScope.launch {
        awaitingGoogle = false
        if (code == null) {
            _signIn.value = FormUi(error = if (error == "access_denied") null else "Google sign-in didn't finish. Try again.")
            return@launch
        }
        _signIn.value = FormUi(busy = true)
        try {
            repo.finishGoogle(code)
            _signIn.value = FormUi()
        } catch (e: Exception) {
            _signIn.value = FormUi(error = message(e))
        }
    }

    /** Back in the app without finishing Google sign-in: stop the spinner. */
    fun googleAbandoned() {
        if (!awaitingGoogle) return
        awaitingGoogle = false
        _signIn.value = FormUi()
    }

    fun signOut() = viewModelScope.launch { repo.signOut() }

    /** Returns through [onDone] only when the card was linked. */
    fun submitLinkCard(number: String, onDone: () -> Unit) = viewModelScope.launch {
        _linkCard.value = FormUi(busy = true)
        try {
            repo.linkCard(number)
            _linkCard.value = FormUi()
            refresh().join()
            _messages.emit(LINKED)
            onDone()
        } catch (e: Exception) {
            if (isCardTaken(e)) {
                _linkCard.value = FormUi()
                _needsCode.value = number
                onDone()
            } else {
                _linkCard.value = FormUi(error = message(e))
            }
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
            _messages.emit(LINKED)
            _topUpCard.value = linked.id
        } catch (e: Exception) {
            if (isCardTaken(e)) _needsCode.value = number else _messages.emit(message(e))
        } finally {
            _tapBusy.value = false
        }
    }

    /** The server says the card was used before: it links only with a code from EkTap. */
    private fun isCardTaken(e: Exception) = e is HttpException && repo.errorCode(e) == "CARD_TAKEN"

    fun closeNeedsCode() {
        _needsCode.value = null
    }

    /** Back from the website's /wallet/link page, where the card was linked with its code. */
    fun linkedOnWebsite() = viewModelScope.launch {
        _needsCode.value = null
        refresh().join()
        _messages.emit(LINKED)
    }

    fun openTopUp(cardId: String) {
        _topUpCard.value = cardId
    }

    fun closeTopUp() {
        _topUpCard.value = null
    }

    fun clearLinkCardError() = _linkCard.update { FormUi() }

    /** Starts a top-up with [provider] and opens its payment page in the app. */
    fun pay(cardId: String, amountPaisa: Long, provider: String) = viewModelScope.launch {
        if (_paying.value) return@launch
        _paying.value = true
        try {
            val started = repo.startTopUp(cardId, amountPaisa, provider)
            _paymentPage.value = PaymentPage(started.topUp.id, started.checkout)
        } catch (e: Exception) {
            _messages.emit(message(e))
        } finally {
            _paying.value = false
        }
    }

    /**
     * The payment page is done: [returned] when the provider sent the passenger back, false
     * when they closed it. Asks the server how it went, waiting a little for the provider to
     * confirm after a return. A closed page that wasn't paid just closes.
     */
    fun paymentPageDone(returned: Boolean) {
        val page = _paymentPage.value ?: return
        _paymentPage.value = null
        viewModelScope.launch {
            _paying.value = true
            var last: TopUpState? = null
            for (i in 0 until if (returned) CHECKS else 1) {
                if (i > 0) delay(CHECK_EVERY_MS)
                last = runCatching { repo.checkTopUp(page.topUpId) }.getOrNull() ?: last
                if (last != null && last.status != "PENDING") break
            }
            _paying.value = false
            val result = last ?: return@launch
            if (!returned && result.status != "PAID") return@launch
            if (result.status == "PAID") {
                _topUpCard.value = null
                refresh().join()
            }
            val balance = _ui.value.wallet?.cards?.firstOrNull { it.id == result.cardUid }?.balancePaisa
            _payment.value = PaymentResult(result.provider, result.amountPaisa, result.status, result.held, balance)
        }
    }

    /** Demo money, on a server in demo mode: added at once, with no payment behind it. */
    fun addDemoMoney(cardId: String, amountPaisa: Long) = viewModelScope.launch {
        if (_paying.value) return@launch
        _paying.value = true
        try {
            val balance = repo.topUp(cardId, amountPaisa)
            _topUpCard.value = null
            _payment.value = PaymentResult("MOCK", amountPaisa, "PAID", held = false, balancePaisa = balance)
            refresh()
        } catch (e: Exception) {
            _messages.emit(message(e))
        } finally {
            _paying.value = false
        }
    }

    fun closePayment() {
        _payment.value = null
    }

    private fun message(e: Exception): String = when (e) {
        is IOException -> "No internet connection. Try again."
        is SignedOutException -> "Please sign in again."
        is AuthException -> when (e.code) {
            "invalid_credentials", "invalid_grant" -> "Wrong email or password."
            "email_not_confirmed" -> "Confirm your email first: open the link we sent you."
            "user_already_exists", "email_exists" -> "That email already has an account. Sign in instead."
            "weak_password" -> "Use a password with at least 6 characters."
            "validation_failed", "email_address_invalid" -> "Check your email address."
            "over_email_send_rate_limit", "over_request_rate_limit" -> "Too many tries. Wait a minute and try again."
            "flow_state_not_found", "flow_state_expired", "bad_code_verifier" -> "Google sign-in took too long. Try again."
            else -> "Couldn't sign in. Try again."
        }
        is HttpException -> when (repo.errorCode(e)) {
            "WRONG_ROLE" -> "This app is for passengers. Bus owners and admins use the website."
            "INVALID_CARD_ID" -> "That doesn't look like a card number."
            "CARD_TAKEN" -> "This card was used before. Link it with the code EkTap gives you."
            "TOO_MANY_TRIES" -> "Too many tries. Wait 15 minutes and try again."
            "CARD_BLOCKED" -> "This card is blocked. Ask EkTap for help."
            "BAD_REQUEST", "INVALID_AMOUNT" -> "Choose a whole amount in rupees."
            "BALANCE_CAP_EXCEEDED" -> "That would put more on your card than it can hold."
            "UNKNOWN_CARD" -> "That card isn't linked to your account."
            "PROVIDER_NOT_AVAILABLE" -> "That way to pay is switched off right now."
            "PROVIDER_UNREACHABLE" -> "The wallet isn't answering. Try again in a minute."
            else -> "Something went wrong. Try again."
        }
        else -> "Something went wrong. Try again."
    }
}

/** About 20 seconds for the provider to confirm. */
private const val CHECKS = 10
private const val CHECK_EVERY_MS = 2_000L

private const val LINKED = "Card linked to your account"
