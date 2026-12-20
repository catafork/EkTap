package np.ektap.conductor.ui.trip

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.provider.Settings
import androidx.activity.compose.LocalActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.spring
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Logout
import androidx.compose.material.icons.rounded.CloudDone
import androidx.compose.material.icons.rounded.CloudOff
import androidx.compose.material.icons.rounded.CloudUpload
import androidx.compose.material.icons.rounded.Contactless
import androidx.compose.material.icons.rounded.DirectionsBus
import androidx.compose.material.icons.rounded.Groups
import androidx.compose.material.icons.rounded.Info
import androidx.compose.material.icons.rounded.MoreVert
import androidx.compose.material.icons.rounded.MyLocation
import androidx.compose.material.icons.rounded.Nfc
import androidx.compose.material.icons.rounded.Payments
import androidx.compose.material.icons.rounded.Place
import androidx.compose.material.icons.rounded.Route
import androidx.compose.material.icons.rounded.SearchOff
import androidx.compose.material.icons.rounded.Sync
import androidx.compose.material.icons.rounded.TaskAlt
import androidx.compose.material.icons.rounded.WifiOff
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.AssistChip
import androidx.compose.material3.AssistChipDefaults
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.Button
import androidx.compose.material3.CenterAlignedTopAppBar
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import kotlinx.coroutines.delay
import np.ektap.conductor.R
import np.ektap.conductor.domain.formatKm
import np.ektap.conductor.domain.formatRupees
import np.ektap.conductor.location.TrackingService
import np.ektap.conductor.nfc.NfcReader
import np.ektap.conductor.ui.AppViewModels
import np.ektap.conductor.ui.components.Banner
import np.ektap.conductor.ui.components.TapPulse
import np.ektap.conductor.ui.components.rememberFeedback
import np.ektap.conductor.ui.theme.EkTapThemeExt

