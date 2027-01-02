import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { LineIcon } from '@/components/ui/LineIcon';
import { PressableView } from '@/components/ui/PressableView';
import { CARD_RADIUS } from '@/components/ui/theme-primitives';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import {
  amountWorthChecking,
  findingsLine,
  monthName,
  type MoneyCheck,
} from '@/lib/money-check';
import { formatMoney } from '@/lib/money';
import { Reflow } from './Reflow';
import { RaisedCard, Tile } from './tab-kit';

/**
 * The money check's door on Insights (B4, decision 1) while the period is
 * empty: "November money check · 3 things to look at". On the 1st of a month
 * there is no "What stands out" to be a row of, and last month's check is the
 * most useful thing on the tab. Otherwise it is a row there (`lib/stands-out`).
 *
 * It wears what that row wears (board R41-Insights, "One tap in · all that
 * stands out"): the green tile with the tick, for a check that has been run.
 */
export function MoneyCheckCard({ check }: { check: MoneyCheck }) {
  const router = useRouter();
  const { colors } = useThemeTokens();
  const count = check.findings.length;
  const atStake = amountWorthChecking(check.findings);
  const body =
    count === 0
      ? 'Checked for double entries, fees, price rises, missed bills, refunds and money owed.'
      : atStake > 0
        ? `${formatMoney(atStake)} worth checking. Based on what you logged.`
        : 'Ways to put more toward your goal. Based on what you logged.';

  return (
    <Reflow>
      <RaisedCard>
        <PressableView
          accessibilityRole="button"
          accessibilityLabel={`${monthName(check.month)} money check. ${findingsLine(check)}. Open it.`}
          onPress={() => router.push({ pathname: '/money-check', params: { month: check.month } })}
          style={styles.row}
          pressedStyle={styles.pressed}>
          <Tile
            look={{ fill: colors.positiveSurface, ink: colors.positive, lineIcon: 'check' }}
          />
          <View style={styles.text}>
            <ThemedText tone="muted" numberOfLines={1} style={styles.eyebrow}>
              {`${monthName(check.month)} money check`}
            </ThemedText>
            <ThemedText variant="cardTitle">{findingsLine(check)}</ThemedText>
            <ThemedText variant="rowSub" tone="muted">
              {body}
            </ThemedText>
          </View>
          <LineIcon name="chev" size={18} color={colors.muted} />
        </PressableView>
      </RaisedCard>
    </Reflow>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 14,
    borderRadius: CARD_RADIUS,
  },
  text: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  eyebrow: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.7,
  },
});
