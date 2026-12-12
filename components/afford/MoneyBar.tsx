import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import { ThemedText } from '@/components/themed-text';
import { withAlpha } from '@/constants/theme';
import { useMotion, type MotionHelpers } from '@/hooks/use-motion';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { affordKindIcon, type AffordItemKind, type AffordMonth } from '@/lib/afford';
import { formatMoney } from '@/lib/money';

import { CountFromZero, affordStyles } from './afford-ui';

/** The bar takes this share of the width; the rest is room for an overflow to hang. */
const BAR_SHARE = 0.8;
const BAR_HEIGHT = 36;
const SHAKE = 4;

type Segment = { key: string; label: string; amount: number; color: string; icon?: string };

/** When the purchase block starts to arrive, once every segment has filled. */
export const barBuildTime = (motion: MotionHelpers, segments = 4) =>
  motion.reduced ? 0 : segments * motion.duration('instant') + motion.duration('base');

/**
 * Screen B's one visual: the month as a bar. Fixed, EMIs, Investing and
 * Everyday fill left to right, what is left glows, and the purchase drops
 * into what is left. If it is bigger, the overflow hangs past the bar's end
 * in red and shakes. Under reduced motion it is drawn finished.
 */
export function MoneyBar({
  month,
  need,
  itemKind,
}: {
  month: AffordMonth;
  need: number;
  itemKind: AffordItemKind;
}) {
  const { colors } = useThemeTokens();
  const motion = useMotion();
  const [width, setWidth] = useState(0);

  const segments: Segment[] = [
    { key: 'fixed', label: 'Fixed', amount: month.fixed, color: withAlpha(colors.text, 0.55) },
    { key: 'emis', label: 'EMIs', amount: month.emis, color: withAlpha(colors.text, 0.4) },
    {
      key: 'investing',
      label: 'Investing',
      amount: month.investing,
      color: withAlpha(colors.text, 0.12),
      icon: 'shield-outline',
    },
    {
      key: 'everyday',
      label: 'Everyday',
      amount: month.everyday,
      color: withAlpha(colors.text, 0.25),
    },
  ];
  const committed = segments.reduce((sum, segment) => sum + Math.max(0, segment.amount), 0);
  const base = Math.max(month.income, committed + Math.max(0, month.left), 1);
  const barWidth = width * BAR_SHARE;
  const px = (amount: number) => (Math.max(0, amount) / base) * barWidth;
  const purchaseStart = px(committed);
  const fitsInside = Math.min(px(need), Math.max(0, barWidth - purchaseStart));
  const overflow = Math.min(Math.max(0, px(need) - fitsInside), width - barWidth);

  return (
    <View testID="money-bar" style={styles.wrap}>
      <View style={affordStyles.row}>
        <ThemedText tone="muted" style={affordStyles.small}>
          Income
        </ThemedText>
        <CountFromZero
          testID="money-bar-income"
          amount={month.income}
          style={[styles.income, { color: colors.text }]}
        />
      </View>

      <View onLayout={(event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width)}>
        <View
          style={[
            styles.bar,
            {
              width: barWidth || `${BAR_SHARE * 100}%`,
              borderColor: colors.borderStrong,
              backgroundColor: colors.track,
            },
          ]}>
          {width > 0
            ? segments.map((segment, index) => (
                <BarSegment
                  key={segment.key}
                  width={px(segment.amount)}
                  color={segment.color}
                  delay={index * motion.duration('instant')}
                  icon={segment.icon}
                />
              ))
            : null}
          {width > 0 && month.left > 0 ? (
            <View
              testID="money-bar-left-glow"
              style={[
                styles.leftGlow,
                { width: px(month.left), backgroundColor: withAlpha(colors.positive, 0.22) },
              ]}
            />
          ) : null}
        </View>
        {width > 0 && need > 0 ? (
          <PurchaseBlock
            left={purchaseStart}
            inside={fitsInside}
            overflow={overflow}
            travel={width}
            icon={affordKindIcon(itemKind)}
          />
        ) : null}
      </View>

      <View style={styles.legend}>
        {segments
          .filter((segment) => segment.amount > 0)
          .map((segment) => (
            <View key={segment.key} style={styles.legendItem}>
              <View
                style={[
                  styles.dot,
                  { backgroundColor: segment.color, borderColor: colors.borderStrong },
                ]}
              />
              <ThemedText tone="muted" style={affordStyles.small}>
                {segment.label}
              </ThemedText>
              <CountFromZero
                testID={`money-bar-${segment.key}`}
                amount={segment.amount}
                style={[affordStyles.small, affordStyles.bold, { color: colors.text }]}
              />
            </View>
          ))}
      </View>

      <ThemedText testID="money-bar-left" style={[styles.left, { color: colors.text }]}>
        {month.left >= 0
          ? `Left ${formatMoney(month.left)} a month`
          : `Over by ${formatMoney(-month.left)} a month already`}
      </ThemedText>
    </View>
  );
}

