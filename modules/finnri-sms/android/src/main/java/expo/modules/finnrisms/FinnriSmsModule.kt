package expo.modules.finnrisms

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.provider.Telephony
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * B7 route A: the bank, card and UPI alert texts already on the phone, for the
 * review inbox (`lib/sms-auto-read.ts`). Plan: docs/sms-inbox/PLAN_2026-12-10.md.
 *
 * Read only, and only after the person turned it on and Android granted
 * READ_SMS. Everything happens on the phone: this hands texts to JS, which
 * reads them by rules into drafts; no text is sent anywhere from here.
 *
 * Personal texts never leave this function. A text is handed over only when
 *  - its sender is a business sender ID (TRAI DLT header such as `AX-HDFCBK`
 *    or `VM-SBIUPI-S`), never a phone number, and not a promotional (`-P`) one;
 *  - and its body carries an amount in rupees (₹, Rs, INR) or "debited by …";
 *  - and either the sender looks like a bank, card or UPI one, or the body says
 *    money moved (debited, credited, spent, …) on an account, card or UPI.
 * Everything else is skipped while the cursor walks past it, never stored.
 */
class FinnriSmsModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("FinnriSms")

    Function("canRead") {
      val context = appContext.reactContext ?: return@Function false
      granted(context)
    }

    // Newest first, at most `limit` texts received after `sinceMs`.
    AsyncFunction("readBankTexts") { sinceMs: Double, limit: Int ->
      val context = appContext.reactContext ?: return@AsyncFunction emptyList<Map<String, Any>>()
      if (!granted(context)) return@AsyncFunction emptyList<Map<String, Any>>()
      readBankTexts(context, sinceMs.toLong(), limit.coerceIn(1, MAX_TEXTS))
    }
  }

  private fun granted(context: Context) =
    context.checkSelfPermission(Manifest.permission.READ_SMS) ==
      PackageManager.PERMISSION_GRANTED

  private fun readBankTexts(context: Context, sinceMs: Long, limit: Int): List<Map<String, Any>> {
    val kept = ArrayList<Map<String, Any>>()
    val projection = arrayOf(Telephony.Sms.ADDRESS, Telephony.Sms.BODY, Telephony.Sms.DATE)
    val cursor =
      try {
        context.contentResolver.query(
          Telephony.Sms.Inbox.CONTENT_URI,
          projection,
          "${Telephony.Sms.DATE} > ?",
          arrayOf(sinceMs.toString()),
          "${Telephony.Sms.DATE} DESC",
        )
      } catch (_: SecurityException) {
        null
      } ?: return kept
    cursor.use {
      val addressAt = it.getColumnIndex(Telephony.Sms.ADDRESS)
      val bodyAt = it.getColumnIndex(Telephony.Sms.BODY)
      val dateAt = it.getColumnIndex(Telephony.Sms.DATE)
      if (addressAt < 0 || bodyAt < 0 || dateAt < 0) return kept
      var looked = 0
      while (it.moveToNext() && kept.size < limit && looked < MAX_LOOKED) {
        looked += 1
        val sender = it.getString(addressAt) ?: continue
        val body = it.getString(bodyAt) ?: continue
        if (!isBankText(sender, body)) continue
        kept.add(mapOf("sender" to sender, "body" to body, "at" to it.getLong(dateAt).toDouble()))
      }
    }
    return kept
  }

  companion object {
    /** Texts handed to JS in one read; the inbox holds 200 at most anyway. */
    private const val MAX_TEXTS = 500
    /** Rows walked in one read, bank or not, so a huge inbox can't stall a launch. */
    private const val MAX_LOOKED = 20_000

    /** `AX-HDFCBK`, `VM-SBIUPI-S`, `HDFCBK`: an optional route prefix, the header, a DLT suffix. */
    private val HEADER = Regex("^(?:[A-Z]{2}-)?([A-Z0-9]{3,11})(?:-([A-Z]))?$", RegexOption.IGNORE_CASE)

    /** Bank, card, wallet and UPI words found in DLT headers. */
    private val FINANCIAL_SENDER =
      Regex(
        "BANK|BNK|HDFC|ICICI|SBI|AXIS|KOTAK|KMB|YESB|IDFC|INDUS|PNB|BOB|BARODA|CANARA|CANBNK|" +
          "UNION|UBOI|IDBI|FEDBK|FEDBNK|FEDERL|RBL|AUBANK|AUSFB|BOI|INDBNK|IOB|CBOI|CENTBK|UCO|" +
          "PSB|SIB|KVB|CUB|EQUITAS|UJJIVN|DBS|HSBC|SCB|STANCB|CITI|AMEX|ONECRD|ONECARD|SLICE|" +
          "PAYTM|PYTM|PHONPE|PHONEPE|GPAY|BHIM|NPCI|UPI|AIRBNK|JIOPAY|MOBIKW|AMZPAY|CRED|CARD",
        RegexOption.IGNORE_CASE,
      )

    private val AMOUNT =
      Regex(
        "(?:₹|\\brs[.:]?|\\binr[.:]?)\\s*[0-9]|\\b(?:debited|credited)\\s+(?:by|with|for)\\s+[0-9]",
        RegexOption.IGNORE_CASE,
      )

    private val MONEY_MOVED =
      Regex(
        "\\b(?:debited|credited|spent|sent|received|paid|withdrawn|deposited|refunded|reversed|purchase|txn)\\b",
        RegexOption.IGNORE_CASE,
      )

    private val ACCOUNT_WORDS =
      Regex("\\b(?:a/?c|acct|account|card|upi|vpa|ref|neft|imps|rtgs|bank)\\b", RegexOption.IGNORE_CASE)

    fun isBankText(sender: String, body: String): Boolean {
      val header = HEADER.matchEntire(sender.trim()) ?: return false
      val root = header.groupValues[1]
      // A header has letters; a sender of digits is a person or a short code.
      if (root.none { it.isLetter() }) return false
      // TRAI's suffixes: -P promotional, -S service, -T transactional, -G government.
      if (header.groupValues[2].equals("P", ignoreCase = true)) return false
      if (!AMOUNT.containsMatchIn(body)) return false
      if (FINANCIAL_SENDER.containsMatchIn(root)) return true
      return MONEY_MOVED.containsMatchIn(body) && ACCOUNT_WORDS.containsMatchIn(body)
    }
  }
}
