import { MaterialCommunityIcons } from '@expo/vector-icons';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { LineIcon, type LineIconName } from '@/components/ui/LineIcon';
import { PressableView } from '@/components/ui/PressableView';
import { useThemeTokens } from '@/hooks/use-theme-tokens';

/**
 * The rows of the Money overview that the shared `ListRow` does not draw
 * (board R30-Money-Tab, "Money"): a budget or a goal with its tag and bar,
 * and the round tile such a row leads with.
 */

type RoundTileProps = {
  /** The tile's fill. */
  background: string;
  /** The icon's colour. */
  foreground: string;
  /** One of the refresh's drawn icons. */
  lineIcon?: LineIconName;
  /** The glyph to fall back on where the boards draw no icon for the thing. */
  icon?: keyof typeof MaterialCommunityIcons.glyphMap;
};

/** The 40 round tile with a 20 icon that leads a row. */
export function RoundTile({ background, foreground, lineIcon, icon }: RoundTileProps) {
  return (
    <View style={[styles.tile, { backgroundColor: background }]}>
      {lineIcon ? (
        <LineIcon name={lineIcon} size={20} color={foreground} strokeWidth={1.9} />
      ) : icon ? (
        <MaterialCommunityIcons name={icon} size={20} color={foreground} />
      ) : null}
    </View>
  );
}

export type TagTone = 'plain' | 'positive' | 'warning' | 'negative';

/** The small pill at a row's end: "88%", "On track". 26 tall, 12/700. */
export function Tag({ label, tone = 'plain' }: { label: string; tone?: TagTone }) {
  const { colors } = useThemeTokens();
  const look = {
    plain: { fill: colors.sunk, ink: colors.text },
    positive: { fill: colors.positiveSurface, ink: colors.positive },
    warning: { fill: colors.warningSurface, ink: colors.warning },
    negative: { fill: colors.negativeSurface, ink: colors.negative },
  }[tone];
  return (
    <View style={[styles.tag, { backgroundColor: look.fill }]}>
      <ThemedText numberOfLines={1} style={[styles.tagLabel, { color: look.ink }]}>
        {label}
      </ThemedText>
    </View>
  );
}

type BarRowProps = {
  tile: ReactNode;
  title: string;
  /** The muted line under the title: what is spent or saved, of how much. */
  sub: string;
  /** A second muted line, for a row that has more to say than the board drew. */
  note?: string;
  tag: string;
  tagTone?: TagTone;
  /** How full the bar is, 0 to 1. */
  share: number;
  barColor: string;
  onPress: () => void;
  testID?: string;
  accessibilityLabel?: string;
};

/**
 * A row that is measured against a limit or a target: its tile, its name and
 * figures, a tag, and a 6-high bar the full width of the row underneath.
 */
export function BarRow({
  tile,
  title,
  sub,
  note,
  tag,
  tagTone = 'plain',
  share,
  barColor,
  onPress,
  testID,
  accessibilityLabel,
}: BarRowProps) {
  const { colors } = useThemeTokens();
  const filled = Math.min(1, Math.max(0, share));
  return (
    <PressableView
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? [title, sub, tag].join(', ')}
      onPress={onPress}
      style={styles.barRow}
      pressedStyle={styles.pressed}>
      <View style={styles.barTop}>
        {tile}
        <View style={styles.barText}>
          <ThemedText numberOfLines={1} variant="rowTitle">
            {title}
          </ThemedText>
          <ThemedText tone="muted" numberOfLines={1} variant="rowSub" style={styles.figures}>
            {sub}
          </ThemedText>
          {note ? (
            <ThemedText tone="muted" numberOfLines={2} variant="rowSub">
              {note}
            </ThemedText>
          ) : null}
        </View>
        <Tag label={tag} tone={tagTone} />
      </View>
      <View style={[styles.track, { backgroundColor: colors.sunk }]}>
        <View style={[styles.fill, { width: `${filled * 100}%`, backgroundColor: barColor }]} />
      </View>
    </PressableView>
  );
}

/** The 1 px rule between rows of a card, inset from the left by `inset`. */
export function RowDivider({ inset }: { inset: number }) {
  const { colors } = useThemeTokens();
  return <View style={[styles.divider, { marginLeft: inset, backgroundColor: colors.border }]} />;
}

const styles = StyleSheet.create({
  tile: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tag: {
    height: 26,
    paddingHorizontal: 10,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tagLabel: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  barRow: {
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  barTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  barText: {
    flex: 1,
    minWidth: 0,
  },
  figures: {
    fontVariant: ['tabular-nums'],
  },
  track: {
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
  },
  fill: {
    height: 6,
    borderRadius: 3,
  },
  divider: {
    height: 1,
    marginRight: 16,
  },
  pressed: {
    opacity: 0.7,
  },
});