function BarSegment({
  width,
  color,
  delay,
  icon,
}: {
  width: number;
  color: string;
  delay: number;
  icon?: string;
}) {
  const motion = useMotion();
  const { colors } = useThemeTokens();
  const shown = useSharedValue(motion.reduced ? width : 0);
  useEffect(() => {
    if (motion.reduced) {
      shown.value = width;
      return;
    }
    shown.value = withDelay(delay, withTiming(width, motion.enter('base')));
  }, [delay, motion, shown, width]);
  const style = useAnimatedStyle(() => ({ width: shown.value }));
  return (
    <Animated.View style={[styles.segment, { backgroundColor: color }, style]}>
      {icon && width > 24 ? (
        <MaterialCommunityIcons
          name={icon as never}
          size={14}
          color={withAlpha(colors.text, 0.6)}
        />
      ) : null}
    </Animated.View>
  );
}

function PurchaseBlock({
  left,
  inside,
  overflow,
  travel,
  icon,
}: {
  left: number;
  inside: number;
  overflow: number;
  travel: number;
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
}) {
  const motion = useMotion();
  const { colors } = useThemeTokens();
  const x = useSharedValue(motion.reduced ? 0 : travel);
  const y = useSharedValue(motion.reduced ? 0 : -BAR_HEIGHT);
  const shake = useSharedValue(0);

  useEffect(() => {
    if (motion.reduced) {
      x.value = 0;
      y.value = 0;
      return;
    }
    const start = barBuildTime(motion);
    // In from the right, then down into what is left.
    x.value = travel;
    y.value = -BAR_HEIGHT;
    x.value = withDelay(start, withTiming(0, motion.enter('sheet')));
    y.value = withDelay(start + motion.duration('base'), motion.springTo(0));
    if (overflow > 0) {
      const step = { duration: motion.duration('instant') / 3 };
      shake.value = withDelay(
        start + motion.duration('sheet') + motion.duration('base'),
        withSequence(
          withTiming(SHAKE, step),
          withTiming(-SHAKE, step),
          withTiming(SHAKE, step),
          withTiming(0, step)
        )
      );
    }
  }, [motion, overflow, shake, travel, x, y]);

  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: x.value + shake.value }, { translateY: y.value }],
  }));

  return (
    <Animated.View
      testID="money-bar-purchase"
      pointerEvents="none"
      style={[styles.purchase, { left }, style]}>
      <View
        style={[
          styles.purchasePart,
          { width: Math.max(inside, 2), backgroundColor: colors.accent },
        ]}>
        {inside > 24 ? (
          <MaterialCommunityIcons name={icon} size={16} color={colors.onAccent} />
        ) : null}
      </View>
      {overflow > 0 ? (
        <View
          testID="money-bar-overflow"
          style={[
            styles.purchasePart,
            styles.overflow,
            { width: overflow, backgroundColor: colors.negative },
          ]}
        />
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 12 },
  income: { fontSize: 22, lineHeight: 28, fontWeight: '700' },
  bar: {
    height: BAR_HEIGHT,
    borderRadius: 10,
    borderWidth: 1,
    flexDirection: 'row',
    overflow: 'hidden',
  },
  segment: { height: '100%', alignItems: 'center', justifyContent: 'center' },
  leftGlow: { height: '100%' },
  purchase: {
    position: 'absolute',
    top: 4,
    height: BAR_HEIGHT - 8,
    flexDirection: 'row',
  },
  purchasePart: {
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 6,
  },
  overflow: { borderTopLeftRadius: 0, borderBottomLeftRadius: 0 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 6 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  dot: { width: 10, height: 10, borderRadius: 3, borderWidth: StyleSheet.hairlineWidth },
  left: { fontSize: 18, lineHeight: 24, fontWeight: '700' },
});
