import { MaterialCommunityIcons } from '@expo/vector-icons';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { PressableView } from '@/components/ui/PressableView';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { firstWeekCard, type FirstWeek } from '@/lib/first-week';

/**
 * Day 3 "Your first leak" and day 7 "Your first week" on Home (B3). Opens the
 * first-week screen. Day 1 lives in Get started instead ("Log 3 entries").
 */
export function FirstWeekCard({
  week,
  onPress,
  hideAmounts = false,
}: {
  week: FirstWeek | null;
  onPress: () => void;
  /** Stealth mode: no figures or names on Home. */
  hideAmounts?: boolean;
}) {
  const { colors } = useThemeTokens();
  const card = firstWeekCard(week, hideAmounts);
  if (!card) return null;
  const recap = week?.step === 'day7';

  return (
    <PressableView
      testID="home-first-week"
      accessibilityRole="button"
      accessibilityLabel={`${card.title}. ${card.body}`}
      onPress={onPress}
      pressedStyle={{ opacity: 0.75 }}
      style={[styles.card, { backgroundColor: colors.card, borderColor: colors.accent }]}>
      <View style={[styles.icon, { backgroundColor: colors.secondary }]}>
        <MaterialCommunityIcons
          name={recap ? 'calendar-star' : 'water-alert-outline'}
          size={20}
          color={colors.accent}
        />
      </View>
      <View style={styles.text}>
        <ThemedText style={[styles.title, { color: colors.text }]}>{card.title}</ThemedText>
        <ThemedText tone="muted" style={styles.body}>
          {card.body}
        </ThemedText>
      </View>
      <MaterialCommunityIcons name="chevron-right" size={20} color={colors.muted} />
    </PressableView>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: 16,
    marginBottom: 16,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 16,
    borderWidth: 1,
  },
  icon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
  },
  body: {
    fontSize: 13,
    lineHeight: 18,
  },
});
