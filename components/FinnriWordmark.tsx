import { View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { FINNRI_WORDMARK_PATH, FINNRI_WORDMARK_RATIO, FINNRI_WORDMARK_VIEWBOX } from '@/constants/brand';
import { useThemeTokens } from '@/hooks/use-theme-tokens';

/**
 * The outlined "finnri" wordmark (Mukta ExtraBold, lowercase). The brand never
 * sets the name live in another font, so screens that show the name beside the
 * mark draw this instead of typing "finnri" in the UI font.
 *
 * It follows the text colour, so it reads in light and dark mode like the
 * website header.
 */
export function FinnriWordmark({
  height = 22,
  color,
  style,
}: {
  /** Height in px; the width follows the wordmark's proportions. */
  height?: number;
  /** Defaults to the theme's text colour. */
  color?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useThemeTokens();
  const width = height * FINNRI_WORDMARK_RATIO;
  return (
    <View style={[{ width, height }, style]} accessibilityRole="image" accessibilityLabel="finnri">
      <Svg width={width} height={height} viewBox={FINNRI_WORDMARK_VIEWBOX}>
        <Path d={FINNRI_WORDMARK_PATH} fill={color ?? colors.text} />
      </Svg>
    </View>
  );
}
