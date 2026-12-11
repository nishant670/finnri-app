import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { GoalFormSheet } from '@/components/goals/GoalFormSheet';
import { GoalLeaksCard } from '@/components/goals/GoalLeaksCard';
import { TransactionItem } from '@/components/home/TransactionItem';
import { ScreenHeader } from '@/components/navigation/ScreenHeader';
import { ThemedText } from '@/components/themed-text';
import { useAppDialog } from '@/components/ui/AppDialogProvider';
import { Button } from '@/components/ui/Button';
import { PickerOptionList, PickerSheet, type PickerOption } from '@/components/ui/PickerSheet';
import { SkeletonFrame, SkeletonRows } from '@/components/ui/Skeleton';
import { StateView } from '@/components/ui/StateView';
import { useAuthStore } from '@/hooks/use-auth-store';
import { useBottomInset } from '@/hooks/use-bottom-inset';
import { useSetAside } from '@/hooks/use-set-aside';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { useTransactionPages } from '@/hooks/use-transaction-pages';
import { track } from '@/lib/analytics';
import { getFriendlyErrorMessage } from '@/lib/api-error';
import {
  deleteGoal,
  fetchGoal,
  goalAcceptsSetAside,
  goalLabel,
  goalMonthLabel,
  goalMonthLine,
  goalStateLabel,
  patchGoal,
  updateGoal,
  useGoals,
  type Goal,
  type GoalDetail,
  type GoalInput,
  type GoalStatus,
} from '@/lib/goals';
import { haptics } from '@/lib/haptics';
import { formatMoney, toAmountString } from '@/lib/money';
import { subscribeTransactionsChanged } from '@/lib/transaction-events';
import type { Transaction } from '@/types/transaction';

/** The plan in words: "By Dec 2027 · 13 months left", or "₹5,000 a month · done by Nov 2027". */
const describePlan = (goal: Goal) => {
  const { progress } = goal;
  if (goal.target_date) {
    const months = progress.months_left ?? 0;
    const left =
      progress.state === 'done' ? '' : months <= 1 ? ' · this month' : ` · ${months} months left`;
    return `By ${goalMonthLabel(goal.target_date)}${left}`;
  }
  if (goal.monthly_amount) {
    const finish = progress.finish_month
      ? ` · done by ${goalMonthLabel(progress.finish_month)}`
      : '';
    return `${formatMoney(goal.monthly_amount)} a month${progress.state === 'done' ? '' : finish}`;
  }
  return '';
};

/**
 * One goal: how far along it is, this month's amount and what is set aside,
 * the last six months, linked investments, and every set-aside behind it.
 * Progress only ever counts what was logged as set aside.
 */
