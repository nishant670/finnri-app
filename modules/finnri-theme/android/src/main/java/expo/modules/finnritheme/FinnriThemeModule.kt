package expo.modules.finnritheme

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Hands the app's mood to the native surfaces that cannot read it themselves:
 * the home-screen widget and the quick-capture sheet (`lib/native-theme.ts`).
 * It also hands a text shared to Finnri back to JS (`lib/shared-text.ts`), and
 * keeps the app's contents out of Recents (`lib/recents-privacy.ts`).
 *
 * Both live in the app's own package, copied in by `withFinnriAndroidCapture`,
 * so this module reaches them by name rather than by class. The preferences
 * file and key are read back in `FinnriPalette.kt`; keep the two in step.
 */
class FinnriThemeModule : Module() {
  // Written from JS, read on the UI thread.
  @Volatile
  private var hideInRecents = false

  override fun definition() = ModuleDefinition {
    Name("FinnriTheme")

    Function("setTheme") { theme: String ->
      val context = appContext.reactContext ?: return@Function
      val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
      // Every launch sends the theme; only a change is worth a redraw.
      if (prefs.getString(KEY, null) == theme) return@Function
      prefs.edit().putString(KEY, theme).apply()
      redrawWidgets(context)
    }

    // A text shared to Finnri (`FinnriShareActivity`), taken exactly once:
    // reading clears it, so a remounted inbox never adds it twice. Null when
    // nothing waits. `lib/shared-text.ts` decides whether it is still fresh.
    Function("takeSharedText") {
      val context = appContext.reactContext ?: return@Function null
      val prefs = context.getSharedPreferences(SHARE_PREFS, Context.MODE_PRIVATE)
      synchronized(prefs) {
        val text = prefs.getString(SHARE_KEY_TEXT, null)
        val at = prefs.getLong(SHARE_KEY_AT, 0L)
        if (text != null) prefs.edit().clear().commit()
        if (text.isNullOrEmpty()) null else mapOf("text" to text, "at" to at.toDouble())
      }
    }

    // Signing out: a text shared for one account is not the next one's.
    Function("dropSharedText") {
      appContext.reactContext?.let { context ->
        val prefs = context.getSharedPreferences(SHARE_PREFS, Context.MODE_PRIVATE)
        synchronized(prefs) { prefs.edit().clear().commit() }
      }
      Unit
    }

    // Someone with an app lock: no picture of the app in Recents. The setting
    // belongs to the activity, so it is remembered here and set again whenever
    // one comes to the front, a recreated one included.
    Function("setHiddenInRecents") { hidden: Boolean ->
      hideInRecents = hidden
      applyRecentsPrivacy()
    }

    OnActivityEntersForeground {
      applyRecentsPrivacy()
    }
  }

  /**
   * Android 13 and up; older phones have no such setting. Not FLAG_SECURE, which
   * would also block the person's own screenshots and screen sharing.
   */
  private fun applyRecentsPrivacy() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return
    val activity = appContext.currentActivity ?: return
    activity.runOnUiThread {
      activity.setRecentsScreenshotEnabled(!hideInRecents)
    }
  }

  private fun redrawWidgets(context: Context) {
    val provider = ComponentName(context.packageName, "${context.packageName}.FinnriWidgetProvider")
    val ids = AppWidgetManager.getInstance(context).getAppWidgetIds(provider)
    if (ids.isEmpty()) return
    context.sendBroadcast(
      Intent(AppWidgetManager.ACTION_APPWIDGET_UPDATE)
        .setComponent(provider)
        .putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, ids)
    )
  }

  private companion object {
    const val PREFS = "finnri_theme"
    const val KEY = "theme"
    // Written by FinnriShareActivity in the app's own package.
    const val SHARE_PREFS = "finnri_shared_text"
    const val SHARE_KEY_TEXT = "text"
    const val SHARE_KEY_AT = "at"
  }
}
