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
import kotlinx.coroutines.launch
import np.ektap.customer.data.SignedOutException
import np.ektap.customer.data.Wallet
import np.ektap.customer.data.WalletRepository
import np.ektap.customer.Config
import np.ektap.customer.rupees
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
        viewModelScope.launch {
            combine(Clerk.isInitialized, Clerk.userFlow) { ready, user ->
                if (!ready) null else WalletUi(ready = true, email = user?.let { it.primaryEmailAddress?.emailAddress.orEmpty() })
            }.filterNotNull().distinctUntilChangedBy { it.email }.collect { ui ->
                _ui.value = ui
                if (ui.email != null) refresh()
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

private const val STATE_KEY = "state"
