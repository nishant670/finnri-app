import { MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { PressableView } from '@/components/ui/PressableView';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import {
  buildQuickFacts,
  glanceComparison,
  lastMonth,
  thisWeekRange,
} from '@/lib/insight-glance';
import { insightDetailParams } from '@/lib/insight-summary';
import {
  type DashboardResponse,
  type InsightCard as InsightCardData,
} from '@/lib/insights';
import { track } from '@/lib/analytics';
import { firstKeptLineShown, keptDetail, keptFigures } from '@/lib/kept';
import { formatMoney } from '@/lib/money';
import type { MoneyCheck } from '@/lib/money-check';
import { buildStandsOut, STANDS_OUT_ROWS, type StandsOutRow } from '@/lib/stands-out';
import { openFilteredTransactions } from '@/lib/transaction-links';
import { InsightCard, NavRow } from './insight-ui';
import { SectionHeader } from './SectionHeader';
import { SpendTrendChart } from './SpendTrendChart';

/**
 * "October at a glance" (P29, board R7-Home-Proposals): what the window has
 * cost, against the same days last month, the daily rate, and a bar per day.
 */
export function GlanceCard({
  dashboard,
  heading,
  onOpen,
  keptSoFar = false,
}: {
  dashboard: DashboardResponse;
  /** "Spent in October so far", or the window's own name. */
  heading: string;
  onOpen: () => void;
  /** The window is the month under way: "Kept so far", not "Kept". */
  keptSoFar?: boolean;
}) {
  const { colors } = useThemeTokens();
  const comparison = glanceComparison(dashboard);
  /*
   * "Kept so far" (B1) lived on Home's month card until the cleaner-screens
   * change (C2/C14, 17 Dec 2026); this card is its home now. Same maths
   * (`lib/kept`): income logged minus spending, and a dash, not a prompt,
   * when no income is logged.
   */
  const kept = keptFigures(dashboard.summary);
  const keptLabel = keptSoFar ? 'Kept so far' : 'Kept';
  const detail = kept ? keptDetail(kept) : '';
  // Counted once per month and kind on this phone, as it was on Home.
  const monthStart = dashboard.period?.start;
  const shownLabel = keptSoFar ? (kept ? (kept.over ? 'over' : 'kept') : 'no_income') : null;
  useEffect(() => {
    if (!shownLabel || !monthStart) return;
    void firstKeptLineShown(`${monthStart}:${shownLabel}`).then(
      (first) => first && track('kept_line_shown', shownLabel)
    );
  }, [monthStart, shownLabel]);
  const keptSpoken = !kept
    ? `${keptLabel}: no income logged`
    : kept.over
      ? `Over income by ${formatMoney(kept.amount)}`
      : `${keptLabel} ${formatMoney(kept.amount)}, ${kept.pct}% of your income`;
  return (
    <InsightCard testID="insights-glance">
      <PressableView
        accessibilityRole="button"
        accessibilityLabel={`${heading}, ${formatMoney(dashboard.summary.total_spent)}. ${keptSpoken}`}
        onPress={onOpen}
        pressedStyle={styles.pressed}>
        <View style={styles.glanceHead}>
          <ThemedText tone="muted" style={styles.eyebrow}>
            {heading}
          </ThemedText>
          <MaterialCommunityIcons name="chevron-right" size={20} color={colors.muted} />
        </View>
        <ThemedText
          numberOfLines={1}
          adjustsFontSizeToFit
          style={[styles.glanceTotal, { color: colors.text }]}>
          {formatMoney(dashboard.summary.total_spent)}
        </ThemedText>
        <ThemedText tone="muted" style={styles.glanceLine}>
          {comparison ? (
            <>
              <ThemedText
                style={[
                  styles.glanceLine,
                  styles.strong,
                  {
                    color:
                      'same' in comparison
                        ? colors.text
                        : comparison.more
                          ? colors.negative
                          : colors.positive,
                  },
                ]}>
                {comparison.lead}
              </ThemedText>
              {` ${comparison.rest} · `}
            </>
          ) : null}
          {`${formatMoney(dashboard.summary.daily_average)} a day`}
        </ThemedText>
        <View style={styles.keptRow} testID="insights-kept">
          <MaterialCommunityIcons
            name={kept?.over ? 'alert-circle-outline' : 'piggy-bank-outline'}
            size={16}
            color={!kept ? colors.muted : kept.over ? colors.negative : colors.positive}
          />
          {kept?.over ? (
            <ThemedText
              numberOfLines={1}
              style={[styles.glanceLine, styles.strong, styles.keptText, { color: colors.negative }]}>
              {`Over income by ${formatMoney(kept.amount)}`}
            </ThemedText>
          ) : (
            <ThemedText tone="muted" numberOfLines={1} style={[styles.glanceLine, styles.keptText]}>
              {`${keptLabel} `}
              <ThemedText style={[styles.glanceLine, styles.strong, { color: colors.text }]}>
                {kept ? formatMoney(kept.amount) : '—'}
              </ThemedText>
              {kept ? ` · ${kept.pct}% of your income` : ''}
            </ThemedText>
          )}
        </View>
        {detail ? (
          <ThemedText tone="muted" numberOfLines={1} style={[styles.glanceLine, styles.keptDetail]}>
            {detail}
          </ThemedText>
        ) : null}
      </PressableView>
      <SpendTrendChart
        bare
        dashboard={dashboard}
        onOpenRange={(bucket) =>
          openFilteredTransactions({ startDate: bucket.start, endDate: bucket.end, type: 'Expense' })
        }
      />
    </InsightCard>
  );
}

/** The four quick facts under the glance, two by two (P29). */
export function QuickFacts({ dashboard }: { dashboard: DashboardResponse }) {
  const { colors } = useThemeTokens();
  const facts = buildQuickFacts(dashboard);
  if (facts.length === 0) return null;
  return (
    <View style={styles.facts} testID="insights-quick-facts">
      {facts.map((fact) => {
        const content = (
          <>
            <ThemedText tone="muted" numberOfLines={1} style={styles.factLabel}>
              {fact.label}
            </ThemedText>
            <ThemedText
              numberOfLines={1}
              adjustsFontSizeToFit
              style={[styles.factValue, { color: colors.text }]}>
              {fact.value}
            </ThemedText>
            <ThemedText tone="muted" numberOfLines={1} style={styles.factCaption}>
              {fact.caption}
            </ThemedText>
          </>
        );
        const cardStyle = [styles.fact, { backgroundColor: colors.card, borderColor: colors.border }];
        return fact.entryId ? (
          <PressableView
            key={fact.key}
            accessibilityRole="button"
            accessibilityLabel={`${fact.label}, ${fact.value}, ${fact.caption}`}
            onPress={() =>
              router.push({ pathname: '/entry/[id]', params: { id: String(fact.entryId) } })
            }
            style={cardStyle}
            pressedStyle={styles.pressed}>
            {content}
          </PressableView>
        ) : (
          <View key={fact.key} style={cardStyle}>
            {content}
          </View>
        );
      })}
    </View>
  );
}

const INSIGHT_ICONS: Record<InsightCardData['kind'], keyof typeof MaterialCommunityIcons.glyphMap> = {
  period_comparison: 'chart-line',
  category_increase: 'trending-up',
  top_merchant: 'storefront-outline',
  account_usage: 'credit-card-outline',
  unusual_spending: 'alarm-light-outline',
  recurring_candidate: 'repeat',
  budget_watch: 'target',
  budget_exceeded: 'target',
};

/** The money check's hue: the same amber as a "watch" budget, never red. */
const CHECK_HUE = '#D97706';

/**
 * "What stands out" (P30, and C7's one list): three rows, then All. What is in
 * it, and in what order, is `lib/stands-out`.
 */
export function StandsOut({
  dashboard,
  rangeLabel,
  thisMonth,
  check = null,
  withPatterns = true,
}: {
  dashboard: DashboardResponse;
  rangeLabel: string;
  /** The period picked is the month under way, the one Bills & dues reviews. */
  thisMonth: boolean;
  /** Last month's money check; null until it has an answer. */
  check?: MoneyCheck | null;
  withPatterns?: boolean;
}) {
  const { colors } = useThemeTokens();
  const [showAll, setShowAll] = useState(false);
  const rows = buildStandsOut(dashboard, check, withPatterns);
  if (rows.length === 0) return null;
  const hasMore = rows.length > STANDS_OUT_ROWS;
  const shown = showAll ? rows : rows.slice(0, STANDS_OUT_ROWS);

  const look = (row: StandsOutRow): { icon: keyof typeof MaterialCommunityIcons.glyphMap; hue: string } => {
    switch (row.kind) {
      case 'money_check':
        return { icon: row.clear ? 'check-decagram-outline' : 'magnify-scan', hue: CHECK_HUE };
      case 'budget':
        return {
          icon: 'target',
          hue: row.budget.status === 'exceeded' ? colors.negative : colors.warning,
        };
      case 'review':
        return { icon: 'tag-outline', hue: colors.warning };
      case 'recurring':
        return { icon: 'repeat', hue: colors.accent };
      default:
        return {
          icon: INSIGHT_ICONS[row.card.kind] ?? 'creation',
          hue:
            row.card.severity === 'warning'
              ? colors.warning
              : row.card.severity === 'success'
                ? colors.positive
                : colors.accent,
        };
    }
  };

  return (
    <SectionHeader
      title="What stands out"
      actionLabel={hasMore ? (showAll ? 'Show less' : `All ${rows.length}`) : undefined}
      onAction={() => setShowAll((current) => !current)}>
      <InsightCard flush testID="insights-stands-out">
        {shown.map((row, index) => (
          <NavRow
            key={row.key}
            {...look(row)}
            title={row.title}
            body={row.body}
            divider={index > 0}
            onPress={() => openStandsOutRow(row, dashboard, rangeLabel, thisMonth)}
          />
        ))}
      </InsightCard>
    </SectionHeader>
  );
}

const openStandsOutRow = (
  row: StandsOutRow,
  dashboard: DashboardResponse,
  rangeLabel: string,
  thisMonth: boolean
) => {
  const { start, end } = dashboard.period;
  switch (row.kind) {
    case 'money_check':
      router.push({ pathname: '/money-check', params: { month: row.month } });
      return;
    case 'budget':
      // The budget's own explanation, with its transactions and Adjust budget.
      router.push({
        pathname: '/insight-detail',
        params: {
          kind: row.budget.status === 'exceeded' ? 'budget_exceeded' : 'budget_watch',
          severity: 'warning',
          title: row.title,
          body: row.body,
          explanation:
            'This compares confirmed expenses in the selected period against your active monthly budget.',
          actionLabel: row.budget.category ? 'Open category' : 'Review transactions',
          start,
          end,
          label: rangeLabel,
          budgetId: String(row.budget.budget_id),
          category: row.budget.category,
          amount: String(row.budget.spent_amount),
          limitAmount: String(row.budget.limit_amount),
          remainingAmount: String(row.budget.remaining_amount),
          percentage: String(row.budget.percentage),
          status: row.budget.status,
        },
      });
      return;
    case 'review':
      router.push({
        pathname: '/transactions',
        params: { review: '1', start_date: start, end_date: end },
      });
      return;
    case 'recurring':
      // Track it and Not recurring live on Bills & dues, which only looks at
      // this month. Any other period opens the review for its own dates, or
      // the payments counted here might not be there.
      if (!thisMonth) {
        router.push({ pathname: '/recurring-review', params: { start, end } });
        return;
      }
      router.push('/(tabs)/money?segment=upcoming&review=recurring');
      return;
    default:
      router.push({
        pathname: '/insight-detail',
        params: insightDetailParams(row.card, dashboard, rangeLabel),
      });
  }
};

/**
 * The way into Ask Finnri (P32). One line: its own screen offers the questions,
 * and says they use AI credits before anything is asked.
 */
export function AskLine({ thisMonth }: { thisMonth: boolean }) {
  const { colors } = useThemeTokens();
  const label = thisMonth ? 'Ask Finnri about this month' : 'Ask Finnri about your spending';
  return (
    <PressableView
      testID="insights-ask"
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => router.push('/ask')}
      style={[styles.askRow, { backgroundColor: colors.card, borderColor: colors.border }]}
      pressedStyle={styles.pressed}>
      <MaterialCommunityIcons name="creation-outline" size={18} color={colors.text} />
      <ThemedText style={[styles.askLabel, { color: colors.text }]}>{label}</ThemedText>
      <MaterialCommunityIcons name="chevron-right" size={18} color={colors.muted} />
    </PressableView>
  );
}

