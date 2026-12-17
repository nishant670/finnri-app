import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useEffect } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { PressableView } from '@/components/ui/PressableView';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { categoryVisual } from '@/lib/categories';
import {
  describeSpendChange,
  previousWindowLabel,
  type DashboardResponse,
  type DashboardSummary,
} from '@/lib/insights';
import { track } from '@/lib/analytics';
import { keptAnalyticsLabel, keptDetail, keptLine, keptSentence, type KeptLine } from '@/lib/kept';
import { formatMoney, formatMoneyOrMask, MASKED_AMOUNT_SPOKEN } from '@/lib/money';

/**
 * The month, at the top of Home.
 *
 * Home held no money at all — no balance, no month-to-date, no budget, just a
 * microphone. There was nothing to open the app for on a day you had nothing to
 * log. Three figures, one line each: what you have spent, how that compares
 * with the same days of last month, and where most of it went.
 *
 * Every number comes from `/v1/dashboard` over its default range, which is the
 * 1st to today — the same window the Insights tab opens on, so tapping through
 * cannot land on a different period than the strip described.
 *
 * The comparison obeys S5's floor: below ₹500 or 5 transactions in the previous
 * window the backend sends no percentage, and this says why instead of printing
 * a 0% that would read as "flat".
 */

/**
 * The kept lines already reported this run, as "<month start>:<label>". Home
 * redraws the strip on every focus and refresh; the event is about whether a
 * line was seen at all, so each line of each month is counted once.
 */
const keptLinesShown = new Set<string>();

/** Test seam. */
export const resetKeptLinesShownForTests = () => keptLinesShown.clear();

const monthLabel = (isoDate?: string) => {
  const match = isoDate?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return 'This month';
  return new Date(Number(match[1]), Number(match[2]) - 1, 1).toLocaleString('en-US', {
    month: 'long',
  });
};

type MonthStripProps = {
  dashboard: DashboardResponse | null;
  loading: boolean;
  onPress: () => void;
  /** Last calendar month, fetched only early in a month with no income yet. */
  previousSummary?: DashboardSummary | null;
  /** Opens the shared form as income: the "Log your salary" prompt (K2). */
  onAddIncome?: () => void;
  /**
   * Stealth mode ("Hide amounts on Home"): every figure is drawn as the mask
   * and spoken as "amount hidden". Percentages stay; they need the hidden
   * figure to turn back into rupees.
   */
  hideAmounts?: boolean;
  /** For tests; defaults to now. */
  today?: Date;
};

