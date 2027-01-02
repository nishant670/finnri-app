import { Fragment, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import {
  SplitRowsCard,
  SplitRowDivider,
  SplitSectionHead,
  SplitTag,
} from '@/components/split/primitives/SplitChrome';
import { SplitRow, SplitTileLead } from '@/components/split/rows/SplitRow';
import { useScrollReveal } from '@/components/ui/RevealScrollView';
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
 *
 * Drawn as board R33-Splits-Tab has it: a lone EMI is its own row under an
 * "EMIs · 1" heading, with a "Needs you" tag when it waits on the reader.
 * Several stay folded into the one line, which the board does not draw; it
 * takes the same row and tag.
 */
export function SplitEMIStrip({
  items,
  onOpen,
}: {
  items: EMIStripItem[];
  onOpen: (item: EMIStripItem) => void;
}) {
  const reveal = useScrollReveal();
  const [open, setOpen] = useState(false);
  if (items.length === 0) return null;

  const only = items.length === 1 ? items[0] : null;
  const waiting = items.filter((item) => item.needsYou).length;
  const needsYou = waiting === 0 ? undefined : `${waiting} need${waiting === 1 ? 's' : ''} you`;
  const count = `EMIs · ${items.length}`;
  const tile = <SplitTileLead icon="ccard" tint="card" />;

  if (only) {
    return (
      <View testID="split-emi-strip" {...reveal?.target(REVEAL_KEY)}>
        <SplitSectionHead title={count} />
        <SplitRowsCard>
          <SplitRow
            testID="split-emi-line"
            minHeight={62}
            leading={tile}
            title={only.heading}
            meta={`${only.title} · ${only.line}`}
            metaLines={2}
            trailing={only.needsYou ? <SplitTag label="Needs you" /> : undefined}
            chevron
            accessibilityLabel={[count, needsYou, `${only.heading}, ${only.title}, ${only.line}`]
              .filter(Boolean)
              .join(', ')}
            onPress={() => onOpen(only)}
          />
        </SplitRowsCard>
      </View>
    );
  }

  return (
    <View testID="split-emi-strip" {...reveal?.target(REVEAL_KEY)} style={styles.folded}>
      <SplitRowsCard>
        <SplitRow
          testID="split-emi-line"
          minHeight={62}
          leading={tile}
          title={count}
          trailing={needsYou ? <SplitTag label={needsYou} /> : undefined}
          chevron
          expanded={open}
          accessibilityLabel={[count, needsYou].filter(Boolean).join(', ')}
          onPress={() => {
            if (!open) reveal?.expect(REVEAL_KEY, { align: 'end' });
            setOpen(!open);
          }}
        />
        {open
          ? items.map((item) => (
              <Fragment key={item.key}>
                <SplitRowDivider />
                <SplitRow
                  testID={`split-emi-${item.key}`}
                  minHeight={62}
                  leading={tile}
                  title={item.heading}
                  meta={`${item.title} · ${item.line}`}
                  metaLines={2}
                  trailing={item.needsYou ? <SplitTag label="Needs you" /> : undefined}
                  chevron
                  accessibilityLabel={`${item.heading}, ${item.title}, ${item.line}`}
                  onPress={() => onOpen(item)}
                />
              </Fragment>
            ))
          : null}
      </SplitRowsCard>
    </View>
  );
}

const styles = StyleSheet.create({
  // No heading over the folded line: it carries the count itself.
  folded: {
    marginTop: 14,
  },
});
