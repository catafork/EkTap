package np.ektap.conductor.domain

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class TapProcessorTest {
    private var ids = 0
    private val processor = TapProcessor { "id-${++ids}" }
    private val now = 1_750_000_000_000L
    private val here = Position(lat = 27.7, lng = 85.3, odometerKm = 10.0, hasFix = true)

    private fun card(balance: Long = 20000, type: PassengerType = PassengerType.REGULAR, blocked: Boolean = false) =
        Card("04A1B2C3", type, "Sita", balance, blocked, "2025-01-01T00:00:00Z")

    private fun state(
        card: Card? = card(),
        ride: OpenRide? = null,
        lastTap: Long? = null,
        unsynced: Int = 0,
    ) = TapState(card, ride, lastTap, unsynced, "trip-1", "Ratnapark", FareTable.DEFAULT, Rules.DEFAULT)

    private fun ride(odo: Double, type: PassengerType = PassengerType.REGULAR) =
        OpenRide("04A1B2C3", "trip-1", type, now - 600_000, odo, 27.69, 85.31, "Kalanki")

    @Test fun sameCardWithinDebounceIsIgnored() {
        assertEquals(TapOutcome.Ignored, processor.tap("04A1B2C3", here, now, state(lastTap = now - 4_999)))
    }

    @Test fun afterDebounceWindowTapCounts() {
        assertTrue(processor.tap("04A1B2C3", here, now, state(lastTap = now - 5_000)) is TapOutcome.Boarded)
    }

    @Test fun unknownCardIsUnregistered() {
        val out = processor.tap("FFFF", here, now, state(card = null))
        assertEquals(RejectReason.UNREGISTERED, (out as TapOutcome.Rejected).reason)
    }

    @Test fun blockedCardIsRejected() {
        val out = processor.tap("04A1B2C3", here, now, state(card = card(blocked = true)))
        assertEquals(RejectReason.BLOCKED, (out as TapOutcome.Rejected).reason)
    }

    @Test fun lowBalanceBeyondNegativeLimitIsRejected() {
        // -3001 - 2000 = -5001 < -5000
        val out = processor.tap("04A1B2C3", here, now, state(card = card(balance = -3001)))
        assertEquals(RejectReason.LOW_BALANCE, (out as TapOutcome.Rejected).reason)
    }

    @Test fun balanceExactlyAtNegativeLimitBoards() {
        val out = processor.tap("04A1B2C3", here, now, state(card = card(balance = -3000)))
        assertTrue(out is TapOutcome.Boarded)
        assertTrue((out as TapOutcome.Boarded).lowBalance)
    }

    @Test fun offlineCapRejects() {
        val out = processor.tap("04A1B2C3", here, now, state(unsynced = 4))
        assertEquals(RejectReason.OFFLINE_CAP, (out as TapOutcome.Rejected).reason)
    }

    @Test fun boardOpensRideAtOdometerWithOnEvent() {
        val out = processor.tap("04A1B2C3", here, now, state(unsynced = 3)) as TapOutcome.Boarded
        assertEquals(10.0, out.ride.odometerKm, 0.0)
        assertEquals("Ratnapark", out.ride.stopName)
        assertEquals(EventType.ON, out.event.type)
        assertEquals("trip-1", out.event.tripClientId)
        assertNull(out.event.farePaisa)
        assertFalse(out.lowBalance)
    }

    @Test fun boardWarnsWhenBalanceBelowMaxFare() {
        val out = processor.tap("04A1B2C3", here, now, state(card = card(balance = 4999))) as TapOutcome.Boarded
        assertTrue(out.lowBalance)
    }

    @Test fun tapOffChargesDistanceFareAndDeductsBalance() {
        val out = processor.tap("04A1B2C3", here, now, state(ride = ride(odo = 2.0))) as TapOutcome.Paid
        assertEquals(8.0, out.km, 1e-9)
        assertEquals(2500L, out.farePaisa)
        assertEquals(17500L, out.card.balancePaisa)
        assertEquals(EventType.OFF, out.event.type)
        assertEquals(2500L, out.event.farePaisa)
        assertFalse(out.lowBalance)
    }

    @Test fun tapOffAppliesDiscountFromBoardingType() {
        val out = processor.tap("04A1B2C3", here, now, state(ride = ride(odo = 2.0, type = PassengerType.STUDENT))) as TapOutcome.Paid
        assertEquals(1400L, out.farePaisa)
        assertEquals(45, out.discountPct)
    }

    @Test fun tapOffWithOdometerGoingBackwardsChargesMinimum() {
        val out = processor.tap("04A1B2C3", here, now, state(ride = ride(odo = 50.0))) as TapOutcome.Paid
        assertEquals(0.0, out.km, 0.0)
        assertEquals(2000L, out.farePaisa)
    }

    @Test fun tapOffIntoNegativeBalanceWarns() {
        val out = processor.tap("04A1B2C3", here, now, state(card = card(balance = 1000), ride = ride(2.0))) as TapOutcome.Paid
        assertEquals(-1500L, out.card.balancePaisa)
        assertTrue(out.lowBalance)
    }

    @Test fun tapOffOnBlockedCardStillCharges() {
        val out = processor.tap("04A1B2C3", here, now, state(card = card(blocked = true), ride = ride(2.0)))
        assertTrue(out is TapOutcome.Paid)
    }

    @Test fun endTripClosesEveryRideWithEndEvents() {
        val a = ride(odo = 2.0)
        val b = a.copy(cardUid = "B", odometerKm = 9.5, passengerType = PassengerType.SENIOR)
        val cards = mapOf("04A1B2C3" to card(), "B" to card().copy(uid = "B", balancePaisa = 500))
        val closed = processor.endTrip(listOf(a, b), cards, here, now, FareTable.DEFAULT)
        assertEquals(2, closed.size)
        assertTrue(closed.all { it.event.type == EventType.END })
        assertEquals(2500L, closed[0].farePaisa)
        assertEquals(1000L, closed[1].farePaisa)
        assertEquals(-500L, closed[1].card!!.balancePaisa)
        assertEquals(10.0, closed[1].event.odometerKm, 0.0)
    }

    @Test fun nearestStopWithinRange() {
        val stops = listOf(
            Stop("1", 1, "Kalanki", null, 27.6933, 85.2810, 0.0),
            Stop("2", 2, "Ratnapark", null, 27.7060, 85.3150, 4.0),
        )
        assertEquals("Ratnapark", StopLocator.nearest(stops, 27.7050, 85.3140)?.name)
        assertNull(StopLocator.nearest(stops, 27.80, 85.50))
        assertNull(StopLocator.nearest(stops, null, null))
    }
}
