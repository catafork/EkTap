package np.ektap.customer.ui

import android.content.Intent
import android.provider.Settings
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.AddCard
import androidx.compose.material.icons.rounded.Contactless
import androidx.compose.material.icons.rounded.DirectionsBus
import androidx.compose.material.icons.rounded.Logout
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledTonalButton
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
import androidx.compose.runtime.mutableLongStateOf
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
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.launch
import np.ektap.customer.R
import np.ektap.customer.cardNumber
import np.ektap.customer.data.Card
import np.ektap.customer.data.Wallet
import np.ektap.customer.nfc.CardReader
import np.ektap.customer.rupees
import np.ektap.customer.tierName
import np.ektap.customer.ui.theme.CardGradient
import np.ektap.customer.whenText

/** One-tap amounts, in paisa. */
private val QUICK_AMOUNTS = listOf(10_000L, 20_000L, 50_000L, 100_000L)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HomeScreen(vm: WalletViewModel) {
    val ui by vm.ui.collectAsStateWithLifecycle()
    val snackbar = remember { SnackbarHostState() }
    var linking by rememberSaveable { mutableStateOf(false) }

    LaunchedEffect(Unit) { vm.messages.collect { snackbar.showSnackbar(it) } }

    Scaffold(snackbarHost = { SnackbarHost(snackbar) }) { padding ->
        PullToRefreshBox(
            isRefreshing = ui.refreshing && ui.wallet != null,
            onRefresh = { vm.refresh() },
            modifier = Modifier.fillMaxSize().padding(padding),
        ) {
            val wallet = ui.wallet
            when {
                wallet == null && ui.loadError != null -> Message(ui.loadError!!, "Try again") { vm.refresh() }
                wallet == null -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
                else -> WalletContent(
                    wallet = wallet,
                    email = ui.email.orEmpty(),
                    vm = vm,
                    onLink = { linking = true },
                )
            }
        }
    }

    if (linking) LinkCardSheet(vm) { linking = false }
    val tappedId by vm.tapped.collectAsStateWithLifecycle()
    val tappedCard = ui.wallet?.cards?.firstOrNull { it.id == tappedId }
    if (tappedCard != null) TappedCardSheet(tappedCard, vm)
}

@Composable
private fun WalletContent(wallet: Wallet, email: String, vm: WalletViewModel, onLink: () -> Unit) {
    val pager = rememberPagerState { wallet.cards.size }
    val card = wallet.cards.getOrNull(pager.currentPage)
    val tappedId by vm.tapped.collectAsStateWithLifecycle()
    val tapBusy by vm.tapBusy.collectAsStateWithLifecycle()
    val context = LocalContext.current
    var nfc by remember { mutableStateOf(CardReader.state(context)) }
    LifecycleResumeEffect(Unit) {
        nfc = CardReader.state(context)
        onPauseOrDispose { }
    }
    LaunchedEffect(tappedId) {
        val index = wallet.cards.indexOfFirst { it.id == tappedId }
        if (index >= 0) pager.animateScrollToPage(index)
    }

    LazyColumn(contentPadding = PaddingValues(bottom = 32.dp), modifier = Modifier.fillMaxSize()) {
        item { Header(email, onLink = onLink, onSignOut = { vm.signOut() }) }

        if (wallet.cards.isEmpty()) {
            item { EmptyCards(nfc, tapBusy, onLink) }
            return@LazyColumn
        }

        item {
            HorizontalPager(
                state = pager,
                contentPadding = PaddingValues(horizontal = 20.dp),
                pageSpacing = 12.dp,
            ) { page -> CardFace(wallet.cards[page]) }
            if (wallet.cards.size > 1) PagerDots(wallet.cards.size, pager.currentPage)
        }

        if (nfc != CardReader.State.MISSING) item { TapBanner(nfc, tapBusy) }

        if (card != null) {
            item { TopUpPanel(card, vm) }
            item {
                Text(
                    "Activity",
                    style = MaterialTheme.typography.titleMedium,
                    modifier = Modifier.padding(start = 24.dp, end = 24.dp, top = 28.dp, bottom = 4.dp),
                )
            }
            val activity = activityFor(wallet, card.id)
            if (activity.isEmpty()) {
                item {
                    Text(
                        "No rides or top-ups yet.",
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(horizontal = 24.dp, vertical = 12.dp),
                    )
                }
            }
            items(activity, key = { it.key }) { ActivityRow(it) }
        }
    }
}

