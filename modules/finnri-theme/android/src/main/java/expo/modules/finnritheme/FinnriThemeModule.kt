package expo.modules.finnritheme

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build
import org.json.JSONObject
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Hands the app's mood to the native surfaces that cannot read it themselves:
 * the home-screen widget and the quick-capture sheet (`lib/native-theme.ts`).
 *
 * Both live in the app's own package, copied in by `withFinnriAndroidCapture`,
 * so this module reaches them by name rather than by class. The preferences
 * file and key are read back in `FinnriPalette.kt`; keep the two in step.
 *
 * It also points the system splash at the mood's background (Android 13+):
 * the style named in `splashTheme` comes from `plugins/withFinnriSplashThemes.js`.
 */
class FinnriThemeModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("FinnriTheme")

    Function("setTheme") { theme: String ->
      val context = appContext.reactContext ?: return@Function
      // Before the early return: Android keeps the pick across launches, but an
      // update can reset it, and setting the same style again costs nothing.
      setSplashTheme(context, theme)
      val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
      // Every launch sends the theme; only a change is worth a redraw.
      if (prefs.getString(KEY, null) == theme) return@Function
      prefs.edit().putString(KEY, theme).apply()
      redrawWidgets(context)
    }
  }

  private fun setSplashTheme(context: Context, theme: String) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return
    val activity = appContext.currentActivity ?: return
    val name = runCatching { JSONObject(theme).optString("splashTheme") }.getOrNull()
    if (name.isNullOrEmpty()) return
    // The Preview build's package differs from its resource namespace, so try both.
    val id = listOf(context.packageName, APP_NAMESPACE)
      .map { context.resources.getIdentifier(name, "style", it) }
      .firstOrNull { it != 0 } ?: return
    activity.runOnUiThread {
      runCatching { activity.splashScreen.setSplashScreenTheme(id) }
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
    const val APP_NAMESPACE = "com.finnri.app"
  }
}
