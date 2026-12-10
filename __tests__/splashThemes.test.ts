import { getMoodColors, ThemeMoods, type ThemeMoodId } from '@/constants/theme';
import { APP_TILE, BRAND } from '@/constants/brand';
import { nativeTheme, splashThemeName } from '@/lib/native-theme';

// Node-side config plugin: plain CommonJS.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { SPLASH_BACKGROUNDS, SPLASH_STYLE_NAMES } = require('../plugins/withFinnriSplashThemes');

/**
 * The system splash opens on the user's mood (owner, 9 Dec 2026). The plugin
 * can't import constants/theme.ts, so it copies each mood's background; these
 * keep the copy honest and the style names the app asks for in step with it.
 */
describe('splash themes', () => {
  const moods = Object.keys(ThemeMoods) as ThemeMoodId[];

  it('has a background for every mood, equal to the app background', () => {
    expect(Object.keys(SPLASH_BACKGROUNDS).sort()).toEqual([...moods].sort());
    for (const mood of moods) {
      expect(SPLASH_BACKGROUNDS[mood].light.toUpperCase()).toBe(getMoodColors(mood).light.background.toUpperCase());
      expect(SPLASH_BACKGROUNDS[mood].dark.toUpperCase()).toBe(getMoodColors(mood).dark.background.toUpperCase());
    }
  });

  it('names the style for the mood and appearance', () => {
    expect(splashThemeName({ themeColor: 'mint', appearance: 'system' })).toBe('finnri_splash_mint_auto');
    expect(splashThemeName({ themeColor: 'sky', appearance: 'dark' })).toBe('finnri_splash_sky_dark');
    expect(nativeTheme({ themeColor: 'plum', appearance: 'light' }).splashTheme).toBe('finnri_splash_plum_light');
  });

  it('asks only for styles the plugin writes', () => {
    for (const themeColor of moods) {
      for (const appearance of ['system', 'light', 'dark'] as const) {
        expect(SPLASH_STYLE_NAMES).toContain(splashThemeName({ themeColor, appearance }));
      }
    }
  });

  it('draws the logo as the launcher does: coral mark on charcoal, in every mood', () => {
    expect(APP_TILE).toEqual({ fill: BRAND.charcoal, ink: BRAND.coral });
    for (const mood of moods) {
      const { day, night } = nativeTheme({ themeColor: mood, appearance: 'system' });
      for (const half of [day, night]) {
        expect(half.logoFill).toBe(BRAND.charcoal);
        expect(half.logoInk).toBe(BRAND.coral);
      }
    }
  });
});