@Composable
private fun Header(email: String, onLink: () -> Unit, onSignOut: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().padding(start = 20.dp, end = 8.dp, top = 12.dp, bottom = 16.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            Modifier.size(40.dp).clip(CircleShape).background(MaterialTheme.colorScheme.primaryContainer),
            contentAlignment = Alignment.Center,
        ) {
            Text(
                email.firstOrNull()?.uppercase() ?: "E",
                style = MaterialTheme.typography.titleMedium,
                color = MaterialTheme.colorScheme.onPrimaryContainer,
            )
        }
        Column(Modifier.weight(1f).padding(start = 12.dp)) {
            Text("EkTap", style = MaterialTheme.typography.titleLarge)
            Text(email, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1)
        }
        IconButton(onClick = onLink) { Icon(Icons.Rounded.AddCard, contentDescription = "Link a card") }
        IconButton(onClick = onSignOut) { Icon(Icons.Rounded.Logout, contentDescription = "Sign out") }
    }
}

@Composable
private fun CardFace(card: Card) {
    Box(
        Modifier.fillMaxWidth().height(208.dp).clip(MaterialTheme.shapes.extraLarge)
            .background(Brush.linearGradient(CardGradient)),
    ) {
        // A soft circle, like the website's card.
        Box(
            Modifier.size(220.dp).align(Alignment.TopEnd).padding(start = 80.dp, bottom = 80.dp)
                .clip(CircleShape).background(Color.White.copy(alpha = 0.08f)),
        )
        Column(Modifier.fillMaxSize().padding(24.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("EkTap card", color = Color.White, style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
                Image(painterResource(R.drawable.ic_launcher_foreground), contentDescription = null, Modifier.size(40.dp))
            }
            Spacer(Modifier.weight(1f))
            Text("Balance", color = Color.White.copy(alpha = 0.8f), style = MaterialTheme.typography.bodyMedium)
            AnimatedContent(
                targetState = card.balancePaisa,
                transitionSpec = {
                    (slideInVertically { it } + fadeIn()) togetherWith (slideOutVertically { -it } + fadeOut())
                },
                label = "balance",
            ) { paisa ->
                Text(rupees(paisa), color = Color.White, style = MaterialTheme.typography.displaySmall)
            }
            Spacer(Modifier.height(12.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    cardNumber(card.number),
                    color = Color.White.copy(alpha = 0.9f),
                    fontFamily = FontFamily.Monospace,
                    style = MaterialTheme.typography.bodyMedium,
                    modifier = Modifier.weight(1f),
                )
                CardTag(if (card.blocked) "Blocked" else tierName(card.tier), warning = card.blocked)
            }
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

@Composable
private fun PagerDots(count: Int, current: Int) {
    Row(Modifier.fillMaxWidth().padding(top = 12.dp), horizontalArrangement = Arrangement.Center) {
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
private fun TopUpPanel(card: Card, vm: WalletViewModel) {
    val busy by vm.topUpBusy.collectAsStateWithLifecycle()
    var amount by rememberSaveable(card.id) { mutableLongStateOf(QUICK_AMOUNTS[1]) }
    var custom by rememberSaveable(card.id) { mutableStateOf(false) }
    var customText by rememberSaveable(card.id) { mutableStateOf("") }
    val chosen = if (custom) (customText.toLongOrNull() ?: 0L) * 100 else amount
    val valid = chosen in 1_000L..500_000L

    Column(Modifier.padding(horizontal = 20.dp).padding(top = 28.dp)) {
        Text("Add money", style = MaterialTheme.typography.titleMedium)
        Spacer(Modifier.height(12.dp))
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
                supportingText = { Text("Rs 10 to Rs 5,000") },
                singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Done),
                shape = MaterialTheme.shapes.medium,
                modifier = Modifier.fillMaxWidth(),
            )
        } else {
            TextButton(onClick = { custom = true }) { Text("Other amount") }
        }
        Spacer(Modifier.height(8.dp))
        Button(
            onClick = { vm.topUp(card.id, chosen) },
            enabled = valid && !busy && !card.blocked,
            modifier = Modifier.fillMaxWidth().height(56.dp),
        ) {
            if (busy) {
                CircularProgressIndicator(Modifier.size(22.dp), strokeWidth = 2.5.dp, color = MaterialTheme.colorScheme.onPrimary)
            } else {
                Icon(Icons.Rounded.Add, contentDescription = null)
                Spacer(Modifier.width(8.dp))
                Text(if (valid) "Add ${rupees(chosen)}" else "Add money", style = MaterialTheme.typography.titleMedium)
            }
        }
        Text(
            "Demo mode: no real payment is taken yet.",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
            modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
        )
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

private data class ActivityItem(val key: String, val title: String, val subtitle: String, val amount: String?, val isTopUp: Boolean, val sortAt: String)

private fun activityFor(wallet: Wallet, cardId: String): List<ActivityItem> {
    val topUps = wallet.topUps.filter { it.cardId == cardId }.mapIndexed { i, t ->
        ActivityItem("t$i-${t.at}", "Top-up", whenText(t.at), "+${rupees(t.amountPaisa)}", isTopUp = true, sortAt = t.at)
    }
    val rides = wallet.trips.filter { it.cardId == cardId }.map { trip ->
        val fare = trip.farePaisa
        ActivityItem(
            key = "r${trip.id}",
            title = trip.routeName,
            subtitle = if (fare == null) "On the bus now · ${trip.operatorName}" else "${whenText(trip.startedAt)} · ${trip.operatorName}",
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

/** A small strip under the cards: tap any card to top it up. */
@Composable
private fun TapBanner(nfc: CardReader.State, busy: Boolean) {
    Surface(
        color = MaterialTheme.colorScheme.surfaceContainer,
        shape = MaterialTheme.shapes.large,
        modifier = Modifier.fillMaxWidth().padding(start = 20.dp, end = 20.dp, top = 20.dp),
    ) {
        Row(Modifier.padding(horizontal = 16.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
            if (busy) {
                CircularProgressIndicator(Modifier.size(24.dp), strokeWidth = 2.5.dp)
            } else {
                Icon(Icons.Rounded.Contactless, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
            }
            Text(
                when {
                    busy -> "Linking your card…"
                    nfc == CardReader.State.OFF -> "Turn on NFC to top up by tapping your card."
                    else -> "Tap your card on your phone to top it up."
                },
                style = MaterialTheme.typography.bodyMedium,
                modifier = Modifier.weight(1f).padding(horizontal = 12.dp),
            )
            if (nfc == CardReader.State.OFF) {
                val context = LocalContext.current
                TextButton(onClick = { context.startActivity(Intent(Settings.ACTION_NFC_SETTINGS)) }) { Text("Turn on") }
            }
        }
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

/** Opens when a card is tapped: one tap on an amount adds it. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun TappedCardSheet(card: Card, vm: WalletViewModel) {
    val busy by vm.topUpBusy.collectAsStateWithLifecycle()
    val sheet = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val scope = rememberCoroutineScope()
    var chosen by remember { mutableLongStateOf(0L) }
    val close: () -> Unit = { scope.launch { sheet.hide() }.invokeOnCompletion { vm.closeTapped() } }

    ModalBottomSheet(onDismissRequest = { vm.closeTapped() }, sheetState = sheet) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 24.dp).padding(bottom = 24.dp).navigationBarsPadding()) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(
                    Modifier.size(48.dp).clip(CircleShape).background(Brush.linearGradient(CardGradient)),
                    contentAlignment = Alignment.Center,
                ) {
                    Image(painterResource(R.drawable.ic_launcher_foreground), contentDescription = null, Modifier.size(48.dp))
                }
                Column(Modifier.weight(1f).padding(start = 14.dp)) {
                    Text(cardNumber(card.number), fontFamily = FontFamily.Monospace, style = MaterialTheme.typography.bodyMedium)
                    AnimatedContent(card.balancePaisa, label = "sheet balance") { paisa ->
                        Text("Balance ${rupees(paisa)}", style = MaterialTheme.typography.titleLarge)
                    }
                }
            }
            Spacer(Modifier.height(24.dp))
            if (card.blocked) {
                Text("This card is blocked, so it can't be topped up.", color = MaterialTheme.colorScheme.error)
                return@Column
            }
            Text("Tap an amount to add it", style = MaterialTheme.typography.titleMedium)
            Spacer(Modifier.height(12.dp))
            QUICK_AMOUNTS.chunked(2).forEach { row ->
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.padding(bottom = 12.dp)) {
                    row.forEach { paisa ->
                        Surface(
                            onClick = {
                                chosen = paisa
                                vm.topUp(card.id, paisa, onDone = close)
                            },
                            enabled = !busy,
                            color = MaterialTheme.colorScheme.primaryContainer,
                            contentColor = MaterialTheme.colorScheme.onPrimaryContainer,
                            shape = MaterialTheme.shapes.large,
                            modifier = Modifier.weight(1f).height(72.dp),
                        ) {
                            Box(contentAlignment = Alignment.Center) {
                                if (busy && chosen == paisa) {
                                    CircularProgressIndicator(Modifier.size(26.dp), strokeWidth = 2.5.dp)
                                } else {
                                    Text("+ ${rupees(paisa)}", style = MaterialTheme.typography.titleLarge)
                                }
                            }
                        }
                    }
                }
            }
            Text(
                "Demo mode: no real payment is taken yet.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth(),
            )
        }
    }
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
            Text("Type your card number", style = MaterialTheme.typography.headlineSmall)
            Spacer(Modifier.height(8.dp))
            Text(
                "Or tap the card on your phone instead: it links by itself.",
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