export default function GoalScreen() {
  const { colors } = useThemeTokens();
  const router = useRouter();
  const dialog = useAppDialog();
  const bottomInset = useBottomInset(24);
  const { id: idParam } = useLocalSearchParams<{ id: string }>();
  const goalId = Number(idParam);
  // A bad link (/goals/abc) has no goal to load: show the error, don't spin.
  const isValidId = Number.isInteger(goalId) && goalId > 0;
  const token = useAuthStore((state) => state.token);
  const replaceInStore = useGoals((state) => state.replace);
  const dropFromStore = useGoals((state) => state.drop);
  const invalidateGoals = useGoals((state) => state.invalidate);

  const [data, setData] = useState<GoalDetail | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);

  const query = useMemo(() => ({ goal_id: goalId }), [goalId]);
  const {
    transactions,
    total: transactionCount,
    hasMore,
    isLoadingMore,
    refresh: refreshTransactions,
    loadMore,
  } = useTransactionPages({ token: isValidId ? token : null, query });

  const loadGoal = useCallback(async () => {
    if (!token) return;
    if (!isValidId) {
      setError('This goal link isn’t valid.');
      setIsLoading(false);
      return;
    }
    setError(null);
    try {
      const next = await fetchGoal(token, goalId);
      setData(next);
      replaceInStore(next.goal);
    } catch (err) {
      setError(getFriendlyErrorMessage(err, 'Unable to load this goal.'));
    } finally {
      setIsLoading(false);
    }
  }, [goalId, isValidId, replaceInStore, token]);

  const isFocused = useRef(false);
  const hasFocused = useRef(false);
  useFocusEffect(
    useCallback(() => {
      isFocused.current = true;
      void loadGoal();
      if (hasFocused.current) void refreshTransactions();
      hasFocused.current = true;
      return () => {
        isFocused.current = false;
      };
    }, [loadGoal, refreshTransactions])
  );

  useEffect(
    () =>
      subscribeTransactionsChanged(() => {
        if (!isFocused.current) return;
        void loadGoal();
        void refreshTransactions();
      }),
    [loadGoal, refreshTransactions]
  );

  const setAside = useSetAside();

  const goal = data?.goal ?? null;

  const change = async (next: { status?: GoalStatus; pinned?: boolean }) => {
    setIsMenuOpen(false);
    if (!token || !goal) return;
    try {
      const updated = await patchGoal(token, goal.id, next);
      haptics.saved();
      if (next.pinned) track('goal_pinned');
      if (next.status === 'achieved') track('goal_achieved');
      replaceInStore(updated);
      setData((current) => (current ? { ...current, goal: updated } : current));
      // Archiving the pinned goal pins another on the server; Home reads it.
      invalidateGoals();
    } catch (err) {
      // A pin that raced another one: the list is out of date either way.
      invalidateGoals();
      await dialog.alert({
        title: 'Not changed',
        message: getFriendlyErrorMessage(err, 'Unable to change this goal.'),
        tone: 'error',
      });
    }
  };

  const handleEdit = async (input: GoalInput) => {
    if (!token) throw new Error('Please sign in again.');
    const updated = await updateGoal(token, goalId, input);
    haptics.saved();
    replaceInStore(updated);
    setData((current) => (current ? { ...current, goal: updated } : current));
    setIsEditOpen(false);
  };

  const handleDelete = async () => {
    setIsMenuOpen(false);
    if (!token || !goal) return;
    const count = transactionCount;
    const confirmed = await dialog.confirm({
      title: `Delete ${goal.name}?`,
      message:
        count === 0
          ? 'The goal goes. Nothing else changes.'
          : count === 1
            ? 'Its transaction stays in your list; it just won’t count towards a goal any more.'
            : `Its ${count} transactions stay in your list; they just won’t count towards a goal any more.`,
      confirmLabel: 'Delete goal',
      destructive: true,
    });
    if (!confirmed) return;
    try {
      await deleteGoal(token, goal.id);
      haptics.saved();
      dropFromStore(goal.id);
      // Deleting the pinned goal pins another on the server; Home reads it.
      invalidateGoals();
      router.back();
    } catch (err) {
      await dialog.alert({
        title: 'Not deleted',
        message: getFriendlyErrorMessage(err, 'Unable to delete this goal.'),
        tone: 'error',
      });
    }
  };

  const openDetail = (item: Transaction) => {
    router.push({
      pathname: '/entry/[id]',
      params: {
        id: item.id,
        name: item.name,
        category: item.category,
        amount: toAmountString(Math.abs(item.amount)),
        entryType: item.entryType ?? 'expense',
        section: item.section,
        mode: item.mode ?? '',
        notes: item.notes ?? '',
        merchant: item.merchant ?? '',
        dateLabel: item.dateLabel ?? '',
        rawDate: item.rawDate ?? '',
        tag: item.tag ?? '',
      },
    });
  };

  const menuOptions: PickerOption[] = goal
    ? [
        { key: 'edit', label: 'Edit goal', icon: 'pencil-outline', testID: 'goal-menu-edit' },
        ...(!goal.pinned && goal.status !== 'archived'
          ? [
              {
                key: 'pin',
                label: 'Show on Home',
                icon: 'pin-outline' as const,
                testID: 'goal-menu-pin',
              },
            ]
          : []),
        ...(goal.status === 'active'
          ? [
              {
                key: 'pause',
                label: 'Pause',
                icon: 'pause-circle-outline' as const,
                testID: 'goal-menu-pause',
              },
            ]
          : []),
        ...(goal.status === 'paused' || goal.status === 'archived' || goal.status === 'achieved'
          ? [
              {
                key: 'resume',
                label: 'Make active again',
                icon: 'play-circle-outline' as const,
                testID: 'goal-menu-resume',
              },
            ]
          : []),
        ...(goal.status !== 'achieved'
          ? [
              {
                key: 'done',
                label: 'Mark done',
                icon: 'check-circle-outline' as const,
                testID: 'goal-menu-done',
              },
            ]
          : []),
        ...(goal.progress.saved > 0
          ? [
              {
                key: 'take_out',
                label: 'Take money out',
                icon: 'cash-minus' as const,
                testID: 'goal-menu-take-out',
              },
            ]
          : []),
        ...(goal.status !== 'archived'
          ? [
              {
                key: 'archive',
                label: 'Archive',
                icon: 'archive-outline' as const,
                testID: 'goal-menu-archive',
              },
            ]
          : []),
        {
          key: 'delete',
          label: 'Delete goal',
          icon: 'trash-can-outline',
          testID: 'goal-menu-delete',
        },
      ]
    : [];

  const onMenu = (key: string) => {
    if (!goal) return;
    switch (key) {
      case 'edit':
        setIsMenuOpen(false);
        setIsEditOpen(true);
        return;
      case 'pin':
        void change({ pinned: true });
        return;
      case 'pause':
        void change({ status: 'paused' });
        return;
      case 'resume':
        void change({ status: 'active' });
        return;
      case 'done':
        void change({ status: 'achieved' });
        return;
      case 'archive':
        void change({ status: 'archived' });
        return;
      case 'take_out':
        setIsMenuOpen(false);
        setAside.open(goal, 'take_out');
        return;
      default:
        void handleDelete();
    }
  };

  const months = data?.months ?? [];
  const biggestMonth = Math.max(
    1,
    goal?.progress.month_needed ?? 0,
    ...months.map((m) => m.set_aside)
  );
  const stateTone =
    goal?.progress.state === 'behind'
      ? 'warning'
      : goal?.progress.state === 'done'
        ? 'positive'
        : 'muted';

  return (
    <SafeAreaView
      style={[styles.flex, { backgroundColor: colors.background }]}
      edges={['top', 'left', 'right']}>
      <ScreenHeader
        title={goal ? goalLabel(goal) : 'Goal'}
        onBack={() => router.back()}
        rightIcon={goal ? 'dots-horizontal' : undefined}
        rightAccessibilityLabel="Goal actions"
        onRightPress={() => setIsMenuOpen(true)}
      />
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.content, { paddingBottom: bottomInset }]}>
        {isLoading && !data ? (
          <SkeletonFrame label="Loading goal" testID="goal-skeleton">
            <SkeletonRows count={4} showAmount lines={2} />
          </SkeletonFrame>
        ) : error && !data ? (
          <StateView
            icon="wifi-off"
            title="This goal did not load"
            message={error}
            actionLabel="Try again"
            onAction={() => void loadGoal()}
          />
        ) : goal ? (
          <>
            <View
              testID="goal-hero"
              style={[
                styles.card,
                styles.hero,
                { backgroundColor: colors.card, borderColor: colors.border },
              ]}>
              <View style={[styles.heroTile, { backgroundColor: colors.selectedFill }]}>
                <ThemedText style={styles.heroEmoji}>{goal.emoji || '🎯'}</ThemedText>
              </View>
              <ThemedText tone="muted" style={styles.small}>
                {describePlan(goal)}
              </ThemedText>
              <ThemedText testID="goal-saved" style={[styles.heroAmount, { color: colors.text }]}>
                {formatMoney(goal.progress.saved)}
              </ThemedText>
              <ThemedText tone="muted" style={styles.body}>
                of {formatMoney(goal.target_amount)} · {goal.progress.percent}%
              </ThemedText>
              <View style={[styles.track, styles.heroTrack, { backgroundColor: colors.track }]}>
                <View
                  style={[
                    styles.fill,
                    {
                      width: `${goal.progress.percent}%`,
                      backgroundColor:
                        goal.progress.state === 'behind' ? colors.warning : colors.positive,
                    },
                  ]}
                />
              </View>
              <ThemedText testID="goal-state" tone={stateTone} style={[styles.body, styles.center]}>
                {goal.progress.state === 'behind'
                  ? `${goalStateLabel(goal)} by ${formatMoney(goal.progress.behind_by)}. Setting aside this month catches you up.`
                  : goalStateLabel(goal)}
              </ThemedText>
            </View>

            {goal.progress.state !== 'done' && goal.status !== 'archived' ? (
              <View
                style={[
                  styles.card,
                  styles.month,
                  { backgroundColor: colors.card, borderColor: colors.border },
                ]}>
                <ThemedText tone="muted" style={styles.sectionLabel}>
                  This month
                </ThemedText>
                <ThemedText
                  testID="goal-month-line"
                  style={[styles.monthLine, { color: colors.text }]}>
                  {goalMonthLine(goal)}
                </ThemedText>
                {goalAcceptsSetAside(goal) ? (
                  <Button
                    testID="goal-set-aside"
                    label="Set aside"
                    icon="piggy-bank-outline"
                    height={44}
                    onPress={() => setAside.open(goal)}
                  />
                ) : null}
                <ThemedText tone="muted" style={[styles.small, styles.center]}>
                  Log money you moved for this goal. Finnri never holds or moves it.
                </ThemedText>
              </View>
            ) : null}

            {months.some((month) => month.set_aside !== 0) ? (
              <View>
                <ThemedText tone="muted" style={styles.sectionTitle}>
                  Last six months
                </ThemedText>
                <View
                  style={[
                    styles.card,
                    styles.bars,
                    { backgroundColor: colors.card, borderColor: colors.border },
                  ]}
                  accessibilityLabel="Set aside in each of the last six months">
                  {months.map((month) => (
                    <View key={month.month} style={styles.barColumn}>
                      <View style={styles.barSpace}>
                        <View
                          style={[
                            styles.bar,
                            {
                              height: `${Math.max(2, (Math.max(0, month.set_aside) / biggestMonth) * 100)}%`,
                              backgroundColor: colors.positive,
                            },
                          ]}
                        />
                      </View>
                      <ThemedText tone="muted" style={styles.barLabel}>
                        {goalMonthLabel(month.month).split(' ')[0]}
                      </ThemedText>
                    </View>
                  ))}
                </View>
              </View>
            ) : null}

            {/* B4b: last month's leaks for this goal, and its pledges. */}
            {data ? (
              <GoalLeaksCard
                goalId={goal.id}
                goalName={goal.name}
                leaks={data.leaks}
                pledges={data.pledges}
                onChanged={() => void loadGoal()}
              />
            ) : null}

            {data && data.investments.length > 0 ? (
              <View>
                <ThemedText tone="muted" style={styles.sectionTitle}>
                  Investments counting towards it
                </ThemedText>
                <View
                  style={[
                    styles.card,
                    { backgroundColor: colors.card, borderColor: colors.border },
                  ]}>
                  {data.investments.map((investment, index) => (
                    <View
                      key={investment.id}
                      style={[
                        styles.investment,
                        index > 0 && { borderTopWidth: 1, borderTopColor: colors.border },
                      ]}>
                      <MaterialCommunityIcons name="chart-line" size={18} color={colors.muted} />
                      <ThemedText
                        numberOfLines={1}
                        style={[styles.flex, styles.body, { color: colors.text }]}>
                        {investment.name}
                      </ThemedText>
                      <ThemedText style={[styles.body, { color: colors.text }]}>
                        {formatMoney(investment.amount)}
                      </ThemedText>
                    </View>
                  ))}
                </View>
                <ThemedText tone="muted" style={[styles.small, styles.hint]}>
                  Each instalment counts at what you paid in. No returns are assumed.
                </ThemedText>
              </View>
            ) : null}

            <View>
              <ThemedText tone="muted" style={styles.sectionTitle}>
                {transactionCount === 1 ? '1 transaction' : `${transactionCount} transactions`}
              </ThemedText>
              {transactions.length === 0 ? (
                <View
                  style={[
                    styles.card,
                    styles.empty,
                    { backgroundColor: colors.card, borderColor: colors.border },
                  ]}>
                  <ThemedText tone="muted" style={[styles.body, styles.center]}>
                    Nothing set aside yet. Tap Set aside when you move money for this goal.
                  </ThemedText>
                </View>
              ) : (
                <View
                  style={[
                    styles.card,
                    { backgroundColor: colors.card, borderColor: colors.border },
                  ]}>
                  {transactions.map((transaction, index) => (
                    <TransactionItem
                      key={transaction.id}
                      icon={transaction.icon}
                      title={transaction.name}
                      category={transaction.category}
                      subtitle={transaction.section}
                      amount={Math.abs(transaction.amount)}
                      date={transaction.timeLabel ?? ''}
                      color={transaction.color}
                      bgColor={transaction.bgColor}
                      isIncome={transaction.entryType === 'income'}
                      variant="list"
                      showDivider={index < transactions.length - 1}
                      onPress={() => openDetail(transaction)}
                    />
                  ))}
                </View>
              )}
              {hasMore ? (
                <View style={styles.more}>
                  {isLoadingMore ? (
                    <ActivityIndicator color={colors.muted} />
                  ) : (
                    <Button
                      label="Show more"
                      variant="outline"
                      height={36}
                      onPress={() => void loadMore()}
                    />
                  )}
                </View>
              ) : null}
            </View>
          </>
        ) : null}
      </ScrollView>

      <PickerSheet
        visible={isMenuOpen}
        title={goal?.name ?? 'Goal'}
        onClose={() => setIsMenuOpen(false)}>
        <PickerOptionList
          accessibilityLabel="Goal actions"
          selectedKey={null}
          options={menuOptions}
          onSelect={onMenu}
        />
      </PickerSheet>

      <GoalFormSheet
        visible={isEditOpen}
        goal={goal}
        onClose={() => setIsEditOpen(false)}
        onSave={handleEdit}
      />

      {setAside.modal}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  content: {
    gap: 14,
    paddingHorizontal: 16,
    paddingTop: 8,
  },
  card: {
    borderWidth: 1,
    borderRadius: 16,
    overflow: 'hidden',
  },
  hero: {
    alignItems: 'center',
    gap: 6,
    padding: 20,
  },
  heroTile: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  heroEmoji: {
    fontSize: 28,
    lineHeight: 34,
  },
  heroAmount: {
    fontSize: 32,
    lineHeight: 40,
    fontWeight: '700',
  },
  heroTrack: {
    alignSelf: 'stretch',
    marginVertical: 6,
  },
  track: {
    height: 8,
    borderRadius: 4,
    overflow: 'hidden',
  },
  fill: {
    height: 8,
    borderRadius: 4,
  },
  month: {
    gap: 10,
    padding: 16,
  },
  monthLine: {
    fontSize: 17,
    lineHeight: 24,
    fontWeight: '600',
  },
  sectionLabel: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
    textTransform: 'uppercase',
  },
  sectionTitle: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
    marginBottom: 8,
  },
  bars: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    padding: 16,
    height: 140,
  },
  barColumn: {
    flex: 1,
    alignItems: 'center',
    gap: 6,
    height: '100%',
  },
  barSpace: {
    flex: 1,
    width: '100%',
    justifyContent: 'flex-end',
  },
  bar: {
    width: '100%',
    borderRadius: 4,
  },
  barLabel: {
    fontSize: 11,
    lineHeight: 14,
  },
  investment: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 48,
    paddingHorizontal: 14,
  },
  empty: {
    padding: 20,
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
  hint: {
    marginTop: 6,
  },
  more: {
    alignItems: 'center',
    paddingTop: 12,
  },
});
