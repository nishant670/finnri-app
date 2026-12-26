import { MaterialCommunityIcons } from '@expo/vector-icons';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/Button';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { accountShortName, type AccountLinkSuggestion } from '@/lib/account-links';
import { normalizeAccountType } from '@/lib/accounts';
import { formatMoney } from '@/lib/money';

/**
 * What linking does to the figures, in one line. A linked card holds nothing:
 * its own balance goes, unless the bank account has none, in which case the
 * figure moves there (the API's `saveAccountWithLink`).
 */
export const linkPromptConsequence = ({ way, bank }: AccountLinkSuggestion) => {
  if (!bank) return 'Link it and what you pay with it comes off that account’s balance.';
  const own = way.summary?.running_balance;
  const bankHasBalance = typeof bank.summary?.running_balance === 'number';
  if (typeof own === 'number' && bankHasBalance) {
    return `Linking removes its own ${formatMoney(own)}, so the money is counted once.`;
  }
  if (typeof own === 'number') {
    return `Its ${formatMoney(own)} balance moves to ${accountShortName(bank)}.`;
  }
  return 'What you pay with it will come off that account’s balance.';
};

export const linkPromptQuestion = ({ way, bank }: AccountLinkSuggestion) => {
  const kind = normalizeAccountType(way.type) === 'upi' ? 'a UPI account' : 'a debit card';
  return bank
    ? `${accountShortName(way)} is ${kind}. Does it pay from ${accountShortName(bank)}?`
    : `${accountShortName(way)} is ${kind}. Which bank account does it pay from?`;
};

type AccountLinkPromptProps = {
  suggestion: AccountLinkSuggestion;
  busy: boolean;
  error: string | null;
  /** Link to the suggested bank account. */
  onLink: () => void;
  /** No one bank account stands out: open the account to choose. */
  onChoose: () => void;
  onDismiss: () => void;
};

/**
 * Asked once per account, under Needs you in Notifications: a debit card or UPI account saved before
 * linking existed still keeps its own balance beside its bank account's, which
 * is the same money counted twice (audit A1, 2 Dec).
 */
export function AccountLinkPrompt({ suggestion, busy, error, onLink, onChoose, onDismiss }: AccountLinkPromptProps) {
  const { colors } = useThemeTokens();
  return (
    <View
      testID="account-link-prompt"
      style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.head}>
        <MaterialCommunityIcons name="link-variant" size={20} color={colors.text} />
        <ThemedText style={[styles.question, { color: colors.text }]}>
          {linkPromptQuestion(suggestion)}
        </ThemedText>
      </View>
      <ThemedText tone="muted" style={styles.consequence}>
        {linkPromptConsequence(suggestion)}
      </ThemedText>
      {error ? (
        <ThemedText tone="negative" style={styles.consequence}>
          {error}
        </ThemedText>
      ) : null}
      <View style={styles.actions}>
        <Button
          testID="account-link-prompt-yes"
          label={busy ? 'Linking…' : suggestion.bank ? 'Yes, link it' : 'Choose account'}
          height={40}
          disabled={busy}
          style={styles.action}
          onPress={suggestion.bank ? onLink : onChoose}
        />
        <Button
          testID="account-link-prompt-no"
          label="Not now"
          variant="outline"
          height={40}
          disabled={busy}
          style={styles.action}
          onPress={onDismiss}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: 14,
    gap: 8,
    borderWidth: 1,
    borderRadius: 16,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  question: {
    flex: 1,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '600',
  },
  consequence: {
    fontSize: 13,
    lineHeight: 18,
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  action: {
    flex: 1,
  },
});
