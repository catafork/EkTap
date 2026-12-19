package np.ektap.conductor.ui.trip

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import np.ektap.conductor.R
import np.ektap.conductor.domain.Card
import np.ektap.conductor.domain.PassengerType
import np.ektap.conductor.domain.RejectReason
import np.ektap.conductor.domain.TapOutcome
import np.ektap.conductor.domain.formatKm
import np.ektap.conductor.domain.formatRupees
import np.ektap.conductor.ui.components.FeedbackKind
import np.ektap.conductor.ui.components.Mark
import np.ektap.conductor.ui.components.Pill
import np.ektap.conductor.ui.components.ResultBadge
import np.ektap.conductor.ui.theme.EkTapThemeExt
import np.ektap.conductor.ui.theme.FareTextStyle

fun TripResult.feedback(): FeedbackKind = when (this) {
    is TripResult.Balance -> if (result.card == null || result.card.blocked) FeedbackKind.WARNING else FeedbackKind.OK
    is TripResult.Tap -> when (val o = outcome) {
        is TapOutcome.Boarded -> if (o.lowBalance) FeedbackKind.WARNING else FeedbackKind.OK
        is TapOutcome.Paid -> if (o.lowBalance) FeedbackKind.WARNING else FeedbackKind.OK
        is TapOutcome.Rejected -> FeedbackKind.REJECT
        TapOutcome.Ignored -> FeedbackKind.OK
    }
}

@Composable
fun ResultView(result: TripResult, modifier: Modifier = Modifier) {
    Column(
        modifier = modifier.fillMaxWidth().padding(horizontal = 24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        when (result) {
            is TripResult.Balance -> BalanceContent(result)
            is TripResult.Tap -> when (val o = result.outcome) {
                is TapOutcome.Boarded -> BoardedContent(o)
                is TapOutcome.Paid -> PaidContent(o)
                is TapOutcome.Rejected -> RejectedContent(o)
                TapOutcome.Ignored -> Unit
            }
        }
    }
}

@Composable
private fun BoardedContent(o: TapOutcome.Boarded) {
    val s = EkTapThemeExt.status
    if (o.lowBalance) ResultBadge(Mark.EXCLAMATION, s.warning, s.onStatus) else ResultBadge(Mark.CHECK, s.boarded, s.onStatus)
    Headline(stringResource(R.string.welcome_aboard))
    o.ride.stopName?.let { Text(stringResource(R.string.boarded_at, it), style = MaterialTheme.typography.titleLarge) }
    TypePill(o.card.type, 0)
    Text(stringResource(R.string.balance_value, formatRupees(o.card.balancePaisa)), style = MaterialTheme.typography.titleMedium)
    if (o.lowBalance) LowBalance()
    Text(
        stringResource(R.string.tap_again_off),
        style = MaterialTheme.typography.bodyLarge,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
    )
}

@Composable
private fun PaidContent(o: TapOutcome.Paid) {
    val s = EkTapThemeExt.status
    val color = if (o.lowBalance) s.warning else s.success
    if (o.lowBalance) ResultBadge(Mark.EXCLAMATION, color, s.onStatus, 96.dp) else ResultBadge(Mark.CHECK, color, s.onStatus, 96.dp)
    Text(formatRupees(o.farePaisa), style = FareTextStyle, color = if (o.lowBalance) MaterialTheme.colorScheme.onSurface else color)
    val unknown = stringResource(R.string.unknown_stop)
    Text(
        stringResource(R.string.fare_route, o.ride.stopName ?: unknown, o.toStopName ?: unknown),
        style = MaterialTheme.typography.titleLarge,
        textAlign = TextAlign.Center,
    )
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
        Pill(
            stringResource(R.string.km_value, formatKm(o.km)),
            MaterialTheme.colorScheme.surfaceContainerHigh,
            MaterialTheme.colorScheme.onSurface,
        )
        TypePill(o.ride.passengerType, o.discountPct)
    }
    Text(stringResource(R.string.balance_value, formatRupees(o.card.balancePaisa)), style = MaterialTheme.typography.titleMedium)
    if (o.lowBalance) LowBalance()
}

@Composable
private fun RejectedContent(o: TapOutcome.Rejected) {
    val s = EkTapThemeExt.status
    ResultBadge(Mark.CROSS, s.reject, s.onStatus)
    Headline(stringResource(R.string.not_allowed), color = s.reject)
    val reason = when (o.reason) {
        RejectReason.UNREGISTERED -> stringResource(R.string.reject_unregistered)
        RejectReason.BLOCKED -> stringResource(R.string.reject_blocked)
        RejectReason.LOW_BALANCE -> stringResource(R.string.reject_low_balance, formatRupees(o.card?.balancePaisa ?: 0))
        RejectReason.OFFLINE_CAP -> stringResource(R.string.reject_offline_cap)
    }
    Text(reason, style = MaterialTheme.typography.titleMedium, textAlign = TextAlign.Center)
}

@Composable
private fun BalanceContent(r: TripResult.Balance) {
    val s = EkTapThemeExt.status
    val card: Card? = r.result.card
    when {
        card == null -> ResultBadge(Mark.EXCLAMATION, s.warning, s.onStatus, 96.dp)
        card.blocked -> ResultBadge(Mark.CROSS, s.reject, s.onStatus, 96.dp)
        else -> ResultBadge(Mark.CHECK, s.boarded, s.onStatus, 96.dp)
    }
    if (card == null) {
        Headline(r.result.uid)
        Pill(stringResource(R.string.tag_unregistered), s.warningContainer, s.onWarningContainer)
        return
    }
    Headline(card.name ?: stringResource(R.string.unnamed_passenger))
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        TypePill(card.type, 0)
        if (card.blocked) Pill(stringResource(R.string.tag_blocked), s.rejectContainer, s.onRejectContainer)
    }
    Spacer(Modifier.height(4.dp))
    Text(
        formatRupees(card.balancePaisa),
        style = FareTextStyle.copy(fontSize = 56.sp, lineHeight = 60.sp),
        color = if (card.balancePaisa < 0) s.reject else MaterialTheme.colorScheme.onSurface,
    )
}

@Composable
private fun Headline(text: String, color: Color = MaterialTheme.colorScheme.onSurface) =
    Text(text, style = MaterialTheme.typography.headlineLarge, color = color, textAlign = TextAlign.Center)

@Composable
private fun LowBalance() {
    val s = EkTapThemeExt.status
    Pill(stringResource(R.string.low_balance_topup), s.warningContainer, s.onWarningContainer)
}

@Composable
fun passengerLabel(type: PassengerType): String = stringResource(
    when (type) {
        PassengerType.REGULAR -> R.string.passenger_regular
        PassengerType.STUDENT -> R.string.passenger_student
        PassengerType.SENIOR -> R.string.passenger_senior
        PassengerType.ANONYMOUS -> R.string.passenger_anonymous
    },
)

@Composable
private fun TypePill(type: PassengerType, discountPct: Int) {
    val label = passengerLabel(type)
    Pill(
        if (discountPct > 0) stringResource(R.string.discount_pill, label, discountPct) else label,
        MaterialTheme.colorScheme.secondaryContainer,
        MaterialTheme.colorScheme.onSecondaryContainer,
    )
}
