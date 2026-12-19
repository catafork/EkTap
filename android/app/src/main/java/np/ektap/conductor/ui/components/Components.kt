package np.ektap.conductor.ui.components

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.scale
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathMeasure
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay

/** Full-width tonal banner with an optional action. */
@Composable
fun Banner(
    icon: ImageVector,
    text: String,
    container: Color,
    content: Color,
    modifier: Modifier = Modifier,
    action: String? = null,
    onAction: () -> Unit = {},
) {
    Surface(color = container, contentColor = content, shape = MaterialTheme.shapes.large, modifier = modifier.fillMaxWidth()) {
        Row(
            modifier = Modifier.padding(start = 16.dp, end = 8.dp, top = 12.dp, bottom = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Icon(icon, contentDescription = null)
            Text(text, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
            if (action != null) TextButton(onClick = onAction) { Text(action, color = content) }
        }
    }
}

@Composable
fun Pill(text: String, container: Color, content: Color, modifier: Modifier = Modifier) {
    Surface(color = container, contentColor = content, shape = CircleShape, modifier = modifier) {
        Text(text, style = MaterialTheme.typography.labelLarge, modifier = Modifier.padding(horizontal = 14.dp, vertical = 6.dp))
    }
}

enum class Mark { CHECK, CROSS, EXCLAMATION }

// Strokes in a unit box; each is drawn after the previous one finishes.
private val markStrokes = mapOf(
    Mark.CHECK to listOf(listOf(Offset(0.28f, 0.52f), Offset(0.44f, 0.67f), Offset(0.73f, 0.36f))),
    Mark.CROSS to listOf(
        listOf(Offset(0.34f, 0.34f), Offset(0.66f, 0.66f)),
        listOf(Offset(0.66f, 0.34f), Offset(0.34f, 0.66f)),
    ),
    Mark.EXCLAMATION to listOf(
        listOf(Offset(0.5f, 0.26f), Offset(0.5f, 0.56f)),
        listOf(Offset(0.5f, 0.72f), Offset(0.5f, 0.7201f)),
    ),
)

/** Circle springs in, then the mark draws itself stroke by stroke. */
@Composable
fun ResultBadge(mark: Mark, color: Color, markColor: Color, size: Dp = 128.dp) {
    val scale = remember { Animatable(0.4f) }
    val progress = remember { Animatable(0f) }
    LaunchedEffect(Unit) {
        scale.animateTo(1f, spring(dampingRatio = Spring.DampingRatioMediumBouncy, stiffness = Spring.StiffnessMediumLow))
    }
    LaunchedEffect(Unit) {
        delay(120)
        progress.animateTo(1f, tween(durationMillis = 520, easing = FastOutSlowInEasing))
    }
    val strokes = markStrokes.getValue(mark)
    Canvas(Modifier.size(size).scale(scale.value)) {
        drawCircle(color)
        val w = this.size.width
        val share = 1f / strokes.size
        val measure = PathMeasure()
        strokes.forEachIndexed { i, points ->
            val local = ((progress.value - i * share) / share).coerceIn(0f, 1f)
            if (local <= 0f) return@forEachIndexed
            val full = Path().apply {
                moveTo(points[0].x * w, points[0].y * w)
                points.drop(1).forEach { lineTo(it.x * w, it.y * w) }
            }
            measure.setPath(full, false)
            val part = Path()
            measure.getSegment(0f, measure.length * local, part, true)
            drawPath(part, markColor, style = Stroke(width = w * 0.085f, cap = StrokeCap.Round, join = StrokeJoin.Round))
        }
    }
}

/** Idle state: concentric rings pulse out from the tap icon. */
@Composable
fun TapPulse(icon: ImageVector, modifier: Modifier = Modifier, size: Dp = 240.dp) {
    val ringColor = MaterialTheme.colorScheme.primary
    val transition = rememberInfiniteTransition(label = "pulse")
    val t by transition.animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(tween(2400, easing = LinearEasing), RepeatMode.Restart),
        label = "t",
    )
    val breathe by transition.animateFloat(
        initialValue = 0.96f,
        targetValue = 1.04f,
        animationSpec = infiniteRepeatable(tween(1200, easing = FastOutSlowInEasing), RepeatMode.Reverse),
        label = "breathe",
    )
    Box(modifier.size(size), contentAlignment = Alignment.Center) {
        Canvas(Modifier.size(size)) {
            val maxR = this.size.minDimension / 2
            repeat(RINGS) { i ->
                val p = (t + i.toFloat() / RINGS) % 1f
                drawCircle(
                    color = ringColor.copy(alpha = 0.28f * (1f - p)),
                    radius = maxR * (0.38f + 0.62f * p),
                    style = Stroke(width = 3.dp.toPx()),
                )
            }
        }
        Surface(
            shape = CircleShape,
            color = MaterialTheme.colorScheme.primaryContainer,
            contentColor = MaterialTheme.colorScheme.onPrimaryContainer,
            modifier = Modifier.size(size * 0.38f).scale(breathe),
        ) {
            Box(contentAlignment = Alignment.Center) { Icon(icon, contentDescription = null, modifier = Modifier.size(size * 0.17f)) }
        }
    }
}

private const val RINGS = 3
