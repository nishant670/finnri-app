import { useFocusEffect, useRouter, useScrollToTop } from 'expo-router';
import { cloneElement, Fragment, useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { RefreshControl, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { AccountThumb } from '@/components/accounts/AccountSketch';
import { useTabBarSpace } from '@/components/FloatingTabBar';
import { cardVisual, recurringVisuals, refundVisual } from '@/components/money/money-visuals';
import { BarRow, RoundTile, RowDivider, type TagTone } from '@/components/money/OverviewRows';
import { useDueActions } from '@/components/money/useDueActions';
import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/Button';
import { LineIcon } from '@/components/ui/LineIcon';
import { ListRow, type ListRowTone } from '@/components/ui/ListRow';
import { PressableView } from '@/components/ui/PressableView';
import { SkeletonCards, SkeletonFrame } from '@/components/ui/Skeleton';
import { CARD_RADIUS, SCREEN_GUTTER } from '@/components/ui/theme-primitives';
import type { useBlockScroll } from '@/components/ui/TintedBlock';
import { useAuthStore } from '@/hooks/use-auth-store';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { artForAccount } from '@/lib/account-display';
import { isLinkedAccount } from '@/lib/account-links';
import { fetchAccounts, type Account } from '@/lib/accounts';
import { categoryTile, categoryVisual } from '@/lib/categories';
import { formatApiDate } from '@/lib/datetime';
import { goalLabel, goalMonthLine, goalStateLabel, useGoals, type Goal } from '@/lib/goals';
import { fetchDashboard, type DashboardBudgetStatus } from '@/lib/insights';
import { formatMoney } from '@/lib/money';
import { accountKindGroups, cardTotalSummary, overviewBudgets, overviewDues } from '@/lib/money-overview';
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

/** The drawn gap between the page's last card and the floating bar. */
const GAP_ABOVE_BAR = 16;

/** Where a row's text starts after a 40 tile, and after a drawn account. */
const TILE_INSET = 66;
const THUMB_INSET = 72;

export type MoneyFullList = 'bills' | 'budgets' | 'goals' | 'accounts';

/**
 * Money opens on one overview (P17; visual refresh board R30-Money-Tab,
 * "Money"): what is due, what the cards owe, the accounts by kind, the budgets
 * and the goals. Each section's "See all" opens its full list. A section with
 * nothing in it is a chip at the foot instead (cleaner screens, 23 Dec).
 */
export function MoneyOverview({
  onOpenList,
  onAddTo,
  onScroll,
}: {
  onOpenList: (list: MoneyFullList) => void;
  /** Opens a list with its add form already up. */
  onAddTo: (list: Exclude<MoneyFullList, 'accounts'>) => void;
  /** From `useBlockScroll`: lets the tinted block behind the tab's top leave with the page. */
  onScroll?: ReturnType<typeof useBlockScroll>['onScroll'];
}) {
  const router = useRouter();
  const { colors, shadows, tints, mode: scheme } = useThemeTokens();
  const { token } = useAuthStore();
  const tabBarSpace = useTabBarSpace();
  const scrollRef = useRef<Animated.ScrollView>(null);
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

  /** What a due leads with: the card itself, money coming in, or its kind's tile. */
  const leadingFor = (due: UpcomingDue) => {
    if (due.kind === 'card') {
      const account = accounts.find((candidate) => candidate.id === due.sourceID);
      return { visual: cardVisual, leading: account ? <CardThumb account={account} /> : undefined };
    }
    if (due.kind === 'refund') {
      return {
        visual: refundVisual,
        leading: (
          <RoundTile
            background={colors.positiveSurface}
            foreground={colors.positive}
            lineIcon={refundVisual.lineIcon}
          />
        ),
      };
    }
    const item = subscriptions.find((subscription) => subscription.id === due.sourceID);
    const visual = recurringVisuals[item ? kindOf(item) : 'subscription'];
    return {
      visual,
      // A kind the boards draw no tile for (recurring income) is money coming in.
      leading: visual.tint ? undefined : (
        <RoundTile background={colors.positiveSurface} foreground={colors.positive} icon={visual.icon} />
      ),
    };
  };

  /**
   * "Mark paid" or "Got it" under a due. `useDueActions` makes the button as
   * the full lists draw it; here it takes the overview's drawn look, the
   * accent for money to pay and the soft fill for money coming in.
   */
  const actionFor = (due: UpcomingDue) => {
    const button = accessoryFor(due);
    if (!button) return null;
    return cloneElement(button, {
      variant: isIncomingDue(due) ? 'soft' : 'primary',
      height: 44,
      style: styles.dueButton,
    });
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

  // A raised card: white on the ground, lifted by a soft shadow in light and
  // by a hairline in dark.
  const raised = [{ backgroundColor: colors.card, borderColor: colors.edge }, shadows.raised];
  const cardStyle = [styles.card, raised];
  const statStyle = [styles.stat, raised];

  if (loading) {
    return (
      <View style={styles.loading}>
        <SkeletonFrame label="Loading money" testID="money-overview-skeleton">
          <SkeletonCards count={3} lines={2} radius={CARD_RADIUS} />
        </SkeletonFrame>
      </View>
    );
  }

  return (
    <>
      <Animated.ScrollView
        ref={scrollRef}
        testID="money-overview"
        showsVerticalScrollIndicator={false}
        onScroll={onScroll}
        scrollEventThrottle={16}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void load('refresh')}
            tintColor={colors.muted}
          />
        }
        contentContainerStyle={[styles.content, { paddingBottom: tabBarSpace + GAP_ABOVE_BAR }]}>
        {/* The two figures Money is opened for. */}
        <View style={styles.stats}>
          <PressableView
            accessibilityRole="button"
            onPress={() => onOpenList('bills')}
            style={statStyle}
            pressedStyle={styles.pressed}>
            <ThemedText tone="muted" style={styles.statLabel}>
              {`Left to pay in ${dueMonth.label}`}
            </ThemedText>
            <ThemedText numberOfLines={1} adjustsFontSizeToFit style={styles.statValue}>
              {formatMoney(dueTotal)}
            </ThemedText>
            <ThemedText
              numberOfLines={2}
              tone={overdueTotal > 0 ? 'negative' : 'muted'}
              style={styles.statCaption}>
              {overdueTotal > 0 ? `${formatMoney(overdueTotal)} overdue` : 'Nothing overdue'}
            </ThemedText>
          </PressableView>
          {cards.cards > 0 ? (
            <PressableView
              testID="money-card-total"
              accessibilityRole="button"
              accessibilityLabel={`${cards.headline}, ${cards.caption}`}
              onPress={() => onOpenList('accounts')}
              style={statStyle}
              pressedStyle={styles.pressed}>
              <ThemedText tone="muted" style={styles.statLabel}>
                Owed on cards
              </ThemedText>
              <ThemedText numberOfLines={1} adjustsFontSizeToFit style={styles.statValue}>
                {formatMoney(cards.outstanding)}
              </ThemedText>
              <ThemedText tone="muted" numberOfLines={2} style={styles.statCaption}>
                {cards.caption}
              </ThemedText>
            </PressableView>
          ) : (
            <View style={statStyle}>
              <ThemedText tone="muted" style={styles.statLabel}>
                Spent this month
              </ThemedText>
              <ThemedText numberOfLines={1} adjustsFontSizeToFit style={styles.statValue}>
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
                  const { visual, leading } = leadingFor(due);
                  const isRefund = isIncomingDue(due);
                  const amount =
                    due.amount === null
                      ? '—'
                      : isRefund
                        ? formatMoney(due.amount, { sign: 'always' })
                        : formatMoney(due.amount);
                  // Late money coming in is a nudge, not a debt.
                  const tone: ListRowTone =
                    due.state === 'overdue'
                      ? due.incoming
                        ? 'warning'
                        : 'negative'
                      : due.state === 'scheduled'
                        ? 'muted'
                        : due.incoming
                          ? 'positive'
                          : 'warning';
                  const action = actionFor(due);
                  return (
                    <Fragment key={due.key}>
                      {index > 0 ? <RowDivider inset={TILE_INSET} /> : null}
                      <ListRow
                        icon={visual.icon}
                        hue={visual.hue}
                        tint={visual.tint}
                        lineIcon={visual.lineIcon}
                        leading={leading}
                        title={due.title}
                        meta={due.subtitle}
                        amount={amount}
                        amountTone={isRefund ? 'positive' : 'default'}
                        status={dueStatusLabel(due)}
                        statusTone={tone}
                        onPress={() => openDue(due)}
                      />
                      {/* Under the row and outside its press target, so a
                          screen reader reaches the button by itself. */}
                      {action ? <View style={styles.dueAction}>{action}</View> : null}
                    </Fragment>
                  );
                })}
              </View>
            ) : known.bills ? (
              <View style={[cardStyle, styles.quietCard]}>
                <RoundTile background={colors.soft} foreground={colors.accentInk} lineIcon="clock" />
                <ThemedText variant="cardTitle" style={styles.quietText}>
                  Nothing due in the next 30 days.
                </ThemedText>
              </View>
            ) : (
              <NotLoaded />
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
                  <Fragment key={group.key}>
                    {index > 0 ? <RowDivider inset={THUMB_INSET} /> : null}
                    <ListRow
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
                      chevron
                      // Cards open drawn in full, bill on the face (board R18-AllCards).
                      onPress={() => (group.key === 'cards' ? router.push('/cards') : onOpenList('accounts'))}
                    />
                  </Fragment>
                ))}
              </View>
            ) : (
              <NotLoaded />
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
                  // A budget on all spending has no category to take a tile from.
                  const tile = visual
                    ? categoryTile(visual, scheme)
                    : { background: colors.soft, foreground: colors.accentInk };
                  const share = budget.limit_amount > 0 ? budget.spent_amount / budget.limit_amount : 0;
                  const figures = `${formatMoney(budget.spent_amount)} of ${formatMoney(budget.limit_amount)}`;
                  const state: { tag: TagTone; bar: string } =
                    budget.status === 'exceeded'
                      ? { tag: 'negative', bar: colors.negative }
                      : budget.status === 'watch'
                        ? { tag: 'warning', bar: colors.warning }
                        : { tag: 'plain', bar: colors.accent };
                  return (
                    <Fragment key={budget.budget_id}>
                      {index > 0 ? <RowDivider inset={14} /> : null}
                      <BarRow
                        tile={
                          <RoundTile
                            background={tile.background}
                            foreground={tile.foreground}
                            icon={visual?.icon}
                            lineIcon={visual ? undefined : 'target'}
                          />
                        }
                        title={budget.name}
                        sub={figures}
                        tag={`${Math.round(share * 100)}%`}
                        tagTone={state.tag}
                        share={share}
                        barColor={state.bar}
                        accessibilityLabel={`${budget.name}, ${figures}`}
                        onPress={() => onOpenList('budgets')}
                      />
                    </Fragment>
                  );
                })}
              </View>
            ) : (
              <NotLoaded />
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
                  <Fragment key={goal.id}>
                    {index > 0 ? <RowDivider inset={14} /> : null}
                    <GoalBarRow
                      goal={goal}
                      tile={
                        <RoundTile background={tints.goal[0]} foreground={tints.goal[1]} lineIcon="piggy" />
                      }
                      barColor={isOnTrack(goal) ? colors.positive : colors.accent}
                      onPress={() => router.push({ pathname: '/goals/[id]', params: { id: String(goal.id) } })}
                    />
                  </Fragment>
                ))}
              </View>
            ) : (
              <NotLoaded />
            )}
          </>
        )}

        {/* One row for whatever is not set up yet, in place of a heading and a
            pitch for each. With nothing but the figures above, it is where to
            start, and says so. */}
        {starters.length > 0 ? (
          <View style={styles.starters}>
            {missing.bills && missing.budgets && missing.goals ? (
              <View style={styles.startersHead}>
                <ThemedText accessibilityRole="header" variant="sectionTitle" style={styles.headingText}>
                  Start with one of these
                </ThemedText>
              </View>
            ) : (
              <View style={styles.startersGap} />
            )}
            <View style={styles.chips}>
              {starters.map((starter) => (
                <Button
                  key={starter.label}
                  label={starter.label}
                  accessibilityLabel={`Add ${starter.spoken}`}
                  icon="plus"
                  variant="raised"
                  height={44}
                  style={styles.chip}
                  onPress={starter.onPress}
                />
              ))}
            </View>
          </View>
        ) : null}
      </Animated.ScrollView>
      {sheet}
    </>
  );
}

