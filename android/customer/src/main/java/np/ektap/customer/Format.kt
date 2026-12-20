package np.ektap.customer

import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

private val time = DateTimeFormatter.ofPattern("h:mm a", Locale.ENGLISH)
private val day = DateTimeFormatter.ofPattern("d MMM", Locale.ENGLISH)
private val dayWithYear = DateTimeFormatter.ofPattern("d MMM yyyy", Locale.ENGLISH)

/** Paisa to "Rs 1,234.50" (or "Rs 200" for whole rupees). Money stays in paisa until this point. */
fun rupees(paisa: Long): String {
    val whole = indianGrouping(paisa / 100)
    val rest = Math.abs(paisa % 100)
    return if (rest == 0L) "Rs $whole" else "Rs $whole.${rest.toString().padStart(2, '0')}"
}

/** 100000 to "1,00,000", as the website's en-IN format: the last three digits, then pairs. */
private fun indianGrouping(rupees: Long): String {
    val digits = Math.abs(rupees).toString()
    if (digits.length <= 3) return (if (rupees < 0) "-" else "") + digits
    val head = digits.dropLast(3).reversed().chunked(2).joinToString(",").reversed()
    return (if (rupees < 0) "-" else "") + head + "," + digits.takeLast(3)
}

/** "04DE000000000001" to "04DE 0000 0000 0001". */
fun cardNumber(number: String): String = number.chunked(4).joinToString(" ")

fun timeText(iso: String): String = time.format(Instant.parse(iso).atZone(ZoneId.systemDefault()))

/** The day a server timestamp falls on, as an activity heading: "Today", "Yesterday", "12 Dec", "3 Jan 2025". */
fun dayText(iso: String, today: LocalDate = LocalDate.now(), zone: ZoneId = ZoneId.systemDefault()): String {
    val date = Instant.parse(iso).atZone(zone).toLocalDate()
    return when {
        date == today -> "Today"
        date == today.minusDays(1) -> "Yesterday"
        date.year == today.year -> day.format(date)
        else -> dayWithYear.format(date)
    }
}

fun tierName(tier: String): String = when (tier) {
    "STUDENT" -> "Student"
    "SENIOR" -> "Senior"
    else -> "Regular"
}
