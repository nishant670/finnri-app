import { requireOptionalNativeModule } from 'expo';

import { getMoodColors, type AppMoodSettings } from '@/constants/theme';
import { APP_TILE } from '@/constants/brand';

type ModeColors = ReturnType<typeof getMoodColors>['light'];

/**
 * The colours the two native surfaces draw with — the home-screen widget and
 * the quick-capture sheet. They cannot read `constants/theme.ts`, so the app
 * hands them the resolved mood instead of their copying Finnri's values into
 * XML and never hearing about Mint, Sky or Plum, or about Light and Dark.
 *
 * Every value is six-digit hex: Android writes alpha first, CSS last, so the
 * alphas (captions, the widget's prompt) are applied on the native side.
 */
export type NativePalette = {
  background: string;
  card: string;
  text: string;
  borderStrong: string;
  track: string;
  selectedFill: string;
  accent: string;
  onAccent: string;
  logoFill: string;
  logoInk: string;
};

/**
 * Both halves, picked by the phone's dark mode where the native view is drawn,
 * and the Android style the next launch's system splash is drawn with.
 */
export type NativeTheme = { day: NativePalette; night: NativePalette; splashTheme: string };

/**
 * The splash style for a mood and appearance, as `withFinnriSplashThemes`
 * writes it: `finnri_splash_<mood>_<auto|light|dark>`. Android 13+ remembers it
 * (`SplashScreen.setSplashScreenTheme`), so the next cold start opens on the
 * user's own background instead of the manifest's default.
 */
export function splashThemeName({ themeColor, appearance }: Pick<AppMoodSettings, 'themeColor' | 'appearance'>) {
  return `finnri_splash_${themeColor}_${appearance === 'system' ? 'auto' : appearance}`;
}

const paletteFor = (colors: ModeColors): NativePalette => ({
  background: colors.background,
  card: colors.card,
  text: colors.text,
  borderStrong: colors.borderStrong,
  track: colors.track,
  selectedFill: colors.selectedFill,
  accent: colors.accent,
  onAccent: colors.onAccent,
  // The Finnri mark keeps its brand colours in every mood and mode, like the
  // launcher icon: coral mark on a charcoal tile.
  logoFill: APP_TILE.fill,
  logoInk: APP_TILE.ink,
});

/**
 * Match phone sends a light and a dark half and lets Android pick, so the
 * widget still flips with the phone while the app is closed. Light or Dark
 * sends the same half twice: the phone's setting no longer matters.
 */
export function nativeTheme({ themeColor, appearance }: Pick<AppMoodSettings, 'themeColor' | 'appearance'>): NativeTheme {
  const colors = getMoodColors(themeColor);
  const light = paletteFor(colors.light);
  const dark = paletteFor(colors.dark);
  const splashTheme = splashThemeName({ themeColor, appearance });
  if (appearance === 'light') return { day: light, night: light, splashTheme };
  if (appearance === 'dark') return { day: dark, night: dark, splashTheme };
  return { day: light, night: dark, splashTheme };
}

type FinnriThemeModule = { setTheme: (theme: string) => void };

/** Android only; `null` on iOS, web and Expo Go, where there is nothing to repaint. */
const nativeModule = requireOptionalNativeModule<FinnriThemeModule>('FinnriTheme');

/**
 * Stores the theme for the widget and capture sheet, redraws placed widgets and
 * points the next launch's system splash at the mood's background.
 */
export function syncNativeTheme(mood: Pick<AppMoodSettings, 'themeColor' | 'appearance'>) {
  nativeModule?.setTheme(JSON.stringify(nativeTheme(mood)));
}
