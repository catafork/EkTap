package np.ektap.conductor.nfc

import android.app.Activity
import android.content.Context
import android.nfc.NfcAdapter
import android.os.Bundle

/** Reader mode: reads the tag UID only. Enabled only while the Trip screen is resumed. */
object NfcReader {
    private const val FLAGS = NfcAdapter.FLAG_READER_NFC_A or
        NfcAdapter.FLAG_READER_NFC_B or
        NfcAdapter.FLAG_READER_NFC_F or
        NfcAdapter.FLAG_READER_NFC_V or
        NfcAdapter.FLAG_READER_SKIP_NDEF_CHECK or
        NfcAdapter.FLAG_READER_NO_PLATFORM_SOUNDS

    fun adapter(context: Context): NfcAdapter? = NfcAdapter.getDefaultAdapter(context)

    fun enable(activity: Activity, onUid: (String) -> Unit) {
        adapter(activity)?.enableReaderMode(activity, { tag -> onUid(toHex(tag.id)) }, FLAGS, Bundle())
    }

    fun disable(activity: Activity) {
        adapter(activity)?.disableReaderMode(activity)
    }

    fun toHex(bytes: ByteArray): String = bytes.joinToString("") { "%02X".format(it) }
}
