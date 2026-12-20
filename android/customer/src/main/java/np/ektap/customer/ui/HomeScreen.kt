package np.ektap.customer.ui

import android.content.Intent
import android.net.Uri
import android.provider.Settings
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.slideOutVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Logout
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.AddCard
import androidx.compose.material.icons.rounded.DirectionsBus
import androidx.compose.material.icons.rounded.Key
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.launch
import np.ektap.customer.Config
import np.ektap.customer.R
import np.ektap.customer.cardNumber
import np.ektap.customer.data.Card
import np.ektap.customer.data.Wallet
import np.ektap.customer.dayText
import np.ektap.customer.nfc.CardReader
import np.ektap.customer.rupees
import np.ektap.customer.tierName
import np.ektap.customer.timeText
import np.ektap.customer.ui.theme.CardGradient

/**
 * The passenger's one card: its balance, one way to add money, and what it was used for.
 * Adding money opens [TopUpScreen], which is also where tapping the card on the phone leads.
 */
@Composable
fun HomeScreen(vm: WalletViewModel) {
    val ui by vm.ui.collectAsStateWithLifecycle()
    val topUpId by vm.topUpCard.collectAsStateWithLifecycle()
    val payment by vm.payment.collectAsStateWithLifecycle()
    val paymentPage by vm.paymentPage.collectAsStateWithLifecycle()
    val snackbar = remember { SnackbarHostState() }

    LaunchedEffect(Unit) { vm.messages.collect { snackbar.showSnackbar(it) } }

    val topUpCard = ui.wallet?.cards?.firstOrNull { it.id == topUpId }
    AnimatedContent(
        targetState = topUpCard,
        contentKey = { it != null },
        transitionSpec = {
            if (targetState != null) {
                slideInHorizontally { it } + fadeIn() togetherWith slideOutHorizontally { -it / 4 } + fadeOut()
            } else {
                slideInHorizontally { -it / 4 } + fadeIn() togetherWith slideOutHorizontally { it } + fadeOut()
            }
        },
        label = "screen",
    ) { card ->
        if (card != null) {
            TopUpScreen(
                card = card,
                limits = ui.wallet!!.topUpLimits,
                providers = ui.wallet!!.providers,
                vm = vm,
                snackbar = snackbar,
            )
        } else {
            WalletScreen(vm, snackbar)
        }
    }

    paymentPage?.let { page -> PaymentPageScreen(page.checkout, onDone = { returned -> vm.paymentPageDone(returned) }) }
    payment?.let { PaymentResultDialog(it, onClose = { vm.closePayment() }) }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun WalletScreen(vm: WalletViewModel, snackbar: SnackbarHostState) {
    val ui by vm.ui.collectAsStateWithLifecycle()
    var linking by rememberSaveable { mutableStateOf(false) }

    Scaffold(
        topBar = { TopBar(ui.email.orEmpty(), hasCard = ui.wallet?.cards?.isNotEmpty() == true, onAddCard = { linking = true }, onSignOut = { vm.signOut() }) },
        snackbarHost = { SnackbarHost(snackbar) },
    ) { padding ->
        PullToRefreshBox(
            isRefreshing = ui.refreshing && ui.wallet != null,
            onRefresh = { vm.refresh() },
            modifier = Modifier.fillMaxSize().padding(padding),
        ) {
            val wallet = ui.wallet
            when {
                wallet == null && ui.loadError != null -> Message(ui.loadError!!, "Try again") { vm.refresh() }
                wallet == null -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
                else -> WalletContent(wallet, vm, onLink = { linking = true })
            }
        }
    }

    if (linking) LinkCardSheet(vm) { linking = false }
    val needsCode by vm.needsCode.collectAsStateWithLifecycle()
    needsCode?.let { number -> NeedsCodeDialog(number, onClose = { vm.closeNeedsCode() }) }
}

@Composable
private fun TopBar(email: String, hasCard: Boolean, onAddCard: () -> Unit, onSignOut: () -> Unit) {
    var menu by remember { mutableStateOf(false) }
    Row(
        Modifier.fillMaxWidth().statusBarsPadding().padding(start = 24.dp, end = 12.dp, top = 8.dp, bottom = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text("EkTap", style = MaterialTheme.typography.headlineSmall, modifier = Modifier.weight(1f))
        Box {
            IconButton(onClick = { menu = true }) {
                Box(
                    Modifier.size(36.dp).clip(CircleShape).background(MaterialTheme.colorScheme.primaryContainer),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        email.firstOrNull()?.uppercase() ?: "E",
                        style = MaterialTheme.typography.titleMedium,
                        color = MaterialTheme.colorScheme.onPrimaryContainer,
                    )
                }
            }
            DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                Text(
                    email,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(horizontal = 16.dp, vertical = 12.dp),
                )
                HorizontalDivider()
                if (hasCard) {
                    DropdownMenuItem(
                        text = { Text("Add a card") },
                        leadingIcon = { Icon(Icons.Rounded.AddCard, contentDescription = null) },
                        onClick = { menu = false; onAddCard() },
                    )
                }
                DropdownMenuItem(
                    text = { Text("Sign out") },
                    leadingIcon = { Icon(Icons.AutoMirrored.Rounded.Logout, contentDescription = null) },
                    onClick = { menu = false; onSignOut() },
                )
            }
        }
    }
}

