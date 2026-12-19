package np.ektap.customer.nfc

import android.app.Activity
import android.content.Context
import android.nfc.NfcAdapter
import android.os.Bundle

/**
 * Reads a card's built-in id (its UID) and nothing else. Nothing is written to the card:
 * the balance lives on the server, under that id.
 */
object CardReader {
    private const val FLAGS = NfcAdapter.FLAG_READER_NFC_A or
        NfcAdapter.FLAG_READER_NFC_B or
        NfcAdapter.FLAG_READER_NFC_F or
        NfcAdapter.FLAG_READER_NFC_V or
        NfcAdapter.FLAG_READER_SKIP_NDEF_CHECK

    enum class State { MISSING, OFF, ON }

    fun state(context: Context): State {
        val adapter = NfcAdapter.getDefaultAdapter(context) ?: return State.MISSING
        return if (adapter.isEnabled) State.ON else State.OFF
    }

    fun enable(activity: Activity, onId: (String) -> Unit) {
        NfcAdapter.getDefaultAdapter(activity)
            ?.enableReaderMode(activity, { tag -> onId(toHex(tag.id)) }, FLAGS, Bundle())
    }

    fun disable(activity: Activity) {
        NfcAdapter.getDefaultAdapter(activity)?.disableReaderMode(activity)
    }

    /** Uppercase hex without separators, the form card numbers are stored in. */
    fun toHex(bytes: ByteArray): String = bytes.joinToString("") { "%02X".format(it) }
}
