import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/theme-primitives';
import { useThemeTokens } from '@/hooks/use-theme-tokens';

/**
 * The ask to turn a guest into an account, shown on Home once the guest has
 * entries worth keeping. It names the count on purpose: "Save your data" is an
 * abstraction, "Save these 7 transactions" is a thing the user just made.
 *
 * Visual refresh (board R38-Home-States, "Cards when something went wrong"):
 * a plain raised card, the question as its heading, and the two answers as a
 * pair of buttons with the way out first and quiet.
 */
export function GuestUpgradePrompt({
  entryCount,
  onUpgrade,
  onDismiss,
}: {
  entryCount: number;
  onUpgrade: () => void;
  onDismiss: () => void;
}) {
  const { colors } = useThemeTokens();

  return (
    <Card inset accessibilityRole="summary" style={styles.card}>
      <ThemedText style={[styles.title, { color: colors.text }]}>
        Save {entryCount === 1 ? 'this transaction' : `these ${entryCount} transactions`} to
        your account?
      </ThemedText>
      <ThemedText tone="muted" style={styles.body}>
        Your guest entries are linked to this phone. Sign in with Google so you can access them
        on your next phone with the same account.
      </ThemedText>
      <View style={styles.actions}>
        <Button label="Not now" variant="sunk" height={44} onPress={onDismiss} style={styles.quiet} />
        <Button label="Save my data" height={44} onPress={onUpgrade} style={styles.main} />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  // `padding` restated so it replaces Card's own.
  card: {
    padding: 16,
    marginBottom: 12,
  },
  title: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '800',
  },
  body: {
    marginTop: 6,
    fontSize: 13,
    lineHeight: 19,
    fontWeight: '500',
  },
  actions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 14,
  },
  // 46 tall, as drawn: between two of the shared button's own heights.
  quiet: {
    height: 46,
    borderRadius: 23,
    paddingLeft: 18,
    paddingRight: 18,
  },
  main: {
    flex: 1,
    height: 46,
    borderRadius: 23,
    paddingLeft: 18,
    paddingRight: 18,
  },
});
