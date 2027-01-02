import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { LineIcon } from '@/components/ui/LineIcon';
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
  const { colors, shadows } = useThemeTokens();
  const card = firstWeekCard(week, hideAmounts);
  if (!card) return null;
  const recap = week?.step === 'day7';

  return (
    <PressableView
      testID="home-first-week"
      accessibilityRole="button"
      accessibilityLabel={`${card.title}. ${card.body}`}
      onPress={onPress}
      pressedStyle={styles.pressed}
      style={[styles.card, { backgroundColor: colors.card, borderColor: colors.edge }, shadows.raised]}>
      <View style={[styles.icon, { backgroundColor: colors.soft }]}>
        <LineIcon name={recap ? 'cal' : 'bulb'} size={19} color={colors.accentInk} strokeWidth={1.9} />
      </View>
      <View style={styles.text}>
        <ThemedText numberOfLines={1} style={[styles.title, { color: colors.text }]}>
          {card.title}
        </ThemedText>
        <ThemedText tone="muted" style={styles.body}>
          {card.body}
        </ThemedText>
      </View>
      <LineIcon name="chev" size={18} color={colors.muted} />
    </PressableView>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: 16,
    marginBottom: 16,
    minHeight: 66,
    paddingVertical: 8,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 24,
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
    minWidth: 0,
    gap: 1,
  },
  title: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '700',
  },
  body: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
  },
  pressed: {
    opacity: 0.75,
  },
});
