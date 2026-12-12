const { withAndroidColors, withAndroidColorsNight, withAndroidStyles, AndroidConfig } = require('expo/config-plugins');

/**
 * The system splash in the user's mood (owner, 9 Dec 2026).
 *
 * Android draws the launch splash before any app code runs, from a style. The
 * manifest's style (expo-splash-screen's `Theme.App.SplashScreen`) carries the
 * default mood, so this adds one style per mood and appearance with that mood's
 * background, and the app picks one with `SplashScreen.setSplashScreenTheme`
 * (Android 13+, `modules/finnri-theme`). Android remembers the pick, so every
 * cold start after the first opens on the user's own background. Android 12
 * and older keep the default.
 *
 * Every style inherits the logo and the rest from `Theme.App.SplashScreen`;
 * only the background changes. Names: `finnri_splash_<mood>_<auto|light|dark>`,
 * built by `splashThemeName` in `lib/native-theme.ts`. `auto` follows the
 * phone through a values-night colour; Light and Dark use fixed ones.
 *
 * The colours are each mood's `background` from `constants/theme.ts`, which
 * Node can't import here; `__tests__/splashThemes.test.ts` keeps them in step.
 */
const SPLASH_BACKGROUNDS = {
  finnri: { light: '#FDF5F7', dark: '#1A1A1A' },
  mint: { light: '#F3FBF7', dark: '#0F1D19' },
  sky: { light: '#F4F9FE', dark: '#101A25' },
  plum: { light: '#FCF6FD', dark: '#1F1724' },
};

const colorName = (mood, mode) => `finnri_splash_bg_${mood}_${mode}`;
const styleName = (mood, appearance) => `finnri_splash_${mood}_${appearance}`;

const assignColors = (colors, pick) => {
  let next = colors;
  for (const [mood, bg] of Object.entries(SPLASH_BACKGROUNDS)) {
    next = AndroidConfig.Colors.assignColorValue(next, { name: colorName(mood, 'light'), value: bg.light });
    next = AndroidConfig.Colors.assignColorValue(next, { name: colorName(mood, 'dark'), value: bg.dark });
    next = AndroidConfig.Colors.assignColorValue(next, { name: colorName(mood, 'auto'), value: pick(bg) });
  }
  return next;
};

const withFinnriSplashThemes = (config) => {
  config = withAndroidColors(config, (next) => {
    next.modResults = assignColors(next.modResults, (bg) => bg.light);
    return next;
  });
  config = withAndroidColorsNight(config, (next) => {
    // Only the `auto` colour has a night half; Light and Dark stay fixed.
    let colors = next.modResults;
    for (const [mood, bg] of Object.entries(SPLASH_BACKGROUNDS)) {
      colors = AndroidConfig.Colors.assignColorValue(colors, { name: colorName(mood, 'auto'), value: bg.dark });
    }
    next.modResults = colors;
    return next;
  });
  config = withAndroidStyles(config, (next) => {
    const ours = [];
    for (const mood of Object.keys(SPLASH_BACKGROUNDS)) {
      for (const appearance of ['auto', 'light', 'dark']) {
        ours.push({
          $: { name: styleName(mood, appearance), parent: 'Theme.App.SplashScreen' },
          // The compat attribute for the androidx splash, the platform one for
          // the starting window Android 12+ draws from `setSplashScreenTheme`.
          item: ['windowSplashScreenBackground', 'android:windowSplashScreenBackground'].map((name) => ({
            $: { name },
            _: `@color/${colorName(mood, appearance)}`,
          })),
        });
      }
    }
    const names = new Set(ours.map((style) => style.$.name));
    const existing = next.modResults.resources.style ?? [];
    next.modResults.resources.style = [...existing.filter(({ $ }) => !names.has($.name)), ...ours];
    return next;
  });
  return config;
};

module.exports = withFinnriSplashThemes;
module.exports.SPLASH_BACKGROUNDS = SPLASH_BACKGROUNDS;
/** Every style this plugin writes, for the test that keeps the app's names in step. */
module.exports.SPLASH_STYLE_NAMES = Object.keys(SPLASH_BACKGROUNDS).flatMap((mood) =>
  ['auto', 'light', 'dark'].map((appearance) => styleName(mood, appearance)),
);
