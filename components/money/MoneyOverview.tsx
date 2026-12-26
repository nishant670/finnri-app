import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useFocusEffect, useRouter, useScrollToTop } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';

import { cardVisual, recurringVisuals, refundVisual } from '@/components/money/money-visuals';
import { DueStatusLine, useDueActions } from '@/components/money/useDueActions';
import { AccountThumb } from '@/components/accounts/AccountSketch';
import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/Button';
import { ListRow } from '@/components/ui/ListRow';
import { SkeletonCards, SkeletonFrame } from '@/components/ui/Skeleton';
import { SCREEN_GUTTER } from '@/components/ui/theme-primitives';
import { useAuthStore } from '@/hooks/use-auth-store';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { artForAccount } from '@/lib/account-display';
import { isLinkedAccount } from '@/lib/account-links';
import { fetchAccounts, type Account } from '@/lib/accounts';
import { categoryVisual } from '@/lib/categories';
import { formatApiDate } from '@/lib/datetime';
import { GoalRow } from '@/components/goals/GoalRow';
import { useGoals } from '@/lib/goals';
import { fetchDashboard, type DashboardBudgetStatus } from '@/lib/insights';
import { formatMoney } from '@/lib/money';
import { accountKindGroups, cardTotalSummary, dueAction, overviewBudgets, overviewDues } from '@/lib/money-overview';
import { kindOf } from '@/lib/recurring';
import { fetchRefundables, type RefundableEntry } from '@/lib/refundables';
import { fetchSubscriptions, type Subscription } from '@/lib/subscriptions';
import {
  buildUpcomingDues,
  summariseDueMonth,
  dueStatusLabel,
  isIncomingDue,
  totalUpcomingAmount,
  type UpcomingDue,
} from '@/lib/upcoming';

const HORIZON_DAYS = 30;

const NOT_LOADED = 'This did not load. Pull down to try again.';

export type MoneyFullList = 'bills' | 'budgets' | 'goals' | 'accounts';

/**
 * Money opens on one overview (P17, board R5-Money-Proposals): what is due,
 * what the cards owe, the accounts by kind, the budgets and the goals. Each
 * section's "See all" opens its full list. A section with nothing in it is a
 * chip at the foot instead (cleaner screens, 23 Dec).
 */
