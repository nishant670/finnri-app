import { MaterialCommunityIcons } from '@expo/vector-icons';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { PressableView } from '@/components/ui/PressableView';
import { withAlpha } from '@/constants/theme';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { needsYouLine, type NeedsYouItem } from '@/lib/needs-you';

/**
 * The one "Needs you" line on Home (cleaner screens, C4): the top thing
 * waiting, its one action, and "N more need you". Tapping the line opens
 * Notifications, where every card is; the button does the top item's step.
 * Nothing is drawn when nothing waits.
 */
export function NeedsYouLine({
  items,
  onOpen,
  onAction,
  onLater,
  busy = false,
}: {
  items: NeedsYouItem[];
  /** Opens Notifications. */
  onOpen: () => void;
  /** The top item's own step. */
  onAction: (item: NeedsYouItem) => void;
  /** Puts the top item away for now, for an item that offers "Later". */
  onLater?: (item: NeedsYouItem) => void;
  /** The step is under way (an autopay being confirmed). */
  busy?: boolean;
}) {
  const { colors } = useThemeTokens();
  const line = needsYouLine(items);
  if (!line) return null;
  const { top } = line;
  const spokenTitle = top.spokenTitle ?? top.title;

  return (
    <View
      testID="home-needs-you"
      style={[
        styles.row,
        { backgroundColor: withAlpha(colors.accent, 0.08), borderColor: withAlpha(colors.accent, 0.35) },
      ]}>
      <PressableView
        testID="home-needs-you-open"
        accessibilityRole="button"
        accessibilityLabel={`Needs you. ${line.spoken}`}
        accessibilityHint="Opens everything that needs you"
        onPress={onOpen}
        style={styles.main}
        pressedStyle={styles.pressed}>
        <View style={[styles.tile, { backgroundColor: colors.card }]}>
          <MaterialCommunityIcons name={top.icon} size={18} color={colors.accent} />
        </View>
        <View style={styles.text}>
          <ThemedText numberOfLines={1} style={[styles.title, { color: colors.text }]}>
            {top.title}
          </ThemedText>
          {/* The count never gives way: a long detail is what gets cut short. */}
          <View style={styles.detailRow}>
            <ThemedText tone="muted" numberOfLines={1} style={[styles.detail, styles.shrinks]}>
              {top.detail}
            </ThemedText>
            {line.moreText ? (
              <ThemedText
                testID="home-needs-you-more"
                tone="muted"
                numberOfLines={1}
                style={styles.detail}>
                {` · ${line.moreText}`}
              </ThemedText>
            ) : null}
          </View>
        </View>
      </PressableView>
      {top.later && onLater ? (
        <PressableView
          testID="home-needs-you-later"
          accessibilityRole="button"
          accessibilityLabel={`${top.later}: ${spokenTitle}`}
          disabled={busy}
          onPress={() => onLater(top)}
          hitSlop={6}
          style={styles.later}
          pressedStyle={styles.pressed}>
          <ThemedText tone="muted" style={styles.laterText}>
            {top.later}
          </ThemedText>
        </PressableView>
      ) : null}
      {top.action ? (
        <PressableView
          testID="home-needs-you-action"
          accessibilityRole="button"
          accessibilityLabel={`${top.action}: ${spokenTitle}`}
          disabled={busy}
          onPress={() => onAction(top)}
          hitSlop={6}
          style={[styles.button, { backgroundColor: colors.accent }, busy ? styles.busy : null]}
          pressedStyle={styles.pressed}>
          <ThemedText style={[styles.buttonText, { color: colors.onAccent }]}>{top.action}</ThemedText>
        </PressableView>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  shrinks: {
    flexShrink: 1,
    minWidth: 0,
  },
  row: {
    marginHorizontal: 16,
    marginBottom: 14,
    paddingVertical: 8,
    paddingLeft: 10,
    paddingRight: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 16,
    borderWidth: 1,
  },
  main: {
    flex: 1,
    minWidth: 0,
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  tile: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '600',
  },
  detail: {
    fontSize: 12,
    lineHeight: 16,
  },
  button: {
    minHeight: 36,
    borderRadius: 18,
    paddingHorizontal: 14,
    justifyContent: 'center',
  },
  later: {
    minHeight: 36,
    paddingHorizontal: 6,
    justifyContent: 'center',
  },
  laterText: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
  },
  buttonText: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '700',
  },
  busy: {
    opacity: 0.5,
  },
  pressed: {
    opacity: 0.7,
  },
});
