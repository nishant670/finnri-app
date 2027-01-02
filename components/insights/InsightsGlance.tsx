import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { LineIcon } from '@/components/ui/LineIcon';
import { PressableView } from '@/components/ui/PressableView';
import { SCREEN_GUTTER, SectionHeader } from '@/components/ui/theme-primitives';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import {
  buildQuickFacts,
  glanceComparison,
  lastMonth,
  thisWeekRange,
  type QuickFact,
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
import { CardRow, categoryLook, RaisedCard, Tile, type TileLook } from './tab-kit';
import { TrendCard } from './TrendCard';

/**
 * "October at a glance" (P29; drawn in the visual refresh on board
 * R41-Insights, "Insights"): what the window has cost, against the same days
 * last month, the daily rate, what was kept, and a bar per day.
 *
 * The figures sit straight on the tinted block, with no card of their own;
 * the bars are a raised card under them.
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
    <View testID="insights-glance" style={styles.glance}>
      <PressableView
        accessibilityRole="button"
        accessibilityLabel={`${heading}, ${formatMoney(dashboard.summary.total_spent)}. ${keptSpoken}`}
        onPress={onOpen}
        style={styles.hero}
        pressedStyle={styles.pressed}>
        <View style={styles.heroHead}>
          <ThemedText variant="label" tone="muted" numberOfLines={1} style={styles.heroLabel}>
            {heading}
          </ThemedText>
          <LineIcon name="chev" size={16} color={colors.muted} />
        </View>
        <ThemedText
          variant="heroAmount"
          numberOfLines={1}
          adjustsFontSizeToFit
          style={styles.heroAmount}>
          {formatMoney(dashboard.summary.total_spent)}
        </ThemedText>
        <ThemedText tone="muted" style={styles.heroLine}>
          {comparison ? (
            <>
              <ThemedText
                style={[
                  styles.heroLine,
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
        <View testID="insights-kept">
          {kept?.over ? (
            <ThemedText
              numberOfLines={1}
              style={[styles.heroLine, styles.strong, { color: colors.negative }]}>
              {`Over income by ${formatMoney(kept.amount)}`}
            </ThemedText>
          ) : (
            <ThemedText tone="muted" numberOfLines={1} style={styles.heroLine}>
              {`${keptLabel} `}
              <ThemedText
                style={[
                  styles.heroLine,
                  styles.strong,
                  { color: kept ? colors.positive : colors.text },
                ]}>
                {kept ? formatMoney(kept.amount) : '—'}
              </ThemedText>
              {kept ? ` · ${kept.pct}% of your income` : ''}
            </ThemedText>
          )}
        </View>
        {detail ? (
          <ThemedText tone="muted" numberOfLines={1} style={styles.heroLine}>
            {detail}
          </ThemedText>
        ) : null}
      </PressableView>
      <TrendCard
        dashboard={dashboard}
        onOpenRange={(bucket) =>
          openFilteredTransactions({ startDate: bucket.start, endDate: bucket.end, type: 'Expense' })
        }
      />
    </View>
  );
}

/**
 * The four quick facts under the glance, two by two (P29), as the visual
 * refresh draws them (board R41-Insights, "One tap in · where it went"):
 * a small raised tile each, with a round tinted icon in its corner.
 */
export function QuickFacts({ dashboard }: { dashboard: DashboardResponse }) {
  const { colors, shadows, tints, mode } = useThemeTokens();
  const facts = buildQuickFacts(dashboard);
  if (facts.length === 0) return null;

  // Each fact wears the tile of the thing it names: the clock for the last
  // week, the category's own tile for an expense or a category, the card's
  // for what paid.
  const lookFor = (fact: QuickFact): TileLook => {
    switch (fact.key) {
      case 'last7':
        return { fill: tints.clock[0], ink: tints.clock[1], lineIcon: 'clock' };
      case 'biggest':
        return categoryLook(dashboard.largest_expense?.category, mode);
      case 'category':
        return categoryLook(dashboard.top_categories?.[0]?.category, mode);
      default:
        return { fill: tints.card[0], ink: tints.card[1], lineIcon: 'ccard' };
    }
  };

  return (
    <View style={styles.facts} testID="insights-quick-facts">
      {facts.map((fact) => {
        const content = (
          <>
            <View style={styles.factIcon}>
              <Tile look={lookFor(fact)} size={30} />
            </View>
            <ThemedText tone="muted" numberOfLines={1} style={styles.factLabel}>
              {fact.label}
            </ThemedText>
            <ThemedText
              numberOfLines={1}
              adjustsFontSizeToFit
              style={[styles.factValue, { color: colors.text }]}>
              {fact.value}
            </ThemedText>
            <ThemedText variant="rowSub" tone="muted" numberOfLines={1}>
              {fact.caption}
            </ThemedText>
          </>
        );
        const tileStyle = [
          styles.fact,
          { backgroundColor: colors.card, borderColor: colors.edge },
          shadows.raised,
        ];
        return fact.entryId ? (
          <PressableView
            key={fact.key}
            accessibilityRole="button"
            accessibilityLabel={`${fact.label}, ${fact.value}, ${fact.caption}`}
            onPress={() =>
              router.push({ pathname: '/entry/[id]', params: { id: String(fact.entryId) } })
            }
            style={tileStyle}
            pressedStyle={styles.pressed}>
            {content}
          </PressableView>
        ) : (
          <View key={fact.key} style={tileStyle}>
            {content}
          </View>
        );
      })}
    </View>
  );
}

/** The drawn icon for each kind of thing noticed; a kind the drawings have no icon for keeps its glyph. */
const INSIGHT_ICONS: Record<InsightCardData['kind'], Pick<TileLook, 'lineIcon' | 'icon'>> = {
  period_comparison: { lineIcon: 'trend' },
  category_increase: { lineIcon: 'up' },
  top_merchant: { icon: 'storefront-outline' },
  account_usage: { lineIcon: 'ccard' },
  unusual_spending: { lineIcon: 'warn' },
  recurring_candidate: { lineIcon: 'repeat' },
  budget_watch: { lineIcon: 'target' },
  budget_exceeded: { lineIcon: 'target' },
};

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
  const { colors, tints, mode } = useThemeTokens();
  const [showAll, setShowAll] = useState(false);
  const rows = buildStandsOut(dashboard, check, withPatterns);
  if (rows.length === 0) return null;
  const hasMore = rows.length > STANDS_OUT_ROWS;
  const shown = showAll ? rows : rows.slice(0, STANDS_OUT_ROWS);

  /*
   * The tile says what kind of news the row is (board R41-Insights, "One tap
   * in · all that stands out"): green for the check that has been run, amber
   * for a budget to watch and red for one that is spent, the tag tile for
   * entries to fix, the soft accent for a payment that repeats, and a
   * category's own tile for a change in that category. Anything else follows
   * how serious the app says it is.
   */
  const look = (row: StandsOutRow): TileLook => {
    switch (row.kind) {
      case 'money_check':
        return { fill: colors.positiveSurface, ink: colors.positive, lineIcon: 'check' };
      case 'budget':
        return row.budget.status === 'exceeded'
          ? { fill: colors.negativeSurface, ink: colors.negative, lineIcon: 'target' }
          : { fill: colors.warningSurface, ink: colors.warning, lineIcon: 'target' };
      case 'review':
        return { fill: tints.tag[0], ink: tints.tag[1], lineIcon: 'tag' };
      case 'recurring':
        return { fill: colors.soft, ink: colors.accentInk, lineIcon: 'repeat' };
      default: {
        if (row.card.kind === 'category_increase' && row.card.category) {
          return categoryLook(row.card.category, mode);
        }
        const icon = INSIGHT_ICONS[row.card.kind] ?? { lineIcon: 'sparkle' as const };
        if (row.card.severity === 'warning') {
          return { fill: colors.warningSurface, ink: colors.warning, ...icon };
        }
        if (row.card.severity === 'success') {
          return { fill: colors.positiveSurface, ink: colors.positive, ...icon };
        }
        return { fill: colors.sunk, ink: colors.text, ...icon };
      }
    }
  };

  return (
    <View>
      <SectionHeader
        title="What stands out"
        actionLabel={hasMore ? (showAll ? 'Show less' : `All ${rows.length}`) : undefined}
        onAction={() => setShowAll((current) => !current)}
      />
      <RaisedCard testID="insights-stands-out">
        {shown.map((row, index) => (
          <CardRow
            key={row.key}
            look={look(row)}
            title={row.title}
            sub={row.body}
            divider={index > 0}
            onPress={() => openStandsOutRow(row, dashboard, rangeLabel, thisMonth)}
          />
        ))}
      </RaisedCard>
    </View>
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
  const { colors, shadows } = useThemeTokens();
  const label = thisMonth ? 'Ask Finnri about this month' : 'Ask Finnri about your spending';
  return (
    <PressableView
      testID="insights-ask"
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => router.push('/ask')}
      style={[
        styles.ask,
        { backgroundColor: colors.card, borderColor: colors.edge },
        shadows.raised,
      ]}
      pressedStyle={styles.pressed}>
      <Tile look={{ fill: colors.soft, ink: colors.accentInk, lineIcon: 'sparkle' }} glyph={19} />
      <ThemedText numberOfLines={1} style={[styles.askLabel, { color: colors.text }]}>
        {label}
      </ThemedText>
      <LineIcon name="chev" size={18} color={colors.muted} />
    </PressableView>
  );
}