export function MoneyOverview({
  onOpenList,
  onAddTo,
}: {
  onOpenList: (list: MoneyFullList) => void;
  /** Opens a list with its add form already up. */
  onAddTo: (list: Exclude<MoneyFullList, 'accounts'>) => void;
}) {
  const router = useRouter();
  const { colors } = useThemeTokens();
  const { token } = useAuthStore();
  const scrollRef = useRef<ScrollView>(null);
  useScrollToTop(scrollRef);

  const [accounts, setAccounts] = useState<Account[]>([]);
  const [subscriptions, setSubscriptions] = useState<Subscription[]>([]);
  const [refundables, setRefundables] = useState<RefundableEntry[]>([]);
  const [budgets, setBudgets] = useState<DashboardBudgetStatus[]>([]);
  /** This month's spending on the dashboard's terms (Home's figure); null until it loads. */
  const [monthSpent, setMonthSpent] = useState<{ total: number; count: number } | null>(null);
  /** Which reads have come back at least once: a failed one is not an empty one. */
  const [read, setRead] = useState({
    accounts: false,
    subscriptions: false,
    budgets: false,
    goals: false,
  });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const goals = useGoals((state) => state.goals);
  const loadGoals = useGoals((state) => state.load);

  const load = useCallback(
    async (mode: 'first' | 'refresh' | 'quiet' = 'quiet') => {
      if (!token) {
        setLoading(false);
        return;
      }
      if (mode === 'refresh') setRefreshing(true);
      const now = new Date();
      const monthStart = formatApiDate(new Date(now.getFullYear(), now.getMonth(), 1));
      // Each source stands alone: a slow dashboard should not blank the dues.
      const [nextAccounts, nextSubscriptions, nextRefundables, dashboard] = await Promise.all([
        fetchAccounts(token).catch(() => null),
        fetchSubscriptions(token).catch(() => null),
        fetchRefundables(token).catch(() => null),
        fetchDashboard(token, monthStart, formatApiDate(now)).catch(() => null),
        loadGoals(token, { force: mode !== 'quiet' }).catch(() => null),
      ]);
      if (nextAccounts) setAccounts(nextAccounts);
      if (nextSubscriptions) setSubscriptions(nextSubscriptions);
      if (nextRefundables) setRefundables(nextRefundables);
      if (dashboard) {
        setBudgets(dashboard.budget_statuses ?? []);
        setMonthSpent(
          dashboard.summary
            ? {
                total: dashboard.summary.total_spent,
                count: dashboard.summary.expense_count ?? dashboard.summary.transaction_count,
              }
            : null
        );
      }
      // A quiet goals read keeps its failure to itself; the store knows.
      const goalStore = useGoals.getState();
      setRead((current) => ({
        accounts: current.accounts || nextAccounts !== null,
        subscriptions: current.subscriptions || nextSubscriptions !== null,
        budgets: current.budgets || dashboard !== null,
        goals: current.goals || goalStore.loadedAt > 0,
      }));
      setLoading(false);
      setRefreshing(false);
    },
    [loadGoals, token]
  );

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  const dues = useMemo(
    () => buildUpcomingDues({ subscriptions, accounts, refundables, horizonDays: HORIZON_DAYS }),
    [accounts, refundables, subscriptions]
  );
  // The same figure Bills & dues leads with: left to pay this calendar month.
  const dueMonth = useMemo(() => summariseDueMonth({ subscriptions, accounts }), [subscriptions, accounts]);
  const dueTotal = dueMonth.leftToPay;
  const overdueTotal = totalUpcomingAmount(dues.filter((due) => due.state === 'overdue'));
  const shownDues = overviewDues(dues);
  const shownBudgets = overviewBudgets(budgets);
  const cards = cardTotalSummary(accounts);
  const groups = accountKindGroups(accounts);
  // The dashboard's total counts spending logged without an account too, so
  // it matches Home; the accounts' own sums are only the fallback.
  const spentThisMonth =
    monthSpent?.total ??
    accounts.reduce((sum, account) => sum + (account.summary?.spent_this_month ?? 0), 0);

  const { accessoryFor, sheet } = useDueActions({
    token,
    accounts,
    subscriptions,
    onChanged: () => void load(),
  });

  const visualFor = (due: UpcomingDue) => {
    if (due.kind === 'card') return cardVisual;
    if (due.kind === 'refund') return refundVisual;
    const item = subscriptions.find((subscription) => subscription.id === due.sourceID);
    return recurringVisuals[item ? kindOf(item) : 'subscription'];
  };

  const openDue = (due: UpcomingDue) => {
    if (due.kind === 'card') {
      router.push({ pathname: '/accounts/[id]', params: { id: String(due.sourceID) } });
    } else if (due.kind === 'refund') {
      router.push({ pathname: '/entry/[id]', params: { id: String(due.sourceID) } });
    } else {
      onOpenList('bills');
    }
  };

  const known = { ...read, bills: read.subscriptions && read.accounts };
  // Something tracked but nothing due soon is not a missing section.
  const tracksBills = subscriptions.some((item) => item.status !== 'cancelled');
  const missing = {
    bills: known.bills && dues.length === 0 && !tracksBills,
    budgets: known.budgets && budgets.length === 0,
    goals: known.goals && goals.length === 0,
    accounts: known.accounts && groups.length === 0,
  };
  const starters = [
    { shown: missing.bills, label: 'Bill', spoken: 'a bill', onPress: () => onAddTo('bills') },
    { shown: missing.budgets, label: 'Budget', spoken: 'a budget', onPress: () => onAddTo('budgets') },
    { shown: missing.goals, label: 'Goal', spoken: 'a goal', onPress: () => onAddTo('goals') },
    {
      shown: missing.accounts,
      label: 'Account',
      spoken: 'an account',
      onPress: () => router.push('/accounts/manage'),
    },
  ].filter((starter) => starter.shown);

  const cardStyle = [styles.card, { backgroundColor: colors.card, borderColor: colors.border }];

  if (loading) {
    return (
      <View style={styles.loading}>
        <SkeletonFrame label="Loading money" testID="money-overview-skeleton">
          <SkeletonCards count={3} lines={2} radius={16} />
        </SkeletonFrame>
      </View>
    );
  }

  return (
    <>
      <ScrollView
        ref={scrollRef}
        testID="money-overview"
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void load('refresh')}
            tintColor={colors.muted}
          />
        }
        contentContainerStyle={styles.content}>
        {/* The two figures Money is opened for. */}
        <View style={styles.stats}>
          <Pressable
            accessibilityRole="button"
            onPress={() => onOpenList('bills')}
            style={[styles.stat, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <ThemedText tone="muted" style={styles.statLabel}>
              {`Left to pay in ${dueMonth.label}`}
            </ThemedText>
            <ThemedText
              numberOfLines={1}
              adjustsFontSizeToFit
              style={[styles.statValue, { color: colors.text }]}>
              {formatMoney(dueTotal)}
            </ThemedText>
            <ThemedText
              numberOfLines={2}
              style={[
                styles.statCaption,
                overdueTotal > 0
                  ? { color: colors.negative, fontWeight: '600' }
                  : { color: colors.muted },
              ]}>
              {overdueTotal > 0 ? `${formatMoney(overdueTotal)} overdue` : 'Nothing overdue'}
            </ThemedText>
          </Pressable>
          {cards.cards > 0 ? (
            <Pressable
              testID="money-card-total"
              accessibilityRole="button"
              accessibilityLabel={`${cards.headline}, ${cards.caption}`}
              onPress={() => onOpenList('accounts')}
              style={[styles.stat, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <ThemedText tone="muted" style={styles.statLabel}>
                Owed on cards
              </ThemedText>
              <ThemedText
                numberOfLines={1}
                adjustsFontSizeToFit
                style={[styles.statValue, { color: colors.text }]}>
                {formatMoney(cards.outstanding)}
              </ThemedText>
              <ThemedText tone="muted" numberOfLines={2} style={styles.statCaption}>
                {cards.caption}
              </ThemedText>
            </Pressable>
          ) : (
            <View
              style={[styles.stat, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <ThemedText tone="muted" style={styles.statLabel}>
                Spent this month
              </ThemedText>
              <ThemedText
                numberOfLines={1}
                adjustsFontSizeToFit
                style={[styles.statValue, { color: colors.text }]}>
                {formatMoney(spentThisMonth)}
              </ThemedText>
              <ThemedText tone="muted" numberOfLines={2} style={styles.statCaption}>
                {monthSpent
                  ? `${monthSpent.count} expense${monthSpent.count === 1 ? '' : 's'} so far`
                  : `across ${accounts.length} account${accounts.length === 1 ? '' : 's'}`}
              </ThemedText>
            </View>
          )}
        </View>

        {/* Bills & dues (P18): renewals, card statements and refunds in one place. */}
        {missing.bills ? null : (
          <>
            <SectionHeading
              title="Bills & dues"
              link="See all"
              onLink={() => onOpenList('bills')}
              onAdd={() => onAddTo('bills')}
            />
            {shownDues.length > 0 ? (
              <View style={cardStyle}>
                {shownDues.map((due, index) => {
                  const visual = visualFor(due);
                  const isRefund = isIncomingDue(due);
                  const amount =
                    due.amount === null
                      ? '—'
                      : isRefund
                        ? formatMoney(due.amount, { sign: 'always' })
                        : formatMoney(due.amount);
                  const action = dueAction(due);
                  const status = dueStatusLabel(due);
                  const tone =
                    due.state === 'overdue'
                      ? due.incoming
                        ? 'warning'
                        : 'negative'
                      : due.state === 'scheduled'
                        ? 'muted'
                        : due.incoming
                          ? 'positive'
                          : 'warning';
                  return action ? (
                    <ListRow
                      key={due.key}
                      icon={visual.icon}
                      hue={visual.hue}
                      title={due.title}
                      divider={index > 0}
                      onPress={() => openDue(due)}
                      accessibilityLabel={`${due.title}, ${amount}, ${status}`}
                      accessory={<View style={styles.accessory}>{accessoryFor(due)}</View>}>
                      <DueStatusLine due={due} />
                    </ListRow>
                  ) : (
                    <ListRow
                      key={due.key}
                      icon={visual.icon}
                      hue={visual.hue}
                      title={due.title}
                      meta={due.subtitle}
                      amount={amount}
                      amountTone={isRefund ? 'positive' : 'default'}
                      status={status}
                      statusTone={tone}
                      divider={index > 0}
                      onPress={() => openDue(due)}
                    />
                  );
                })}
              </View>
            ) : (
              <QuietLine>{known.bills ? 'Nothing due in the next 30 days.' : NOT_LOADED}</QuietLine>
            )}
          </>
        )}

        {/* Accounts by kind. */}
        {missing.accounts ? null : (
          <>
            <SectionHeading
              title="Accounts"
              link="See all"
              onLink={() => onOpenList('accounts')}
              onAdd={() => router.push('/accounts/manage')}
            />
            {groups.length > 0 ? (
              <View style={cardStyle}>
                {groups.map((group, index) => (
                  <ListRow
                    key={group.key}
                    icon={group.icon as never}
                    hue={group.hue}
                    // The kind's first account that holds or owes money, drawn as
                    // its object in its look (audit L2).
                    leading={<KindThumb accounts={group.accounts} />}
                    title={group.label}
                    meta={
                      group.key === 'cards'
                        ? `${group.accounts.length} card${group.accounts.length === 1 ? '' : 's'}`
                        : group.key === 'paylater'
                          ? `${group.accounts.length} line${group.accounts.length === 1 ? '' : 's'}`
                          : `${group.accounts.length} account${group.accounts.length === 1 ? '' : 's'}`
                    }
                    amount={group.amount !== null ? formatMoney(group.amount) : undefined}
                    status={group.amount !== null ? group.amountLabel : undefined}
                    divider={index > 0}
                    // Cards open drawn in full, bill on the face (board R18-AllCards).
                    onPress={() => (group.key === 'cards' ? router.push('/cards') : onOpenList('accounts'))}
                  />
                ))}
              </View>
            ) : (
              <QuietLine>{NOT_LOADED}</QuietLine>
            )}
          </>
        )}

        {/* Budgets are free: they cost no AI to run. */}
        {missing.budgets ? null : (
          <>
            <SectionHeading
              title="Budgets"
              link={budgets.length > shownBudgets.length ? `See all ${budgets.length}` : 'See all'}
              onLink={() => onOpenList('budgets')}
              onAdd={() => onAddTo('budgets')}
            />
            {budgets.length > 0 ? (
              <View style={cardStyle}>
                {shownBudgets.map((budget, index) => {
                  const visual = budget.category ? categoryVisual(budget.category) : null;
                  const share =
                    budget.limit_amount > 0
                      ? Math.min(1, budget.spent_amount / budget.limit_amount)
                      : 0;
                  const barColor =
                    budget.status === 'exceeded'
                      ? colors.negative
                      : budget.status === 'watch'
                        ? colors.warning
                        : (visual?.color ?? colors.accent);
                  return (
                    <ListRow
                      key={budget.budget_id}
                      icon={visual ? visual.icon : 'chart-donut'}
                      hue={visual ? visual.color : '#64748B'}
                      title={budget.name}
                      amount={`${formatMoney(budget.spent_amount)} of ${formatMoney(budget.limit_amount)}`}
                      divider={index > 0}
                      onPress={() => onOpenList('budgets')}>
                      <View style={[styles.track, { backgroundColor: colors.track }]}>
                        <View
                          style={[styles.fill, { width: `${share * 100}%`, backgroundColor: barColor }]}
                        />
                      </View>
                    </ListRow>
                  );
                })}
              </View>
            ) : (
              <QuietLine>{NOT_LOADED}</QuietLine>
            )}
          </>
        )}

        {/* Goals are free too: rules over what the user logged (B2). */}
        {missing.goals ? null : (
          <>
            <SectionHeading
              title="Goals"
              link="See all"
              onLink={() => onOpenList('goals')}
              onAdd={() => onAddTo('goals')}
            />
            {goals.length > 0 ? (
              <View style={cardStyle}>
                {goals.slice(0, 3).map((goal, index) => (
                  <GoalRow
                    key={goal.id}
                    goal={goal}
                    divider={index > 0}
                    onPress={() => router.push({ pathname: '/goals/[id]', params: { id: String(goal.id) } })}
                  />
                ))}
              </View>
            ) : (
              <QuietLine>{NOT_LOADED}</QuietLine>
            )}
          </>
        )}

        {/* One row for whatever is not set up yet, in place of a heading and a
            pitch for each. With nothing but the figures above, it is where to
            start, and says so. */}
        {starters.length > 0 ? (
          <View style={styles.starters}>
            {missing.bills && missing.budgets && missing.goals ? (
              <ThemedText
                accessibilityRole="header"
                style={[styles.headingText, { color: colors.text }]}>
                Start with one of these
              </ThemedText>
            ) : null}
            <View style={styles.chips}>
              {starters.map((starter) => (
                <Button
                  key={starter.label}
                  label={starter.label}
                  accessibilityLabel={`Add ${starter.spoken}`}
                  icon="plus"
                  variant="outline"
                  height={40}
                  hitSlop={4}
                  onPress={starter.onPress}
                />
              ))}
            </View>
          </View>
        ) : null}
      </ScrollView>
      {sheet}
    </>
  );
}

function KindThumb({ accounts }: { accounts: Account[] }) {
  const account = accounts.find((candidate) => !isLinkedAccount(candidate)) ?? accounts[0];
  return account ? <AccountThumb art={artForAccount(account)} /> : null;
}

function SectionHeading({
  title,
  link,
  onLink,
  onAdd,
}: {
  title: string;
  link: string;
  onLink: () => void;
  /** "+ Add" beside the link, so adding is not one screen deeper. */
  onAdd: () => void;
}) {
  const { colors } = useThemeTokens();
  return (
    <View style={styles.heading}>
      <ThemedText accessibilityRole="header" style={[styles.headingText, { color: colors.text }]}>
        {title}
      </ThemedText>
      <View style={styles.headingActions}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Add, ${title}`}
          onPress={onAdd}
          hitSlop={10}
          style={styles.link}>
          <MaterialCommunityIcons name="plus" size={18} color={colors.text} />
          <ThemedText style={[styles.linkLabel, { color: colors.text }]}>Add</ThemedText>
        </Pressable>
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={`${link}, ${title}`}
          onPress={onLink}
          hitSlop={10}
          style={styles.link}>
          <ThemedText style={[styles.linkLabel, { color: colors.text }]}>{link}</ThemedText>
          <MaterialCommunityIcons name="chevron-right" size={18} color={colors.text} />
        </Pressable>
      </View>
    </View>
  );
}

/** The one muted line of a section that has no rows to show. */
function QuietLine({ children }: { children: string }) {
  return (
    <ThemedText tone="muted" style={styles.quiet}>
      {children}
    </ThemedText>
  );
}

const styles = StyleSheet.create({
  loading: {
    paddingHorizontal: SCREEN_GUTTER,
    paddingTop: 12,
  },
  content: {
    paddingTop: 4,
    paddingBottom: 40,
  },
  stats: {
    flexDirection: 'row',
    gap: 10,
    marginHorizontal: SCREEN_GUTTER,
  },
  stat: {
    flex: 1,
    minWidth: 0,
    gap: 2,
    paddingVertical: 14,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderRadius: 16,
  },
  statLabel: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
  },
  statValue: {
    fontSize: 22,
    lineHeight: 28,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  statCaption: {
    fontSize: 12,
    lineHeight: 16,
  },
  heading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 32,
    marginTop: 22,
    marginBottom: 8,
    marginHorizontal: SCREEN_GUTTER,
  },
  headingText: {
    fontSize: 14,
    lineHeight: 18,
    fontWeight: '700',
  },
  headingActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  link: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    minHeight: 32,
  },
  linkLabel: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
  },
  card: {
    marginHorizontal: SCREEN_GUTTER,
    borderWidth: 1,
    borderRadius: 16,
    overflow: 'hidden',
  },
  accessory: {
    paddingRight: 10,
  },
  track: {
    height: 6,
    marginTop: 6,
    borderRadius: 3,
    overflow: 'hidden',
  },
  fill: {
    height: 6,
    borderRadius: 3,
  },
  quiet: {
    marginHorizontal: SCREEN_GUTTER,
    fontSize: 13,
    lineHeight: 18,
  },
  starters: {
    gap: 10,
    marginTop: 22,
    marginHorizontal: SCREEN_GUTTER,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
});
