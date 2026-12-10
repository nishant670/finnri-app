import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useEffect, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';

import { ThemedText } from '@/components/themed-text';
import { CountUpMoney } from '@/components/ui/CountUpMoney';
import { PressableView } from '@/components/ui/PressableView';
import { StateView } from '@/components/ui/StateView';
import { withAlpha } from '@/constants/theme';
import { useMotion } from '@/hooks/use-motion';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import {
  addMonths,
  monthLabel,
  verdictLabel,
  type AffordPayMode,
  type AffordVerdict,
} from '@/lib/afford';

/** Pieces the afford screens share: the verdict chip, a card, a chip, a count from zero. */

export function useVerdictColors(state: AffordVerdict['state']) {
  const { colors } = useThemeTokens();
  const hue =
    state === 'fits' ? colors.positive : state === 'tight' ? colors.warning : colors.negative;
  return { hue, wash: withAlpha(hue, 0.14) };
}

/**
 * Fits (green, a check), Tight (amber), Short (red). Outlined, not filled,
 * when the estimate is early (fewer than two usable months).
 */
export function VerdictChip({
  verdict,
  mode,
  early = false,
  delay = 0,
  cashShortBy,
  testID = 'afford-verdict',
}: {
  verdict: Pick<AffordVerdict, 'state' | 'gap' | 'spare'>;
  mode: AffordPayMode;
  early?: boolean;
  /** When to arrive: after the bar has built. */
  delay?: number;
  /** Pay in full: what the cash is short of the price. */
  cashShortBy?: number | null;
  testID?: string;
}) {
  const motion = useMotion();
  const { hue, wash } = useVerdictColors(verdict.state);
  const shown = useSharedValue(motion.reduced ? 1 : 0);
  const label = verdictLabel(verdict, mode, cashShortBy);

  useEffect(() => {
    if (motion.reduced) {
      shown.value = 1;
      return;
    }
    shown.value = 0;
    shown.value = withDelay(delay, withTiming(1, motion.enter('base')));
  }, [delay, label, motion, shown]);

  const style = useAnimatedStyle(() => ({
    opacity: shown.value,
    transform: [{ scale: 0.8 + 0.2 * shown.value }],
  }));

  return (
    <Animated.View
      style={[
        styles.chip,
        early
          ? { borderColor: hue, backgroundColor: 'transparent' }
          : { borderColor: wash, backgroundColor: wash },
        style,
      ]}>
      <MaterialCommunityIcons
        name={
          verdict.state === 'fits'
            ? 'check-circle'
            : verdict.state === 'tight'
              ? 'alert-circle-outline'
              : 'close-circle-outline'
        }
        size={18}
        color={hue}
      />
      <ThemedText testID={testID} style={[styles.chipText, { color: hue }]}>
        {label}
      </ThemedText>
    </Animated.View>
  );
}

/**
 * What a planner screen shows when there is no check behind it (a new
 * check started on another screen, or a sign-out). It never navigates by
 * itself: a screen left lower in the stack redirecting from an effect is
 * what threw a fresh check back to screen A.
 */
export function NoCheck({ onBack }: { onBack: () => void }) {
  return (
    <StateView
      icon="cart-outline"
      title="This check has ended"
      message="Start a new one from Money or Tools."
      actionLabel="Back"
      onAction={onBack}
    />
  );
}

/** A plain card in the screen's colours. */
export function AffordCard({
  children,
  muted = false,
  testID,
}: {
  children: ReactNode;
  muted?: boolean;
  testID?: string;
}) {
  const { colors } = useThemeTokens();
  return (
    <View
      testID={testID}
      style={[
        styles.card,
        {
          backgroundColor: muted ? colors.background : colors.card,
          borderColor: colors.border,
        },
      ]}>
      {children}
    </View>
  );
}

