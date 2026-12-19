package np.ektap.customer

import np.ektap.customer.data.Pkce
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Test

class PkceTest {
    @Test
    fun challengeMatchesTheRfc7636Example() {
        assertEquals(
            "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
            Pkce.challengeFor("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"),
        )
    }

    @Test
    fun eachSignInGetsItsOwnVerifier() {
        val pkce = Pkce.create()
        assertEquals(Pkce.challengeFor(pkce.verifier), pkce.challenge)
        assertNotEquals(pkce.verifier, Pkce.create().verifier)
    }
}
