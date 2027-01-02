import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { SplitDayOneCard, SplitErrorNotice, SplitNoMatch } from '@/components/split/primitives/SplitChrome';
import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/Button';
import { useThemeTokens } from '@/hooks/use-theme-tokens';

/*
 * The Activity section's parts. The rows themselves are the Splits screen's
 * list items, each drawing its slice of its day's card (board R33-Splits-Tab),
 * so the section is an empty state in place of them and a footer below them,
 * rather than one view that mapped every row at once.
 */

export function SplitActivityEmpty({
  loading,
  normalizedSearch,
  error,
  onRetry,
}: {
  /** The first page is still on its way: no claim yet that there is nothing. */
  loading: boolean;
  normalizedSearch: string;
  /** The first page failed. Saying "No activity yet" here would be a claim, not a fact. */
  error?: string | null;
  onRetry?: () => void;
}) {
  const theme = useThemeTokens().colors;
  if (loading) {
    return (
      <View style={styles.spinner}>
        <ActivityIndicator color={theme.muted} />
      </View>
    );
  }
  if (error) {
    return (
      <View style={[styles.empty, styles.gutter]}>
        <SplitErrorNotice
          testID="split-activity-error"
          title="Activity did not load"
          message={error}
          onRetry={onRetry}
          retryLabel="Try again"
        />
      </View>
    );
  }
  if (normalizedSearch) {
    return (
      <View style={styles.empty}>
        <SplitNoMatch title="No matching activity" message="Try another search." />
      </View>
    );
  }
  return (
    <View style={styles.empty}>
      <SplitDayOneCard
        icon="history"
        title="No activity yet"
        message="Group, friend, bill, and settlement activity will appear here."
      />
    </View>
  );
}

/**
 * Under the last row: a spinner while more is on its way, a retry when a page
 * failed, and nothing at the end — the feed simply stops at its first event.
 */
export function SplitActivityFooter({
  hasMore,
  loadingMore,
  error,
  onRetry,
}: {
  hasMore: boolean;
  loadingMore: boolean;
  error: string | null;
  onRetry: () => void;
}) {
  const theme = useThemeTokens().colors;
  if (error) {
    return (
      <View style={styles.footer}>
        <ThemedText tone="muted" style={styles.caption}>
          {error}
        </ThemedText>
        <Button variant="raised" height={44} label="Try again" onPress={onRetry} style={styles.retry} />
      </View>
    );
  }
  if (hasMore || loadingMore) {
    return (
      <View style={styles.footer}>
        <ActivityIndicator color={theme.muted} />
      </View>
    );
  }
  return null;
}

const styles = StyleSheet.create({
  spinner: {
    alignItems: 'center',
    paddingVertical: 40,
  },
  empty: {
    marginTop: 14,
  },
  gutter: {
    marginHorizontal: 16,
  },
  footer: {
    alignItems: 'center',
    gap: 12,
    paddingVertical: 28,
    paddingHorizontal: 16,
  },
  caption: {
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '500',
    textAlign: 'center',
  },
  retry: {
    paddingLeft: 17,
    paddingRight: 17,
  },
});
