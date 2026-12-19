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
import np.ektap.customer.data.AuthException
import np.ektap.customer.data.SignedOutException
import np.ektap.customer.data.Wallet
import np.ektap.customer.data.WalletRepository
import np.ektap.customer.rupees
import retrofit2.HttpException
import java.io.IOException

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

    private val _topUpBusy = MutableStateFlow(false)
    val topUpBusy: StateFlow<Boolean> = _topUpBusy.asStateFlow()

    /** The card the passenger just tapped, ready for a top-up; null when the sheet is closed. */
    private val _tapped = MutableStateFlow<String?>(null)
    val tapped: StateFlow<String?> = _tapped.asStateFlow()

    private val _tapBusy = MutableStateFlow(false)
    val tapBusy: StateFlow<Boolean> = _tapBusy.asStateFlow()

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
            _tapped.value = known.id
            return@launch
        }
        _tapBusy.value = true
        try {
            val linked = repo.linkCard(number)
            refresh().join()
            _messages.emit(linkedMessage(linked.replacedOldCard))
            _tapped.value = linked.id
        } catch (e: Exception) {
            _messages.emit(message(e))
        } finally {
            _tapBusy.value = false
        }
    }

    /** One card per account: a new card takes the old one's place. */
    private fun linkedMessage(replacedOldCard: Boolean) =
        if (replacedOldCard) "New card linked. Your old card is off this account." else "Card linked to your account"

    fun closeTapped() {
        _tapped.value = null
    }

    fun clearLinkCardError() = _linkCard.update { FormUi() }

    fun topUp(cardId: String, amountPaisa: Long, onDone: () -> Unit = {}) = viewModelScope.launch {
        if (_topUpBusy.value) return@launch
        _topUpBusy.value = true
        try {
            val balance = repo.topUp(cardId, amountPaisa)
            // Show the new balance at once, then load the history with it.
            _ui.update { ui ->
                ui.copy(wallet = ui.wallet?.let { w ->
                    w.copy(cards = w.cards.map { if (it.id == cardId) it.copy(balancePaisa = balance) else it })
                })
            }
            _messages.emit("Added ${rupees(amountPaisa)}. Balance ${rupees(balance)}")
            onDone()
            refresh()
        } catch (e: Exception) {
            _messages.emit(message(e))
        } finally {
            _topUpBusy.value = false
        }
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
            "BAD_CARD_NUMBER" -> "That doesn't look like a card number."
            "CARD_TAKEN" -> "This card is linked to another account."
            "CARD_BLOCKED" -> "This card is blocked. Ask EkTap for help."
            "BAD_TOP_UP" -> "Choose an amount from Rs 10 to Rs 5,000."
            "NOT_YOUR_CARD" -> "That card isn't linked to your account."
            else -> "Something went wrong. Try again."
        }
        else -> "Something went wrong. Try again."
    }
}
