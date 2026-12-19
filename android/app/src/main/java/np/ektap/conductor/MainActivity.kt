package np.ektap.conductor

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.ui.Modifier
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import np.ektap.conductor.data.SessionState
import np.ektap.conductor.ui.earnings.EarningsScreen
import np.ektap.conductor.ui.login.LoginScreen
import np.ektap.conductor.ui.theme.EkTapTheme
import np.ektap.conductor.ui.trip.TripScreen

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val repository = (application as EkTapApp).container.repository
        setContent {
            EkTapTheme {
                val session by repository.session.collectAsStateWithLifecycle()
                Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.surface)) {
                    if (session != SessionState.Loading) {
                        val signedIn = session is SessionState.SignedIn
                        // A fresh nav graph on sign in / sign out, so back never crosses a shift boundary.
                        key(signedIn) {
                            val nav = rememberNavController()
                            NavHost(nav, startDestination = if (signedIn) Routes.TRIP else Routes.LOGIN) {
                                composable(Routes.LOGIN) { LoginScreen() }
                                composable(Routes.TRIP) { TripScreen(onEarnings = { nav.navigate(Routes.EARNINGS) }) }
                                composable(Routes.EARNINGS) { EarningsScreen(onBack = { nav.popBackStack() }) }
                            }
                        }
                    }
                }
            }
        }
    }
}

private object Routes {
    const val LOGIN = "login"
    const val TRIP = "trip"
    const val EARNINGS = "earnings"
}
