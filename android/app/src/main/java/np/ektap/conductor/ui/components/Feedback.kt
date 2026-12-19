package np.ektap.conductor.ui.components

import android.media.AudioManager
import android.media.ToneGenerator
import android.os.Build
import android.view.HapticFeedbackConstants
import android.view.View
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalView

enum class FeedbackKind { OK, WARNING, REJECT }

/** Tone + haptic for each tap result, so the conductor does not have to look at the screen. */
class Feedback(private val view: View) {
    private val tone = runCatching { ToneGenerator(AudioManager.STREAM_NOTIFICATION, VOLUME) }.getOrNull()

    fun play(kind: FeedbackKind) {
        val (toneType, haptic) = when (kind) {
            FeedbackKind.OK -> ToneGenerator.TONE_PROP_ACK to confirm()
            FeedbackKind.WARNING -> ToneGenerator.TONE_PROP_BEEP2 to confirm()
            FeedbackKind.REJECT -> ToneGenerator.TONE_PROP_NACK to reject()
        }
        tone?.startTone(toneType, TONE_MS)
        view.performHapticFeedback(haptic)
    }

    private fun confirm() =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) HapticFeedbackConstants.CONFIRM else HapticFeedbackConstants.VIRTUAL_KEY

    private fun reject() =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) HapticFeedbackConstants.REJECT else HapticFeedbackConstants.LONG_PRESS

    fun release() {
        tone?.release()
    }

    private companion object {
        const val VOLUME = 90
        const val TONE_MS = 220
    }
}

@Composable
fun rememberFeedback(): Feedback {
    val view = LocalView.current
    val feedback = remember(view) { Feedback(view) }
    DisposableEffect(feedback) { onDispose { feedback.release() } }
    return feedback
}
