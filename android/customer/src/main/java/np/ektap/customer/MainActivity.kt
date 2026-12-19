package np.ektap.customer

import android.content.Intent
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
import androidx.lifecycle.lifecycleScope
import com.clerk.api.Clerk
import kotlinx.coroutines.launch
import np.ektap.customer.nfc.CardReader
import np.ektap.customer.ui.HomeScreen
import np.ektap.customer.ui.SignInScreen
import np.ektap.customer.ui.WalletViewModel
import np.ektap.customer.ui.theme.EkTapTheme

class MainActivity : ComponentActivity() {
    private val vm: WalletViewModel by viewModels()

    override fun onResume() {
        super.onResume()
        // Reader mode only while the app is on screen: a tap reads the card's number, nothing more.
        CardReader.enable(this) { number -> runOnUiThread { vm.onCardTapped(number) } }
    }

    override fun onPause() {
        CardReader.disable(this)
        super.onPause()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleClerkReturn(intent)
    }

    /** Google sign-in comes back from the browser through Clerk's link to the app. */
    private fun handleClerkReturn(intent: Intent?) {
        val uri = intent?.data ?: return
        lifecycleScope.launch { Clerk.auth.handle(uri) }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (savedInstanceState == null) handleClerkReturn(intent)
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
                            1 -> SignInScreen(vm)
                            else -> HomeScreen(vm)
                        }
                    }
                }
            }
        }
    }
}