@Composable
private fun WalletContent(wallet: Wallet, vm: WalletViewModel, onLink: () -> Unit) {
    val tapBusy by vm.tapBusy.collectAsStateWithLifecycle()
    val context = LocalContext.current
    var nfc by remember { mutableStateOf(CardReader.state(context)) }
    LifecycleResumeEffect(Unit) {
        nfc = CardReader.state(context)
        onPauseOrDispose { }
    }
    // A passenger may hold several cards: swipe between them. Money and activity follow the one shown.
    val pager = rememberPagerState { wallet.cards.size }
    val card = wallet.cards.getOrNull(pager.currentPage)

    LazyColumn(contentPadding = PaddingValues(bottom = 32.dp), modifier = Modifier.fillMaxSize()) {
        if (card == null) {
            item { EmptyCards(nfc, tapBusy, onLink) }
            return@LazyColumn
        }

        item {
            HorizontalPager(
                state = pager,
                contentPadding = PaddingValues(horizontal = 20.dp),
                pageSpacing = 12.dp,
                modifier = Modifier.padding(vertical = 8.dp),
            ) { page -> CardFace(wallet.cards[page]) }
            if (wallet.cards.size > 1) PagerDots(wallet.cards.size, pager.currentPage)
        }
        item {
            Button(
                onClick = { vm.openTopUp(card.id) },
                enabled = !card.blocked,
                modifier = Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 12.dp).height(56.dp),
            ) {
                Icon(Icons.Rounded.Add, contentDescription = null)
                Spacer(Modifier.width(8.dp))
                Text("Add money", style = MaterialTheme.typography.titleMedium)
            }
        }

        val days = activityFor(wallet, card.id).groupBy { dayText(it.sortAt) }
        if (days.isEmpty()) {
            item {
                Text(
                    "Your rides and top-ups will show here.",
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 24.dp, vertical = 32.dp),
                )
            }
        }
        days.forEach { (day, items) ->
            item(key = "day-$day") {
                Text(
                    day,
                    style = MaterialTheme.typography.titleSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(start = 24.dp, end = 24.dp, top = 20.dp, bottom = 4.dp),
                )
            }
            items(items, key = { it.key }) { ActivityRow(it) }
        }
    }
}

