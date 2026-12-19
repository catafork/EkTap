package np.ektap.conductor.data.net

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class EkTapApiTest {
    @Test fun localHostsAllowCleartext() {
        listOf("localhost", "127.0.0.1", "10.0.2.2", "172.16.0.5", "172.31.255.1", "192.168.1.20", "::1").forEach {
            assertTrue(it, EkTapApi.isLocalHost(it))
        }
    }

    @Test fun publicHostsDoNot() {
        listOf("ektap.np", "8.8.8.8", "172.32.0.1", "192.169.1.1", "10.0.0", "1.2.3.4.5").forEach {
            assertFalse(it, EkTapApi.isLocalHost(it))
        }
    }

    @Test fun baseUrlIsNormalized() {
        assertEquals("http://127.0.0.1:3000/", EkTapApi.normalizeBaseUrl(" 127.0.0.1:3000 "))
        assertEquals("https://api.ektap.np/", EkTapApi.normalizeBaseUrl("https://api.ektap.np/"))
        assertEquals("https://ektap-two.vercel.app/api/", EkTapApi.normalizeBaseUrl(""))
        assertEquals("https://ektap-two.vercel.app/api/", EkTapApi.normalizeBaseUrl("ektap-two.vercel.app/api"))
        assertEquals("http://192.168.1.20:3001/api/", EkTapApi.normalizeBaseUrl("192.168.1.20:3001/api"))
    }
}
