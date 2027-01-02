import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { useTabBarSpace } from '@/components/FloatingTabBar';
import { GoalFormSheet } from '@/components/goals/GoalFormSheet';
import { GoalRow } from '@/components/goals/GoalRow';
import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/Button';
import { ListRow } from '@/components/ui/ListRow';
import { PressableView } from '@/components/ui/PressableView';
import { SkeletonFrame, SkeletonRows } from '@/components/ui/Skeleton';
import { SCREEN_GUTTER } from '@/components/ui/theme-primitives';
import { useAuthStore } from '@/hooks/use-auth-store';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { track } from '@/lib/analytics';
import { getFriendlyErrorMessage } from '@/lib/api-error';
import {
  GOAL_STARTERS,
  createGoal,
  goalKindEmoji,
  useGoals,
  type GoalInput,
  type GoalKind,
} from '@/lib/goals';
import { haptics } from '@/lib/haptics';

/**
 * Every goal, pinned first: the Money tab's Goals list. The empty state offers
 * three starters that fill the form; the user still picks the amount.
 */
export function GoalsPanel({ startAdding = false }: { startAdding?: boolean }) {
  const { colors } = useThemeTokens();
  // The bottom bar floats over the page: the last row scrolls clear of it.
  const tabBarSpace = useTabBarSpace();
  const router = useRouter();
  const token = useAuthStore((state) => state.token);
  const goals = useGoals((state) => state.goals);
  const loadGoals = useGoals((state) => state.load);
  const replaceGoal = useGoals((state) => state.replace);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(startAdding);
  const [starter, setStarter] = useState<{ kind: GoalKind; name: string } | null>(null);

  useEffect(() => {
    if (startAdding) setIsFormOpen(true);
  }, [startAdding]);

  const load = useCallback(async () => {
    if (!token) return;
    setIsLoading(true);
    setError(null);
    try {
      await loadGoals(token, { force: true });
    } catch (err) {
      setError(getFriendlyErrorMessage(err, 'Unable to load your goals right now.'));
    } finally {
      setIsLoading(false);
    }
  }, [loadGoals, token]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  const openForm = (next: { kind: GoalKind; name: string } | null) => {
    setStarter(next);
    setIsFormOpen(true);
  };

  const handleCreate = async (input: GoalInput) => {
    if (!token) throw new Error('Please sign in again.');
    const goal = await createGoal(token, input);
    haptics.saved();
    track('goal_created');
    replaceGoal(goal);
    setIsFormOpen(false);
    router.push({ pathname: '/goals/[id]', params: { id: String(goal.id) } });
  };

  return (
    <>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.content, { paddingBottom: tabBarSpace }]}>
        {isLoading && goals.length === 0 ? (
          <SkeletonFrame label="Loading goals" testID="goals-skeleton">
            <SkeletonRows count={2} showAmount lines={2} />
          </SkeletonFrame>
        ) : error && goals.length === 0 ? (
          <View
            style={[
              styles.card,
              styles.message,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}>
            <ThemedText style={[styles.body, { color: colors.text }]}>{error}</ThemedText>
            <Button variant="outline" height={40} label="Try again" onPress={() => void load()} />
          </View>
        ) : goals.length === 0 ? (
          <View
            style={[
              styles.card,
              styles.message,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}>
            <ThemedText style={styles.bigEmoji}>🎯</ThemedText>
            <ThemedText style={[styles.emptyTitle, { color: colors.text }]}>
              What are you saving for?
            </ThemedText>
            <ThemedText tone="muted" style={[styles.body, styles.center]}>
              Pick an amount and a month. Finnri shows what to set aside each month and keeps count
              as you do.
            </ThemedText>
            <View style={styles.starters}>
              {GOAL_STARTERS.map((item) => (
                <PressableView
                  key={item.kind}
                  testID={`goal-starter-${item.kind}`}
                  accessibilityRole="button"
                  onPress={() => openForm(item)}
                  style={[styles.starter, { borderColor: colors.border }]}
                  pressedStyle={styles.pressed}>
                  <ThemedText style={[styles.starterText, { color: colors.text }]}>
                    {goalKindEmoji(item.kind)} {item.name}
                  </ThemedText>
                </PressableView>
              ))}
            </View>
            <Button
              testID="goals-empty-create"
              label="New goal"
              icon="plus"
              height={44}
              onPress={() => openForm(null)}
            />
          </View>
        ) : (
          <>
            <View
              style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
              {goals.map((goal, index) => (
                <GoalRow
                  key={goal.id}
                  goal={goal}
                  divider={index > 0}
                  onPress={() =>
                    router.push({ pathname: '/goals/[id]', params: { id: String(goal.id) } })
                  }
                />
              ))}
            </View>
            <Button
              testID="goals-create"
              variant="outline"
              label="New goal"
              icon="plus"
              height={44}
              onPress={() => openForm(null)}
            />
            <ThemedText tone="muted" style={[styles.small, styles.center]}>
              Goals count only what you log as set aside. Based on what you logged.
            </ThemedText>
          </>
        )}

        {/* B6: "Can I afford it?" is about a goal as often as not, so it is
            here as well as in Tools. */}
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <ListRow
            testID="goals-plan-purchase"
            icon="cart-check"
            hue="#0EA5E9"
            title="Plan a purchase"
            meta="Can I afford it? Based on what you logged"
            chevron
            onPress={() => router.push('/plan-purchase')}
          />
        </View>
      </ScrollView>

      <GoalFormSheet
        visible={isFormOpen}
        starter={starter}
        onClose={() => setIsFormOpen(false)}
        onSave={handleCreate}
      />
    </>
  );
}

const styles = StyleSheet.create({
  content: {
    gap: 12,
    paddingHorizontal: SCREEN_GUTTER,
    paddingTop: 8,
  },
  card: {
    borderWidth: 1,
    borderRadius: 16,
    overflow: 'hidden',
  },
  message: {
    alignItems: 'center',
    gap: 10,
    padding: 20,
  },
  bigEmoji: {
    fontSize: 36,
    lineHeight: 44,
  },
  emptyTitle: {
    fontSize: 17,
    lineHeight: 22,
    fontWeight: '700',
  },
  body: {
    fontSize: 14,
    lineHeight: 20,
  },
  small: {
    fontSize: 12,
    lineHeight: 16,
  },
  center: {
    textAlign: 'center',
  },
  starters: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
  },
  starter: {
    minHeight: 36,
    borderWidth: 1,
    borderRadius: 18,
    paddingHorizontal: 12,
    justifyContent: 'center',
  },
  starterText: {
    fontSize: 13,
    lineHeight: 18,
  },
  pressed: {
    opacity: 0.7,
  },
});
