import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { ThemedText } from '@/components/themed-text';
import { withAlpha } from '@/constants/theme';
import { useCountUp } from '@/hooks/use-count-up';
import { useMotion } from '@/hooks/use-motion';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import type { AffordPayMode, AffordVerdict } from '@/lib/afford';
import { haptics } from '@/lib/haptics';
import { formatMoney } from '@/lib/money';

import { useVerdictColors } from './afford-ui';

const COINS = 12;
const BURST = 40;

/**
 * Screen C's sticky pill: "Short ₹35,500 a month", draining toward zero as
 * cuts are tapped. At zero it turns green, reads "Fits", and a ring of coins
 * bursts out of it once. Reduced motion: the pill simply shows the answer.
 */
export function GapMeter({
  verdict,
  firstGap,
  mode,
  savingMonthly,
}: {
  verdict: Pick<AffordVerdict, 'state' | 'gap' | 'spare'>;
  /**
   * Pay in full, short of cash: the saving plan's monthly amount. The
   * verdict stays "short" there, and a gap of 0 means the saving plan fits.
   */
  savingMonthly?: number | null;
  /** The gap before any cut: the meter's full width. */
  firstGap: number;
  mode: AffordPayMode;
}) {
  const { colors } = useThemeTokens();
  const motion = useMotion();
  const savingFits = mode === 'full' && verdict.state === 'short' && verdict.gap <= 0;
  const { hue, wash } = useVerdictColors(savingFits ? 'tight' : verdict.state);
  const short = verdict.state === 'short' && !savingFits;
  const share = short && firstGap > 0 ? Math.min(1, verdict.gap / firstGap) : 0;
  const fill = useSharedValue(share);
  const [burst, setBurst] = useState(0);
  const wasShort = useRef(short);

  useEffect(() => {
    fill.value = motion.reduced ? share : withTiming(share, motion.enter('sheet'));
  }, [fill, motion, share]);

  useEffect(() => {
    if (wasShort.current && !short) {
      haptics.saved();
      if (!motion.reduced) setBurst((count) => count + 1);
    }
    wasShort.current = short;
  }, [motion.reduced, short]);

  const fillStyle = useAnimatedStyle(() => ({ width: `${fill.value * 100}%` }));

  return (
    <View
      testID="gap-meter"
      accessibilityLiveRegion="polite"
      style={[styles.pill, { backgroundColor: colors.card, borderColor: hue }]}>
      <Animated.View style={[styles.fill, { backgroundColor: wash }, fillStyle]} />
      <MaterialCommunityIcons
        name={short ? 'arrow-down-bold-circle-outline' : 'check-circle'}
        size={20}
        color={hue}
      />
      {short ? (
        <ThemedText
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.75}
          style={[styles.text, styles.shrink, { color: hue }]}>
          {'Short '}
          <GapAmount amount={verdict.gap} color={hue} />
          {' a month'}
        </ThemedText>
      ) : (
        <ThemedText
          testID="gap-meter-amount"
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.75}
          style={[styles.text, styles.shrink, { color: hue }]}>
          {savingFits
            ? `Saving ${formatMoney(savingMonthly ?? 0)} a month fits`
            : verdict.state === 'tight'
              ? `Fits, ${formatMoney(verdict.spare)} to spare`
              : 'Fits'}
        </ThemedText>
      )}
      {burst > 0 ? <CoinBurst key={burst} color={colors.positive} /> : null}
    </View>
  );
}

/** Drains from the last gap to the new one rather than jumping (reduced: jumps). */
function GapAmount({ amount, color }: { amount: number; color: string }) {
  const shown = useCountUp(amount);
  return (
    <ThemedText testID="gap-meter-amount" style={[styles.text, { color }]}>
      {formatMoney(Math.round(shown))}
    </ThemedText>
  );
}

function CoinBurst({ color }: { color: string }) {
  return (
    <View pointerEvents="none" style={styles.burst}>
      {Array.from({ length: COINS }, (_, index) => (
        <Coin key={index} angle={(index / COINS) * Math.PI * 2} color={color} />
      ))}
    </View>
  );
}

function Coin({ angle, color }: { angle: number; color: string }) {
  const motion = useMotion();
  const out = useSharedValue(0);
  useEffect(() => {
    out.value = withTiming(1, motion.enter('intro'));
  }, [motion, out]);
  const style = useAnimatedStyle(() => ({
    opacity: 1 - out.value,
    transform: [
      { translateX: Math.cos(angle) * BURST * out.value },
      { translateY: Math.sin(angle) * BURST * out.value },
    ],
  }));
  return (
    <Animated.View
      style={[styles.coin, { backgroundColor: color, borderColor: withAlpha(color, 0.5) }, style]}
    />
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    height: 44,
    borderRadius: 22,
    borderWidth: 1.5,
    overflow: 'visible',
  },
  fill: { position: 'absolute', left: 0, top: 0, bottom: 0, borderRadius: 22 },
  shrink: { flexShrink: 1 },
  text: { fontSize: 16, lineHeight: 22, fontWeight: '700' },
  burst: {
    position: 'absolute',
    left: '50%',
    top: '50%',
  },
  coin: { position: 'absolute', width: 8, height: 8, borderRadius: 4, borderWidth: 1 },
});
