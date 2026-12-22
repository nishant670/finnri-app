import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect } from 'react';
import { StyleSheet } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { PressableView } from '@/components/ui/PressableView';
import { useAuthStore } from '@/hooks/use-auth-store';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { goalLabel, pinnedGoal, useGoals, type Goal } from '@/lib/goals';
import { formatMoney, formatMoneyOrMask, MASKED_AMOUNT_SPOKEN } from '@/lib/money';
import { OWED_ROW_MIN } from '@/lib/split-share';

/**
 * The two chips on Home's month card (cleaner screens, C2, 17 Dec 2026). Each
 * was a pinned row of its own: "Friends owe you ₹3,400 · Remind" (B5, S4) and
 * the goal strip with Set aside (B2, D6). Both stay on Home, as one line.
 */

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
  const { colors } = useThemeTokens();
  if (!showsOwedChip(amount)) return null;
  return (
    <PressableView
      testID="home-owed-chip"
      accessibilityRole="button"
      accessibilityLabel={`Friends owe you ${
        hideAmount ? MASKED_AMOUNT_SPOKEN : formatMoney(amount)
      }. Open Splits to remind them.`}
      onPress={onPress}
      hitSlop={4}
      style={[styles.chip, styles.fixed, { borderColor: colors.border, backgroundColor: colors.background }]}
      pressedStyle={styles.pressed}>
      <MaterialCommunityIcons name="account-multiple-outline" size={16} color={colors.text} />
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
  const { colors } = useThemeTokens();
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
      hitSlop={4}
      style={[styles.chip, styles.shrinks, { borderColor: colors.border, backgroundColor: colors.background }]}
      pressedStyle={styles.pressed}>
      <MaterialCommunityIcons name="bullseye-arrow" size={16} color={colors.text} />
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
    height: 32,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: 10,
    paddingRight: 12,
    borderRadius: 16,
    borderWidth: 1,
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
    fontWeight: '600',
  },
  name: {
    flexShrink: 1,
    minWidth: 0,
  },
  // Sits a word-space after the name, not a full chip gap.
  suffix: {
    marginLeft: -2,
  },
  pressed: {
    opacity: 0.7,
  },
});
