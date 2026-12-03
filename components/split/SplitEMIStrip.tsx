import { View } from 'react-native';

import { SplitListCard } from '@/components/split/primitives/SplitChrome';
import { ListRow } from '@/components/ui/ListRow';
import { GroupHeader } from '@/components/ui/theme-primitives';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import type { EMIStripItem } from '@/lib/emi-payer';

/**
 * EMIs on the Splits tab, both sides in one list: the ones a friend pays the
 * reader back for ("Rahul pays you") and the ones the reader pays somebody
 * back for ("You pay Nishant"), each with the month that matters now.
 *
 * A row opens the EMI's own screen, which is where "I've paid", "Mark
 * received" and Confirm / Deny live. For the friend that visit is also what
 * tells the owner a reminder was seen.
 *
 * Nothing is drawn when there are none: most people have no friend's EMI, and
 * an empty heading would only be clutter.
 */
export function SplitEMIStrip({
  items,
  onOpen,
}: {
  items: EMIStripItem[];
  onOpen: (item: EMIStripItem) => void;
}) {
  // The mood's accent, as the Activity rows use: no colour of its own.
  const theme = useThemeTokens().colors;
  if (items.length === 0) return null;
  return (
    <View testID="split-emi-strip">
      <GroupHeader label={`EMIs · ${items.length}`} />
      <SplitListCard>
        {items.map((item, index) => (
          <ListRow
            key={item.key}
            testID={`split-emi-${item.key}`}
            icon={item.side === 'owner' ? 'calendar-arrow-left' : 'calendar-arrow-right'}
            hue={theme.accent}
            title={item.heading}
            meta={`${item.title} · ${item.line}`}
            metaLines={2}
            status={item.needsYou ? 'Needs you' : undefined}
            statusTone={item.needsYou ? 'warning' : 'muted'}
            divider={index > 0}
            chevron
            accessibilityLabel={`${item.heading}, ${item.title}, ${item.line}`}
            onPress={() => onOpen(item)}
          />
        ))}
      </SplitListCard>
    </View>
  );
}
