package np.ektap.customer.ui

import androidx.activity.compose.BackHandler
import androidx.compose.animation.animateColorAsState
import androidx.annotation.DrawableRes
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.ErrorOutline
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material.icons.rounded.Science
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import np.ektap.customer.R
import np.ektap.customer.cardNumber
import np.ektap.customer.data.Card
import np.ektap.customer.data.TopUpLimits
import np.ektap.customer.rupees

/** One-tap amounts, in paisa. */
private val QUICK_AMOUNTS = listOf(10_000L, 20_000L, 50_000L, 100_000L)

/**
 * How a top-up is paid, as the server names it. Only those the server lists in
 * Wallet.providers are offered. MOCK is demo money: a server in demo mode adds it with
 * no payment at all, for trying the app while the wallets aren't set up.
 */
private enum class PayWith(val wire: String, val label: String, val note: String?, @DrawableRes val icon: Int?) {
    ESEWA("ESEWA", "eSewa", null, R.drawable.ic_esewa),
    KHALTI("KHALTI", "Khalti", null, R.drawable.ic_khalti),
    DEMO("MOCK", "Demo money", "For testing. No real payment.", null),
}

private fun walletName(wire: String) = PayWith.entries.firstOrNull { it.wire == wire }?.label ?: wire

/**
 * Add money: pick an amount and a wallet, then pay on the wallet's own page. The app
 * finds out how it went when the passenger comes back (WalletViewModel.checkPayment).
 */
@Composable
fun TopUpScreen(card: Card, limits: TopUpLimits, providers: List<String>, vm: WalletViewModel, snackbar: SnackbarHostState) {
    val paying by vm.paying.collectAsStateWithLifecycle()
    var amount by rememberSaveable { mutableLongStateOf(QUICK_AMOUNTS[1]) }
    var custom by rememberSaveable { mutableStateOf(false) }
    var customText by rememberSaveable { mutableStateOf("") }
    val options = PayWith.entries.filter { it.wire in providers }
    var picked by rememberSaveable { mutableStateOf(options.firstOrNull()) }
    val wallet = picked?.takeIf { it in options } ?: options.firstOrNull()
    val chosen = if (custom) (customText.toLongOrNull() ?: 0L) * 100 else amount
    val valid = chosen in limits.minPaisa..limits.maxPaisa

    BackHandler { vm.closeTopUp() }

    Scaffold(
        topBar = {
            Row(Modifier.fillMaxWidth().statusBarsPadding().padding(horizontal = 4.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                IconButton(onClick = { vm.closeTopUp() }) { Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = "Back") }
                Text("Add money", style = MaterialTheme.typography.titleLarge)
            }
        },
        bottomBar = {
            Column(Modifier.fillMaxWidth().navigationBarsPadding().imePadding().padding(horizontal = 20.dp, vertical = 12.dp)) {
                Button(
                    onClick = {
                        if (wallet == PayWith.DEMO) vm.addDemoMoney(card.id, chosen) else if (wallet != null) vm.pay(card.id, chosen, wallet.wire)
                    },
                    enabled = valid && wallet != null && !paying,
                    modifier = Modifier.fillMaxWidth().height(56.dp),
                ) {
                    if (paying) {
                        CircularProgressIndicator(Modifier.size(22.dp), strokeWidth = 2.5.dp, color = MaterialTheme.colorScheme.onPrimary)
                    } else {
                        Text(
                            when {
                                wallet == null -> "No way to pay right now"
                                !valid -> "Choose an amount"
                                wallet == PayWith.DEMO -> "Add ${rupees(chosen)} demo money"
                                else -> "Pay ${rupees(chosen)} with ${wallet.label}"
                            },
                            style = MaterialTheme.typography.titleMedium,
                        )
                    }
                }
                Text(
                    if (wallet == null) {
                        "This server has no way to pay switched on yet."
                    } else if (wallet == PayWith.DEMO) {
                        "Demo money goes straight onto your card. Nothing is charged."
                    } else {
                        "You'll finish on ${wallet.label}'s page. The money reaches your card as soon as ${wallet.label} confirms."
                    },
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
                )
            }
        },
        snackbarHost = { SnackbarHost(snackbar) },
    ) { padding ->
        Column(Modifier.fillMaxSize().padding(padding).verticalScroll(rememberScrollState()).padding(horizontal = 20.dp)) {
            Surface(color = MaterialTheme.colorScheme.surfaceContainer, shape = MaterialTheme.shapes.large, modifier = Modifier.fillMaxWidth()) {
                Row(Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text("To card", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        Text(cardNumber(card.number), fontFamily = FontFamily.Monospace, style = MaterialTheme.typography.bodyLarge)
                    }
                    Column(horizontalAlignment = Alignment.End) {
                        Text("Balance", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        Text(rupees(card.balancePaisa), style = MaterialTheme.typography.titleMedium)
                    }
                }
            }

            Text(
                if (valid) rupees(chosen) else "Rs —",
                style = MaterialTheme.typography.displayMedium,
                textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth().padding(top = 28.dp, bottom = 20.dp),
            )

            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                QUICK_AMOUNTS.forEach { paisa ->
                    AmountChip(rupees(paisa), selected = !custom && amount == paisa, Modifier.weight(1f)) {
                        custom = false
                        amount = paisa
                    }
                }
            }
            Spacer(Modifier.height(8.dp))
            if (custom) {
                OutlinedTextField(
                    value = customText,
                    onValueChange = { text -> customText = text.filter { it.isDigit() }.take(4) },
                    label = { Text("Amount in rupees") },
                    prefix = { Text("Rs ") },
                    supportingText = { Text("${rupees(limits.minPaisa)} to ${rupees(limits.maxPaisa)}") },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Done),
                    shape = MaterialTheme.shapes.medium,
                    modifier = Modifier.fillMaxWidth(),
                )
            } else {
                TextButton(onClick = { custom = true }) { Text("Other amount") }
            }

            Text("Pay with", style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(top = 20.dp, bottom = 12.dp))
            options.forEach { option ->
                WalletOption(option, selected = wallet == option) { picked = option }
                Spacer(Modifier.height(10.dp))
            }
        }
    }
}

