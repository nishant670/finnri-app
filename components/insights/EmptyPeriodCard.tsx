import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/Button';
import { LineIcon } from '@/components/ui/LineIcon';
import { PressableView } from '@/components/ui/PressableView';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import type { DashboardOverview, DashboardOverviewMonth } from '@/lib/insights';
import { formatMoney } from '@/lib/money';
import { RaisedCard, Tile } from './tab-kit';

/**
 * What the tab says when the selected period holds nothing but the account
 * does not (board R34-Insights-States, "A period with nothing in it").
 *
 * The screen used to answer that case with its ordinary cards, filled with
 * zeros: "₹0 per day", "Waiting for data", four ₹0 tiles. Every one of those is
 * a true statement about an empty window and a false impression of the account,
 * and it is the state the tab is guaranteed to be in at the start of every
 * month — which is exactly when somebody opens it to plan.
 *
 * Three things instead, in the order they are useful:
 *
 *  1. Name the state plainly, so it reads as a quiet window and not a fault.
 *  2. Say what the month is measured against, so the emptiness has a size.
 *  3. Offer the one tap that leads somewhere — the last month that has data.
 */
export function EmptyPeriodCard({
  rangeLabel,
  overview,
  onOpenMonth,
  onAddTransaction,
}: {
  rangeLabel: string;
  overview: DashboardOverview;
  onOpenMonth: (month: DashboardOverviewMonth) => void;
  onAddTransaction: () => void;
}) {
  const { colors } = useThemeTokens();
  const lastActive = overview.last_active_month ?? null;
  const typical = overview.typical_monthly_spend || overview.average_monthly_spend;
  // Same floor as the band above: below three complete months there is no
  // "typical" to quote, and quoting one anyway printed the same figure twice —
  // once here and once on the jump button — which reads as a bug.
  const canClaimTypical = (overview.baseline_months ?? 0) >= 3 && typical > 0;

  return (
    <RaisedCard style={styles.card}>
      <ThemedText tone="muted" style={styles.eyebrow}>
        Nothing yet
      </ThemedText>
      <ThemedText style={[styles.title, { color: colors.text }]}>
        No transactions in {rangeLabel}
      </ThemedText>

      <ThemedText tone="muted" style={styles.body}>
        {canClaimTypical
          ? `Your history is intact — a typical month runs about ${formatMoney(
              typical
            )}. Insights for this period fill in as you capture transactions.`
          : 'Your history is intact. Insights for this period fill in as you capture transactions.'}
      </ThemedText>

      {lastActive ? (
        // The row runs to the card's edges, as a row of a card does.
        <View style={styles.jumpWrap}>
          <View style={[styles.divider, { backgroundColor: colors.border }]} />
          <PressableView
            accessibilityRole="button"
            accessibilityLabel={`Show ${lastActive.label}, ${formatMoney(lastActive.spent)} spent`}
            onPress={() => onOpenMonth(lastActive)}
            style={styles.jump}
            pressedStyle={styles.pressed}>
            <Tile look={{ fill: colors.soft, ink: colors.accentInk, lineIcon: 'cal' }} size={36} />
            <View style={styles.jumpText}>
              <ThemedText variant="cardTitle" numberOfLines={1}>
                Jump to {lastActive.label}
              </ThemedText>
              <ThemedText variant="rowSub" tone="muted" numberOfLines={1}>
                {formatMoney(lastActive.spent)} across {lastActive.count} transaction
                {lastActive.count === 1 ? '' : 's'}
              </ThemedText>
            </View>
            <LineIcon name="chev" size={18} color={colors.muted} />
          </PressableView>
        </View>
      ) : null}

      <Button
        variant="sunk"
        height={48}
        icon="plus"
        label="Add a transaction"
        onPress={onAddTransaction}
        style={lastActive ? styles.addAfterJump : styles.add}
      />
    </RaisedCard>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: 16,
  },
  eyebrow: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
  },
  title: {
    marginTop: 2,
    fontSize: 20,
    lineHeight: 26,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  body: {
    marginTop: 6,
    fontSize: 13,
    lineHeight: 19,
    fontWeight: '500',
  },
  jumpWrap: {
    marginTop: 12,
    marginHorizontal: -14,
  },
  divider: {
    height: 1,
    marginLeft: 14,
    marginRight: 16,
  },
  jump: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
  },
  jumpText: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  add: {
    marginTop: 14,
  },
  addAfterJump: {
    marginTop: 4,
  },
  pressed: {
    opacity: 0.7,
  },
});
