package com.finnri.app

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle

/**
 * "Share → Finnri" for a bank text (B7 route C, `docs/sms-inbox`).
 *
 * In the messages app the person long-presses an alert, taps Share and picks
 * Finnri. This activity never shows anything: it keeps the text in the app's
 * private preferences and opens the inbox (`finnri://sms-inbox`, by the
 * package-name scheme every variant has), where `lib/shared-text.ts` takes it
 * exactly once and reads it as if it had been pasted.
 *
 * The text is never put in the link: a URL can end up in logs and in the
 * router's state, and a text is only ever read on the phone. The app has
 * `allowBackup` off, so the preferences file does not leave the phone either.
 * No SMS permission is involved: the messages app hands over the one text.
 *
 * The preferences file and keys are read back by `FinnriThemeModule`
 * (`takeSharedText`); keep the two in step.
 */
class FinnriShareActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    // A recreated share (rotation, process restore) was already handled.
    // Any app can send to this activity: a malformed extras bundle must end
    // the share, not crash Finnri.
    if (savedInstanceState == null) {
      try {
        receive(intent)
      } catch (_: RuntimeException) {
      }
    }
    finish()
  }

  private fun receive(intent: Intent?) {
    if (intent?.action != Intent.ACTION_SEND) return
    if (intent.type?.startsWith("text/") != true) return
    val text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString()?.trim()
    if (text.isNullOrEmpty()) return
    keep(this, text)
    startActivity(Intent(this, MainActivity::class.java).apply {
      action = Intent.ACTION_VIEW
      data = Uri.parse("$packageName://sms-inbox")
      addFlags(
        Intent.FLAG_ACTIVITY_NEW_TASK or
          Intent.FLAG_ACTIVITY_CLEAR_TOP or
          Intent.FLAG_ACTIVITY_SINGLE_TOP
      )
    })
  }

  companion object {
    const val PREFS = "finnri_shared_text"
    const val KEY_TEXT = "text"
    const val KEY_AT = "at"
    /** Older than this, a waiting text is replaced rather than added to (JS drops it too). */
    private const val FRESH_MS = 30 * 60 * 1000L
    /** Bank alerts are short; a shared article is cut rather than kept whole. */
    private const val MAX_CHARS = 20_000

    /**
     * Texts shared before the inbox opened wait together, a blank line apart,
     * which is how a paste of several alerts reads (`splitPastedTexts`).
     */
    fun keep(context: Context, text: String) {
      val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
      synchronized(prefs) {
        val now = System.currentTimeMillis()
        val waiting = prefs.getString(KEY_TEXT, null)
        val at = prefs.getLong(KEY_AT, 0L)
        val combined =
          if (!waiting.isNullOrEmpty() && (now - at) in 0L..FRESH_MS) "$waiting\n\n$text" else text
        prefs.edit()
          .putString(KEY_TEXT, combined.take(MAX_CHARS))
          .putLong(KEY_AT, now)
          .commit()
      }
    }
  }
}