@Composable
private fun AmountChip(label: String, selected: Boolean, modifier: Modifier, onClick: () -> Unit) {
    val container by animateColorAsState(
        if (selected) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surfaceContainer,
        label = "chip",
    )
    Surface(
        onClick = onClick,
        color = container,
        contentColor = if (selected) MaterialTheme.colorScheme.onPrimaryContainer else MaterialTheme.colorScheme.onSurface,
        shape = MaterialTheme.shapes.medium,
        modifier = modifier.height(52.dp),
    ) {
        Box(contentAlignment = Alignment.Center) { Text(label, style = MaterialTheme.typography.labelLarge) }
    }
}

@Composable
private fun WalletOption(wallet: PayWith, selected: Boolean, onClick: () -> Unit) {
    Surface(
        onClick = onClick,
        shape = MaterialTheme.shapes.large,
        border = BorderStroke(
            if (selected) 2.dp else 1.dp,
            if (selected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant,
        ),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Row(Modifier.padding(horizontal = 16.dp, vertical = 14.dp), verticalAlignment = Alignment.CenterVertically) {
            if (wallet.icon != null) {
                Image(painterResource(wallet.icon), contentDescription = null, Modifier.size(40.dp))
            } else {
                Box(
                    Modifier.size(40.dp).clip(CircleShape).background(MaterialTheme.colorScheme.secondaryContainer),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(Icons.Rounded.Science, contentDescription = null, tint = MaterialTheme.colorScheme.onSecondaryContainer)
                }
            }
            Column(Modifier.weight(1f).padding(horizontal = 14.dp)) {
                Text(wallet.label, style = MaterialTheme.typography.titleMedium)
                if (wallet.note != null) {
                    Text(wallet.note, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
            RadioButton(selected = selected, onClick = onClick)
        }
    }
}

/** How a payment went, once the passenger is back from eSewa or Khalti. */
@Composable
fun PaymentResultDialog(payment: PaymentResult, onClose: () -> Unit) {
    val name = walletName(payment.provider)
    val amount = rupees(payment.amountPaisa)
    val (icon, tint) = when (payment.status) {
        "PAID" -> Icons.Rounded.CheckCircle to MaterialTheme.colorScheme.tertiary
        "FAILED" -> Icons.Rounded.ErrorOutline to MaterialTheme.colorScheme.error
        else -> Icons.Rounded.Schedule to MaterialTheme.colorScheme.primary
    }
    AlertDialog(
        onDismissRequest = onClose,
        icon = { Icon(icon, contentDescription = null, tint = tint, modifier = Modifier.size(40.dp)) },
        title = {
            Text(
                when (payment.status) {
                    "PAID" -> "$amount added"
                    "FAILED" -> "Payment not made"
                    else -> "Waiting for $name"
                },
            )
        },
        text = {
            Text(
                when (payment.status) {
                    "PAID" -> when {
                        payment.held -> "Your card was full, so EkTap is holding the money. Ask EkTap to put it on your card."
                        payment.provider == PayWith.DEMO.wire -> "This was demo money: nothing was charged."
                        payment.balancePaisa != null -> "Your balance is now ${rupees(payment.balancePaisa)}."
                        else -> "It's on your card."
                    }
                    "FAILED" -> "Nothing was added to your card. You can try again."
                    else -> "If you paid, $amount is added as soon as $name confirms it. You don't need to pay again."
                },
            )
        },
        confirmButton = { TextButton(onClick = onClose) { Text("OK") } },
    )
}
