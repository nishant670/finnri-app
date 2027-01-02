import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { LineIcon } from '@/components/ui/LineIcon';
import { PressableView } from '@/components/ui/PressableView';
import { Shimmer } from '@/components/ui/Shimmer';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { pinnedGoal, useGoals } from '@/lib/goals';
import type { DashboardResponse } from '@/lib/insights';
import { formatMoney, formatMoneyOrMask, MASKED_AMOUNT_SPOKEN } from '@/lib/money';
import { GoalChip, OwedChip, showsOwedChip } from './MonthChips';

/**
 * The month, at the top of Home: "Spent in December", the figure under it,
 * and the two chips (cleaner screens, C2, 17 Dec 2026).
 *
 * It used to carry five lines: kept so far, set aside and invested, the
 * comparison with last month and the top category. Each of those has its home
 * on Insights, one tap away (the figure opens it); Kept moved to the Insights
 * Spent card. Home keeps the one number you check on every visit.
 *
 * Visual refresh (board R25-A-Home): no card. The label and a 46px figure sit
 * straight on the screen's tinted block, and the chips are raised pills.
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
    return hasChips ? <View style={[styles.chips, styles.chipsAlone]}>{chips}</View> : chips;
  }

  const month = monthLabel(dashboard?.period?.start);

  // A month with nothing in it is a line, not a figure: a ₹0 that opens
  // Insights promises something inside worth a tap. A month with only a
  // set-aside has something logged; it just isn't spending.
  const emptyMonth =
    !!dashboard &&
    dashboard.summary.transaction_count === 0 &&
    !((dashboard.summary.total_set_aside ?? 0) > 0);
  if (emptyMonth) {
    return (
      <>
        <ThemedText style={[styles.emptyLine, { color: colors.text }]}>
          Nothing logged in {month} yet —{' '}
          <ThemedText tone="muted" style={styles.emptyRest}>
            your first expense starts the story.
          </ThemedText>
        </ThemedText>
        <View style={hasChips ? styles.chips : null}>{chips}</View>
      </>
    );
  }

  const spent = dashboard?.summary.total_spent ?? 0;
  return (
    <>
      <PressableView
        testID="month-strip"
        accessibilityRole="button"
        accessibilityLabel={
          dashboard
            ? `${hideAmounts ? MASKED_AMOUNT_SPOKEN : formatMoney(spent)} spent in ${month}. Open insights.`
            : 'Adding up your month'
        }
        onPress={onPress}
        style={styles.hero}
        pressedStyle={styles.pressed}>
        <View style={styles.labelRow}>
          <ThemedText tone="muted" numberOfLines={1} style={styles.label}>
            {dashboard ? `Spent in ${month}` : 'Adding up your month…'}
          </ThemedText>
          {dashboard ? <LineIcon name="chev" size={16} color={colors.muted} /> : null}
        </View>
        {dashboard ? (
          <ThemedText
            testID="month-strip-amount"
            variant="heroAmount"
            numberOfLines={1}
            adjustsFontSizeToFit
            style={[styles.amount, { color: colors.text }]}>
            {formatMoneyOrMask(spent, hideAmounts)}
          </ThemedText>
        ) : (
          // The figure's own box, so nothing under it moves when it lands.
          <View style={styles.amountWaiting}>
            <Shimmer width={190} height={40} radius={12} />
          </View>
        )}
      </PressableView>
      <View style={hasChips ? styles.chips : null}>{chips}</View>
    </>
  );
}

const styles = StyleSheet.create({
  amount: {
    fontVariant: ['tabular-nums'],
  },
  hero: {
    marginTop: 4,
    marginHorizontal: 16,
    alignItems: 'flex-start',
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  label: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
  },
  /** As tall as the figure's line (`heroAmount`). */
  amountWaiting: {
    height: 52,
    justifyContent: 'center',
  },
  emptyLine: {
    marginTop: 6,
    marginHorizontal: 20,
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '600',
  },
  emptyRest: {
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '500',
  },
  chips: {
    marginTop: 10,
    marginHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  /** The chips with no month over them: the figure did not load. */
  chipsAlone: {
    marginTop: 4,
  },
  pressed: {
    opacity: 0.7,
  },
});
