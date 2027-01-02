import { StyleSheet, View, type DimensionValue } from 'react-native';

import { Shimmer } from '@/components/ui/Shimmer';
import { SkeletonFrame } from '@/components/ui/Skeleton';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { RaisedCard } from './tab-kit';

/**
 * The Insights stack before it has anything to say (board
 * R34-Insights-States, "Loading").
 *
 * Insights is the screen a spinner served worst: it is a stack of cards of
 * wildly different heights, so the whole screen used to assemble itself in
 * one frame after a blank one. The shape here is what fits above the fold:
 * the big number on the block, the chart's card, the four facts and the top
 * of the list under them. The rest arrives below the scroll anyway.
 *
 * The cards are drawn for real, since a card is the part that is known before
 * the data arrives; only what goes in them is a placeholder.
 */
export function InsightsSkeleton() {
  const { colors, shadows } = useThemeTokens();
  // The drawn placeholder is the sunk fill; the sweep still runs across it.
  const block = { backgroundColor: colors.sunk, opacity: 1 };
  const bar = (width: DimensionValue, height: number, index: number, radius = 6) => (
    <Shimmer width={width} height={height} radius={radius} index={index} style={block} />
  );

  return (
    <SkeletonFrame label="Loading insights" testID="insights-skeleton" style={styles.frame}>
      <View style={styles.hero}>
        {bar('40%', 12, 0)}
        {bar('62%', 40, 1, 10)}
        {bar('78%', 12, 2)}
      </View>

      <RaisedCard lifted style={styles.padded}>
        {bar('100%', 96, 3)}
      </RaisedCard>

      <View style={styles.facts}>
        {[0, 1, 2, 3].map((fact) => (
          <View
            key={fact}
            style={[
              styles.fact,
              { backgroundColor: colors.card, borderColor: colors.edge },
              shadows.raised,
            ]}>
            {bar('50%', 10, 4 + fact)}
            {bar('70%', 16, 5 + fact)}
          </View>
        ))}
      </View>

      <RaisedCard style={[styles.padded, styles.lines]}>
        {bar('46%', 12, 9)}
        {bar('100%', 14, 10)}
        {bar('82%', 14, 11)}
      </RaisedCard>
    </SkeletonFrame>
  );
}

const styles = StyleSheet.create({
  frame: {
    gap: 12,
  },
  hero: {
    gap: 10,
    marginTop: 10,
    marginHorizontal: 20,
  },
  padded: {
    padding: 16,
  },
  lines: {
    gap: 10,
  },
  facts: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginHorizontal: 16,
  },
  // The four facts' own tile, so the placeholder lands at their size.
  fact: {
    flexBasis: '45%',
    flexGrow: 1,
    gap: 14,
    padding: 14,
    borderWidth: 1,
    borderRadius: 20,
  },
});
