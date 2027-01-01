import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { LineIcon, type LineIconName } from '@/components/ui/LineIcon';
import { PressableView } from '@/components/ui/PressableView';
import { useThemeTokens } from '@/hooks/use-theme-tokens';

type RoundButtonProps = {
  icon: LineIconName;
  accessibilityLabel: string;
  onPress: () => void;
  /** Off for a button that sits straight on the block or a card: the back arrow. */
  raised?: boolean;
  /** A count on the red dot at the top right (the bell). Nothing is drawn for 0. */
  badge?: number;
  testID?: string;
  style?: StyleProp<ViewStyle>;
};

/**
 * The visual refresh's round button: a 44 target holding a 40 circle in the
 * card's colour on a soft shadow, with a 20 drawn icon. The bell, the back
 * arrow (not raised), a sheet's close.
 */
export function RoundButton({
  icon,
  accessibilityLabel,
  onPress,
  raised = true,
  badge = 0,
  testID,
  style,
}: RoundButtonProps) {
  const { colors, shadows } = useThemeTokens();
  return (
    <PressableView
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      pressedStyle={styles.pressed}
      style={[styles.target, style]}>
      <View
        style={[
          styles.circle,
          raised ? { backgroundColor: colors.card, borderColor: colors.edge } : null,
          raised ? shadows.raised : null,
        ]}>
        <LineIcon name={icon} size={20} color={colors.text} />
      </View>
      {badge > 0 ? (
        <View style={[styles.badge, { backgroundColor: colors.badge }]}>
          <ThemedText maxFontSizeMultiplier={1.2} style={styles.badgeLabel}>
            {badge > 9 ? '9+' : badge}
          </ThemedText>
        </View>
      ) : null}
    </PressableView>
  );
}

const styles = StyleSheet.create({
  target: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  circle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    position: 'absolute',
    top: 0,
    right: 0,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 5,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeLabel: {
    color: '#FFFFFF',
    fontSize: 11,
    lineHeight: 18,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  pressed: {
    opacity: 0.7,
  },
});
