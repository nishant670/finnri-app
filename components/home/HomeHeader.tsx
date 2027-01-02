import { ThemedText } from '@/components/themed-text';
import { useAuthStore } from '@/hooks/use-auth-store';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { StyleSheet, View } from 'react-native';

import { FinnriLogoMark } from '@/components/FinnriLogoMark';
import { LineIcon } from '@/components/ui/LineIcon';
import { PressableView } from '@/components/ui/PressableView';
import { RoundButton } from '@/components/ui/RoundButton';
import { userDisplayName } from '@/lib/display-name';

type HomeHeaderProps = {
  unreadCount?: number;
  /** An update's notes wait behind the bell: a dot, while no count is showing. */
  hasNews?: boolean;
  onNotificationsPress?: () => void;
  /**
   * Opens Ask Finnri. The capture field used to carry an "Or ask — …" link
   * for this, but typing there is for logging, and the only other way in was
   * a long-press on the mic nobody discovers. A labelled pill beside the bell
   * is always on screen (the header is pinned) and says what it does.
   */
  onAskPress?: () => void;
  /** "Hey there, welcome to Finnri!" while Home has no entries yet. */
  welcome?: boolean;
};

/**
 * The 56dp identity row over Home: the mark, the greeting, Ask and the bell
 * (visual refresh, board R25-A-Home). It has no background of its own: it
 * sits on the screen's tinted block.
 */
export function HomeHeader({
  unreadCount = 0,
  hasNews = false,
  onNotificationsPress,
  onAskPress,
  welcome = false,
}: HomeHeaderProps) {
  const { colors, shadows } = useThemeTokens();
  const { user } = useAuthStore();
  // A brand-new Home greets rather than names (board R13-FirstEntry-Proposals).
  const displayName = welcome ? 'welcome to Finnri!' : `${userDisplayName(user?.username)}!`;

  return (
    <View style={styles.header}>
      <FinnriLogoMark size={40} />

      <View style={styles.greeting}>
        <ThemedText tone="muted" style={styles.hello}>
          Hey there,
        </ThemedText>
        <ThemedText numberOfLines={1} style={[styles.name, { color: colors.text }]}>
          {displayName}
        </ThemedText>
      </View>

      {onAskPress ? (
        <PressableView
          testID="home-ask-finnri"
          accessibilityRole="button"
          accessibilityLabel="Ask Finnri about your money"
          onPress={onAskPress}
          style={[
            styles.ask,
            { backgroundColor: colors.card, borderColor: colors.edge },
            shadows.raised,
          ]}
          pressedStyle={styles.pressed}>
          <LineIcon name="sparkle" size={18} color={colors.accentInk} />
          <ThemedText style={[styles.askLabel, { color: colors.text }]}>Ask</ThemedText>
        </PressableView>
      ) : null}

      <View>
        <RoundButton
          icon="bell"
          badge={unreadCount}
          accessibilityLabel={
            unreadCount > 0
              ? `Notifications, ${unreadCount} unread`
              : hasNews
                ? 'Notifications, what’s new in Finnri'
                : 'Notifications'
          }
          onPress={() => onNotificationsPress?.()}
        />
        {/* An update's notes, with nothing unread: the badge's dot without a count. */}
        {unreadCount === 0 && hasNews ? (
          <View
            testID="home-bell-dot"
            pointerEvents="none"
            style={[styles.dot, { backgroundColor: colors.badge }]}
          />
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingLeft: 16,
    paddingRight: 10,
  },
  greeting: {
    flex: 1,
    minWidth: 0,
    marginLeft: 2,
  },
  hello: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
  },
  name: {
    fontSize: 18,
    lineHeight: 23,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  ask: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: 12,
    paddingRight: 16,
    borderRadius: 22,
    borderWidth: 1,
  },
  askLabel: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.7,
  },
  dot: {
    position: 'absolute',
    top: 3,
    right: 3,
    width: 10,
    height: 10,
    borderRadius: 5,
  },
});
