import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useFocusEffect, useRouter, useScrollToTop } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { useTabBarSpace } from '@/components/FloatingTabBar';
import { cardVisual, recurringVisuals, refundVisual } from '@/components/money/money-visuals';
import { DueStatusLine, useDueActions } from '@/components/money/useDueActions';
import { RecurringSummaryLines } from '@/components/money/RecurringList';
import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/Button';
import { ListRow, type ListRowTone } from '@/components/ui/ListRow';
import { StateView } from '@/components/ui/StateView';
import { RevealScrollView, useScrollReveal, useScrollRevealController } from '@/components/ui/RevealScrollView';
import { GroupHeader, SCREEN_GUTTER } from '@/components/ui/theme-primitives';
import { useAuthStore } from '@/hooks/use-auth-store';
import { kindOf, type RecurringSummary } from '@/lib/recurring';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { fetchAccounts, type Account } from '@/lib/accounts';
import { haptics } from '@/lib/haptics';
import { formatMoney } from '@/lib/money';
import { dueAction } from '@/lib/money-overview';
import { fetchSubscriptions, type Subscription } from '@/lib/subscriptions';
import { fetchRefundables, type RefundableEntry } from '@/lib/refundables';
import {
  buildUpcomingDues,
  dueStatusLabel,
  isIncomingDue,
  isLateDue,
  sectionDues,
  summariseDueMonth,
  totalUpcomingAmount,
  type UpcomingDue,
} from '@/lib/upcoming';

/**
 * This week plus four whole weeks: each "Later" row is named by seven dates,
 * so the list must reach the last of them (at 30 days the fourth row's total
 * stopped two days in).
 */
const HORIZON_DAYS = 35;

type UpcomingPanelProps = {
  /** Where a recurring payment's row leads, given its subscription id. */
  onOpenRecurring: (subscriptionId: number) => void;
  /** The empty state's "Add a subscription". */
  onAddRecurring: () => void;
  prefetchedAccounts?: Account[];
  prefetchedSubscriptions?: Subscription[];
  /**
   * False when the list sits at the top of Bills & dues (P18), inside the
   * Recurring list's own scroll; it then draws nothing when nothing is due.
   */
  scroll?: boolean;
  /** Bumped by the parent after it changes a recurring payment, to reload. */
  reloadKey?: number;
  /** Told after a due is marked paid or received here. */
  onChanged?: () => void;
  /**
   * What recurring payments commit each month. With it the month card carries
   * both totals and the list's Add, so the screen has one summary card.
   */
  committed?: RecurringSummary | null;
};

/**
 * Everything with a date on it, in the order it wants attention.
 *
 * It leads with how the calendar month stands, then what needs the user this
 * week (late or due within seven days), then the rest folded into a row per
 * week, then money coming in. The 30-day list it replaced held every monthly
 * payment, so it repeated the catalogue under it (2 Dec device pass).
 *
 * A renewal was only visible on Subscriptions and a card statement only on
 * Accounts, so "what leaves my account this week" was a question the app held
 * both halves of and answered neither. The merge is in `lib/upcoming.ts` and
 * takes `today` as an argument, which is why it can be tested.
 */
