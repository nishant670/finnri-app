import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect } from 'react';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { PressableView } from '@/components/ui/PressableView';
import { useAuthStore } from '@/hooks/use-auth-store';
import { useSetAside } from '@/hooks/use-set-aside';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import {
  goalAcceptsSetAside,
  goalLabel,
  goalMonthLine,
  goalStateLabel,
  pinnedGoal,
  useGoals,
} from '@/lib/goals';

/**
 * The pinned goal on Home (B2, D6), under the month strip: name, this month's
 * line, a thin bar for the month and Set aside. Shown only once a goal is
 * pinned; tap opens the goal. With amounts hidden it keeps the name and bar.
 */
export function GoalStrip({ hideAmounts = false }: { hideAmounts?: boolean }) {
  const { colors } = useThemeTokens();
  const router = useRouter();
  const token = useAuthStore((state) => state.token);
  const goals = useGoals((state) => state.goals);
  const loadGoals = useGoals((state) => state.load);
  const loadedAt = useGoals((state) => state.loadedAt);
  const loadedFor = useGoals((state) => state.loadedFor);
  const setAside = useSetAside();

  useFocusEffect(
    useCallback(() => {
      if (token) void loadGoals(token);
    }, [loadGoals, token])
  );
  // A save anywhere marks the list stale; read it again so the bar moves.
  useEffect(() => {
    if (token && loadedFor === token && loadedAt === 0) void loadGoals(token);
  }, [loadGoals, loadedAt, loadedFor, token]);

  const goal = pinnedGoal(goals);
  if (!goal) return null;

  const { progress } = goal;
  const monthShare =
    progress.state === 'done'
      ? 1
      : progress.month_needed > 0
        ? Math.min(1, Math.max(0, progress.month_set_aside) / progress.month_needed)
        : 0;
  const line = hideAmounts ? `${goalStateLabel(goal)} · ${progress.percent}%` : goalMonthLine(goal);
  const canSetAside = goalAcceptsSetAside(goal) && progress.state !== 'done';

  return (
    <View style={[styles.row, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <PressableView
        testID="home-goal-strip"
        accessibilityRole="button"
        accessibilityLabel={`${goal.name}. ${line}. Open goal.`}
        onPress={() => router.push({ pathname: '/goals/[id]', params: { id: String(goal.id) } })}
        pressedStyle={styles.pressed}
        style={styles.main}>
        <View style={styles.head}>
          <ThemedText numberOfLines={1} style={[styles.name, { color: colors.text }]}>
            {goalLabel(goal)}
          </ThemedText>
          <ThemedText tone={progress.state === 'behind' ? 'warning' : 'muted'} style={styles.state}>
            {goalStateLabel(goal)}
          </ThemedText>
        </View>
        <ThemedText tone="muted" numberOfLines={1} style={styles.line}>
          {line}
        </ThemedText>
        <View style={[styles.track, { backgroundColor: colors.track }]}>
          <View
            style={[
              styles.fill,
              {
                width: `${Math.round(monthShare * 100)}%`,
                backgroundColor: progress.state === 'behind' ? colors.warning : colors.positive,
              },
            ]}
          />
        </View>
      </PressableView>
      {canSetAside ? (
        <PressableView
          testID="home-goal-set-aside"
          accessibilityRole="button"
          accessibilityLabel={`Set aside for ${goal.name}`}
          onPress={() => setAside.open(goal)}
          pressedStyle={styles.pressed}
          hitSlop={6}
          style={[styles.button, { backgroundColor: colors.selectedFill }]}>
          <ThemedText style={[styles.buttonText, { color: colors.accent }]}>Set aside</ThemedText>
        </PressableView>
      ) : null}
      {setAside.modal}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    marginTop: -4,
    marginBottom: 12,
    marginHorizontal: 16,
    paddingVertical: 10,
    paddingLeft: 14,
    paddingRight: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 14,
    borderWidth: 1,
  },
  main: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  name: {
    flex: 1,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '600',
  },
  state: {
    fontSize: 12,
    lineHeight: 16,
  },
  line: {
    fontSize: 13,
    lineHeight: 18,
  },
  track: {
    height: 4,
    borderRadius: 2,
    overflow: 'hidden',
    marginTop: 4,
  },
  fill: {
    height: 4,
    borderRadius: 2,
  },
  button: {
    minHeight: 36,
    borderRadius: 18,
    paddingHorizontal: 12,
    justifyContent: 'center',
  },
  buttonText: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.7,
  },
});
