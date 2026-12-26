import { MaterialCommunityIcons } from '@expo/vector-icons';
import type { ComponentProps } from 'react';
import { Animated as RNAnimated, useWindowDimensions } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { PressableView } from '@/components/ui/PressableView';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { SAVE_TOAST_BOTTOM_OFFSET } from './home-layout';

/** The gap the toast keeps from each screen edge, however long its message. */
export const TOAST_SIDE_MARGIN = 16;

/**
 * The brief "Saved" confirmation that rises above the add button. With an
 * action (a spoken day's Undo, P115) it takes touches; without one it lets
 * them through to whatever is underneath.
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
  /** Above the tab bar's edge on Home; other screens sit it clear of their own. */
  bottom?: number;
}) {
  const theme = useThemeTokens().colors;
  const hasAction = !!actionLabel && !!onAction;
  // A message is any length ("QA Home insurance confirmed", a spoken day's
  // "3 saved · 1 needs a look"): the pill hugs short ones and stops at the
  // screen's margins, where the text wraps instead of running out of it.
  const { width } = useWindowDimensions();

  return (
    <RNAnimated.View
      accessibilityLiveRegion="polite"
      className="absolute self-center z-50 flex-row items-center gap-2 rounded-full px-3 py-2 shadow-md"
      style={{
        bottom,
        maxWidth: width - TOAST_SIDE_MARGIN * 2,
        backgroundColor: theme.accent,
        opacity: anim,
        // Only spread in with an action. `paddingRight: undefined` is not
        // "leave it": NativeWind merges `style` over `className`, so the
        // undefined erased px-3's right padding and the plain "Saved" toast
        // ran its last letter into the rounded edge (20 Nov – 9 Dec).
        ...(hasAction ? { paddingRight: 4, paddingVertical: 2 } : null),
        transform: [
          {
            translateY: anim.interpolate({
              inputRange: [0, 1],
              outputRange: [10, 0],
            }),
          },
        ],
      }}
      pointerEvents={hasAction ? 'box-none' : 'none'}>
      <MaterialCommunityIcons name={icon} size={15} color={theme.onAccent} style={{ flexShrink: 0 }} />
      <ThemedText
        testID="save-toast-message"
        tone="onAccent"
        className="text-xs font-bold"
        numberOfLines={2}
        style={{ flexShrink: 1 }}>
        {message}
      </ThemedText>
      {hasAction ? (
        <PressableView
          accessibilityRole="button"
          accessibilityLabel={`${actionLabel}: ${message}`}
          onPress={onAction}
          style={{ minHeight: 44, minWidth: 44, paddingHorizontal: 12, justifyContent: 'center', flexShrink: 0 }}
          pressedStyle={{ opacity: 0.6 }}>
          <ThemedText tone="onAccent" className="text-xs font-bold" style={{ textDecorationLine: 'underline' }}>
            {actionLabel}
          </ThemedText>
        </PressableView>
      ) : null}
    </RNAnimated.View>
  );
}
