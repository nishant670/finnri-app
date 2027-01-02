import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { PrimaryButton } from '@/components/ui/Button';
import { CountUpMoney } from '@/components/ui/CountUpMoney';
import { CARD_RADIUS } from '@/components/ui/theme-primitives';
import { zeroBalanceLabel } from '@/components/split/split-utils';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { formatMoney } from '@/lib/money';

type SplitOverallBalanceProps = {
  value: number;
  /**
   * The balance's own colour. The refresh draws the big figure in plain ink and
   * lets the line above it say which way the money goes, so this is not drawn
   * here any more; the screen still works it out for the rows.
   */
  color?: string;
  /** False when nothing is on the ledger, so zero reads "nothing yet", not "settled". */
  hasActivity: boolean;
  /** Omitted until there is a friend to split with: the composer needs one. */
  onAddExpense?: () => void;
};

/**
 * The overall balance card at the top of every Splits section (board
 * R33-Splits-Tab): which way the money goes, the figure, and "Add expense"
 * beside it once there is a friend to split with.
 */
export function SplitOverallBalance({ value, hasActivity, onAddExpense }: SplitOverallBalanceProps) {
  const { colors, shadows } = useThemeTokens();
  const label =
    value === 0
      ? zeroBalanceLabel({ hasActivity, overall: true })
      : value > 0
        ? 'Overall, you’re owed'
        : 'Overall, you owe';
  return (
    <View
      testID="split-overall-balance"
      style={[styles.card, { backgroundColor: colors.card, borderColor: colors.edge }, shadows.raised]}>
      <View style={styles.figure}>
        <ThemedText tone="muted" style={styles.label}>
          {label}
        </ThemedText>
        {value === 0 ? (
          <ThemedText numberOfLines={1} style={styles.amount}>
            {formatMoney(0, { sign: 'never' })}
          </ThemedText>
        ) : (
          <CountUpMoney
            amount={Math.abs(value)}
            sign="never"
            numberOfLines={1}
            adjustsFontSizeToFit
            style={styles.amount}
          />
        )}
        {value === 0 && !hasActivity ? (
          <ThemedText tone="muted" style={styles.caption}>
            Balances with friends and groups show here.
          </ThemedText>
        ) : null}
      </View>
      {onAddExpense ? (
        <PrimaryButton
          testID="split-add-expense"
          label="Add expense"
          icon="plus"
          height={44}
          onPress={onAddExpense}
          style={styles.button}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 16,
    borderWidth: 1,
    borderRadius: CARD_RADIUS,
  },
  figure: {
    flex: 1,
    minWidth: 0,
  },
  label: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
  },
  amount: {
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
  button: {
    flexShrink: 0,
    gap: 8,
    paddingLeft: 17,
    paddingRight: 17,
  },
});
