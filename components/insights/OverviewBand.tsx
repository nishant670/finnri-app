import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { PressableView } from '@/components/ui/PressableView';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import type { DashboardOverview, DashboardOverviewMonth } from '@/lib/insights';
import { formatMoney, formatMoneyCompact } from '@/lib/money';
import { RaisedCard } from './tab-kit';

/**
 * The standing band at the top of Insights: what is true whatever period is
 * selected (board R34-Insights-States, "A period with nothing in it").
 *
 * Insights was period-scoped end to end, so it went blank on a schedule —
 * every month, from the 1st until the first transaction was captured, an
 * account with a year of history rendered ₹0 four times over "Waiting for
 * data". That is not an insight about the user's money; it is the lens
 * reporting on itself.
 *
 * Two jobs, in this order:
 *
 *  1. **A floor.** Once there is any history the tab always has something real
 *     at the top, so opening it on the 1st of a month is never a dead screen.
 *  2. **A baseline.** A month in isolation says almost nothing — ₹42,000 is
 *     high or low only against the months around it. The strip is what makes
 *     the selected period legible, which is the more valuable of the two even
 *     in a month that is full.
 *
 * Tapping a bar moves the whole screen to that month, so the band is also the
 * fastest way to navigate the history it is describing.
 *
 * The card carries no margin of its own: the period sheet shows it too, and
 * each place holds it from the edges itself.
 */

const BAR_AREA = 84;
/** A month with nothing in it. */
const STUB_HEIGHT = 4;
const MIN_BAR_HEIGHT = 6;
/** Past this many months a three-letter name no longer fits under its bar. */
const NAMED_MONTHS = 7;

export function OverviewBand({
  overview,
  /** YYYY-MM of the period on screen, when it is a single month. */
  selectedMonth,
  onSelectMonth,
}: {
  overview: DashboardOverview;
  selectedMonth: string | null;
  onSelectMonth: (month: DashboardOverviewMonth) => void;
}) {
  const { colors } = useThemeTokens();

  const months = useMemo(() => overview.recent_months ?? [], [overview.recent_months]);
  const ceiling = useMemo(
    () => Math.max(1, ...months.map((month) => month.spent)),
    [months]
  );

  if (!overview.has_history || months.length === 0) return null;

  // A median rather than a mean: one holiday or one insurance renewal drags a
  // six-month average far enough to make every ordinary month look frugal
  // against it, which is the opposite of what a baseline is for.
  const typical = overview.typical_monthly_spend || overview.average_monthly_spend;

  /**
   * Whether there is enough history to call anything "typical".
   *
   * Two complete months is a sample, not a habit — and with one holiday in it
   * the median swings further than the figure it replaces. Below the floor the
   * band leads with what is simply true instead: how much has been tracked.
   */
  const baselineMonths = overview.baseline_months ?? 0;
  const canClaimTypical = baselineMonths >= 3 && typical > 0;

  const categoryMonths = overview.top_category_months ?? 0;

  const caption = canClaimTypical
    ? `last ${baselineMonths} months · ${formatMoneyCompact(
        overview.lifetime_spent
      )} over ${overview.months_tracked} month${overview.months_tracked === 1 ? '' : 's'}`
    : `${overview.lifetime_transaction_count} transaction${
        overview.lifetime_transaction_count === 1 ? '' : 's'
      } in ${overview.months_tracked} month${overview.months_tracked === 1 ? '' : 's'}`;

  const named = months.length <= NAMED_MONTHS;

  return (
    <RaisedCard style={styles.card}>
      <ThemedText tone="muted" style={styles.eyebrow}>
        {canClaimTypical ? 'A typical month' : 'Tracked so far'}
      </ThemedText>
      <ThemedText
        numberOfLines={1}
        adjustsFontSizeToFit
        style={[styles.figure, { color: colors.text }]}>
        {formatMoney(canClaimTypical ? typical : overview.lifetime_spent)}
      </ThemedText>
      <ThemedText tone="muted" style={styles.caption}>
        {caption}
      </ThemedText>

      {/* Each month is one column, bar over name, and the whole column is the
          touch target: a quiet month's bar is a few pixels tall and still has
          to be reachable. */}
      <View testID="overview-months" style={[styles.months, named ? styles.monthsNamed : null]}>
        {months.map((month) => {
          const selected = month.month === selectedMonth;
          return (
            <PressableView
              key={month.month}
              accessibilityRole="button"
              accessibilityLabel={`${month.label}, ${
                month.count > 0 ? formatMoney(month.spent) : 'no transactions'
              }`}
              onPress={() => onSelectMonth(month)}
              style={styles.month}
              pressedStyle={styles.pressed}>
              <View
                style={[
                  month.spent > 0 ? styles.bar : styles.stub,
                  {
                    height:
                      month.spent > 0
                        ? Math.max(MIN_BAR_HEIGHT, (month.spent / ceiling) * BAR_AREA)
                        : STUB_HEIGHT,
                    // A month with nothing in it is drawn as an empty slot
                    // rather than dropped. Dropping it compresses time, and a
                    // gap then reads as a decline.
                    backgroundColor: selected
                      ? colors.accent
                      : month.spent > 0
                        ? colors.faint
                        : colors.sunk,
                  },
                ]}
              />
              <ThemedText
                numberOfLines={1}
                // fontSize lives in `style`, not in an arbitrary `text-[9px]`
                // class. Those do not survive a release build — they fall back
                // to ThemedText's 14px preset — and twelve month labels at 14px
                // do not fit the strip's width. Style-driven sizes are
                // unaffected.
                style={[
                  styles.monthLabel,
                  selected
                    ? { color: colors.text, fontWeight: '700' }
                    : { color: colors.muted },
                ]}>
                {named ? month.label.slice(0, 3) : month.label.slice(0, 1)}
              </ThemedText>
            </PressableView>
          );
        })}
      </View>

      {overview.top_category ? (
        <ThemedText tone="muted" style={styles.sentence}>
          {/* The window asks for six months; an account three months old has
              three, and "over six months" would describe a period half of which
              it was not being used for. */}
          <ThemedText style={[styles.sentence, styles.strong, { color: colors.text }]}>
            {overview.top_category}
          </ThemedText>
          {' is your biggest category'}
          {categoryMonths > 1 ? ` over ${categoryMonths} months` : ''} —{' '}
          {formatMoney(overview.top_category_amount)}, {Math.round(overview.top_category_share)}% of
          what you spent.
        </ThemedText>
      ) : null}
    </RaisedCard>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: 0,
    padding: 16,
  },
  eyebrow: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
  },
  figure: {
    marginTop: 2,
    fontSize: 30,
    lineHeight: 36,
    fontWeight: '800',
    letterSpacing: -0.6,
    fontVariant: ['tabular-nums'],
  },
  caption: {
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '500',
  },
  months: {
    flexDirection: 'row',
    gap: 4,
    marginTop: 12,
  },
  monthsNamed: {
    gap: 8,
  },
  month: {
    flex: 1,
    height: BAR_AREA + 6 + 14,
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 6,
  },
  bar: {
    width: '100%',
    maxWidth: 30,
    borderTopLeftRadius: 8,
    borderTopRightRadius: 8,
    borderBottomLeftRadius: 3,
    borderBottomRightRadius: 3,
  },
  stub: {
    width: '100%',
    maxWidth: 30,
    borderRadius: 2,
  },
  monthLabel: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '600',
    textAlign: 'center',
  },
  sentence: {
    marginTop: 12,
    fontSize: 13,
    lineHeight: 19,
    fontWeight: '500',
  },
  strong: {
    marginTop: 0,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.6,
  },
});