@Composable
private fun CardFace(card: Card, modifier: Modifier = Modifier) {
    Box(
        modifier.fillMaxWidth().height(200.dp).clip(MaterialTheme.shapes.extraLarge)
            .background(Brush.linearGradient(CardGradient)),
    ) {
        Box(
            Modifier.size(220.dp).align(Alignment.TopEnd).padding(start = 80.dp, bottom = 80.dp)
                .clip(CircleShape).background(Color.White.copy(alpha = 0.08f)),
        )
        Column(Modifier.fillMaxSize().padding(24.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("Balance", color = Color.White.copy(alpha = 0.85f), style = MaterialTheme.typography.titleSmall, modifier = Modifier.weight(1f))
                CardTag(if (card.blocked) "Blocked" else tierName(card.tier), warning = card.blocked)
            }
            AnimatedContent(
                targetState = card.balancePaisa,
                transitionSpec = {
                    (slideInVertically { it } + fadeIn()) togetherWith (slideOutVertically { -it } + fadeOut())
                },
                label = "balance",
            ) { paisa ->
                Text(rupees(paisa), color = Color.White, style = MaterialTheme.typography.displayMedium)
            }
            Spacer(Modifier.weight(1f))
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    cardNumber(card.number),
                    color = Color.White.copy(alpha = 0.9f),
                    fontFamily = FontFamily.Monospace,
                    style = MaterialTheme.typography.bodyMedium,
                    modifier = Modifier.weight(1f),
                )
                Image(painterResource(R.drawable.ic_launcher_foreground), contentDescription = null, Modifier.size(40.dp))
            }
        }
    }
}

@Composable
private fun PagerDots(count: Int, current: Int) {
    Row(Modifier.fillMaxWidth().padding(top = 4.dp), horizontalArrangement = Arrangement.Center) {
        repeat(count) { index ->
            val color by animateColorAsState(
                if (index == current) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant,
                tween(250),
                label = "dot",
            )
            Box(Modifier.padding(3.dp).size(8.dp).clip(CircleShape).background(color))
        }
    }
}

@Composable
private fun CardTag(text: String, warning: Boolean) {
    Surface(
        color = if (warning) MaterialTheme.colorScheme.errorContainer else Color.White.copy(alpha = 0.18f),
        contentColor = if (warning) MaterialTheme.colorScheme.onErrorContainer else Color.White,
        shape = CircleShape,
    ) {
        Text(text, style = MaterialTheme.typography.labelMedium, modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp))
    }
}

private data class ActivityItem(val key: String, val title: String, val subtitle: String, val amount: String?, val isTopUp: Boolean, val sortAt: String)

private fun activityFor(wallet: Wallet, cardId: String): List<ActivityItem> {
    val topUps = wallet.topUps.filter { it.cardId == cardId }.mapIndexed { i, t ->
        ActivityItem("t$i-${t.at}", "Added money", timeText(t.at), "+${rupees(t.amountPaisa)}", isTopUp = true, sortAt = t.at)
    }
    val rides = wallet.trips.filter { it.cardId == cardId }.map { trip ->
        val fare = trip.farePaisa
        ActivityItem(
            key = "r${trip.id}",
            title = trip.routeName,
            subtitle = if (fare == null) "On the bus now · ${trip.operatorName}" else "${timeText(trip.startedAt)} · ${trip.operatorName}",
            amount = fare?.let { "−${rupees(it)}" },
            isTopUp = false,
            sortAt = trip.startedAt,
        )
    }
    // ISO timestamps from the server sort as text.
    return (topUps + rides).sortedByDescending { it.sortAt }
}

