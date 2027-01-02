import { MaterialCommunityIcons } from '@expo/vector-icons';
import type { ComponentProps } from 'react';
import { Animated as RNAnimated, StyleSheet } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { LineIcon } from '@/components/ui/LineIcon';
import { PressableView } from '@/components/ui/PressableView';
import { withAlpha } from '@/constants/theme';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { SAVE_TOAST_BOTTOM_OFFSET } from './home-layout';

/** The gap the toast keeps from each screen edge, however long its message. */
export const TOAST_SIDE_MARGIN = 16;

/**
 * The brief "Saved" confirmation, low on the screen (visual refresh, the
 * kit's toast): a dark pill from margin to margin, a tick, the words, and one
 * way to take it back. With an action (a spoken day's Undo, P115) it takes
 * touches; without one it lets them through to whatever is underneath.
 */
export function SaveConfirmationToast({
  message,
  anim,
  actionLabel,
  onAction,
  icon = 'check',
  bottom = SAVE_TOAST_BOTTOM_OFFSET,
}: {
  message: string;
  anim: RNAnimated.Value;
  actionLabel?: string;
  onAction?: () => void;
  icon?: ComponentProps<typeof MaterialCommunityIcons>['name'];
  /** Above the floating tab bar on Home; other screens sit it clear of their own. */
  bottom?: number;
}) {
  const { colors, shadows } = useThemeTokens();
  const hasAction = !!actionLabel && !!onAction;

  return (
    <RNAnimated.View
      accessibilityLiveRegion="polite"
      style={[
        styles.pill,
        // A message is any length ("QA Home insurance confirmed", a spoken
        // day's "3 saved · 1 needs a look"): the pill runs margin to margin,
        // and the words wrap inside it instead of running out of it.
        hasAction ? styles.withAction : styles.plain,
        shadows.lifted,
        {
          bottom,
          backgroundColor: colors.toast,
          opacity: anim,
          transform: [
            {
              translateY: anim.interpolate({
                inputRange: [0, 1],
                outputRange: [10, 0],
              }),
            },
          ],
        },
      ]}
      pointerEvents={hasAction ? 'box-none' : 'none'}>
      {icon === 'check' ? (
        <LineIcon name="check" size={19} color={colors.onToast} strokeWidth={2.2} />
      ) : (
        <MaterialCommunityIcons name={icon} size={19} color={colors.onToast} style={styles.icon} />
      )}
      <ThemedText
        testID="save-toast-message"
        numberOfLines={2}
        style={[styles.message, { color: colors.onToast }]}>
        {message}
      </ThemedText>
      {hasAction ? (
        <PressableView
          accessibilityRole="button"
          accessibilityLabel={`${actionLabel}: ${message}`}
          onPress={onAction}
          style={[styles.action, { backgroundColor: withAlpha(colors.onToast, 0.16) }]}
          pressedStyle={styles.pressed}>
          <ThemedText style={[styles.actionLabel, { color: colors.onToast }]}>{actionLabel}</ThemedText>
        </PressableView>
      ) : null}
    </RNAnimated.View>
  );
}

const styles = StyleSheet.create({
  pill: {
    position: 'absolute',
    zIndex: 50,
    left: TOAST_SIDE_MARGIN,
    right: TOAST_SIDE_MARGIN,
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    paddingLeft: 16,
    borderRadius: 26,
  },
  plain: {
    paddingRight: 18,
  },
  /** Tighter on the action's side, so its own pill sits in the toast's curve. */
  withAction: {
    paddingRight: 8,
  },
  icon: {
    flexShrink: 0,
  },
  message: {
    flex: 1,
    flexShrink: 1,
    minWidth: 0,
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '700',
  },
  action: {
    height: 36,
    minWidth: 44,
    paddingHorizontal: 14,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  actionLabel: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '800',
  },
  pressed: {
    opacity: 0.6,
  },
});