/** A goal that is going to plan, or has got there: the ones drawn in green. */
const isOnTrack = (goal: Goal) =>
  goal.status !== 'archived' && (goal.progress.state === 'on_track' || goal.progress.state === 'done');

/**
 * One goal on the overview, as the board draws it: saved of target under the
 * name, how it is going as a tag, and the bar. This month's line stays under
 * the figures; the board has no place for it.
 */
function GoalBarRow({
  goal,
  tile,
  barColor,
  onPress,
}: {
  goal: Goal;
  tile: ReactNode;
  barColor: string;
  onPress: () => void;
}) {
  const { progress } = goal;
  const state = goalStateLabel(goal);
  const figures = `${formatMoney(progress.saved)} of ${formatMoney(goal.target_amount)}`;
  const behind = goal.status !== 'archived' && progress.state === 'behind';
  // A paused goal's own line is these same figures ("… so far"): say them once.
  const paused = progress.state === 'paused';
  const lead = paused ? goalMonthLine(goal) : figures;
  return (
    <BarRow
      testID={`goal-row-${goal.id}`}
      tile={tile}
      title={goalLabel(goal)}
      sub={goal.pinned ? `${lead} · On Home` : lead}
      note={paused ? undefined : goalMonthLine(goal)}
      tag={state}
      tagTone={isOnTrack(goal) ? 'positive' : behind ? 'warning' : 'plain'}
      share={progress.percent / 100}
      barColor={barColor}
      accessibilityLabel={`${goalLabel(goal)}, ${figures}, ${goal.pinned ? `${state} · On Home` : state}`}
      onPress={onPress}
    />
  );
}

