import { MaterialCommunityIcons } from '@expo/vector-icons';
import { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { SplitRowDivider } from '@/components/split/primitives/SplitChrome';
import { SplitGroupLead, SplitPersonLead, SplitRow } from '@/components/split/rows/SplitRow';
import { buildRecentActivity } from '@/lib/split-screen-model';
import { formatBalance, groupKindDisplay } from '@/components/split/split-utils';
import { useMotion } from '@/hooks/use-motion';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import type { SplitActivityItem } from '@/lib/splits';

type SplitActivityRowProps = {
  item: ReturnType<typeof buildRecentActivity>[number];
  /** Omitted for rows that should simply appear — anything past the first screen. */
  entranceIndex?: number;
  /** Stable across renders, so a row only redraws when its own item changes. */
  onOpen: (activity: SplitActivityItem) => void;
  /** The rule above the row: every row in a day's card but the first. */
  divider?: boolean;
  /**
   * Whether the caption carries the date. Under a day heading a plain day
   * would repeat it, so only an "Edited …" or "Added …" note is kept.
   */
  showDate?: boolean;
};

/**
 * Who or what a line of activity is about, as its picture: the group's tile
 * for anything that happened in a group, the friend's initials for a
 * settlement or a bill between two people, and the feed's own glyph on a quiet
 * round tile where there is neither.
 */
function ActivityLead({ item, icon }: { item: SplitActivityItem; icon: keyof typeof MaterialCommunityIcons.glyphMap }) {
  const { tints } = useThemeTokens();
  const friendName = item.friend?.name?.trim();
  if (item.type === 'settlement' && friendName) return <SplitPersonLead name={friendName} />;
  if (item.group) {
    return <SplitGroupLead icon={groupKindDisplay(item.group).icon} photoUri={item.group.photo_url || null} />;
  }
  if (friendName) return <SplitPersonLead name={friendName} />;
  const [fill, ink] = tints.tag;
  return (
    <View style={[styles.tile, { backgroundColor: fill }]}>
      <MaterialCommunityIcons name={icon} size={20} color={ink} />
    </View>
  );
}

/**
 * One line of the Activity feed, as a row of its day's card (board
 * R33-Splits-Tab, "Splits · activity"): the amount in ink, and under it the
 * user's own side in its colour. Memoised: the feed is a virtualised list that
 * can run to hundreds of rows, and every row redrawing whenever the screen
 * above it changed is the cost the list exists to avoid.
 */
export const SplitActivityRow = memo(function SplitActivityRow({
  item,
  entranceIndex,
  onOpen,
  divider = false,
  showDate = true,
}: SplitActivityRowProps) {
  const motion = useMotion();
  const dateNote = showDate || /^(Edited|Added)\b/.test(item.date) ? item.date : '';
  return (
    <Animated.View
      entering={entranceIndex == null ? undefined : motion.rowEntering(entranceIndex)}
      layout={motion.reflow()}>
      {divider ? <SplitRowDivider /> : null}
      <SplitRow
        minHeight={62}
        leading={<ActivityLead item={item.item} icon={item.icon} />}
        title={item.title}
        meta={[item.caption, dateNote].filter(Boolean).join(' • ')}
        amount={item.amount != null ? formatBalance(item.amount) : undefined}
        status={
          item.status === 'denied'
            ? 'Denied'
            : item.status
              ? 'Awaiting confirmation'
              : item.yourSide?.label
        }
        statusTone={
          item.status === 'denied'
            ? 'negative'
            : item.status
              ? 'warning'
              : (item.yourSide?.tone ?? 'muted')
        }
        accessibilityLabel={`Open activity ${item.title}`}
        onPress={() => onOpen(item.item)}
      />
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  tile: {
    width: 40,
    height: 40,
    flexShrink: 0,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
