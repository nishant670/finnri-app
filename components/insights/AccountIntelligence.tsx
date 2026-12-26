import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { formatMoney } from '@/lib/money';
import { DashboardResponse } from '@/lib/insights';
import { InsightCard, ProgressBar } from './insight-ui';
import { SectionHeader } from './SectionHeader';

/** Which accounts the period's money went through. On Details, under the merchants. */
export function AccountIntelligence({ dashboard }: { dashboard: DashboardResponse }) {
  const { colors } = useThemeTokens();
  if (dashboard.account_spending.length === 0) return null;
  return (
    <SectionHeader title="Accounts">
      <InsightCard testID="analysis-accounts">
        {dashboard.account_spending.map((account, index) => (
          <View key={account.account_id ?? account.account_name} style={index > 0 && styles.gap}>
            <View style={styles.line}>
              <ThemedText numberOfLines={1} style={[styles.name, { color: colors.text }]}>
                {account.account_name}
              </ThemedText>
              <ThemedText style={[styles.amount, { color: colors.text }]}>
                {formatMoney(account.amount)}
              </ThemedText>
            </View>
            <ProgressBar fraction={account.percentage / 100} color={colors.accent} style={styles.bar} />
          </View>
        ))}
      </InsightCard>
    </SectionHeader>
  );
}

const styles = StyleSheet.create({
  gap: {
    marginTop: 14,
  },
  line: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 12,
  },
  name: {
    flex: 1,
    fontSize: 15,
    lineHeight: 20,
  },
  amount: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  bar: {
    marginTop: 8,
  },
});
