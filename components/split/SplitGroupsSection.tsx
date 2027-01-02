import { View } from 'react-native';

import {
  BalanceFilterButton,
  NewGroupButton,
  SettledHint,
  SplitDayOneCard,
  SplitRowsCard,
  SplitNoMatch,
  SplitSectionHead,
} from '@/components/split/primitives/SplitChrome';
import { type SplitGroupSummary } from '@/components/split/split-types';

import type { ReactNode } from 'react';

type SplitGroupsSectionProps = {
  groups: SplitGroupSummary[];
  hiddenSettledCount: number;
  normalizedSearch: string;
  /** `divider`: the rule above the row — every row in the card but the first. */
  renderGroupCard: (summary: SplitGroupSummary, entranceIndex: number, divider: boolean) => ReactNode;
  onShowSettled: () => void;
  onNewGroup: () => void;
  /** A balance filter other than the default "open" is set. */
  filterActive: boolean;
  onOpenFilter: () => void;
  /** Balances shows one Filter, on People above, for both lists (P23). */
  hideFilter?: boolean;
};

/**
 * Groups (board R33-Splits-Tab): "Groups · N" over one card of rows, with
 * "New group" (or the balance filter) on the heading's right. With no group
 * yet it is the day one card; when a search finds none, two quiet lines.
 */
export function SplitGroupsSection({
  groups,
  hiddenSettledCount,
  normalizedSearch,
  renderGroupCard,
  onShowSettled,
  onNewGroup,
  filterActive,
  onOpenFilter,
  hideFilter = false,
}: SplitGroupsSectionProps) {
  const hasRows = groups.length > 0;
  // The heading's link, as before: shown with rows, or while a filter or the
  // settled-up ones explain why there are none. The first group's card has
  // its own button.
  const showAccessory = hasRows || filterActive || hiddenSettledCount > 0;
  return (
    <View>
      <SplitSectionHead
        title={hasRows ? `Groups · ${groups.length}` : normalizedSearch ? 'Groups · 0' : 'Groups'}
        accessory={
          !showAccessory ? undefined : hideFilter ? (
            <NewGroupButton onPress={onNewGroup} />
          ) : (
            <BalanceFilterButton active={filterActive} onPress={onOpenFilter} />
          )
        }
      />
      {hasRows ? (
        <SplitRowsCard>
          {groups.map((summary, index) => renderGroupCard(summary, index, index > 0))}
        </SplitRowsCard>
      ) : normalizedSearch ? (
        <SplitNoMatch title="No matching groups" message="Try another search or balance filter." />
      ) : (
        <SplitDayOneCard
          icon="users"
          title="Create your first group"
          message="Start a group now. Members can be added later."
          actionLabel="New group"
          onAction={onNewGroup}
        />
      )}
      <SettledHint settledCount={hiddenSettledCount} onShowSettled={onShowSettled} />
    </View>
  );
}