private const val RESULT_SHOWN_MS = 4_000L

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun TripScreen(onEarnings: () -> Unit, vm: TripViewModel = viewModel(factory = AppViewModels.Factory)) {
    val context = LocalContext.current
    val activity = LocalActivity.current
    val plate by vm.plate.collectAsStateWithLifecycle()
    val routeName by vm.routeName.collectAsStateWithLifecycle()
    val revoked by vm.revoked.collectAsStateWithLifecycle()
    val online by vm.online.collectAsStateWithLifecycle()
    val position by vm.position.collectAsStateWithLifecycle()
    val demo by vm.demo.collectAsStateWithLifecycle()
    val pending by vm.pending.collectAsStateWithLifecycle()
    val onBoard by vm.onBoard.collectAsStateWithLifecycle()
    val syncing by vm.syncing.collectAsStateWithLifecycle()
    val ready by vm.ready.collectAsStateWithLifecycle()
    val nearStop by vm.nearStop.collectAsStateWithLifecycle()
    val place by vm.place.collectAsStateWithLifecycle()
    val following by vm.followingWebsite.collectAsStateWithLifecycle()
    val mode by vm.mode.collectAsStateWithLifecycle()
    val result by vm.result.collectAsStateWithLifecycle()

    val snackbar = remember { SnackbarHostState() }
    val feedback = rememberFeedback()
    var menuOpen by remember { mutableStateOf(false) }
    var confirmEndTrip by rememberSaveable { mutableStateOf(false) }
    var endShiftSheet by rememberSaveable { mutableStateOf(false) }

    // ---- Hardware: NFC (only while resumed), location permission, tracking service ----
    val nfcAdapter = remember { NfcReader.adapter(context) }
    var nfcEnabled by remember { mutableStateOf(nfcAdapter?.isEnabled == true) }
    var hasLocation by remember { mutableStateOf(false) }
    val permissions = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { granted ->
        hasLocation = granted[Manifest.permission.ACCESS_FINE_LOCATION] == true
        if (hasLocation) TrackingService.start(context)
    }
    val requestPermissions = {
        val list = buildList {
            add(Manifest.permission.ACCESS_FINE_LOCATION)
            add(Manifest.permission.ACCESS_COARSE_LOCATION)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) add(Manifest.permission.POST_NOTIFICATIONS)
        }
        permissions.launch(list.toTypedArray())
    }
    LaunchedEffect(Unit) { requestPermissions() }
    LifecycleResumeEffect(activity) {
        nfcEnabled = nfcAdapter?.isEnabled == true
        hasLocation = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) ==
            PackageManager.PERMISSION_GRANTED
        if (hasLocation) TrackingService.start(context)
        activity?.let { NfcReader.enable(it, vm::onTag) }
        onPauseOrDispose { activity?.let(NfcReader::disable) }
    }

    // ---- One-off messages ----
    val notReadyText = stringResource(R.string.banner_not_ready)
    val blockedText = stringResource(R.string.end_shift_blocked)
    val resources = context.resources
    LaunchedEffect(Unit) {
        vm.messages.collect { msg ->
            when (msg) {
                TripMessage.NotReady -> snackbar.showSnackbar(notReadyText)
                TripMessage.EndShiftBlocked -> snackbar.showSnackbar(blockedText)
                TripMessage.ShiftEnded -> TrackingService.stop(context)
                is TripMessage.TripEnded -> snackbar.showSnackbar(
                    resources.getQuantityString(R.plurals.end_trip_done, msg.rides, msg.rides, formatRupees(msg.totalPaisa)),
                )
            }
        }
    }

    // ---- Result: feedback, then back to idle ----
    LaunchedEffect(result?.id) {
        val r = result ?: return@LaunchedEffect
        feedback.play(r.feedback())
        delay(RESULT_SHOWN_MS)
        vm.dismissResult(r.id)
    }

    Scaffold(
        snackbarHost = { SnackbarHost(snackbar) },
        topBar = {
            CenterAlignedTopAppBar(
                title = {
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        Text(plate, style = MaterialTheme.typography.titleLarge)
                        val here = place
                        if (here != null) {
                            val name = if (LocalConfiguration.current.locales[0].language == "ne") here.nameNe ?: here.name else here.name
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Icon(
                                    Icons.Rounded.Place,
                                    contentDescription = null,
                                    tint = MaterialTheme.colorScheme.primary,
                                    modifier = Modifier.size(16.dp),
                                )
                                Text(
                                    stringResource(if (here.atStop) R.string.at_stop else R.string.near_stop, name),
                                    style = MaterialTheme.typography.titleSmall,
                                    color = MaterialTheme.colorScheme.primary,
                                )
                            }
                        } else if (routeName.isNotEmpty()) {
                            Text(routeName, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        if (following) {
                            Text(
                                stringResource(R.string.following_owner_map),
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                    }
                },
                navigationIcon = { SyncIndicator(pending, syncing, online, onClick = vm::syncNow) },
                actions = {
                    Box {
                        IconButton(onClick = { menuOpen = true }) {
                            Icon(Icons.Rounded.MoreVert, contentDescription = stringResource(R.string.more_options))
                        }
                        DropdownMenu(expanded = menuOpen, onDismissRequest = { menuOpen = false }, shape = MaterialTheme.shapes.medium) {
                            DropdownMenuItem(
                                text = { Text(stringResource(R.string.todays_earnings)) },
                                leadingIcon = { Icon(Icons.Rounded.Payments, null) },
                                onClick = { menuOpen = false; onEarnings() },
                            )
                            DropdownMenuItem(
                                text = { Text(stringResource(R.string.check_balance_mode)) },
                                leadingIcon = { Icon(Icons.Rounded.SearchOff, null) },
                                trailingIcon = { Switch(checked = mode == Mode.CHECK, onCheckedChange = null) },
                                onClick = { vm.setMode(if (mode == Mode.CHECK) Mode.CHARGE else Mode.CHECK) },
                            )
                            DropdownMenuItem(
                                text = { Text(stringResource(R.string.demo_drive)) },
                                leadingIcon = { Icon(Icons.Rounded.Route, null) },
                                trailingIcon = { Switch(checked = demo, onCheckedChange = null) },
                                onClick = { vm.setDemo(!demo) },
                            )
                            HorizontalDivider()
                            DropdownMenuItem(
                                text = { Text(stringResource(R.string.end_trip_count, onBoard)) },
                                leadingIcon = { Icon(Icons.Rounded.TaskAlt, null) },
                                enabled = onBoard > 0,
                                onClick = { menuOpen = false; confirmEndTrip = true },
                            )
                            DropdownMenuItem(
                                text = { Text(stringResource(R.string.end_shift)) },
                                leadingIcon = { Icon(Icons.AutoMirrored.Rounded.Logout, null) },
                                onClick = { menuOpen = false; endShiftSheet = true },
                            )
                        }
                    }
                },
            )
        },
        floatingActionButton = {
            if (onBoard > 0 && result == null) {
                ExtendedFloatingActionButton(
                    onClick = { confirmEndTrip = true },
                    icon = { Icon(Icons.Rounded.TaskAlt, null) },
                    text = { Text(stringResource(R.string.end_trip_count, onBoard)) },
                    containerColor = MaterialTheme.colorScheme.secondaryContainer,
                    contentColor = MaterialTheme.colorScheme.onSecondaryContainer,
                )
            }
        },
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .padding(horizontal = 16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Banners(
                revoked = revoked,
                online = online,
                hasNfc = nfcAdapter != null,
                nfcEnabled = nfcEnabled,
                ready = ready,
                onNfcSettings = { context.startActivity(Intent(Settings.ACTION_NFC_SETTINGS)) },
                onSync = vm::syncNow,
            )

            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                val gpsLabel = when {
                    nearStop != null -> stringResource(R.string.near_stop, nearStop!!)
                    position.hasFix -> stringResource(R.string.gps_ready)
                    else -> stringResource(R.string.waiting_gps)
                }
                AssistChip(
                    onClick = { if (!hasLocation) requestPermissions() },
                    label = { Text(if (!hasLocation && !demo) stringResource(R.string.allow_location) else gpsLabel) },
                    leadingIcon = {
                        Icon(
                            if (nearStop != null) Icons.Rounded.Place else Icons.Rounded.MyLocation,
                            null,
                            Modifier.size(AssistChipDefaults.IconSize),
                        )
                    },
                    shape = MaterialTheme.shapes.small,
                )
                AssistChip(
                    onClick = {},
                    label = { Text(stringResource(R.string.km_driven, formatKm(position.odometerKm))) },
                    leadingIcon = { Icon(Icons.Rounded.DirectionsBus, null, Modifier.size(AssistChipDefaults.IconSize)) },
                    shape = MaterialTheme.shapes.small,
                )
                AssistChip(
                    onClick = {},
                    label = { Text(stringResource(R.string.on_board, onBoard)) },
                    leadingIcon = { Icon(Icons.Rounded.Groups, null, Modifier.size(AssistChipDefaults.IconSize)) },
                    shape = MaterialTheme.shapes.small,
                )
            }

            SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth()) {
                Mode.entries.forEachIndexed { i, m ->
                    SegmentedButton(
                        selected = mode == m,
                        onClick = { vm.setMode(m) },
                        shape = SegmentedButtonDefaults.itemShape(i, Mode.entries.size),
                    ) {
                        Text(stringResource(if (m == Mode.CHARGE) R.string.mode_charge else R.string.mode_check))
                    }
                }
            }
            if (mode == Mode.CHECK) {
                val s = EkTapThemeExt.status
                Banner(Icons.Rounded.Info, stringResource(R.string.balance_check_note), s.warningContainer, s.onWarningContainer)
            }

            AnimatedContent(
                targetState = result,
                contentKey = { it?.id },
                transitionSpec = {
                    (scaleIn(spring(dampingRatio = Spring.DampingRatioMediumBouncy, stiffness = Spring.StiffnessMediumLow), initialScale = 0.85f) +
                        fadeIn(spring(stiffness = Spring.StiffnessMediumLow))) togetherWith
                        (scaleOut(spring(stiffness = Spring.StiffnessMedium), targetScale = 0.95f) + fadeOut(spring(stiffness = Spring.StiffnessMedium)))
                },
                label = "result",
                modifier = Modifier.weight(1f).fillMaxWidth(),
            ) { r ->
                Box(
                    Modifier.fillMaxSize().verticalScroll(rememberScrollState()),
                    contentAlignment = Alignment.Center,
                ) {
                    if (r == null) Idle() else ResultView(r, Modifier.padding(vertical = 16.dp))
                }
            }
        }
    }

    if (confirmEndTrip) {
        AlertDialog(
            onDismissRequest = { confirmEndTrip = false },
            icon = { Icon(Icons.Rounded.TaskAlt, null) },
            title = { Text(stringResource(R.string.end_trip_title)) },
            text = { Text(pluralStringResource(R.plurals.end_trip_body, onBoard, onBoard)) },
            confirmButton = {
                Button(onClick = { confirmEndTrip = false; vm.endTrip() }) { Text(stringResource(R.string.end_trip)) }
            },
            dismissButton = { TextButton(onClick = { confirmEndTrip = false }) { Text(stringResource(R.string.cancel)) } },
        )
    }

    if (endShiftSheet) {
        ModalBottomSheet(onDismissRequest = { endShiftSheet = false }, shape = MaterialTheme.shapes.extraLarge) {
            Column(
                Modifier.fillMaxWidth().padding(horizontal = 24.dp).padding(bottom = 24.dp).navigationBarsPadding(),
                verticalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                Text(stringResource(R.string.end_shift_title), style = MaterialTheme.typography.headlineSmall)
                if (pending > 0) {
                    val s = EkTapThemeExt.status
                    Banner(Icons.Rounded.CloudUpload, stringResource(R.string.end_shift_blocked), s.warningContainer, s.onWarningContainer)
                    FilledTonalButton(onClick = vm::syncNow, enabled = !syncing, modifier = Modifier.fillMaxWidth().height(52.dp)) {
                        Text(stringResource(R.string.sync_now))
                    }
                } else {
                    Text(stringResource(R.string.end_shift_body), color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        TextButton(onClick = { endShiftSheet = false }, modifier = Modifier.weight(1f).height(52.dp)) {
                            Text(stringResource(R.string.cancel))
                        }
                        Button(
                            onClick = { endShiftSheet = false; vm.endShift() },
                            modifier = Modifier.weight(1f).height(52.dp),
                        ) { Text(stringResource(R.string.end_shift)) }
                    }
                }
            }
        }
    }
}

