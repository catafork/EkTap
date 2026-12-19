package np.ektap.customer

import org.junit.Assert.assertEquals
import org.junit.Test

class FormatTest {
    @Test
    fun rupeesFromPaisa() {
        assertEquals("Rs 0", rupees(0))
        assertEquals("Rs 200", rupees(20_000))
        assertEquals("Rs 1,234.50", rupees(123_450))
        assertEquals("Rs 23.10", rupees(2_310))
        assertEquals("Rs 1,00,000", rupees(10_000_000))
        assertEquals("Rs 12,34,567", rupees(123_456_700))
    }

    @Test
    fun cardNumberInGroupsOfFour() {
        assertEquals("04DE 0000 0000 0001", cardNumber("04DE000000000001"))
        assertEquals("04A1 B2", cardNumber("04A1B2"))
    }
}
