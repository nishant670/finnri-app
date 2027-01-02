import { StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated from 'react-native-reanimated';

import { SplitRowDivider } from '@/components/split/primitives/SplitChrome';
import { SplitPersonLead, SplitRow } from '@/components/split/rows/SplitRow';
import { SwipeActionRow } from '@/components/split/rows/SwipeActionRow';
import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/Button';
import { formatBalance } from '@/components/split/split-utils';
import { type SplitFriend } from '@/lib/splits';
import { useMotion } from '@/hooks/use-motion';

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
 * One friend as a row of the People card (board R42-New, "Rows pulled
 * sideways"): initials, the name, and under it the balance in its colour —
 * green and "owes you", red and "you owe" — then how to reach them. The one
 * button on the right is the likelier next step: Remind when they owe the
 * user, Settle up when the user owes them. The friend's page has both.
 *
 * A friend with no button (settled up) keeps the amount on the right with the
 * word under it, as the group rows do.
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
      // Remind is the quiet sunk pill; Settle up, the user's own move, the soft one.
      variant={action.label === 'Remind' ? 'sunk' : 'soft'}
      height={44}
      accessibilityLabel={action.spoken}
      onPress={action.onPress}
      style={largeText ? styles.actionBelow : styles.actionBeside}
    />
  ) : null;

  return (
    <Animated.View entering={motion.rowEntering(entranceIndex)} layout={motion.reflow()}>
      {divider ? <SplitRowDivider /> : null}
      <SwipeActionRow
        open={isOpen}
        onOpenChange={onOpenChange}
        actions={[
          { label: 'Edit', icon: 'pencil-outline', onPress: onEdit },
          { label: 'Archive', icon: 'archive-outline', tone: 'destructive', onPress: onArchive },
        ]}>
        <SplitRow
          leading={<SplitPersonLead name={friend.name} />}
          title={friend.name}
          // With a button, the balance goes under the name and the button takes
          // the right. Without one the amount keeps the right side.
          meta={
            button ? (
              <View style={styles.balanceLine}>
                <ThemedText tone={tone} style={styles.balance}>
                  {amount}
                </ThemedText>
                <ThemedText tone={tone} style={styles.balance}>
                  {status}
                </ThemedText>
                <ThemedText tone="muted" variant="rowSub">
                  ·
                </ThemedText>
                <ThemedText tone="muted" numberOfLines={1} variant="rowSub" style={styles.caption}>
                  {caption}
                </ThemedText>
              </View>
            ) : (
              caption
            )
          }
          {...(button ? null : { amount, status, statusTone: tone })}
          accessory={largeText ? undefined : button}
          accessibilityLabel={`Open ${friend.name}, ${spokenBalance}, ${caption}`}
          onPress={onOpen}
          onLongPress={onLongPress}>
          {largeText ? button : null}
        </SplitRow>
      </SwipeActionRow>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  // One line: the balance is never shortened, what follows it gives way.
  balanceLine: {
    flexDirection: 'row',
    alignItems: 'baseline',
    columnGap: 3,
  },
  balance: {
    flexShrink: 0,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  caption: {
    flexShrink: 1,
    minWidth: 0,
  },
  actionBeside: {
    flexShrink: 0,
    paddingLeft: 17,
    paddingRight: 17,
  },
  actionBelow: {
    alignSelf: 'flex-start',
    marginTop: 8,
    paddingLeft: 17,
    paddingRight: 17,
  },
});