/** A selectable chip: tinted toward the accent when chosen, the label bold in ink. */
export function AffordChip({
  label,
  selected,
  onPress,
  icon,
  testID,
  disabled = false,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  icon?: keyof typeof MaterialCommunityIcons.glyphMap;
  testID?: string;
  disabled?: boolean;
}) {
  const { colors } = useThemeTokens();
  return (
    <PressableView
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      pressedStyle={styles.pressed}
      style={[
        styles.pill,
        {
          backgroundColor: selected ? colors.selectedFill : colors.card,
          borderColor: selected ? colors.selectedBorder : colors.borderStrong,
        },
        disabled ? styles.disabled : null,
      ]}>
      {icon ? <MaterialCommunityIcons name={icon} size={16} color={colors.text} /> : null}
      <ThemedText
        style={[styles.pillText, { color: colors.text, fontWeight: selected ? '700' : '500' }]}>
        {label}
      </ThemedText>
    </PressableView>
  );
}

/**
 * An amount that counts up from zero on arrival (the bar's labels), and
 * simply is the amount under reduced motion (`useReveal` does both).
 */
export function CountFromZero({
  amount,
  style,
  testID,
}: {
  amount: number;
  style?: object;
  testID?: string;
}) {
  return <CountUpMoney testID={testID} amount={amount} style={style} />;
}

/** A month with a step back and a step on: "‹ Jan 2027 ›". */
export function MonthStepper({
  value,
  min,
  onChange,
  testID,
  label,
}: {
  value: string;
  /** The earliest month allowed (`YYYY-MM`). */
  min: string;
  onChange: (month: string) => void;
  testID: string;
  label: string;
}) {
  const { colors } = useThemeTokens();
  const canGoBack = value > min;
  return (
    <View
      style={styles.stepper}
      // One adjustable control for a screen reader: swipe up or down to move a month.
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ text: monthLabel(value, new Date(), true) }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(event) => {
        if (event.nativeEvent.actionName === 'increment') onChange(addMonths(value, 1));
        if (event.nativeEvent.actionName === 'decrement' && canGoBack)
          onChange(addMonths(value, -1));
      }}>
      <PressableView
        testID={`${testID}-previous`}
        accessibilityRole="button"
        accessibilityLabel={`${label}: earlier month`}
        accessibilityState={{ disabled: !canGoBack }}
        disabled={!canGoBack}
        hitSlop={8}
        onPress={() => onChange(addMonths(value, -1))}
        pressedStyle={styles.pressed}
        style={[
          styles.stepButton,
          { borderColor: colors.borderStrong },
          canGoBack ? null : styles.disabled,
        ]}>
        <MaterialCommunityIcons name="chevron-left" size={20} color={colors.text} />
      </PressableView>
      <ThemedText testID={testID} style={[styles.stepLabel, { color: colors.text }]}>
        {monthLabel(value, new Date(), true)}
      </ThemedText>
      <PressableView
        testID={`${testID}-next`}
        accessibilityRole="button"
        accessibilityLabel={`${label}: later month`}
        hitSlop={8}
        onPress={() => onChange(addMonths(value, 1))}
        pressedStyle={styles.pressed}
        style={[styles.stepButton, { borderColor: colors.borderStrong }]}>
        <MaterialCommunityIcons name="chevron-right" size={20} color={colors.text} />
      </PressableView>
    </View>
  );
}

export const affordStyles = StyleSheet.create({
  pressed: { opacity: 0.7 },
  small: { fontSize: 12, lineHeight: 16 },
  body: { fontSize: 14, lineHeight: 20 },
  bold: { fontWeight: '700' },
  sectionTitle: { fontSize: 16, lineHeight: 22, fontWeight: '700' },
  stepNumber: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});

const styles = StyleSheet.create({
  chip: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1.5,
  },
  chipText: { fontSize: 15, lineHeight: 20, fontWeight: '700' },
  card: { borderWidth: 1, borderRadius: 16, padding: 16, gap: 12 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
  },
  pillText: { fontSize: 13, lineHeight: 18 },
  pressed: { opacity: 0.7 },
  disabled: { opacity: 0.45 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  stepButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepLabel: { fontSize: 15, lineHeight: 20, fontWeight: '600', minWidth: 90, textAlign: 'center' },
});