/**
 * Reviews (P31): this week, and the month that has finished. Both open the
 * same review screen, on its Week or Month side. Two rows of one raised card,
 * as the visual refresh draws a review link (board R34-Insights-States,
 * "Reviews, as rows").
 */
export function ReviewChips() {
  const { colors } = useThemeTokens();
  const week = thisWeekRange();
  const month = lastMonth();
  const links = [
    {
      key: 'week',
      label: 'This week',
      spoken: `This week in review, ${week.caption}`,
      lineIcon: 'cal' as const,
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
      lineIcon: 'doc' as const,
      open: () => router.push({ pathname: '/monthly-review', params: { month: month.key } }),
    },
  ];
  return (
    <View>
      <SectionHeader title="Reviews" />
      <RaisedCard>
        {links.map((link, index) => (
          <CardRow
            key={link.key}
            compact
            look={{ fill: colors.sunk, ink: colors.text, lineIcon: link.lineIcon }}
            title={link.label}
            accessibilityLabel={link.spoken}
            divider={index > 0}
            onPress={link.open}
          />
        ))}
      </RaisedCard>
    </View>
  );
}

const styles = StyleSheet.create({
  pressed: {
    opacity: 0.7,
  },
  glance: {
    gap: 14,
  },
  hero: {
    marginTop: 6,
    marginHorizontal: SCREEN_GUTTER,
  },
  heroHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  heroLabel: {
    flexShrink: 1,
  },
  heroAmount: {
    fontVariant: ['tabular-nums'],
  },
  heroLine: {
    fontSize: 13,
    lineHeight: 19,
  },
  strong: {
    fontWeight: '700',
  },
  facts: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginHorizontal: SCREEN_GUTTER,
  },
  // Two to a row on any width: a fixed 48.5% and the 10 between them came to
  // a hair more than a 360-wide phone has, and the second tile fell to the
  // next row.
  fact: {
    flexBasis: '45%',
    flexGrow: 1,
    gap: 2,
    padding: 14,
    borderWidth: 1,
    borderRadius: 20,
  },
  factIcon: {
    position: 'absolute',
    top: 10,
    right: 10,
  },
  // Kept clear of the round icon in the tile's corner.
  factLabel: {
    paddingRight: 30,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
  },
  factValue: {
    marginTop: 10,
    fontSize: 17,
    lineHeight: 22,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  ask: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: SCREEN_GUTTER,
    paddingLeft: 8,
    paddingRight: 14,
    borderWidth: 1,
    borderRadius: 28,
  },
  askLabel: {
    flex: 1,
    minWidth: 0,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '700',
  },
});
