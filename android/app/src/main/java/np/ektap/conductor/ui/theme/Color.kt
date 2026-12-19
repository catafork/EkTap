package np.ektap.conductor.ui.theme

import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color

// Google palette. Dynamic color is off on purpose: status colours must mean the same on every phone.
val LightColors = lightColorScheme(
    primary = Color(0xFF1A73E8),
    onPrimary = Color(0xFFFFFFFF),
    primaryContainer = Color(0xFFD3E3FD),
    onPrimaryContainer = Color(0xFF041E49),
    inversePrimary = Color(0xFFA8C7FA),
    secondary = Color(0xFF5F6368),
    onSecondary = Color(0xFFFFFFFF),
    secondaryContainer = Color(0xFFE8EAED),
    onSecondaryContainer = Color(0xFF202124),
    tertiary = Color(0xFF1E8E3E),
    onTertiary = Color(0xFFFFFFFF),
    tertiaryContainer = Color(0xFFCEEAD6),
    onTertiaryContainer = Color(0xFF0D652D),
    error = Color(0xFFD93025),
    onError = Color(0xFFFFFFFF),
    errorContainer = Color(0xFFFCE8E6),
    onErrorContainer = Color(0xFF8C1D18),
    background = Color(0xFFFFFFFF),
    onBackground = Color(0xFF202124),
    surface = Color(0xFFFFFFFF),
    onSurface = Color(0xFF202124),
    surfaceVariant = Color(0xFFE8EAED),
    onSurfaceVariant = Color(0xFF5F6368),
    surfaceTint = Color(0xFF1A73E8),
    inverseSurface = Color(0xFF303134),
    inverseOnSurface = Color(0xFFF1F3F4),
    outline = Color(0xFF80868B),
    outlineVariant = Color(0xFFDADCE0),
    scrim = Color(0xFF000000),
    surfaceBright = Color(0xFFFFFFFF),
    surfaceDim = Color(0xFFDADCE0),
    surfaceContainerLowest = Color(0xFFFFFFFF),
    surfaceContainerLow = Color(0xFFF8F9FA),
    surfaceContainer = Color(0xFFF1F3F4),
    surfaceContainerHigh = Color(0xFFE8EAED),
    surfaceContainerHighest = Color(0xFFE3E3E3),
)

val DarkColors = darkColorScheme(
    primary = Color(0xFFA8C7FA),
    onPrimary = Color(0xFF062E6F),
    primaryContainer = Color(0xFF0842A0),
    onPrimaryContainer = Color(0xFFD3E3FD),
    inversePrimary = Color(0xFF1A73E8),
    secondary = Color(0xFFBDC1C6),
    onSecondary = Color(0xFF303134),
    secondaryContainer = Color(0xFF3C4043),
    onSecondaryContainer = Color(0xFFE8EAED),
    tertiary = Color(0xFF6DD58C),
    onTertiary = Color(0xFF0A3818),
    tertiaryContainer = Color(0xFF0F5223),
    onTertiaryContainer = Color(0xFFC4EED0),
    error = Color(0xFFF2B8B5),
    onError = Color(0xFF601410),
    errorContainer = Color(0xFF8C1D18),
    onErrorContainer = Color(0xFFF9DEDC),
    background = Color(0xFF131314),
    onBackground = Color(0xFFE3E3E3),
    surface = Color(0xFF131314),
    onSurface = Color(0xFFE3E3E3),
    surfaceVariant = Color(0xFF444746),
    onSurfaceVariant = Color(0xFFC4C7C5),
    surfaceTint = Color(0xFFA8C7FA),
    inverseSurface = Color(0xFFE3E3E3),
    inverseOnSurface = Color(0xFF303030),
    outline = Color(0xFF8E918F),
    outlineVariant = Color(0xFF444746),
    scrim = Color(0xFF000000),
    surfaceBright = Color(0xFF37393B),
    surfaceDim = Color(0xFF131314),
    surfaceContainerLowest = Color(0xFF0E0E0E),
    surfaceContainerLow = Color(0xFF1B1B1B),
    surfaceContainer = Color(0xFF1E1F20),
    surfaceContainerHigh = Color(0xFF282A2C),
    surfaceContainerHighest = Color(0xFF333537),
)

/** Fixed meanings: green = paid, blue = boarded, yellow = warning, red = rejected. */
@Immutable
data class StatusColors(
    val success: Color,
    val successContainer: Color,
    val onSuccessContainer: Color,
    val boarded: Color,
    val boardedContainer: Color,
    val onBoardedContainer: Color,
    val warning: Color,
    val warningContainer: Color,
    val onWarningContainer: Color,
    val reject: Color,
    val rejectContainer: Color,
    val onRejectContainer: Color,
    /** Drawn on top of the solid status colours (the badge marks). */
    val onStatus: Color,
)

val LightStatusColors = StatusColors(
    success = Color(0xFF1E8E3E),
    successContainer = Color(0xFFCEEAD6),
    onSuccessContainer = Color(0xFF0D652D),
    boarded = Color(0xFF1A73E8),
    boardedContainer = Color(0xFFD3E3FD),
    onBoardedContainer = Color(0xFF041E49),
    warning = Color(0xFFF9AB00),
    warningContainer = Color(0xFFFEF7E0),
    onWarningContainer = Color(0xFF7A4F01),
    reject = Color(0xFFD93025),
    rejectContainer = Color(0xFFFCE8E6),
    onRejectContainer = Color(0xFF8C1D18),
    onStatus = Color(0xFFFFFFFF),
)

val DarkStatusColors = StatusColors(
    success = Color(0xFF6DD58C),
    successContainer = Color(0xFF0F5223),
    onSuccessContainer = Color(0xFFC4EED0),
    boarded = Color(0xFFA8C7FA),
    boardedContainer = Color(0xFF0842A0),
    onBoardedContainer = Color(0xFFD3E3FD),
    warning = Color(0xFFFDD663),
    warningContainer = Color(0xFF4A3800),
    onWarningContainer = Color(0xFFFEF7E0),
    reject = Color(0xFFF28B82),
    rejectContainer = Color(0xFF8C1D18),
    onRejectContainer = Color(0xFFF9DEDC),
    onStatus = Color(0xFF131314),
)

val LocalStatusColors = staticCompositionLocalOf { LightStatusColors }