export function UpcomingPanel({
  onOpenRecurring,
  onAddRecurring,
  prefetchedAccounts,
  prefetchedSubscriptions,
  scroll = true,
  reloadKey = 0,
  onChanged,
  committed = null,
}: UpcomingPanelProps) {
  const router = useRouter();
  const colors = useThemeTokens().colors;
  const { token } = useAuthStore();
  // The bottom bar floats over the page: the last row scrolls clear of it.
  const tabBarSpace = useTabBarSpace();
  const scrollRef = useRef<ScrollView>(null);
  useScrollToTop(scrollRef);

  const [subscriptions, setSubscriptions] = useState<Subscription[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [refundables, setRefundables] = useState<RefundableEntry[]>([]);
  const [loading, setLoading] = useState(true);
  /** The recurring payments or the accounts did not load, so the month's figures are not known. */
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    if (!token) {
      setSubscriptions([]);
      setAccounts([]);
      setRefundables([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    // Either source failing should not blank the other — a card due date is
    // still worth showing when the subscriptions call times out.
    const [loadedSubscriptions, loadedAccounts, loadedRefundables] = await Promise.all([
      fetchSubscriptions(token).catch(() => null),
      fetchAccounts(token).catch(() => null),
      fetchRefundables(token).catch(() => [] as RefundableEntry[]),
    ]);
    setSubscriptions(loadedSubscriptions ?? []);
    setAccounts(loadedAccounts ?? []);
    setFailed(loadedSubscriptions === null || loadedAccounts === null);
    setRefundables(loadedRefundables);
    setLoading(false);
  }, [token]);

  useFocusEffect(
    useCallback(() => {
      if (prefetchedAccounts !== undefined && prefetchedSubscriptions !== undefined) {
        setAccounts(prefetchedAccounts);
        setSubscriptions(prefetchedSubscriptions);
        if (!token) {
          setRefundables([]);
          setLoading(false);
          return;
        }
        setLoading(true);
        void fetchRefundables(token)
          .then(setRefundables)
          .catch(() => setRefundables([]))
          .finally(() => setLoading(false));
        return;
      }
      void load();
      // `reloadKey` is read so a change made beside this list refreshes it.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [load, prefetchedAccounts, prefetchedSubscriptions, token, reloadKey])
  );

  const { accessoryFor, sheet } = useDueActions({
    token,
    accounts,
    subscriptions,
    onChanged: () => {
      void load();
      onChanged?.();
    },
  });

  const dues = useMemo(
    () => buildUpcomingDues({ subscriptions, accounts, refundables, horizonDays: HORIZON_DAYS }),
    [subscriptions, accounts, refundables]
  );
  const sections = useMemo(() => sectionDues(dues), [dues]);
  const month = useMemo(() => summariseDueMonth({ subscriptions, accounts }), [subscriptions, accounts]);
  const overdueTotal = useMemo(() => totalUpcomingAmount(dues.filter(isLateDue)), [dues]);
  /** The week row, or 'autopay', that is open in place; one at a time. */
  const [openFold, setOpenFold] = useState<string | null>(null);
  // An opened fold near the bottom edge is brought into view, by the list
  // this sits in (Bills & dues) or by its own scroll.
  const ownReveal = useScrollRevealController();
  const reveal = useScrollReveal() ?? ownReveal;
  const toggleFold = (key: string) => {
    haptics.select();
    if (openFold !== key) reveal.expect(`due-fold-${key}`, { align: 'end' });
    setOpenFold((current) => (current === key ? null : key));
  };

  const openDue = (due: UpcomingDue) => {
    if (due.kind === 'card') {
      router.push({ pathname: '/accounts/[id]', params: { id: String(due.sourceID) } });
      return;
    }
    if (due.kind === 'refund') {
      router.push({ pathname: '/entry/[id]', params: { id: String(due.sourceID) } });
      return;
    }
    onOpenRecurring(due.sourceID);
  };

  const visualFor = (due: UpcomingDue) => {
    if (due.kind === 'card') return cardVisual;
    if (due.kind === 'refund') return refundVisual;
    const item = subscriptions.find((subscription) => subscription.id === due.sourceID);
    return recurringVisuals[item ? kindOf(item) : 'subscription'];
  };

  // Red once it is late, amber when it wants doing this week, quiet otherwise.
  const statusTone = (due: UpcomingDue): ListRowTone =>
    due.state === 'overdue'
      ? due.incoming
        ? 'warning'
        : 'negative'
      : due.state === 'scheduled'
        ? 'muted'
        : due.incoming
          ? 'positive'
          : 'warning';

  /** The rows alone; the caller supplies the card, so a fold can share one. */
  const renderRows = (group: UpcomingDue[]) => (
    <>
      {group.map((due, index) => {
        const visual = visualFor(due);
        const isRefund = isIncomingDue(due);
        const amount =
          due.amount === null
            ? '—'
            : isRefund
              ? formatMoney(due.amount, { sign: 'always' })
              : formatMoney(due.amount);
        // P20: a due that can be finished here says so on its row.
        if (dueAction(due)) {
          const status = dueStatusLabel(due);
          return (
            <ListRow
              key={due.key}
              icon={visual.icon}
              hue={visual.hue}
              title={due.title}
              divider={index > 0}
              accessibilityLabel={`${due.title}, ${amount}, ${status}`}
              onPress={() => openDue(due)}
              accessory={<View style={styles.accessory}>{accessoryFor(due)}</View>}>
              <DueStatusLine due={due} />
            </ListRow>
          );
        }
        return (
          <ListRow
            key={due.key}
            icon={visual.icon}
            hue={visual.hue}
            title={due.title}
            meta={due.subtitle}
            amount={
              due.amount === null
                ? '—'
                : isRefund
                  ? formatMoney(due.amount, { sign: 'always' })
                  : formatMoney(due.amount)
            }
            amountTone={isRefund ? 'positive' : 'default'}
            status={dueStatusLabel(due)}
            statusTone={statusTone(due)}
            divider={index > 0}
            accessibilityLabel={`${due.title}, ${dueStatusLabel(due)}`}
            onPress={() => openDue(due)}
          />
        );
      })}
    </>
  );

  const needsYouTotal = totalUpcomingAmount(sections.needsYou);
  const autopayTotal = totalUpcomingAmount(sections.autopay);
  const laterTotal = sections.later.reduce((sum, week) => sum + week.total, 0);
  const monthTotal = month.leftToPay + month.paid;
  const paidShare = monthTotal > 0 ? Math.min(1, month.paid / monthTotal) : 0;
  // A card for what is committed must not say "₹0 left" over a month that never loaded.
  const monthUnknown = failed && dues.length === 0 && monthTotal === 0;
  const paidLine =
    loading || monthTotal === 0 ? '' : `${formatMoney(month.paid)} of ${formatMoney(monthTotal)} paid`;
  const countOf = (count: number) => `${count} payment${count === 1 ? '' : 's'}`;

  /** A row that stands for several dues and opens them in place. */
  const fold = ({
    foldKey,
    icon,
    title,
    meta,
    group,
    total,
    divider,
  }: {
    foldKey: string;
    icon: keyof typeof MaterialCommunityIcons.glyphMap;
    title: string;
    meta?: string;
    group: UpcomingDue[];
    total: number;
    divider: boolean;
  }) => {
    const open = openFold === foldKey;
    return (
      <View key={foldKey}>
        <ListRow
          testID={`due-fold-${foldKey}`}
          icon={open ? 'chevron-up' : icon}
          hue={colors.muted}
          title={title}
          meta={meta}
          amount={total > 0 ? formatMoney(total) : undefined}
          divider={divider}
          accessibilityLabel={`${title}, ${countOf(group.length)}, ${formatMoney(total)}, ${open ? 'open' : 'closed'}`}
          onPress={() => toggleFold(foldKey)}
        />
        {open ? (
          <View
            {...reveal.target(`due-fold-${foldKey}`)}
            style={[styles.folded, { borderTopColor: colors.border, backgroundColor: colors.background }]}>
            {renderRows(group)}
          </View>
        ) : null}
      </View>
    );
  };

  const body = (
    <>
      {/* How the calendar month stands, before the list of it. */}
      <View
        testID="bills-month"
        style={[styles.summary, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={styles.summaryHead}>
          <ThemedText tone="muted" style={styles.eyebrow}>
            {month.label}
          </ThemedText>
          {committed ? (
            <Button variant="outline" height={36} icon="plus" label="Add" hitSlop={6} onPress={onAddRecurring} />
          ) : (
            <ThemedText tone="muted" style={styles.caption}>
              {paidLine}
            </ThemedText>
          )}
        </View>
        <ThemedText testID="bills-month-left" style={[styles.total, { color: colors.text }]}>
          {loading ? '…' : monthUnknown ? '—' : formatMoney(month.leftToPay)}
          <ThemedText tone="muted" style={styles.caption}>
            {loading ? '' : '  left to pay'}
          </ThemedText>
        </ThemedText>
        <View style={[styles.bar, { backgroundColor: colors.border }]}>
          <View
            style={[styles.barFill, { width: `${Math.round(paidShare * 100)}%`, backgroundColor: colors.positive }]}
          />
        </View>
        {committed && paidLine ? (
          <ThemedText tone="muted" style={styles.caption}>
            {paidLine}
          </ThemedText>
        ) : null}
        {overdueTotal > 0 ? (
          <ThemedText style={[styles.caption, styles.strong, { color: colors.negative }]}>
            {`${formatMoney(overdueTotal)} overdue`}
          </ThemedText>
        ) : null}
        {committed ? (
          <View testID="recurring-overview" style={[styles.committed, { borderTopColor: colors.border }]}>
            <View style={styles.committedHead}>
              <ThemedText style={[styles.committedLabel, { color: colors.text }]}>Committed each month</ThemedText>
              <ThemedText testID="recurring-monthly-total" style={[styles.committedTotal, { color: colors.text }]}>
                {formatMoney(committed.monthly_total)}
              </ThemedText>
            </View>
            <RecurringSummaryLines summary={committed} />
          </View>
        ) : null}
      </View>

      {sections.needsYou.length > 0 || sections.autopay.length > 0 ? (
        <>
          <GroupHeader
            label="Needs you this week"
            total={needsYouTotal > 0 ? formatMoney(needsYouTotal) : undefined}
          />
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            {renderRows(sections.needsYou)}
            {sections.autopay.length > 0
              ? fold({
                  foldKey: 'autopay',
                  icon: 'autorenew',
                  title: `${sections.autopay.length} on autopay this week`,
                  group: sections.autopay,
                  total: autopayTotal,
                  divider: sections.needsYou.length > 0,
                })
              : null}
          </View>
        </>
      ) : !loading && sections.later.length > 0 ? (
        <ThemedText tone="muted" testID="bills-week-clear" style={styles.clear}>
          Nothing needs you this week.
        </ThemedText>
      ) : null}

      {sections.later.length > 0 ? (
        <>
          <GroupHeader label="Later" total={laterTotal > 0 ? formatMoney(laterTotal) : undefined} />
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            {sections.later.map((week, index) =>
              fold({
                foldKey: week.key,
                icon: 'calendar-blank-outline',
                title: week.label,
                meta: countOf(week.dues.length),
                group: week.dues,
                total: week.total,
                divider: index > 0,
              })
            )}
          </View>
        </>
      ) : null}

      {sections.comingIn.length > 0 ? (
        <>
          <GroupHeader label="Coming in" />
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            {renderRows(sections.comingIn)}
          </View>
        </>
      ) : null}
    </>
  );

  if (!scroll) {
    // Nothing until there is something to say: a card reading "…" used to
    // flash above the empty state while the first load ran.
    if (dues.length === 0 && monthTotal === 0 && !committed) return null;
    return (
      <View style={styles.embedded}>
        {body}
        {sheet}
      </View>
    );
  }

  return (
    <>
      <RevealScrollView
        ref={scrollRef}
        reveal={ownReveal}
        showsVerticalScrollIndicator={false}
        style={{ flex: 1, backgroundColor: colors.background }}
        contentContainerStyle={[styles.content, { paddingBottom: tabBarSpace }]}>
        {!loading && dues.length === 0 && monthTotal === 0 ? (
          <View style={styles.empty}>
            <StateView
              icon="calendar-check"
              title="Nothing due yet"
              message="Renewals, credit card due dates, and money expected back land here once Finnri knows about them."
              actionLabel="Add a subscription"
              onAction={onAddRecurring}
            />
          </View>
        ) : (
          body
        )}
      </RevealScrollView>
      {sheet}
    </>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingTop: 12,
  },
  empty: {
    marginTop: 24,
  },
  summaryHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  bar: {
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
    marginTop: 8,
    marginBottom: 4,
  },
  barFill: {
    height: 6,
    borderRadius: 3,
  },
  folded: {
    borderTopWidth: 1,
  },
  clear: {
    marginHorizontal: SCREEN_GUTTER,
    marginTop: 14,
    fontSize: 13,
    lineHeight: 18,
  },
  summary: {
    gap: 2,
    marginHorizontal: SCREEN_GUTTER,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderWidth: 1,
    borderRadius: 16,
  },
  committed: {
    gap: 2,
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
  },
  committedHead: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 12,
  },
  committedLabel: {
    flex: 1,
    minWidth: 0,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
  },
  committedTotal: {
    fontSize: 17,
    lineHeight: 22,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  eyebrow: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
  },
  total: {
    fontSize: 28,
    lineHeight: 34,
    fontWeight: '700',
    letterSpacing: -0.3,
    fontVariant: ['tabular-nums'],
  },
  caption: {
    fontSize: 13,
    lineHeight: 18,
  },
  strong: {
    fontWeight: '600',
  },
  embedded: {
    paddingBottom: 8,
  },
  accessory: {
    paddingRight: 10,
  },
  card: {
    marginHorizontal: SCREEN_GUTTER,
    borderWidth: 1,
    borderRadius: 16,
    overflow: 'hidden',
  },
});
