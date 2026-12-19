package np.ektap.conductor.domain

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test

class OdometerTest {
    // ~0.001 deg latitude ≈ 111 m
    private fun fix(lat: Double, t: Long, acc: Float = 5f) = Fix(lat, 85.3, acc, t * 1000)

    @Test fun accumulatesDistance() {
        val o = Odometer()
        o.accept(fix(27.700, 0))
        o.accept(fix(27.701, 10))
        o.accept(fix(27.702, 20))
        assertEquals(0.222, o.km, 0.002)
    }

    @Test fun ignoresInaccurateFixes() {
        val o = Odometer()
        o.accept(fix(27.700, 0))
        assertFalse(o.accept(fix(27.710, 60, acc = 80f)))
        assertEquals(0.0, o.km, 0.0)
    }

    @Test fun ignoresImpossibleJump() {
        val o = Odometer()
        o.accept(fix(27.700, 0))
        assertFalse(o.accept(fix(27.800, 2))) // 11 km in 2 s
        assertEquals(0.0, o.km, 0.0)
    }

    @Test fun ignoresJitterButKeepsSlowProgress() {
        val o = Odometer()
        o.accept(fix(27.70000, 0))
        o.accept(fix(27.70005, 2)) // ~5.5 m: jitter, not counted yet
        assertEquals(0.0, o.km, 0.0)
        o.accept(fix(27.70010, 4)) // ~11 m from anchor: counted
        assertEquals(0.011, o.km, 0.001)
    }

    @Test fun reanchorsAfterRunOfBadFixes() {
        val o = Odometer()
        o.accept(fix(27.800, 0)) // bad first fix far away
        repeat(Odometer.REANCHOR_AFTER) { o.accept(fix(27.700, 1L + it)) }
        o.accept(fix(27.701, 20))
        assertEquals(0.111, o.km, 0.002)
    }
}