@Composable
private fun ActivityRow(item: ActivityItem) {
    Row(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(
            Modifier.size(44.dp).clip(CircleShape).background(
                if (item.isTopUp) MaterialTheme.colorScheme.tertiaryContainer else MaterialTheme.colorScheme.secondaryContainer,
            ),
            contentAlignment = Alignment.Center,
        ) {
            Icon(
                if (item.isTopUp) Icons.Rounded.Add else Icons.Rounded.DirectionsBus,
                contentDescription = null,
                tint = if (item.isTopUp) MaterialTheme.colorScheme.onTertiaryContainer else MaterialTheme.colorScheme.onSecondaryContainer,
            )
        }
        Column(Modifier.weight(1f).padding(horizontal = 14.dp)) {
            Text(item.title, style = MaterialTheme.typography.bodyLarge, maxLines = 1)
            Text(item.subtitle, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1)
        }
        if (item.amount != null) {
            Text(
                item.amount,
                style = MaterialTheme.typography.titleSmall,
                color = if (item.isTopUp) MaterialTheme.colorScheme.tertiary else MaterialTheme.colorScheme.onSurface,
            )
        }
    }
}

@Composable
private fun EmptyCards(nfc: CardReader.State, busy: Boolean, onLink: () -> Unit) {
    Column(
        Modifier.fillMaxWidth().padding(horizontal = 32.dp, vertical = 40.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        if (nfc == CardReader.State.MISSING) {
            Box(
                Modifier.size(112.dp).clip(CircleShape).background(MaterialTheme.colorScheme.primaryContainer),
                contentAlignment = Alignment.Center,
            ) {
                Icon(Icons.Rounded.AddCard, contentDescription = null, Modifier.size(48.dp), tint = MaterialTheme.colorScheme.onPrimaryContainer)
            }
            Spacer(Modifier.height(24.dp))
            Text("Link your EkTap card", style = MaterialTheme.typography.headlineSmall, textAlign = TextAlign.Center)
            Spacer(Modifier.height(8.dp))
            Text(
                "This phone has no NFC, so type the number printed on your card.",
                style = MaterialTheme.typography.bodyLarge,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
            )
            Spacer(Modifier.height(24.dp))
            Button(onClick = onLink, modifier = Modifier.height(52.dp)) { Text("Type card number") }
            return@Column
        }
        TapRings(active = nfc == CardReader.State.ON, busy = busy)
        Spacer(Modifier.height(28.dp))
        Text(
            if (busy) "Linking your card…" else "Tap your EkTap card",
            style = MaterialTheme.typography.headlineSmall,
            textAlign = TextAlign.Center,
        )
        Spacer(Modifier.height(8.dp))
        Text(
            "Hold any NFC card against the back of your phone. It becomes your EkTap card, then you add money.",
            style = MaterialTheme.typography.bodyLarge,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
        )
        Spacer(Modifier.height(20.dp))
        if (nfc == CardReader.State.OFF) TurnOnNfcButton()
        TextButton(onClick = onLink) { Text("Type the number instead") }
    }
}

@Composable
private fun TurnOnNfcButton() {
    val context = LocalContext.current
    Button(
        onClick = { context.startActivity(Intent(Settings.ACTION_NFC_SETTINGS)) },
        modifier = Modifier.height(52.dp),
    ) { Text("Turn on NFC") }
    Spacer(Modifier.height(8.dp))
}

/** The contactless mark with soft rings that pulse while the phone is listening for a card. */
@Composable
private fun TapRings(active: Boolean, busy: Boolean) {
    val pulse = rememberInfiniteTransition(label = "rings")
    val progress by pulse.animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(tween(1800, easing = LinearEasing)),
        label = "progress",
    )
    val ring = MaterialTheme.colorScheme.primary
    Box(Modifier.size(200.dp), contentAlignment = Alignment.Center) {
        if (active) {
            repeat(2) { i ->
                val p = (progress + i * 0.5f) % 1f
                Box(
                    Modifier.size(200.dp).graphicsLayer {
                        scaleX = 0.55f + 0.45f * p
                        scaleY = 0.55f + 0.45f * p
                        alpha = (1f - p) * 0.35f
                    }.clip(CircleShape).background(ring),
                )
            }
        }
        Box(
            Modifier.size(112.dp).clip(CircleShape).background(Brush.linearGradient(CardGradient)),
            contentAlignment = Alignment.Center,
        ) {
            if (busy) {
                CircularProgressIndicator(Modifier.size(40.dp), color = Color.White, strokeWidth = 3.dp)
            } else {
                Image(painterResource(R.drawable.ic_launcher_foreground), contentDescription = null, Modifier.size(112.dp))
            }
        }
    }
}

