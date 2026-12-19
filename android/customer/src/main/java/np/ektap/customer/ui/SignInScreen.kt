package np.ektap.customer.ui

import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.dp
import com.clerk.api.ui.ClerkColors
import com.clerk.api.ui.ClerkTheme
import com.clerk.ui.auth.AuthView
import np.ektap.customer.R

/** EkTap blue on Clerk's sign-in, to match the app. */
private val theme = ClerkTheme(
    lightColors = ClerkColors(primary = Color(0xFF1A73E8), primaryForeground = Color.White),
    darkColors = ClerkColors(primary = Color(0xFFA8C7FA), primaryForeground = Color(0xFF062E6F)),
)

/**
 * Clerk's sign-in and sign-up: email and password, or Google. Google opens in the
 * browser, which works with Clerk's own keys, with no Google Cloud setup.
 */
@Composable
fun SignInScreen() {
    AuthView(
        modifier = Modifier.fillMaxSize().systemBarsPadding(),
        clerkTheme = theme,
        logo = { Image(painterResource(R.drawable.ic_launcher_foreground), contentDescription = null, Modifier.size(80.dp)) },
        preferGoogleOneTap = false,
        isDismissible = false,
    )
}
