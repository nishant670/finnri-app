import { StyleSheet, useWindowDimensions } from 'react-native';
import Animated, {
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  type SharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, G, Path } from 'react-native-svg';

import { useThemeTokens } from '@/hooks/use-theme-tokens';

/**
 * How far the block reaches below the status bar. The boards draw a 390-wide
 * phone with a 40 status bar and give the block's height from the very top,
 * so a screen passes the drawn height less 40: Home's 268 is 228 here, an
 * inner screen's 132 is 92 (its 56 header and 36 under it).
 */
export const TAB_BLOCK = 228;
export const INNER_BLOCK = 92;

/** The width the pen line was drawn at. */
const DRAWN_WIDTH = 390;
/** The height of the drawing the line is placed in; it hugs the block's bottom. */
const DRAWN_HEIGHT = 268;

type TintedBlockProps = {
  /** Height below the status bar. The status bar's own height is added. */
  height?: number;
  /** The pen line along the bottom: tabs have it, inner screens do not. */
  line?: boolean;
  /**
   * How far the page has scrolled, from `useBlockScroll`. With it the block
   * leaves with the page, as if it were the page's own top; without it the
   * block stays put, for a screen that does not scroll.
   */
  scrollY?: SharedValue<number>;
};

/**
 * Ties a scrolling page to its block: hand `onScroll` to an
 * `Animated.ScrollView` or `Animated.FlatList`, and `scrollY` to the
 * `TintedBlock` behind it. The block then moves on the UI thread, a transform
 * only, so scrolling costs no layout and no JS.
 */
export function useBlockScroll() {
  const scrollY = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((event) => {
    scrollY.value = event.contentOffset.y;
  });
  return { scrollY, onScroll };
}

/**
 * The tinted block behind the top of a screen (visual refresh, direction A):
 * a flat fill in the mood's `block` colour with a round bottom, and on a tab
 * a pen line in `art` with one dot in the accent.
 *
 * It is a background: put it first inside the screen's root view (`Screen`),
 * before the scroll view, so the page draws over it. It reaches up under the
 * status bar by itself. Nothing in it is blurred: one flat view and, on a
 * tab, four stroked paths.
 */
export function TintedBlock({ height = TAB_BLOCK, line = false, scrollY }: TintedBlockProps) {
  const { colors } = useThemeTokens();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const total = height + insets.top;
  // The line keeps its drawn proportions on a wider phone, and stays pinned
  // to the block's bottom edge on a taller or shorter block.
  const drawnHeight = (total * DRAWN_WIDTH) / width;
  const scrolled = useAnimatedStyle(() => ({
    transform: [{ translateY: scrollY ? -Math.min(Math.max(scrollY.value, 0), total) : 0 }],
  }));

  return (
    <Animated.View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.block, { height: total, backgroundColor: colors.block }, scrolled]}>
      {line ? (
        <Svg width={width} height={total} viewBox={`0 0 ${DRAWN_WIDTH} ${drawnHeight}`} fill="none">
          <G transform={`translate(0 ${drawnHeight - DRAWN_HEIGHT})`} stroke={colors.art} strokeLinecap="round">
            <Path
              d="M-10 250 C 60 232, 104 206, 152 214 S 240 244, 292 202 S 360 160, 400 172"
              strokeWidth={1.5}
              opacity={0.55}
            />
            <Path
              d="M-10 226 C 40 204, 72 160, 112 176 S 172 228, 216 190 S 268 118, 304 132"
              strokeWidth={2.25}
            />
            <Path d="M304 132 C 332 144, 362 122, 400 98" strokeWidth={2.25} strokeDasharray="2 7" />
            <Circle cx={304} cy={132} r={5.5} fill={colors.accent} stroke={colors.block} strokeWidth={3} />
          </G>
        </Svg>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  block: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    borderBottomLeftRadius: 36,
    borderBottomRightRadius: 36,
    overflow: 'hidden',
  },
});