/**
 * Reviews (P31) as two chips: this week, and the month that has finished. Both
 * open the same review screen, on its Week or Month side.
 */
export function ReviewChips() {
  const { colors } = useThemeTokens();
  const week = thisWeekRange();
  const month = lastMonth();
  const chips = [
    {
      key: 'week',
      label: 'This week',
      spoken: `This week in review, ${week.caption}`,
      open: () =>
        router.push({
          pathname: '/weekly-review',
          params: { start: week.start, end: week.end, label: 'This week' },
        }),
    },
    {
      key: 'month',
      label: month.name,
      spoken: `${month.name} in review`,
      open: () => router.push({ pathname: '/monthly-review', params: { month: month.key } }),
    },
  ];
  return (
    <View style={styles.reviews}>
      <ThemedText tone="muted" style={styles.eyebrow}>
        Reviews
      </ThemedText>
      {chips.map((chip) => (
        <PressableView
          key={chip.key}
          accessibilityRole="button"
          accessibilityLabel={chip.spoken}
          onPress={chip.open}
          style={[styles.reviewChip, { backgroundColor: colors.card, borderColor: colors.border }]}
          pressedStyle={styles.pressed}>
          <ThemedText style={[styles.askLabelText, { color: colors.text }]}>{chip.label}</ThemedText>
        </PressableView>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  pressed: {
    opacity: 0.7,
  },
  flex: {
    flex: 1,
    minWidth: 0,
  },
  glanceHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  eyebrow: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
  },
  glanceTotal: {
    marginTop: 2,
    fontSize: 32,
    lineHeight: 40,
    fontWeight: '700',
    letterSpacing: -0.4,
    fontVariant: ['tabular-nums'],
  },
  glanceLine: {
    fontSize: 13,
    lineHeight: 18,
  },
  keptRow: {
    marginTop: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  keptText: {
    flex: 1,
  },
  /** Under the text of the row above, past its 16px icon and gap. */
  keptDetail: {
    paddingLeft: 22,
  },
  strong: {
    fontWeight: '700',
  },
  facts: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  fact: {
    width: '48.5%',
    flexGrow: 1,
    gap: 2,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderRadius: 16,
  },
  factLabel: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
  },
  factValue: {
    fontSize: 20,
    lineHeight: 26,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  factCaption: {
    fontSize: 12,
    lineHeight: 16,
  },
  askRow: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderWidth: 1,
    borderRadius: 24,
  },
  askLabel: {
    flex: 1,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '500',
  },
  askLabelText: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '500',
  },
  reviews: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  reviewChip: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 16,
    borderWidth: 1,
    borderRadius: 22,
  },
});
