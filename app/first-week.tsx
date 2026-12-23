import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Stack, router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { MetricStrip } from '@/components/insights/insight-ui';
import { AppHeader } from '@/components/navigation/AppHeader';
import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/Button';
import { SkeletonCards, SkeletonFrame } from '@/components/ui/Skeleton';
import { StateView } from '@/components/ui/StateView';
import { useAuthStore } from '@/hooks/use-auth-store';
import { useBottomInset } from '@/hooks/use-bottom-inset';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { getFriendlyErrorMessage } from '@/lib/api-error';
import { fetchFirstWeek, type FirstWeek, type FirstWeekLeak } from '@/lib/first-week';
import { formatMoney } from '@/lib/money';

/** Where a leak's "See it" goes: the friend list, Recurring, or the category. */
export const leakDestination = (leak: FirstWeekLeak) => {
  if (leak.kind === 'owed') return '/(tabs)/split' as const;
  if (leak.kind === 'subscription') return '/recurring-review' as const;
  return {
    pathname: '/category-detail' as const,
    params: { category: leak.category ?? '' },
  };
};

/**
 * "Your first week" (B3): the leak found on day 3 and, from day 7, the recap:
 * entries, spent, kept so far, the leak. It ends with "Set a goal" (W3): the
 * week showed where money goes, the goal is what to keep it for.
 */
export default function FirstWeekScreen() {
  const { colors } = useThemeTokens();
  const token = useAuthStore((state) => state.token);
  const bottom = useBottomInset(24);
  const [week, setWeek] = useState<FirstWeek | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      setWeek(await fetchFirstWeek(token));
    } catch (loadError) {
      setError(getFriendlyErrorMessage(loadError, 'Could not load your first week.'));
    } finally {
      setLoading(false);
    }
  }, [token]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  const recap = week?.recap ?? null;
  const leak = recap?.leak ?? week?.leak ?? null;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
      <Stack.Screen options={{ headerShown: false }} />
      <AppHeader
        title={recap ? 'Your first week' : 'Your first leak'}
        subtitle="Based on what you logged"
        onBack={() => router.back()}
        style={{ paddingHorizontal: 16, paddingVertical: 10 }}
      />

      {loading && !week ? (
        <SkeletonFrame
          label="Loading your first week"
          style={{ paddingHorizontal: 16, paddingTop: 16, gap: 16 }}>
          <SkeletonCards count={2} lines={3} radius={16} />
        </SkeletonFrame>
      ) : !week || !week.active ? (
        <View style={styles.center}>
          <StateView
            icon={error ? 'wifi-off' : 'calendar-check'}
            title={error ? 'Did not load' : 'Your first week is done'}
            message={error || 'Insights and your monthly review keep going from here.'}
            actionLabel={error ? 'Try again' : 'Open Insights'}
            onAction={error ? load : () => router.replace('/(tabs)/insight')}
          />
        </View>
      ) : (
        <ScrollView contentContainerStyle={[styles.content, { paddingBottom: bottom }]}>
          {recap ? (
            <View
              style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <ThemedText style={[styles.cardTitle, { color: colors.text }]}>Your week</ThemedText>
              <MetricStrip
                items={[
                  { label: 'Logged', value: `${recap.entries}` },
                  { label: 'Spent', value: formatMoney(recap.spent) },
                  recap.kept == null
                    ? { label: 'Kept so far', value: '—' }
                    : {
                        label: recap.kept >= 0 ? 'Kept so far' : 'Over income',
                        value: formatMoney(Math.abs(recap.kept)),
                        tone: recap.kept >= 0 ? 'positive' : 'negative',
                      },
                ]}
              />
              {recap.kept == null ? (
                <ThemedText tone="muted" style={styles.note}>
                  Log your salary to see what you kept.
                </ThemedText>
              ) : null}
            </View>
          ) : null}

          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.accent }]}>
            <View style={styles.leakHead}>
              <MaterialCommunityIcons name="water-alert-outline" size={20} color={colors.accent} />
              <ThemedText style={[styles.cardTitle, { color: colors.text }]}>
                {leak ? 'Your first leak' : 'Your first leak is almost ready'}
              </ThemedText>
            </View>
            <ThemedText style={[styles.body, { color: colors.text }]}>
              {leak
                ? `${leak.text}.`
                : week.entries < week.target
                  ? `Log ${week.target - week.entries} more of what you spent to see where your money goes.`
                  : 'Log a few expenses to see where your money goes.'}
            </ThemedText>
            {leak ? (
              <Button
                label="See it"
                variant="outline"
                onPress={() => router.push(leakDestination(leak))}
              />
            ) : (
              // Home opens its add form for this, as "Log 3 entries" does there.
              <Button
                label="Log an expense"
                variant={recap ? 'outline' : undefined}
                onPress={() =>
                  router.navigate({
                    pathname: '/(tabs)',
                    params: { compose: 'manual', composeKey: String(Date.now()) },
                  })
                }
              />
            )}
          </View>

          {recap ? (
            <Button
              testID="first-week-set-goal"
              label="Set a goal"
              onPress={() =>
                router.push({ pathname: '/money', params: { segment: 'goals', add: String(Date.now()) } })
              }
            />
          ) : null}

          <ThemedText tone="muted" style={styles.note}>
            Based on what you logged since you joined. Finnri never sees your bank.
          </ThemedText>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    justifyContent: 'center',
    padding: 24,
  },
  content: {
    padding: 16,
    gap: 16,
  },
  card: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 16,
    gap: 12,
  },
  cardTitle: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '600',
  },
  leakHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  body: {
    fontSize: 15,
    lineHeight: 22,
  },
  note: {
    fontSize: 13,
    lineHeight: 18,
  },
});
