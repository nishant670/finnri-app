import { StyleSheet, View } from 'react-native';

import { ListRow } from '@/components/ui/ListRow';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { goalLabel, goalMonthLine, goalStateLabel, type Goal } from '@/lib/goals';
import { formatMoney } from '@/lib/money';

/** The hue every goal tile shares: savings green, as Kept so far uses. */
export const GOAL_HUE = '#16A34A';

/**
 * One goal in a list: name, this month's line, saved of target, a status
 * word and a thin progress bar. Tap opens the goal.
 */
export function GoalRow({
  goal,
  divider,
  onPress,
}: {
  goal: Goal;
  divider?: boolean;
  onPress: () => void;
}) {
  const { colors } = useThemeTokens();
  const { progress } = goal;
  const state = goalStateLabel(goal);
  const barColor =
    progress.state === 'behind'
      ? colors.warning
      : progress.state === 'paused' || goal.status === 'archived'
        ? colors.muted
        : colors.positive;
  return (
    <ListRow
      testID={`goal-row-${goal.id}`}
      icon="piggy-bank-outline"
      hue={GOAL_HUE}
      title={goalLabel(goal)}
      meta={goalMonthLine(goal)}
      amount={`${formatMoney(progress.saved)} of ${formatMoney(goal.target_amount)}`}
      status={goal.pinned ? `${state} · On Home` : state}
      statusTone={
        progress.state === 'behind' ? 'warning' : progress.state === 'done' ? 'positive' : 'default'
      }
      divider={divider}
      onPress={onPress}>
      <View style={[styles.track, { backgroundColor: colors.track }]}>
        <View style={[styles.fill, { width: `${progress.percent}%`, backgroundColor: barColor }]} />
      </View>
    </ListRow>
  );
}

const styles = StyleSheet.create({
  track: {
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
    marginTop: 8,
  },
  fill: {
    height: 6,
    borderRadius: 3,
  },
});
