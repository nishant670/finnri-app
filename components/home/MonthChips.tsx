import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { ThemedText } from '@/components/themed-text';
import { LineIcon } from '@/components/ui/LineIcon';
import { PressableView } from '@/components/ui/PressableView';
import { useAuthStore } from '@/hooks/use-auth-store';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { goalLabel, pinnedGoal, useGoals, type Goal } from '@/lib/goals';
import { formatMoney, formatMoneyOrMask, MASKED_AMOUNT_SPOKEN } from '@/lib/money';
import { OWED_ROW_MIN } from '@/lib/split-share';

/**
 * The two chips under Home's month (cleaner screens, C2, 17 Dec 2026). Each
 * was a pinned row of its own: "Friends owe you ₹3,400 · Remind" (B5, S4) and
 * the goal strip with Set aside (B2, D6). Both stay on Home, as one line.
 *
 * Visual refresh (board R25-A-Home): 44dp pills in the card's colour on the
 * soft shadow, each led by a 28dp mark: friends on their tint, and the goal
 * as a ring that fills with its percent.
 */

const RING_SIZE = 28;
const RING_STROKE = 4;
const RING_RADIUS = (RING_SIZE - RING_STROKE) / 2;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

/** Whether the "Friends owe" chip shows: gross owed to you, from ₹100. */
export const showsOwedChip = (amount: number) => amount >= OWED_ROW_MIN;

/**
 * "Friends owe ₹3,400": what friends owe you, never net of what you owe.
 * Opens Splits, where Remind is.
 */
export function OwedChip({
  amount,
  onPress,
  hideAmount = false,
}: {
  amount: number;
  onPress: () => void;
  hideAmount?: boolean;
}) {
  const { colors, shadows, tints } = useThemeTokens();
  if (!showsOwedChip(amount)) return null;
  const [tileFill, tileInk] = tints.users;
  return (
    <PressableView
      testID="home-owed-chip"
      accessibilityRole="button"
      accessibilityLabel={`Friends owe you ${
        hideAmount ? MASKED_AMOUNT_SPOKEN : formatMoney(amount)
      }. Open Splits to remind them.`}
      onPress={onPress}
      style={[
        styles.chip,
        styles.fixed,
        { borderColor: colors.edge, backgroundColor: colors.card },
        shadows.raised,
      ]}
      pressedStyle={styles.pressed}>
      <View style={[styles.tile, { backgroundColor: tileFill }]}>
        <LineIcon name="users" size={15} color={tileInk} strokeWidth={1.9} />
      </View>
      <ThemedText numberOfLines={1} style={[styles.label, { color: colors.text }]}>
        {`Friends owe ${formatMoneyOrMask(amount, hideAmount)}`}
      </ThemedText>
    </PressableView>
  );
}

/**
 * This month's set-aside against this month's target, as a whole percent.
 * A goal with no monthly target shows how far the whole goal has got.
 */
export const goalChipPercent = (goal: Goal) => {
  const { progress } = goal;
  if (progress.state === 'done') return 100;
  if (progress.month_needed > 0) {
    const share = Math.max(0, progress.month_set_aside) / progress.month_needed;
    return Math.min(100, Math.round(share * 100));
  }
  return Math.min(100, Math.max(0, Math.round(progress.percent)));
};

/**
 * What the chip's percent is of, for a screen reader: this month's target
 * when there is one, else the whole goal (see `goalChipPercent`).
 */
export const goalChipSpoken = (goal: Goal) => {
  const percent = goalChipPercent(goal);
  if (goal.progress.state === 'done') return `${goal.name} goal. ${percent}%, reached.`;
  return goal.progress.month_needed > 0
    ? `${goal.name} goal. ${percent}% of this month's target set aside.`
    : `${goal.name} goal. ${percent}% of the goal saved.`;
};

/**
 * "Goa trip goal · 75%": the pinned goal. It says "goal" because the owner
 * could not tell it from a budget (17 Dec). Opens the goal, where Set aside is.
 * A long name is cut short; "goal · 75%" always shows.
 */
export function GoalChip() {
  const { colors, shadows } = useThemeTokens();
  const router = useRouter();
  const token = useAuthStore((state) => state.token);
  const goals = useGoals((state) => state.goals);
  const loadGoals = useGoals((state) => state.load);
  const loadedAt = useGoals((state) => state.loadedAt);
  const loadedFor = useGoals((state) => state.loadedFor);

  useFocusEffect(
    useCallback(() => {
      if (token) void loadGoals(token);
    }, [loadGoals, token])
  );
  // A save anywhere marks the list stale; read it again so the percent moves.
  useEffect(() => {
    if (token && loadedFor === token && loadedAt === 0) void loadGoals(token);
  }, [loadGoals, loadedAt, loadedFor, token]);

  const goal = pinnedGoal(goals);
  if (!goal) return null;
  const percent = goalChipPercent(goal);

  return (
    <PressableView
      testID="home-goal-chip"
      accessibilityRole="button"
      accessibilityLabel={`${goalChipSpoken(goal)} Open goal.`}
      onPress={() => router.push({ pathname: '/goals/[id]', params: { id: String(goal.id) } })}
      style={[
        styles.chip,
        styles.shrinks,
        { borderColor: colors.edge, backgroundColor: colors.card },
        shadows.raised,
      ]}
      pressedStyle={styles.pressed}>
      <Svg width={RING_SIZE} height={RING_SIZE}>
        <Circle
          cx={RING_SIZE / 2}
          cy={RING_SIZE / 2}
          r={RING_RADIUS}
          fill="none"
          stroke={colors.sunk}
          strokeWidth={RING_STROKE}
        />
        {/* From the top, clockwise. Nothing at 0: a round cap alone would draw a dot. */}
        {percent > 0 ? (
          <Circle
            cx={RING_SIZE / 2}
            cy={RING_SIZE / 2}
            r={RING_RADIUS}
            fill="none"
            stroke={colors.accent}
            strokeWidth={RING_STROKE}
            strokeLinecap="round"
            strokeDasharray={`${(RING_LENGTH * percent) / 100} ${RING_LENGTH}`}
            transform={`rotate(-90 ${RING_SIZE / 2} ${RING_SIZE / 2})`}
          />
        ) : null}
      </Svg>
      <ThemedText
        testID="home-goal-chip-name"
        numberOfLines={1}
        style={[styles.label, styles.name, { color: colors.text }]}>
        {goalLabel(goal)}
      </ThemedText>
      <ThemedText numberOfLines={1} style={[styles.label, styles.suffix, { color: colors.text }]}>
        {`goal · ${percent}%`}
      </ThemedText>
    </PressableView>
  );
}

const styles = StyleSheet.create({
  chip: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingLeft: 6,
    paddingRight: 12,
    borderRadius: 22,
    borderWidth: 1,
  },
  tile: {
    width: RING_SIZE,
    height: RING_SIZE,
    borderRadius: RING_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fixed: {
    flexShrink: 0,
  },
  shrinks: {
    flexShrink: 1,
    minWidth: 0,
  },
  label: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  name: {
    flexShrink: 1,
    minWidth: 0,
  },
  // Sits a word-space after the name, not a full chip gap.
  suffix: {
    marginLeft: -3,
  },
  pressed: {
    opacity: 0.7,
  },
});
