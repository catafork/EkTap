package np.ektap.conductor.domain

import org.junit.Assert.assertEquals
import org.junit.Test

class FareCalculatorTest {
    private val table = FareTable.DEFAULT

    @Test fun zeroKmPaysFirstSlab() = assertEquals(2000L, table.fare(0.0, PassengerType.REGULAR))

    @Test fun slabBoundariesAreInclusive() {
        assertEquals(2000L, table.baseFare(5.0))
        assertEquals(2500L, table.baseFare(5.01))
        assertEquals(2500L, table.baseFare(10.0))
        assertEquals(5000L, table.baseFare(35.0))
    }

    @Test fun beyondLastSlabUsesLastSlab() = assertEquals(5000L, table.baseFare(120.0))

    @Test fun negativeKmStillPaysMinimum() = assertEquals(2000L, table.baseFare(-3.0))

    @Test fun unsortedSlabsStillWork() {
        val t = table.copy(slabs = table.slabs.reversed())
        assertEquals(2500L, t.baseFare(7.0))
    }

    @Test fun studentDiscountRoundsHalfUpToRupee() {
        // 2000 * 55% = 1100 → Rs 11
        assertEquals(1100L, table.fare(1.0, PassengerType.STUDENT))
        // 2500 * 55% = 1375 → Rs 13.75 → Rs 14
        assertEquals(1400L, table.fare(8.0, PassengerType.STUDENT))
        // 4500 * 55% = 2475 → Rs 25
        assertEquals(2500L, table.fare(28.0, PassengerType.STUDENT))
    }

    @Test fun seniorDiscount() {
        assertEquals(1000L, table.fare(2.0, PassengerType.SENIOR))
        // 2500 * 50% = 1250 → Rs 12.50 → half up → Rs 13
        assertEquals(1300L, table.fare(9.0, PassengerType.SENIOR))
    }

    @Test fun regularAndAnonymousPayFull() {
        assertEquals(4500L, table.fare(27.0, PassengerType.REGULAR))
        assertEquals(4500L, table.fare(27.0, PassengerType.ANONYMOUS))
    }

    @Test fun discountFormula() {
        assertEquals(1300L, FareTable.discounted(2550, 50)) // 12.75 → 13
        assertEquals(1200L, FareTable.discounted(2449, 50)) // 12.245 → 12
        assertEquals(2000L, FareTable.discounted(2000, 0))
    }

    @Test fun minAndMaxFare() {
        assertEquals(2000L, table.minFare(PassengerType.REGULAR))
        assertEquals(5000L, table.maxFare(PassengerType.REGULAR))
        assertEquals(2800L, table.maxFare(PassengerType.STUDENT)) // 5000*55% = 2750 → 28
    }

    @Test fun rupeeFormatting() {
        assertEquals("Rs 45", formatRupees(4500))
        assertEquals("Rs 45.50", formatRupees(4550))
        assertEquals("Rs 0.05", formatRupees(5))
        assertEquals("-Rs 12", formatRupees(-1200))
    }
}
