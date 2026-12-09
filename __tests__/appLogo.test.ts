import { ThemeMoods, type ThemeMoodId } from '@/constants/theme';
import { APP_TILE, BRAND } from '@/constants/brand';
import { nativeTheme } from '@/lib/native-theme';

/**
 * One logo in the app (owner, 9 Dec 2026): the launcher's coral mark on a
 * charcoal tile, whatever the mood. The widget and capture sheet get it too.
 */
describe('app logo', () => {
  it('draws the logo as the launcher does: coral mark on charcoal, in every mood', () => {
    expect(APP_TILE).toEqual({ fill: BRAND.charcoal, ink: BRAND.coral });
    for (const mood of Object.keys(ThemeMoods) as ThemeMoodId[]) {
      const { day, night } = nativeTheme({ themeColor: mood, appearance: 'system' });
      for (const half of [day, night]) {
        expect(half.logoFill).toBe(BRAND.charcoal);
        expect(half.logoInk).toBe(BRAND.coral);
      }
    }
  });
});
