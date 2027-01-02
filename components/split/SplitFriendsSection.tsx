import { View } from 'react-native';

import {
  BalanceFilterButton,
  SettledHint,
  SplitDayOneCard,
  SplitRowsCard,
  SplitNoMatch,
  SplitSectionHead,
} from '@/components/split/primitives/SplitChrome';
import { type SplitFriend } from '@/lib/splits';

import type { ReactNode } from 'react';

type SplitFriendsSectionProps = {
  visibleFriends: SplitFriend[];
  hasAnyFriends: boolean;
  normalizedSearch: string;
  /** `divider`: the rule above the row — every row in the card but the first. */
  renderFriendRow: (friend: SplitFriend, entranceIndex: number, divider: boolean) => ReactNode;
  onAddFriend: () => void;
  /**
   * Friends the default "open" filter hides because nothing is owed. Without
   * this a settled friend simply vanished from Friends while still showing in
   * every picker, which read as the list being wrong.
   */
  hiddenSettledCount: number;
  onShowSettled: () => void;
  /** A balance filter other than the default "open" is set. */
  filterActive: boolean;
  onOpenFilter: () => void;
  /** The heading's word: "People" on Balances (P23). */
  label?: string;
};

/**
 * People (board R33-Splits-Tab): "People · N" over one card of rows, with the
 * balance filter on the heading's right. With nobody added yet it is the day
 * one card; when a search finds nobody, two quiet lines under the heading.
 */
export function SplitFriendsSection({
  visibleFriends,
  hasAnyFriends,
  normalizedSearch,
  renderFriendRow,
  onAddFriend,
  hiddenSettledCount,
  onShowSettled,
  filterActive,
  onOpenFilter,
  label = 'Friends',
}: SplitFriendsSectionProps) {
  const hasRows = visibleFriends.length > 0;
  // On Balances, friends who are all settled simply leave People empty; the
  // groups below are the rest of the list (P23). A search still says so.
  if (label === 'People' && hasAnyFriends && !hasRows && !normalizedSearch) return null;
  return (
    <View>
      <SplitSectionHead
        title={hasRows ? `${label} · ${visibleFriends.length}` : normalizedSearch ? `${label} · 0` : label}
        // Nothing to filter before the first friend.
        accessory={
          hasRows || hasAnyFriends ? (
            <BalanceFilterButton active={filterActive} onPress={onOpenFilter} />
          ) : undefined
        }
      />
      {hasRows ? (
        <SplitRowsCard>
          {visibleFriends.map((friend, index) => renderFriendRow(friend, index, index > 0))}
        </SplitRowsCard>
      ) : normalizedSearch ? (
        <SplitNoMatch title="No matching friends" message="Try another search or balance filter." />
      ) : (
        <SplitDayOneCard
          icon={hasAnyFriends ? 'search' : 'addfriend'}
          title="Add friends to split bills"
          message="Create friends, then add them to groups, bills, and settlements."
          actionLabel="Add friend"
          onAction={onAddFriend}
        />
      )}
      <SettledHint noun="friend" settledCount={hiddenSettledCount} onShowSettled={onShowSettled} />
    </View>
  );
}