/** An account in a row, drawn in its own look at the board's 46 × 30. */
function CardThumb({ account }: { account: Account }) {
  return <AccountThumb art={artForAccount(account)} width={46} height={30} radius={5} />;
}

function KindThumb({ accounts }: { accounts: Account[] }) {
  const account = accounts.find((candidate) => !isLinkedAccount(candidate)) ?? accounts[0];
  return account ? <CardThumb account={account} /> : null;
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
      <ThemedText accessibilityRole="header" numberOfLines={1} variant="sectionTitle" style={styles.headingText}>
        {title}
      </ThemedText>
      <View style={styles.headingActions}>
        <PressableView
          accessibilityRole="button"
          accessibilityLabel={`Add, ${title}`}
          onPress={onAdd}
          style={styles.link}
          pressedStyle={styles.pressed}>
          <LineIcon name="plus" size={17} color={colors.text} strokeWidth={1.8} />
          <ThemedText style={styles.linkLabel}>Add</ThemedText>
        </PressableView>
        <PressableView
          accessibilityRole="link"
          accessibilityLabel={`${link}, ${title}`}
          onPress={onLink}
          style={styles.link}
          pressedStyle={styles.pressed}>
          <ThemedText style={styles.linkLabel}>{link}</ThemedText>
          <LineIcon name="chev" size={16} color={colors.text} strokeWidth={1.8} />
        </PressableView>
      </View>
    </View>
  );
}

