import { router } from 'expo-router';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { LineIcon } from '@/components/ui/LineIcon';
import { PressableView } from '@/components/ui/PressableView';
import { RoundButton } from '@/components/ui/RoundButton';
import { useThemeTokens } from '@/hooks/use-theme-tokens';

/**
 * The Insights chrome (board R41-Insights, "Insights"): the tab's title, the
 * period as a raised pill that opens the chooser, and search. It has no
 * background of its own: the tinted block shows through it.
 *
 * Extracted only because the loading frame wears it too. A screen whose header
 * appears a beat after its body is a screen that visibly assembles itself, and
 * this one already knows its period before the first byte arrives.
 */
export function InsightsHeader({
  rangeLabel,
  refreshing,
  onPickPeriod,
}: {
  rangeLabel: string;
  /** A reload behind content that is already on screen. Never true while the
   *  skeleton is up — that frame is already saying the same thing. */
  refreshing: boolean;
  onPickPeriod: () => void;
}) {
  const { colors, shadows } = useThemeTokens();

  return (
    <View style={styles.header}>
      <ThemedText accessibilityRole="header" variant="tabTitle" numberOfLines={1}>
        Insights
      </ThemedText>
      {/* Takes the room between the title and the pill, so the spinner comes
          and goes without moving either. */}
      <View style={styles.busy}>
        {refreshing ? <ActivityIndicator size="small" color={colors.muted} /> : null}
      </View>
      <PressableView
        accessibilityRole="button"
        accessibilityLabel={`Period, ${rangeLabel}. Choose a period`}
        onPress={onPickPeriod}
        style={[
          styles.period,
          { backgroundColor: colors.card, borderColor: colors.edge },
          shadows.raised,
        ]}
        pressedStyle={styles.pressed}>
        <ThemedText numberOfLines={1} style={[styles.periodLabel, { color: colors.text }]}>
          {rangeLabel}
        </ThemedText>
        <LineIcon name="chevd" size={16} color={colors.text} />
      </PressableView>
      <RoundButton
        icon="search"
        accessibilityLabel="Search transactions"
        onPress={() => router.push('/transactions')}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  // As `TabHeader` lays a tab's title out: 56 tall, 16 before the title, 10
  // after the last button.
  header: {
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: 16,
    paddingRight: 10,
  },
  busy: {
    flex: 1,
    minWidth: 0,
    alignItems: 'flex-start',
  },
  period: {
    height: 44,
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingLeft: 16,
    paddingRight: 12,
    borderWidth: 1,
    borderRadius: 22,
  },
  periodLabel: {
    flexShrink: 1,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.7,
  },
});
