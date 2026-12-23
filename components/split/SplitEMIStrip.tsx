import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { SplitListCard } from '@/components/split/primitives/SplitChrome';
import { ListRow } from '@/components/ui/ListRow';
import { useScrollReveal } from '@/components/ui/RevealScrollView';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import type { EMIStripItem } from '@/lib/emi-payer';

const REVEAL_KEY = 'split-emi-strip';

/**
 * EMIs on the Splits tab as one line: how many, and how many need the reader.
 * Both sides are counted together: the ones a friend pays the reader back for
 * ("Rahul pays you") and the ones the reader pays somebody back for ("You pay
 * Nishant").
 *
 * There is no screen that lists them, so the line opens its own rows below
 * it, each with the month that matters now. A lone EMI opens straight away.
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
  const reveal = useScrollReveal();
  const [open, setOpen] = useState(false);
  if (items.length === 0) return null;

  const only = items.length === 1 ? items[0] : null;
  const waiting = items.filter((item) => item.needsYou).length;
  const needsYou = waiting === 0 ? undefined : `${waiting} need${waiting === 1 ? 's' : ''} you`;
  const count = `EMIs · ${items.length}`;

  return (
    <View testID="split-emi-strip" {...reveal?.target(REVEAL_KEY)} style={styles.strip}>
      <SplitListCard>
        <ListRow
          testID="split-emi-line"
          icon="credit-card-clock-outline"
          hue={theme.accent}
          title={count}
          amount={needsYou}
          amountTone="warning"
          chevron
          expanded={only ? undefined : open}
          accessibilityLabel={[
            count,
            needsYou,
            only ? `${only.heading}, ${only.title}, ${only.line}` : null,
          ]
            .filter(Boolean)
            .join(', ')}
          onPress={() => {
            if (only) {
              onOpen(only);
              return;
            }
            if (!open) reveal?.expect(REVEAL_KEY, { align: 'end' });
            setOpen(!open);
          }}
        />
        {!only && open
          ? items.map((item) => (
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
                divider
                chevron
                accessibilityLabel={`${item.heading}, ${item.title}, ${item.line}`}
                onPress={() => onOpen(item)}
              />
            ))
          : null}
      </SplitListCard>
    </View>
  );
}

const styles = StyleSheet.create({
  strip: {
    marginTop: 16,
  },
});
