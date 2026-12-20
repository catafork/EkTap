package np.ektap.customer.ui

import android.annotation.SuppressLint
import android.content.Intent
import android.net.Uri
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import np.ektap.customer.data.Checkout
import java.net.URLEncoder

/**
 * The provider's own payment page, inside the app. The server sends the browser back to
 * its /api/payments/…/return page, which redirects to the website's /wallet?topup=…:
 * that redirect means the passenger is done, so the app takes over again from there.
 */
@SuppressLint("SetJavaScriptEnabled")
@Composable
fun PaymentPageScreen(checkout: Checkout, onDone: (returned: Boolean) -> Unit) {
    var loading by remember { mutableStateOf(true) }
    var finished by remember { mutableStateOf(false) }
    val done = { returned: Boolean ->
        if (!finished) {
            finished = true
            onDone(returned)
        }
    }
    BackHandler { done(false) }

    Scaffold(
        topBar = {
            Row(Modifier.fillMaxWidth().statusBarsPadding().padding(horizontal = 4.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                IconButton(onClick = { done(false) }) { Icon(Icons.Rounded.Close, contentDescription = "Close") }
                Text("Pay", style = MaterialTheme.typography.titleLarge)
            }
        },
    ) { padding ->
        Box(Modifier.fillMaxSize().padding(padding)) {
            AndroidView(
                modifier = Modifier.fillMaxSize(),
                factory = { context ->
                    WebView(context).apply {
                        settings.javaScriptEnabled = true
                        settings.domStorageEnabled = true
                        webViewClient = object : WebViewClient() {
                            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                                val uri = request.url
                                if (isBackFromPayment(uri)) {
                                    done(true)
                                    return true
                                }
                                if (uri.scheme != "http" && uri.scheme != "https") {
                                    // A wallet's own app, opened from its page.
                                    runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, uri)) }
                                    return true
                                }
                                return false
                            }

                            override fun onPageStarted(view: WebView, url: String, favicon: android.graphics.Bitmap?) {
                                loading = true
                                if (isBackFromPayment(Uri.parse(url))) done(true)
                            }

                            override fun onPageFinished(view: WebView, url: String) {
                                loading = false
                            }
                        }
                        val form = checkout.fields.entries.joinToString("&") { (k, v) ->
                            "${URLEncoder.encode(k, "UTF-8")}=${URLEncoder.encode(v, "UTF-8")}"
                        }
                        when {
                            checkout.method == "POST" -> postUrl(checkout.url, form.toByteArray())
                            form.isEmpty() -> loadUrl(checkout.url)
                            else -> loadUrl(checkout.url + (if ("?" in checkout.url) "&" else "?") + form)
                        }
                    }
                },
            )
            if (loading) LinearProgressIndicator(Modifier.fillMaxWidth())
        }
    }
}

/** The website's wallet page that the server's return page redirects to: /wallet?topup=<id>. */
private fun isBackFromPayment(uri: Uri): Boolean = uri.path == "/wallet" && uri.getQueryParameter("topup") != null