@Composable
private fun Idle() {
    Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(16.dp)) {
        TapPulse(Icons.Rounded.Contactless)
        Text(stringResource(R.string.tap_card), style = MaterialTheme.typography.displaySmall)
        Text(
            stringResource(R.string.tap_hint),
            style = MaterialTheme.typography.bodyLarge,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
            modifier = Modifier.padding(horizontal = 32.dp),
        )
        Spacer(Modifier.height(48.dp))
    }
}

@Composable
private fun SyncIndicator(pending: Int, syncing: Boolean, online: Boolean, onClick: () -> Unit) {
    when {
        syncing -> IconButton(onClick = {}) {
            val label = stringResource(R.string.syncing)
            CircularProgressIndicator(
                strokeWidth = 2.5.dp,
                modifier = Modifier.size(22.dp).semantics { contentDescription = label },
            )
        }
        pending > 0 -> IconButton(onClick = onClick) {
            BadgedBox(badge = { Badge { Text(pending.toString()) } }) {
                Icon(
                    if (online) Icons.Rounded.CloudUpload else Icons.Rounded.CloudOff,
                    contentDescription = pluralStringResource(R.plurals.sync_pending, pending, pending),
                )
            }
        }
        else -> TextButton(onClick = onClick) {
            Icon(Icons.Rounded.CloudDone, null, Modifier.size(18.dp))
            Spacer(Modifier.size(6.dp))
            Text(stringResource(R.string.synced))
        }
    }
}

