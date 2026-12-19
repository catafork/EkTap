package np.ektap.conductor.domain

/** Money is integer paisa everywhere. Rs 1 = 100 paisa. Convert only when displaying. */
const val PAISA_PER_RUPEE = 100L

/** "Rs 45", "Rs 45.50", "-Rs 12". */
fun formatRupees(paisa: Long): String {
    val sign = if (paisa < 0) "-" else ""
    val abs = kotlin.math.abs(paisa)
    val rupees = abs / PAISA_PER_RUPEE
    val rest = abs % PAISA_PER_RUPEE
    return if (rest == 0L) "${sign}Rs $rupees" else "${sign}Rs $rupees.${rest.toString().padStart(2, '0')}"
}

/** "4.2" style kilometre figure with one decimal. */
fun formatKm(km: Double): String = String.format(java.util.Locale.US, "%.1f", km)
