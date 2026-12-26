import { MaterialCommunityIcons } from '@expo/vector-icons';
import { StyleSheet, View } from 'react-native';

import { NeutralTile } from '@/components/profile/SettingsRow';
import { ThemedText } from '@/components/themed-text';
import { PressableView } from '@/components/ui/PressableView';
import { useThemeTokens } from '@/hooks/use-theme-tokens';

/**
 * One line of an account page's Details: what it is, how it stands, and a
 * chevron when there is more behind it (cleaner screens, C8). The value gives
 * way before the title does.
 */
export function AccountDetailRow({
  icon,
  title,
  value,
  divider = false,
  onPress,
  testID,
}: {
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
  title: string;
  value?: string;
  divider?: boolean;
  onPress?: () => void;
  testID?: string;
}) {
  const { colors } = useThemeTokens();
  return (
    <PressableView
      testID={testID}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={value ? `${title}, ${value}` : title}
      disabled={!onPress}
      onPress={onPress}
      style={[styles.row, divider && { borderTopWidth: 1, borderTopColor: colors.border }]}
      pressedStyle={styles.pressed}>
      <NeutralTile icon={icon} />
      <View style={styles.words}>
        <ThemedText style={[styles.title, { color: colors.text }]}>{title}</ThemedText>
        {value ? (
          <ThemedText tone="muted" numberOfLines={1} style={styles.value}>
            {value}
          </ThemedText>
        ) : null}
      </View>
      {onPress ? (
        <MaterialCommunityIcons name="chevron-right" size={18} color={colors.muted} />
      ) : null}
    </PressableView>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 8,
    paddingLeft: 14,
    paddingRight: 12,
  },
  /** Wraps at large text: the value drops under the title instead of vanishing. */
  words: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    columnGap: 12,
  },
  title: { fontSize: 15, lineHeight: 20, fontWeight: '500' },
  value: { flexShrink: 1, fontSize: 13, lineHeight: 18, fontVariant: ['tabular-nums'] },
  pressed: { opacity: 0.7 },
});
