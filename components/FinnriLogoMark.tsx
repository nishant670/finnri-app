import { View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';

import { APP_TILE, FINNRI_MARK_PATH, finnriMarkTransform } from '@/constants/brand';

/**
 * The Finnri mark on its charcoal tile: the same artwork as the launcher icon, so
 * the splash, Home header and sign-in screen show exactly what people tap on
 * their home screen.
 *
 * The mark is half the tile's height (`FINNRI_TILE_MARK_RATIO`), like the
 * launcher icon. One component means the next screen that needs the mark cannot
 * invent its own version. The colours are the brand's and deliberately ignore the
 * app mood: charcoal reads on every mood, light or dark.
 */
export function FinnriLogoMark({
  size = 48,
  style,
}: {
  /** Tile edge in px. The mark and corner radius scale with it. */
  size?: number;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[{ width: size, height: size }, style]} accessibilityRole="image" accessibilityLabel="Finnri">
      <Svg width={size} height={size} viewBox="0 0 100 100">
        <Rect width={100} height={100} rx={22.5} fill={APP_TILE.fill} />
        <Path d={FINNRI_MARK_PATH} fill={APP_TILE.ink} transform={finnriMarkTransform()} />
      </Svg>
    </View>
  );
}