@Composable
private fun Banners(
    revoked: Boolean,
    online: Boolean,
    hasNfc: Boolean,
    nfcEnabled: Boolean,
    ready: Boolean,
    onNfcSettings: () -> Unit,
    onSync: () -> Unit,
) {
    val c = MaterialTheme.colorScheme
    val s = EkTapThemeExt.status
    if (revoked) {
        Banner(Icons.AutoMirrored.Rounded.Logout, stringResource(R.string.banner_revoked), s.rejectContainer, s.onRejectContainer)
    }
    if (!hasNfc) {
        Banner(Icons.Rounded.Nfc, stringResource(R.string.banner_no_nfc), s.rejectContainer, s.onRejectContainer)
    } else if (!nfcEnabled) {
        Banner(
            Icons.Rounded.Nfc,
            stringResource(R.string.banner_nfc_off),
            s.warningContainer,
            s.onWarningContainer,
            action = stringResource(R.string.settings),
            onAction = onNfcSettings,
        )
    }
    if (!ready) {
        Banner(
            Icons.Rounded.Sync,
            stringResource(R.string.banner_not_ready),
            c.primaryContainer,
            c.onPrimaryContainer,
            action = if (online) stringResource(R.string.sync_now) else null,
            onAction = onSync,
        )
    }
    if (!online) {
        Banner(Icons.Rounded.WifiOff, stringResource(R.string.banner_offline), c.surfaceContainerHigh, c.onSurface)
    }
}
