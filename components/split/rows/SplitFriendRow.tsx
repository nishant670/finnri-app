import { StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated from 'react-native-reanimated';

import { AvatarCircle } from '@/components/split/primitives/SplitPrimitives';
import { SwipeActionRow } from '@/components/split/rows/SwipeActionRow';
import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/Button';
import { ListRow } from '@/components/ui/ListRow';
import { formatBalance } from '@/components/split/split-utils';
import { type SplitFriend } from '@/lib/splits';
import { useMotion } from '@/hooks/use-motion';
import { useThemeTokens } from '@/hooks/use-theme-tokens';

type SplitFriendRowProps = {
  friend: SplitFriend;
  /** What the friend owes the user; negative when the user owes them. */
  netBalance: number;
  entranceIndex: number;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onEdit: () => void;
  onArchive: () => void;
  onOpen: () => void;
  onLongPress: () => void;
  divider?: boolean;
  /** How many groups the two share, for the caption under the name. */
  groupCount?: number;
  /** P25: the row's button while the friend owes the user. */
  onRemind?: () => void;
  /** P24: the row's button while the user owes the friend. */
  onSettle?: () => void;
};

/** Past this text size the button takes its own line, so the amount keeps its width. */
const LARGE_TEXT_SCALE = 1.15;

/**
 * One friend as a row of the People card: initials, name, the balance — green
 * and "owes you", red and "you owe" — and how to reach them. The one button on
 * the right is the likelier next step: Remind when they owe the user, Settle
 * up when the user owes them. The friend's page has both.
 */
export function SplitFriendRow({
  friend,
  netBalance,
  entranceIndex,
  isOpen,
  onOpenChange,
  onEdit,
  onArchive,
  onOpen,
  onLongPress,
  divider = false,
  groupCount = 0,
  onRemind,
  onSettle,
}: SplitFriendRowProps) {
  const theme = useThemeTokens().colors;
  const motion = useMotion();
  const isReceivable = netBalance > 0;
  const isPayable = netBalance < 0;
  const largeText = useWindowDimensions().fontScale > LARGE_TEXT_SCALE;

  const amount = formatBalance(netBalance);
  const status = isReceivable ? 'owes you' : isPayable ? 'you owe' : 'settled';
  const tone = isReceivable ? 'positive' : isPayable ? 'negative' : 'muted';
  const spokenBalance = isReceivable || isPayable ? `${status} ${amount}` : status;
  const caption =
    groupCount > 0
      ? `In ${groupCount} group${groupCount === 1 ? '' : 's'}`
      : [friend.phone, friend.email].filter(Boolean).join(' • ') || 'No contact saved';

  const action =
    isReceivable && onRemind
      ? { label: 'Remind', spoken: `Remind ${friend.name}, ${spokenBalance}`, onPress: onRemind }
      : (isReceivable || isPayable) && onSettle
        ? {
            label: 'Settle up',
            spoken: `Settle up with ${friend.name}, ${spokenBalance}`,
            onPress: onSettle,
          }
        : null;
  const button = action ? (
    <Button
      label={action.label}
      variant="outline"
      height={36}
      accessibilityLabel={action.spoken}
      onPress={action.onPress}
      style={largeText ? styles.actionBelow : styles.actionBeside}
    />
  ) : null;

  return (
    <Animated.View entering={motion.rowEntering(entranceIndex)} layout={motion.reflow()}>
      <SwipeActionRow
        open={isOpen}
        onOpenChange={onOpenChange}
        actions={[
          { label: 'Edit', icon: 'pencil-outline', onPress: onEdit },
          { label: 'Archive', icon: 'archive-outline', tone: 'destructive', onPress: onArchive },
        ]}>
        <ListRow
          icon="account-outline"
          hue={theme.text}
          leading={<AvatarCircle label={friend.name} size={36} />}
          title={friend.name}
          // A settled friend has no button, so the amount keeps the right side.
          {...(button ? null : { meta: caption, amount, amountTone: tone, status })}
          accessory={largeText ? undefined : button}
          divider={divider}
          accessibilityLabel={`Open ${friend.name}, ${spokenBalance}, ${caption}`}
          onPress={onOpen}
          onLongPress={onLongPress}>
          {button ? (
            <>
              <View style={styles.balance}>
                <ThemedText tone={tone} style={styles.amount}>
                  {amount}
                </ThemedText>
                <ThemedText tone="muted" style={styles.caption}>
                  {status}
                </ThemedText>
              </View>
              <ThemedText tone="muted" numberOfLines={1} style={styles.caption}>
                {caption}
              </ThemedText>
              {largeText ? button : null}
            </>
          ) : null}
        </ListRow>
      </SwipeActionRow>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  // Wraps rather than cuts: the amount is never shortened.
  balance: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    columnGap: 4,
  },
  amount: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  caption: {
    fontSize: 12,
    lineHeight: 16,
  },
  actionBeside: {
    marginRight: 10,
  },
  actionBelow: {
    alignSelf: 'flex-start',
    marginTop: 8,
  },
});
