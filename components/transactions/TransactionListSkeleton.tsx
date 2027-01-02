import { StyleSheet, View } from 'react-native';

import { Shimmer } from '@/components/ui/Shimmer';
import {
  ROW_BLOCKS,
  SkeletonCard,
  SkeletonFrame,
  SkeletonRows,
  SkeletonStat,
  lineWidth,
} from '@/components/ui/Skeleton';
import { SCREEN_GUTTER } from '@/components/ui/theme-primitives';
import { useThemeTokens } from '@/hooks/use-theme-tokens';

/**
 * What the transaction feed is about to look like: two day headings with their
 * running total, and rows under each.
 *
 * The headings matter more than they look. The feed's rows are grouped by date
 * and the group heading is the tallest single jump the layout makes when data
 * lands — a skeleton of rows alone would settle correctly and *then* have every
 * row pushed down by a heading it did not account for.
 */

/** Rows per day. Two days of four fills a handset screen without overrunning it. */
const DAY_SHAPE = [4, 3] as const;

const TOTAL_ROWS = DAY_SHAPE.reduce((total, rows) => total + rows, 0);

/**
 * The headings take their sweep slots from past the end of the rows'.
 *
 * A heading is two blocks and a row is `ROW_BLOCKS`, so the two counts are in
 * different units and cannot be interleaved by accident — starting the headings
 * at 0 alongside the rows is how a day label ends up pulsing in time with the
 * icon of the row beneath it.
 */
const HEADING_BAND = TOTAL_ROWS * ROW_BLOCKS;

export function TransactionListSkeleton() {
  const { colors } = useThemeTokens();
  return (
    <SkeletonFrame label="Loading transactions" testID="transaction-list-skeleton">
      {DAY_SHAPE.map((rows, day) => {
        const rowsAbove = DAY_SHAPE.slice(0, day).reduce((total, count) => total + count, 0);
        return (
          <View key={day}>
            <View style={styles.dayHeading}>
              <Shimmer width={72} height={12} radius={6} index={HEADING_BAND + day * 2} />
              <Shimmer width={56} height={12} radius={6} index={HEADING_BAND + day * 2 + 1} />
            </View>
            <View style={[styles.dayCard, { backgroundColor: colors.card, borderColor: colors.edge }]}>
              {Array.from({ length: rows }, (_, row) => (
                <View key={row}>
                  {row > 0 ? <View style={[styles.rowDivider, { backgroundColor: colors.border }]} /> : null}
                  <ListRowPlaceholder index={rowsAbove + row} />
                </View>
              ))}
            </View>
          </View>
        );
      })}
    </SkeletonFrame>
  );
}

/**
 * One row of the list, waiting (as Home's loading rows are drawn, board
 * R38-Home-States): the round 40 tile, a title and the line under it, and the
 * amount. The row's own measurements, so the list does not move when it lands.
 *
 * The shared `SkeletonRow` still draws the older 36 square tile, so this
 * screen keeps its own. It takes its sweep slots the same way, `ROW_BLOCKS`
 * to a row.
 */
function ListRowPlaceholder({ index }: { index: number }) {
  const base = index * ROW_BLOCKS;
  return (
    <View style={styles.row}>
      <Shimmer width={40} height={40} radius={20} index={base} />
      <View style={styles.rowText}>
        <Shimmer width={lineWidth(index)} height={12} radius={6} index={base + 1} />
        <Shimmer width="34%" height={10} radius={6} index={base + 2} />
      </View>
      <Shimmer width={52} height={14} radius={6} index={base + 4} />
    </View>
  );
}

/**
 * Category Detail and Merchant History, which are the same screen twice: a
 * centred hero, two metric cards, a search field, and then the feed.
 *
 * They share one shape because they share one layout — the alternative was two
 * near-identical placeholders that would each have to be remembered whenever
 * either screen moved a card.
 */
export function HistoryDetailSkeleton({ label }: { label: string }) {
  return (
    <SkeletonFrame label={label} testID="history-detail-skeleton">
      <View className="items-center px-5 py-8">
        <Shimmer width={96} height={96} radius={32} index={0} />
        <Shimmer width={220} height={30} radius={10} index={1} style={{ marginTop: 24 }} />
        <Shimmer width={168} height={44} radius={22} index={2} style={{ marginTop: 20 }} />
      </View>

      <View className="mx-5 mb-7 flex-row gap-3">
        {[0, 1].map((metric) => (
          <SkeletonCard key={metric} radius={24} padding={16} style={{ flex: 1 }}>
            <SkeletonStat index={metric + 2} />
          </SkeletonCard>
        ))}
      </View>

      {/* The search field is real on the screen this replaces, so it is drawn
          at its own height rather than as a row of text lines. */}
      <Shimmer height={62} radius={24} index={7} style={{ marginHorizontal: 20, marginBottom: 28 }} />

      <View className="px-5">
        <SkeletonRows count={4} startIndex={2} />
      </View>
    </SkeletonFrame>
  );
}

/**
 * One transaction opened up: the hero — icon, amount, title — and the details
 * card of labelled rows under it.
 *
 * This screen is reached by tapping a row that is already on screen, so the
 * wait is short and the shape is mostly what makes it bearable: the amount the
 * user just tapped lands exactly where the placeholder held it.
 */
export function EntryDetailSkeleton() {
  const { colors } = useThemeTokens();
  return (
    <SkeletonFrame label="Loading transaction" testID="entry-detail-skeleton">
      <View style={styles.hero}>
        <Shimmer width={48} height={48} radius={14} index={0} />
        <Shimmer width={140} height={36} radius={10} index={1} style={{ marginTop: 12 }} />
        <Shimmer width={148} height={16} radius={8} index={2} style={{ marginTop: 8 }} />
        <Shimmer width={200} height={12} radius={6} index={3} style={{ marginTop: 8 }} />
      </View>

      <View style={[styles.detailCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
        {[0, 1, 2].map((row) => (
          <View
            key={row}
            style={[styles.detailRow, row > 0 && { borderTopWidth: 1, borderTopColor: colors.border }]}>
            <Shimmer width={64} height={12} index={4 + row * 2} />
            <Shimmer width={lineWidth(row)} height={14} index={5 + row * 2} style={{ flex: 1 }} />
          </View>
        ))}
      </View>
    </SkeletonFrame>
  );
}

const styles = StyleSheet.create({
  // The list's own day heading: 13/18 text, 14 above, 6 below, 20 in.
  dayHeading: {
    height: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 14,
    marginBottom: 6,
    marginHorizontal: 20,
  },
  // No shadow, like the list's own day cards, which are drawn a row at a time.
  dayCard: {
    marginHorizontal: SCREEN_GUTTER,
    borderWidth: 1,
    borderRadius: 24,
    overflow: 'hidden',
  },
  row: {
    height: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingLeft: 14,
    paddingRight: 16,
  },
  rowText: {
    flex: 1,
    minWidth: 0,
    gap: 8,
  },
  rowDivider: {
    height: 1,
    marginLeft: 66,
    marginRight: 16,
  },
  hero: {
    alignItems: 'center',
    paddingTop: 8,
    paddingHorizontal: SCREEN_GUTTER,
  },
  detailCard: {
    marginTop: 20,
    marginHorizontal: SCREEN_GUTTER,
    borderWidth: 1,
    borderRadius: 16,
    overflow: 'hidden',
  },
  detailRow: {
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 30,
    paddingHorizontal: 14,
  },
});