export function MonthStrip({
  dashboard,
  loading,
  onPress,
  previousSummary,
  onAddIncome,
  hideAmounts = false,
  today,
}: MonthStripProps) {
  const themeTokens = useThemeTokens();
  const theme = themeTokens.colors;
  /** A figure as drawn: the stealth mask keeps the line's height and place. */
  const money = (value: number) => formatMoneyOrMask(value, hideAmounts);
  /** A figure as a screen reader says it, never the hidden digits. */
  const spoken = (value: number) => (hideAmounts ? MASKED_AMOUNT_SPOKEN : formatMoney(value));

  const kept = dashboard ? keptLine(dashboard.summary, { today, previous: previousSummary }) : null;
  // What the strip draws: an empty month shows only the closed month's line.
  const emptyMonth =
    !!dashboard &&
    dashboard.summary.transaction_count === 0 &&
    !((dashboard.summary.total_set_aside ?? 0) > 0);
  const shownKept = kept && (!emptyMonth || kept.kind === 'closed_month') ? kept : null;
  const shownKey = shownKept
    ? `${dashboard?.period?.start ?? ''}:${keptAnalyticsLabel(shownKept)}`
    : null;
  useEffect(() => {
    if (!shownKey || keptLinesShown.has(shownKey)) return;
    keptLinesShown.add(shownKey);
    track('kept_line_shown', shownKey.slice(shownKey.indexOf(':') + 1));
  }, [shownKey]);

  const addIncome = onAddIncome
    ? () => {
        track('kept_add_income_tapped');
        onAddIncome();
      }
    : undefined;

  // A secondary widget must not report a failure on the primary screen. With
  // nothing to show, Home is exactly what it was before this strip existed —
  // less the strip, but not the air between the header and capture.
  if (!dashboard && !loading) return <View style={styles.gapOnly} />;

  const month = monthLabel(dashboard?.period?.start);

  /**
   * A month with nothing in it is a line, not a panel.
   *
   * This used to be the full card — border, chevron, 24px headline — wrapped
   * around the words "Nothing logged yet". A card is a promise that there is
   * something inside it worth the space and worth a tap, and on a brand-new
   * account both are false: the chevron opened an Insights screen as empty as
   * the card, and the panel pushed the capture field the user actually needs a
   * third of the way down the screen. One quiet sentence says the same thing
   * and gets out of the way; the card comes back with the first expense.
   */
  // A month with only a set-aside has something logged: it just isn't spending.
  if (emptyMonth) {
    return (
      <>
        <ThemedText tone="muted" style={styles.emptyLine}>
          Nothing logged in {month} yet — your first expense starts the story.
        </ThemedText>
        {/* The 1st of the month is when "You kept ₹X in November" matters
            most, and nothing has been logged yet (B1, K4). */}
        {kept?.kind === 'closed_month' ? (
          <View style={styles.closedOnEmpty}>
            <KeptRow kept={kept} money={money} />
          </View>
        ) : null}
      </>
    );
  }

  const body = () => {
    if (!dashboard) {
      return (
        <ThemedText tone="muted" style={styles.line}>
          Adding up your month…
        </ThemedText>
      );
    }

    const { summary, top_categories: topCategories, period } = dashboard;

    const previousWindow = previousWindowLabel(period);
    const changeLine = describeSpendChange(summary.spend_change ?? 0, previousWindow);
    const changeColor =
      changeLine.direction === 'more'
        ? theme.negative
        : changeLine.direction === 'less'
          ? theme.positive
          : theme.muted;
    const changeIcon =
      changeLine.direction === 'more'
        ? 'trending-up'
        : changeLine.direction === 'less'
          ? 'trending-down'
          : 'trending-neutral';
    const topCategory = topCategories?.[0];
    const categoryIcon = topCategory ? categoryVisual(topCategory.category) : null;

    return (
      <>
        <ThemedText
          numberOfLines={1}
          adjustsFontSizeToFit
          style={[styles.amount, { color: theme.text }]}>
          {money(summary.total_spent)}
        </ThemedText>

        {kept ? <KeptRow kept={kept} money={money} onAddIncome={addIncome} /> : null}

        <View style={styles.factRow}>
          {summary.spend_change_comparable ? (
            <>
              <MaterialCommunityIcons name={changeIcon} size={16} color={changeColor} />
              <ThemedText tone="muted" style={styles.factText} numberOfLines={1}>
                <ThemedText
                  testID="month-strip-change"
                  style={[styles.line, styles.strong, { color: changeColor }]}>
                  {changeLine.lead}
                </ThemedText>
                {` ${changeLine.rest}`}
              </ThemedText>
            </>
          ) : (
            <ThemedText tone="muted" style={styles.factText} numberOfLines={1}>
              {(summary.previous_total_spent ?? 0) > 0
                ? `Too little in ${previousWindow} to compare`
                : `Nothing logged in ${previousWindow} to compare`}
            </ThemedText>
          )}
        </View>

        {topCategory && categoryIcon && (
          <View style={styles.factRow}>
            <MaterialCommunityIcons name={categoryIcon.icon} size={16} color={categoryIcon.color} />
            <ThemedText tone="muted" style={styles.factText} numberOfLines={1}>
              <ThemedText style={[styles.line, styles.strong, { color: theme.text }]}>
                {`${topCategory.category} ${money(topCategory.amount)}`}
              </ThemedText>
              {' · most of your spend'}
            </ThemedText>
          </View>
        )}
      </>
    );
  };

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${month} so far.${
        dashboard ? ` Spent ${spoken(dashboard.summary.total_spent)}.` : ''
      }${kept ? ` ${keptSentence(kept, spoken)}` : ''} Open insights.`}
      // The card is one button, so its inner "Add income" is offered as an
      // action to screen readers instead of a control they can't reach.
      accessibilityActions={
        kept?.kind === 'no_income' && addIncome
          ? [{ name: 'addIncome', label: 'Add income' }]
          : undefined
      }
      onAccessibilityAction={(event) => {
        if (event.nativeEvent.actionName === 'addIncome') addIncome?.();
      }}
      onPress={onPress}
      style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
      <View style={styles.titleRow}>
        <ThemedText tone="muted" style={[styles.line, styles.strong]}>
          {month} so far
        </ThemedText>
        <MaterialCommunityIcons name="chevron-right" size={20} color={theme.muted} />
      </View>
      {body()}
    </Pressable>
  );
}

/**
 * "Kept so far" (B1, ../docs/kept-this-month/PLAN_2026-12-09.md): a second
 * line under Spent. Investments count as kept; with no income logged it asks
 * for the salary instead of showing a number built on missing income.
 */
function KeptRow({
  kept,
  money,
  onAddIncome,
}: {
  kept: KeptLine;
  /** `formatMoney`, or the stealth mask. */
  money: (value: number) => string;
  onAddIncome?: () => void;
}) {
  const { colors } = useThemeTokens();

  if (kept.kind === 'no_income') {
    return (
      <View style={styles.factRow} testID="month-strip-kept">
        <MaterialCommunityIcons name="piggy-bank-outline" size={16} color={colors.muted} />
        <ThemedText tone="muted" style={styles.factText} numberOfLines={2}>
          Log your salary to see what you kept
        </ThemedText>
        {onAddIncome ? (
          <PressableView
            testID="month-strip-add-income"
            accessibilityRole="button"
            accessibilityLabel="Add income"
            onPress={onAddIncome}
            pressedStyle={{ opacity: 0.6 }}
            hitSlop={8}>
            <ThemedText style={[styles.line, styles.strong, { color: colors.accent }]}>
              Add income
            </ThemedText>
          </PressableView>
        ) : null}
      </View>
    );
  }

  const closed = kept.kind === 'closed_month';
  if (kept.over) {
    return (
      <View style={styles.factRow} testID="month-strip-kept">
        <MaterialCommunityIcons name="alert-circle-outline" size={16} color={colors.negative} />
        <ThemedText
          style={[styles.line, styles.strong, styles.factText, { color: colors.negative }]}
          numberOfLines={1}>
          {`Over income by ${money(kept.amount)}${closed ? ` in ${kept.month}` : ''}`}
        </ThemedText>
      </View>
    );
  }

  return (
    <>
      <View style={styles.factRow} testID="month-strip-kept">
        <MaterialCommunityIcons name="piggy-bank-outline" size={16} color={colors.positive} />
        <ThemedText tone="muted" style={styles.factText} numberOfLines={1}>
          {closed ? 'You kept ' : 'Kept so far '}
          <ThemedText style={[styles.line, styles.strong, { color: colors.text }]}>
            {money(kept.amount)}
          </ThemedText>
          {closed ? ` in ${kept.month}` : ''}
          {` · ${kept.pct}% of your income`}
        </ThemedText>
      </View>
      {keptDetail(kept, money) ? (
        <ThemedText tone="muted" style={[styles.line, styles.subLine]} numberOfLines={1}>
          {keptDetail(kept, money)}
        </ThemedText>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  gapOnly: {
    height: 12,
  },
  emptyLine: {
    marginTop: 6,
    marginBottom: 14,
    marginHorizontal: 16,
    fontSize: 13,
    lineHeight: 18,
  },
  card: {
    marginTop: 8,
    marginBottom: 12,
    marginHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 14,
    paddingLeft: 16,
    paddingRight: 12,
    gap: 4,
    borderRadius: 16,
    borderWidth: 1,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  line: {
    fontSize: 13,
    lineHeight: 18,
  },
  strong: {
    fontWeight: '600',
  },
  amount: {
    fontSize: 30,
    lineHeight: 36,
    fontWeight: '700',
    letterSpacing: -0.3,
    fontVariant: ['tabular-nums'],
  },
  factRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  factText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
  },
  closedOnEmpty: {
    marginTop: -8,
    marginBottom: 14,
    marginHorizontal: 16,
  },
  /** Lines up under the text of the row above, past its 16px icon and gap. */
  subLine: {
    paddingLeft: 22,
  },
});
