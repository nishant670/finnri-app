import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { PrimaryButton } from '@/components/ui/Button';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { RaisedCard } from './tab-kit';

/**
 * The new account's card (board R34-Insights-States, "Insights, first days"):
 * how far to the first insights, and Add.
 */
export function InsightsUnlockProgressCard({ count }: { count: number }) {
  const { colors } = useThemeTokens();
  const progress = Math.min(3, Math.max(0, count));
  return (
    <RaisedCard style={styles.card}>
      <View style={styles.head}>
        <ThemedText variant="sectionTitle" style={styles.title}>
          Add 3 transactions to unlock insights
        </ThemedText>
        <ThemedText tone="muted" style={styles.count}>
          {progress} of 3
        </ThemedText>
      </View>
      <View
        accessibilityRole="progressbar"
        accessibilityValue={{ min: 0, max: 3, now: progress }}
        style={[styles.track, { backgroundColor: colors.sunk }]}>
        <View
          style={[
            styles.fill,
            { width: `${(progress / 3) * 100}%`, backgroundColor: colors.accent },
          ]}
        />
      </View>
      <ThemedText tone="muted" style={styles.body}>
        A few real entries are enough for Finnri to start showing useful patterns.
      </ThemedText>
      <PrimaryButton
        height={48}
        icon="plus"
        label="Add transaction"
        onPress={() => router.push('/(tabs)')}
        style={styles.button}
      />
    </RaisedCard>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: 16,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  title: {
    flex: 1,
  },
  // The title's line height, so the count sits on the title's first line
  // when the title takes two.
  count: {
    fontSize: 13,
    lineHeight: 22,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  track: {
    height: 8,
    marginTop: 12,
    borderRadius: 4,
    overflow: 'hidden',
  },
  fill: {
    height: 8,
    borderRadius: 4,
  },
  body: {
    marginTop: 10,
    fontSize: 13,
    lineHeight: 19,
    fontWeight: '500',
  },
  button: {
    marginTop: 14,
  },
});
