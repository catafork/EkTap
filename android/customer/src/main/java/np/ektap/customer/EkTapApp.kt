package np.ektap.customer

import android.app.Application
import com.clerk.api.Clerk

class EkTapApp : Application() {
    override fun onCreate() {
        super.onCreate()
        Clerk.initialize(this, publishableKey = Config.CLERK_PUBLISHABLE_KEY)
    }
}
