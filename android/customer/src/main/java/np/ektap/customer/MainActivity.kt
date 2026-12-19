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
        vm.collectWebSignIn()
        vm.checkPayment(returned = false)
        // Reader mode only while the app is on screen: a tap reads the card's number, nothing more.
        CardReader.enable(this) { number -> runOnUiThread { vm.onCardTapped(number) } }
    }

    override fun onPause() {
        vm.stopCollecting()
        CardReader.disable(this)
        super.onPause()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleReturn(intent)
    }

    /**
     * The website's Open EkTap button comes back as np.ektap.customer://signed-in?ticket=…,
     * and eSewa's or Khalti's page, through the server, as np.ektap.customer://paid?payment=…
     */
    private fun handleReturn(intent: Intent?) {
        val uri = intent?.data ?: return
        val link = uri.toString()
        if (link.startsWith(Config.SIGNED_IN_RETURN)) {
            vm.finishWebSignIn(uri.getQueryParameter("ticket"), uri.getQueryParameter("state"))
        } else if (link.startsWith(Config.PAID_RETURN)) {
            vm.checkPayment(returned = true)
        }
        intent.data = null
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (savedInstanceState == null) handleReturn(intent)
        enableEdgeToEdge()
        setContent {
            EkTapTheme {
                Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
                    val ui by vm.ui.collectAsStateWithLifecycle()
                    AnimatedContent(
                        targetState = if (!ui.ready) 0 else if (ui.email == null) 1 else 2,
                        transitionSpec = { fadeIn() togetherWith fadeOut() },
                        label = "screen",
                    ) { screen ->
                        when (screen) {
                            0 -> Box(Modifier.fillMaxSize())
                            1 -> SignInScreen(vm) { url -> startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }
                            else -> HomeScreen(vm)
                        }
                    }
                }
            }
        }
    }
}
