import { MaterialCommunityIcons } from '@expo/vector-icons';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { PressableView } from '@/components/ui/PressableView';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { pinnedGoal, useGoals } from '@/lib/goals';
import type { DashboardResponse } from '@/lib/insights';
import { formatMoney, formatMoneyOrMask, MASKED_AMOUNT_SPOKEN } from '@/lib/money';
import { GoalChip, OwedChip, showsOwedChip } from './MonthChips';

/**
 * The month, at the top of Home: "₹24,500 spent in December", and under it
 * the two chips (cleaner screens, C2, 17 Dec 2026).
 *
 * It used to carry five lines: kept so far, set aside and invested, the
 * comparison with last month and the top category. Each of those has its home
 * on Insights, one tap away (the card opens it); Kept moved to the Insights
 * Spent card. Home keeps the one number you check on every visit.
 *
 * The number comes from `/v1/dashboard` over its default range, the 1st to
 * today: the window the Insights tab opens on, so tapping through cannot land
 * on a different period than the card described.
 */

const monthLabel = (isoDate?: string) => {
  const match = isoDate?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return 'this month';
  return new Date(Number(match[1]), Number(match[2]) - 1, 1).toLocaleString('en-US', {
    month: 'long',
  });
};

type MonthStripProps = {
  dashboard: DashboardResponse | null;
  loading: boolean;
  /** Opens Insights on this month. */
  onPress: () => void;
  /** Gross money friends owe; the chip shows from ₹100 (B5, S4). */
  owedAmount?: number;
  /** Opens Splits. */
  onOwedPress?: () => void;
  /**
   * Stealth mode ("Hide amounts on Home"): every figure is drawn as the mask
   * and spoken as "amount hidden". The goal's percent stays; it needs the
   * hidden figures to turn back into rupees.
   */
  hideAmounts?: boolean;
};

export function MonthStrip({
  dashboard,
  loading,
  onPress,
  owedAmount = 0,
  onOwedPress,
  hideAmounts = false,
}: MonthStripProps) {
  const { colors } = useThemeTokens();
  const hasGoal = !!pinnedGoal(useGoals((state) => state.goals));
  const hasChips = hasGoal || showsOwedChip(owedAmount);
  // Always mounted, so the goal list is read even before a chip shows.
  const chips = (
    <>
      <OwedChip amount={owedAmount} hideAmount={hideAmounts} onPress={() => onOwedPress?.()} />
      <GoalChip />
    </>
  );

  // A secondary widget must not report a failure on the primary screen. With
  // no figure to show, the chips still stand: they have their own sources.
  if (!dashboard && !loading) {
    return <View style={hasChips ? styles.loose : styles.gapOnly}>{chips}</View>;
  }

  const month = monthLabel(dashboard?.period?.start);

  // A month with nothing in it is a line, not a panel: a card promises
  // something inside worth a tap. A month with only a set-aside has something
  // logged; it just isn't spending.
  const emptyMonth =
    !!dashboard &&
    dashboard.summary.transaction_count === 0 &&
    !((dashboard.summary.total_set_aside ?? 0) > 0);
  if (emptyMonth) {
    return (
      <>
        <ThemedText tone="muted" style={styles.emptyLine}>
          Nothing logged in {month} yet — your first expense starts the story.
        </ThemedText>
        <View style={hasChips ? styles.loose : null}>{chips}</View>
      </>
    );
  }

  const spent = dashboard?.summary.total_spent ?? 0;
  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <PressableView
        testID="month-strip"
        accessibilityRole="button"
        accessibilityLabel={
          dashboard
            ? `${hideAmounts ? MASKED_AMOUNT_SPOKEN : formatMoney(spent)} spent in ${month}. Open insights.`
            : 'Adding up your month'
        }
        onPress={onPress}
        style={styles.headline}
        pressedStyle={styles.pressed}>
        {dashboard ? (
          <>
            <ThemedText
              testID="month-strip-amount"
              numberOfLines={1}
              adjustsFontSizeToFit
              style={[styles.amount, { color: colors.text }]}>
              {formatMoneyOrMask(spent, hideAmounts)}
            </ThemedText>
            <ThemedText tone="muted" numberOfLines={1} style={styles.caption}>
              spent in {month}
            </ThemedText>
          </>
        ) : (
          <ThemedText tone="muted" style={styles.caption}>
            Adding up your month…
          </ThemedText>
        )}
        <MaterialCommunityIcons name="chevron-right" size={20} color={colors.muted} />
      </PressableView>
      <View style={hasChips ? styles.chips : null}>{chips}</View>
    </View>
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
    paddingVertical: 12,
    paddingLeft: 16,
    paddingRight: 12,
    borderRadius: 16,
    borderWidth: 1,
  },
  headline: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
  },
  amount: {
    flexShrink: 1,
    fontSize: 26,
    lineHeight: 32,
    fontWeight: '700',
    letterSpacing: -0.3,
    fontVariant: ['tabular-nums'],
  },
  caption: {
    flex: 1,
    fontSize: 14,
    lineHeight: 20,
  },
  chips: {
    marginTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  /** The chips with no card around them: an empty month, or no figure. */
  loose: {
    marginTop: 4,
    marginBottom: 12,
    marginHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  pressed: {
    opacity: 0.7,
  },
});
