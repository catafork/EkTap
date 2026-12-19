package np.ektap.customer

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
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
import androidx.lifecycle.viewmodel.compose.viewModel
import np.ektap.customer.ui.HomeScreen
import np.ektap.customer.ui.SignInScreen
import np.ektap.customer.ui.WalletViewModel
import np.ektap.customer.ui.theme.EkTapTheme

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            EkTapTheme {
                Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
                    val vm: WalletViewModel = viewModel()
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
