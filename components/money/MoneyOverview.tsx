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
import { withAlpha } from '@/constants/theme';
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
import { accountKindGroups, cardTotalSummary, dueAction, overviewDues } from '@/lib/money-overview';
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

export type MoneyFullList = 'bills' | 'budgets' | 'goals' | 'accounts';

/**
 * Money opens on one overview (P17, board R5-Money-Proposals): what is due,
 * what the cards owe, the budget, and the accounts by kind. Each section's
 * "See all" opens its full list.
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
        <SectionHeading
          title="Bills & dues"
          link={dues.length > 0 ? 'See all' : undefined}
          onLink={() => onOpenList('bills')}
          onAdd={dues.length > 0 ? () => onAddTo('bills') : undefined}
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
          <EmptyRow
            icon="calendar-check"
            title="Nothing due in the next 30 days"
            body="Renewals, card due dates and money expected back show up here."
            actionLabel="Add"
            onAction={() => onAddTo('bills')}
          />
        )}

        {/* Budgets are free: they cost no AI to run. */}
        <SectionHeading
          title="Budgets"
          link={budgets.length > 0 ? 'See all' : undefined}
          onLink={() => onOpenList('budgets')}
          onAdd={budgets.length > 0 ? () => onAddTo('budgets') : undefined}
        />
        {budgets.length > 0 ? (
          <View style={cardStyle}>
            {budgets.map((budget, index) => {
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
          <EmptyRow
            icon="target"
            title="Set a monthly budget"
            body="See what is left as you spend."
            actionLabel="Add"
            onAction={() => onAddTo('budgets')}
          />
        )}

        {/* Goals are free too: rules over what the user logged (B2). */}
        <SectionHeading
          title="Goals"
          link={goals.length > 0 ? 'See all' : undefined}
          onLink={() => onOpenList('goals')}
          onAdd={goals.length > 0 ? () => onAddTo('goals') : undefined}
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
          <EmptyRow
            icon="piggy-bank-outline"
            title="Save for something"
            body="A trip, a phone, an emergency fund: see what to set aside each month."
            actionLabel="Add"
            onAction={() => onAddTo('goals')}
          />
        )}

        {/* B6: "Can I afford it?", free, from what the user logged (A1, A2). */}
        <View style={cardStyle}>
          <ListRow
            testID="money-plan-purchase"
            icon="cart-check"
            hue="#0EA5E9"
            title="Plan a purchase"
            meta="Can I afford it? Based on what you logged"
            chevron
            onPress={() => router.push('/plan-purchase')}
          />
        </View>

        {/* Accounts by kind. */}
        <SectionHeading
          title="Accounts"
          link={accounts.length > 0 ? 'See all' : undefined}
          onLink={() => onOpenList('accounts')}
          onAdd={accounts.length > 0 ? () => router.push('/accounts/manage') : undefined}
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
          <EmptyRow
            icon="bank-outline"
            title="Add your first account"
            body="Drafts pick the right bank or card once Finnri knows them."
            actionLabel="Add"
            onAction={() => router.push('/accounts/manage')}
          />
        )}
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
  link?: string;
  onLink: () => void;
  /** "+ Add" beside the link, so adding is not one screen deeper. */
  onAdd?: () => void;
}) {
  const { colors } = useThemeTokens();
  return (
    <View style={styles.heading}>
      <ThemedText accessibilityRole="header" style={[styles.headingText, { color: colors.text }]}>
        {title}
      </ThemedText>
      <View style={styles.headingActions}>
        {onAdd ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Add, ${title}`}
            onPress={onAdd}
            hitSlop={10}
            style={styles.link}>
            <MaterialCommunityIcons name="plus" size={18} color={colors.text} />
            <ThemedText style={[styles.linkLabel, { color: colors.text }]}>Add</ThemedText>
          </Pressable>
        ) : null}
        {link ? (
          <Pressable
            accessibilityRole="link"
            accessibilityLabel={`${link}, ${title}`}
            onPress={onLink}
            hitSlop={10}
            style={styles.link}>
            <ThemedText style={[styles.linkLabel, { color: colors.text }]}>{link}</ThemedText>
            <MaterialCommunityIcons name="chevron-right" size={18} color={colors.text} />
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

function EmptyRow({
  icon,
  title,
  body,
  actionLabel,
  onAction,
}: {
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
  title: string;
  body: string;
  actionLabel: string;
  onAction: () => void;
}) {
  const { colors } = useThemeTokens();
  return (
    <View
      style={[
        styles.card,
        styles.empty,
        { backgroundColor: colors.card, borderColor: colors.border },
      ]}>
      <View style={[styles.emptyTile, { backgroundColor: withAlpha(colors.accent, 0.14) }]}>
        <MaterialCommunityIcons name={icon} size={18} color={colors.text} />
      </View>
      <View style={styles.flex}>
        <ThemedText style={[styles.emptyTitle, { color: colors.text }]}>{title}</ThemedText>
        <ThemedText tone="muted" style={styles.emptyBody}>
          {body}
        </ThemedText>
      </View>
      <Button label={actionLabel} icon="plus" variant="outline" height={36} onPress={onAction} />
    </View>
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
  empty: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    paddingLeft: 14,
  },
  emptyTile: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flex: {
    flex: 1,
    minWidth: 0,
  },
  emptyTitle: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
  },
  emptyBody: {
    fontSize: 12,
    lineHeight: 16,
  },
});