/**
 * A section whose read failed: the kit's quiet notice, a sunk strip with a
 * raised round tile, in place of the rows.
 */
function NotLoaded() {
  const { colors, shadows } = useThemeTokens();
  return (
    <View style={[styles.notice, { backgroundColor: colors.sunk }]}>
      <View style={[styles.noticeTile, { backgroundColor: colors.card, borderColor: colors.edge }, shadows.raised]}>
        <LineIcon name="refresh" size={19} color={colors.text} strokeWidth={1.9} />
      </View>
      <ThemedText style={styles.noticeText}>{NOT_LOADED}</ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  loading: {
    paddingHorizontal: SCREEN_GUTTER,
    paddingTop: 4,
  },
  content: {
    paddingTop: 4,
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
    padding: 14,
    borderWidth: 1,
    borderRadius: CARD_RADIUS,
  },
  statLabel: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
  },
  statValue: {
    fontSize: 24,
    lineHeight: 30,
    fontWeight: '800',
    letterSpacing: -0.4,
    fontVariant: ['tabular-nums'],
  },
  statCaption: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
  },
  heading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    minHeight: 44,
    marginTop: 14,
    marginBottom: 2,
    marginHorizontal: SCREEN_GUTTER,
  },
  headingText: {
    flexShrink: 1,
    letterSpacing: -0.1,
  },
  headingActions: {
    flexDirection: 'row',
    alignItems: 'center',
    // The board's 14 either side of a 14 spacer.
    gap: 42,
  },
  link: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    minWidth: 44,
    minHeight: 44,
  },
  linkLabel: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '800',
  },
  card: {
    marginHorizontal: SCREEN_GUTTER,
    borderWidth: 1,
    borderRadius: CARD_RADIUS,
    overflow: 'hidden',
  },
  dueAction: {
    flexDirection: 'row',
    marginTop: -2,
    paddingLeft: TILE_INSET,
    paddingRight: 14,
    paddingBottom: 12,
  },
  dueButton: {
    paddingLeft: 17,
    paddingRight: 17,
  },
  quietCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
  },
  quietText: {
    flex: 1,
  },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 60,
    marginHorizontal: SCREEN_GUTTER,
    padding: 10,
    borderRadius: 20,
  },
  noticeTile: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  noticeText: {
    flex: 1,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '700',
  },
  starters: {
    marginTop: 14,
    marginHorizontal: SCREEN_GUTTER,
  },
  startersHead: {
    minHeight: 44,
    marginBottom: 2,
    justifyContent: 'center',
  },
  // Without the heading the chips keep clear of the card above them.
  startersGap: {
    height: 8,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    paddingLeft: 14,
    paddingRight: 17,
  },
  pressed: {
    opacity: 0.7,
  },
});
