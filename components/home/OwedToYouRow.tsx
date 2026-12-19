import { MaterialCommunityIcons } from '@expo/vector-icons';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { PressableView } from '@/components/ui/PressableView';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { formatMoney, formatMoneyOrMask, MASKED_AMOUNT_SPOKEN } from '@/lib/money';
import { OWED_ROW_MIN } from '@/lib/split-share';

/**
 * "Friends owe you ₹3,400 · Remind" (B5, S4): money that is already yours,
 * under the month strip. Gross (what friends owe you, never net of what you
 * owe), and only from ₹100. Tapping it opens Splits, where Remind sends each
 * friend their own link. With amounts hidden (stealth mode) the row stays, the
 * figure is the mask.
 */
export function OwedToYouRow({
  amount,
  onPress,
  hideAmount = false,
}: {
  amount: number;
  onPress: () => void;
  hideAmount?: boolean;
}) {
  const { colors } = useThemeTokens();
  if (!(amount >= OWED_ROW_MIN)) return null;

  return (
    <PressableView
      testID="home-owed-to-you"
      accessibilityRole="button"
      accessibilityLabel={`Friends owe you ${
        hideAmount ? MASKED_AMOUNT_SPOKEN : formatMoney(amount)
      }. Open Splits to remind them.`}
      onPress={onPress}
      pressedStyle={{ opacity: 0.7 }}
      style={[styles.row, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <MaterialCommunityIcons name="hand-coin-outline" size={18} color={colors.positive} />
      <ThemedText tone="muted" style={styles.text} numberOfLines={1}>
        Friends owe you{' '}
        <ThemedText style={[styles.text, styles.strong, { color: colors.text }]}>
          {formatMoneyOrMask(amount, hideAmount)}
        </ThemedText>
      </ThemedText>
      <View style={styles.action}>
        <ThemedText style={[styles.text, styles.strong, { color: colors.accentText }]}>
          Remind
        </ThemedText>
        <MaterialCommunityIcons name="chevron-right" size={18} color={colors.accentText} />
      </View>
    </PressableView>
  );
}

const styles = StyleSheet.create({
  row: {
    marginTop: -4,
    marginBottom: 12,
    marginHorizontal: 16,
    paddingVertical: 10,
    paddingLeft: 14,
    paddingRight: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 14,
    borderWidth: 1,
  },
  text: {
    flex: 1,
    fontSize: 14,
    lineHeight: 20,
  },
  strong: {
    flex: 0,
    fontWeight: '600',
  },
  action: {
    flexDirection: 'row',
    alignItems: 'center',
  },
});