/**
 * The card was used before, so it links only with the code EkTap gives for it. The code is
 * typed on the website, which sends the passenger back here (Config.CARD_LINKED_RETURN).
 */
@Composable
private fun NeedsCodeDialog(number: String, onClose: () -> Unit) {
    val context = LocalContext.current
    AlertDialog(
        onDismissRequest = onClose,
        icon = { Icon(Icons.Rounded.Key, contentDescription = null) },
        title = { Text("This card needs a code") },
        text = {
            Text(
                "${cardNumber(number)} has been used before. To link it, you need the linking code EkTap gives you. " +
                    "Type it on the EkTap website, then come back here.",
            )
        },
        confirmButton = {
            TextButton(onClick = {
                onClose()
                val page = Config.SITE_URL + "wallet/link?card=" + Uri.encode(number) + "&from=app"
                context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(page)))
            }) { Text("Enter code on website") }
        },
        dismissButton = { TextButton(onClick = onClose) { Text("Cancel") } },
    )
}

@Composable
private fun Message(text: String, action: String, onAction: () -> Unit) {
    Column(
        Modifier.fillMaxSize().padding(32.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(text, style = MaterialTheme.typography.bodyLarge, textAlign = TextAlign.Center)
        Spacer(Modifier.height(16.dp))
        FilledTonalButton(onClick = onAction) { Text(action) }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun LinkCardSheet(vm: WalletViewModel, onClose: () -> Unit) {
    val form by vm.linkCard.collectAsStateWithLifecycle()
    val sheet = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val scope = rememberCoroutineScope()
    var number by rememberSaveable { mutableStateOf("") }
    val close: () -> Unit = {
        vm.clearLinkCardError()
        scope.launch { sheet.hide() }.invokeOnCompletion { onClose() }
    }

    ModalBottomSheet(onDismissRequest = { vm.clearLinkCardError(); onClose() }, sheetState = sheet) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 24.dp).padding(bottom = 24.dp).navigationBarsPadding().imePadding()) {
            Text("Link a card", style = MaterialTheme.typography.headlineSmall)
            Spacer(Modifier.height(8.dp))
            Text(
                "Tap the card on your phone, or type its number.",
                style = MaterialTheme.typography.bodyLarge,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Spacer(Modifier.height(20.dp))
            OutlinedTextField(
                value = number,
                onValueChange = { text -> number = text.uppercase().filter { it.isLetterOrDigit() || it == ' ' }.take(29) },
                label = { Text("Card number") },
                placeholder = { Text("04DE 0000 0000 0001") },
                isError = form.error != null,
                supportingText = form.error?.let { { Text(it) } },
                singleLine = true,
                textStyle = MaterialTheme.typography.bodyLarge.copy(fontFamily = FontFamily.Monospace),
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Characters, imeAction = ImeAction.Done),
                shape = MaterialTheme.shapes.medium,
                modifier = Modifier.fillMaxWidth(),
            )
            Spacer(Modifier.height(16.dp))
            Button(
                onClick = { vm.submitLinkCard(number.replace(" ", ""), onDone = close) },
                enabled = !form.busy && number.count { it != ' ' } >= 4,
                modifier = Modifier.fillMaxWidth().height(56.dp),
            ) {
                if (form.busy) {
                    CircularProgressIndicator(Modifier.size(22.dp), strokeWidth = 2.5.dp, color = MaterialTheme.colorScheme.onPrimary)
                } else {
                    Text("Link card", style = MaterialTheme.typography.titleMedium)
                }
            }
        }
    }
}
