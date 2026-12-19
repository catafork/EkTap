package np.ektap.customer.ui

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.clerk.api.auth.HostedAuthMode
import np.ektap.customer.R
import np.ektap.customer.ui.theme.CardGradient

/**
 * Sign in or create an account on Clerk's own sign-in page, in the browser: email, or
 * Google. That page also handles a Google account EkTap hasn't seen yet, then sends the
 * passenger back here signed in.
 */
@Composable
fun SignInScreen(vm: WalletViewModel) {
    val form by vm.signIn.collectAsStateWithLifecycle()

    Box(Modifier.fillMaxSize().safeDrawingPadding(), contentAlignment = Alignment.Center) {
        Column(
            Modifier.widthIn(max = 420.dp).fillMaxWidth().padding(horizontal = 24.dp, vertical = 32.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center,
        ) {
            Box(Modifier.size(80.dp).clip(CircleShape).background(Brush.linearGradient(CardGradient))) {
                Image(painterResource(R.drawable.ic_launcher_foreground), contentDescription = null, Modifier.size(80.dp))
            }
            Spacer(Modifier.height(24.dp))
            Text("Welcome to EkTap", style = MaterialTheme.typography.headlineMedium, textAlign = TextAlign.Center)
            Spacer(Modifier.height(8.dp))
            Text(
                "Top up your bus card and see every ride. Sign in with Google or your email.",
                style = MaterialTheme.typography.bodyLarge,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
            )
            Spacer(Modifier.height(32.dp))
            Button(
                onClick = { vm.signInOnWeb(HostedAuthMode.SIGN_IN) },
                enabled = !form.busy,
                modifier = Modifier.fillMaxWidth().height(56.dp),
            ) {
                if (form.busy) {
                    CircularProgressIndicator(Modifier.size(22.dp), strokeWidth = 2.dp)
                } else {
                    Text("Sign in", style = MaterialTheme.typography.titleMedium)
                }
            }
            Spacer(Modifier.height(12.dp))
            OutlinedButton(
                onClick = { vm.signInOnWeb(HostedAuthMode.SIGN_UP) },
                enabled = !form.busy,
                modifier = Modifier.fillMaxWidth().height(56.dp),
            ) {
                Text("Create an account", style = MaterialTheme.typography.titleMedium)
            }
            form.error?.let {
                Spacer(Modifier.height(16.dp))
                Text(it, color = MaterialTheme.colorScheme.error, textAlign = TextAlign.Center)
            }
        }
    }
}
