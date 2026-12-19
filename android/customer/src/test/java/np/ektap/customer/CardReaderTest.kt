package np.ektap.customer

import np.ektap.customer.nfc.CardReader
import org.junit.Assert.assertEquals
import org.junit.Test

class CardReaderTest {
    @Test
    fun cardIdIsUppercaseHex() {
        val bytes = byteArrayOf(0x04, 0xDE.toByte(), 0x00, 0x00, 0x00, 0x00, 0x00, 0x01)
        assertEquals("04DE000000000001", CardReader.toHex(bytes))
    }
}
