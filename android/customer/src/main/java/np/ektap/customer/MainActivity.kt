package np.ektap.customer

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import np.ektap.customer.nfc.CardReader
import np.ektap.customer.ui.HomeScreen
import np.ektap.customer.ui.SignInScreen
import np.ektap.customer.ui.WalletViewModel
import np.ektap.customer.ui.theme.EkTapTheme

class MainActivity : ComponentActivity() {
    private val vm: WalletViewModel by viewModels()

    override fun onResume() {
        super.onResume()
        vm.googleAbandoned()
        // Reader mode only while the app is on screen: a tap reads the card's number, nothing more.
        CardReader.enable(this) { number -> runOnUiThread { vm.onCardTapped(number) } }
    }

    override fun onPause() {
        CardReader.disable(this)
        super.onPause()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleGoogleReturn(intent)
    }

    /**
     * Google sign-in comes back as np.ektap.customer://auth-callback?code=…, and the website's
     * link-a-card page as np.ektap.customer://card-linked.
     */
    private fun handleGoogleReturn(intent: Intent?) {
        val uri = intent?.data ?: return
        val link = uri.toString()
        if (link.startsWith(Config.GOOGLE_REDIRECT)) {
            vm.finishGoogle(uri.getQueryParameter("code"), uri.getQueryParameter("error"))
            intent.data = null
        } else if (link.startsWith(Config.CARD_LINKED_RETURN)) {
            vm.linkedOnWebsite()
            intent.data = null
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (savedInstanceState == null) handleGoogleReturn(intent)
        enableEdgeToEdge()
        setContent {
            EkTapTheme {
                Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
                    val ui by vm.ui.collectAsStateWithLifecycle()
                    LaunchedEffect(Unit) {
                        vm.openUrl.collect { url -> startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }
                    }
                    AnimatedContent(
                        targetState = if (!ui.ready) 0 else if (ui.email == null) 1 else 2,
                        transitionSpec = { fadeIn() togetherWith fadeOut() },
                        label = "screen",
                    ) { screen ->
                        when (screen) {
                            0 -> Box(Modifier.fillMaxSize())
                            1 -> SignInScreen(vm)
                            else -> HomeScreen(vm)
                        }
                    }
                }
            }
        }
    }
}
