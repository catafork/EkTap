package np.ektap.conductor.ui.theme

import androidx.compose.material3.Typography
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.googlefonts.Font
import androidx.compose.ui.text.googlefonts.GoogleFont
import androidx.compose.ui.unit.sp
import np.ektap.conductor.R

private val provider = GoogleFont.Provider(
    providerAuthority = "com.google.android.gms.fonts",
    providerPackage = "com.google.android.gms",
    certificates = R.array.com_google_android_gms_fonts_certs,
)

private val weights = listOf(FontWeight.Normal, FontWeight.Medium, FontWeight.SemiBold, FontWeight.Bold)

// Google Sans Flex first; Roboto Flex if the provider does not serve it; the system font if offline on first run.
private val GoogleSans = FontFamily(
    weights.map { Font(GoogleFont("Google Sans Flex"), provider, it) } +
        weights.map { Font(GoogleFont("Roboto Flex"), provider, it) },
)

private val base = Typography()

private fun TextStyle.g(weight: FontWeight? = null, tracking: Float? = null) = copy(
    fontFamily = GoogleSans,
    fontWeight = weight ?: fontWeight,
    letterSpacing = tracking?.sp ?: letterSpacing,
)

val EkTapTypography = Typography(
    displayLarge = base.displayLarge.g(FontWeight.SemiBold, -1.5f),
    displayMedium = base.displayMedium.g(FontWeight.SemiBold, -1f),
    displaySmall = base.displaySmall.g(FontWeight.SemiBold, -0.5f),
    headlineLarge = base.headlineLarge.g(FontWeight.SemiBold, -0.5f),
    headlineMedium = base.headlineMedium.g(FontWeight.SemiBold, -0.25f),
    headlineSmall = base.headlineSmall.g(FontWeight.Medium),
    titleLarge = base.titleLarge.g(FontWeight.Medium),
    titleMedium = base.titleMedium.g(FontWeight.Medium),
    titleSmall = base.titleSmall.g(FontWeight.Medium),
    bodyLarge = base.bodyLarge.g(),
    bodyMedium = base.bodyMedium.g(),
    bodySmall = base.bodySmall.g(),
    labelLarge = base.labelLarge.g(FontWeight.Medium, 0f),
    labelMedium = base.labelMedium.g(FontWeight.Medium, 0f),
    labelSmall = base.labelSmall.g(FontWeight.Medium, 0f),
)

/** The fare figure: readable at arm's length in a moving bus. */
val FareTextStyle = TextStyle(
    fontFamily = GoogleSans,
    fontWeight = FontWeight.Bold,
    fontSize = 72.sp,
    lineHeight = 76.sp,
    letterSpacing = (-2).sp,
)
