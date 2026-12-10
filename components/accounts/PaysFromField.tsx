import { MaterialCommunityIcons } from '@expo/vector-icons';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { PressableView } from '@/components/ui/PressableView';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { accountShortName } from '@/lib/account-links';
import { formatMoney } from '@/lib/money';
import type { Account } from '@/lib/accounts';

type PaysFromFieldProps = {
  /** "card" or "UPI", for the lines that explain the choice. */
  noun: string;
  /** The bank accounts it can pay from. */
  banks: Account[];
  /** The chosen bank account, or null for "not linked". */
  selectedId: number | null;
  onSelect: (accountId: number | null) => void;
};

/**
 * "Pays from": the bank account a debit card or UPI account spends from. It
 * stands where a balance field used to — a card has no money of its own, the
 * account behind it does (audit A1, 2 Dec).
 */
export function PaysFromField({ noun, banks, selectedId, onSelect }: PaysFromFieldProps) {
  const { colors } = useThemeTokens();
  const divider = { borderTopWidth: 1, borderTopColor: colors.border };
  const selected = banks.find((bank) => bank.id === selectedId) ?? null;

  const row = (
    key: string,
    label: string,
    caption: string,
    isSelected: boolean,
    onPress: () => void,
    withDivider: boolean
  ) => (
    <PressableView
      key={key}
      testID={`pays-from-${key}`}
      accessibilityRole="radio"
      accessibilityState={{ selected: isSelected }}
      accessibilityLabel={`${label}. ${caption}`}
      onPress={onPress}
      style={[
        styles.row,
        withDivider ? divider : null,
        isSelected && { backgroundColor: colors.selectedFill },
      ]}
      pressedStyle={styles.pressed}>
      <View style={styles.text}>
        <ThemedText
          numberOfLines={1}
          style={[styles.label, { color: colors.text, fontWeight: isSelected ? '700' : '500' }]}>
          {label}
        </ThemedText>
        <ThemedText tone="muted" numberOfLines={1} style={styles.caption}>
          {caption}
        </ThemedText>
      </View>
      {isSelected ? <MaterialCommunityIcons name="check" size={20} color={colors.text} /> : null}
    </PressableView>
  );

  return (
    <View testID="pays-from-field" style={styles.field}>
      <ThemedText style={[styles.title, { color: colors.text }]}>Pays from</ThemedText>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel="Pays from"
        style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        {banks.map((bank, index) => {
          const balance = bank.summary?.running_balance;
          return row(
            String(bank.id),
            accountShortName(bank),
            typeof balance === 'number' ? `Balance ${formatMoney(balance)}` : 'Bank account',
            bank.id === selectedId,
            () => onSelect(bank.id),
            index > 0
          );
        })}
        {row(
          'none',
          'Not linked',
          'Keep it as an account of its own',
          selectedId === null,
          () => onSelect(null),
          banks.length > 0
        )}
      </View>
      <ThemedText tone="muted" style={styles.note}>
        {selected
          ? `No balance to type. ${accountShortName(selected)} holds the money, and what you pay with this ${noun} comes off it.`
          : `Link it and what you pay with this ${noun} comes off that account’s balance.`}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  field: {
    marginTop: 18,
  },
  title: {
    fontSize: 14,
    lineHeight: 18,
    fontWeight: '700',
    marginBottom: 10,
  },
  card: {
    borderWidth: 1,
    borderRadius: 16,
    overflow: 'hidden',
  },
  row: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  text: {
    flex: 1,
    minWidth: 0,
  },
  label: {
    fontSize: 15,
    lineHeight: 20,
  },
  caption: {
    fontSize: 12,
    lineHeight: 16,
  },
  note: {
    marginTop: 8,
    fontSize: 12,
    lineHeight: 17,
  },
  pressed: {
    opacity: 0.7,
  },
});
