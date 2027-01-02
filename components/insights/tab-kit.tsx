import { MaterialCommunityIcons } from '@expo/vector-icons';
import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated from 'react-native-reanimated';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/Button';
import { LineIcon, type LineIconName } from '@/components/ui/LineIcon';
import { PressableView } from '@/components/ui/PressableView';
import { CARD_RADIUS, SCREEN_GUTTER } from '@/components/ui/theme-primitives';
import { getMoodIconName, type ThemeMode } from '@/constants/theme';
import { useMotion } from '@/hooks/use-motion';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { getFriendlyErrorMessage } from '@/lib/api-error';
import { categoryTile, categoryVisual } from '@/lib/categories';

/*
 * The pieces the Insights tab is drawn with in the visual refresh (boards
 * R41-Insights "Insights" and R34-Insights-States). They live here, not in
 * `insight-ui`, because the inner Insights screens still wear the older
 * pieces until their own drawings are built.
 */

/** A round tile: its fill, its icon's colour, and the icon. */
export type TileLook = {
  fill: string;
  ink: string;
  /** One of the refresh's drawn icons. */
  lineIcon?: LineIconName;
  /** The glyph to keep where the drawings have no icon for the thing. */
  icon?: keyof typeof MaterialCommunityIcons.glyphMap;
};

/** The icon each tile size is drawn with: 40 in a row, 36 in a link row, 30 in a fact's corner. */
const TILE_ICON = { 40: 20, 36: 17, 30: 16 } as const;

export function Tile({
  look,
  size = 40,
  glyph: glyphSize,
}: {
  look: TileLook;
  size?: keyof typeof TILE_ICON;
  /** The icon's size, where a drawing gives one that is not the tile's usual. */
  glyph?: number;
}) {
  const { mood } = useThemeTokens();
  const glyph = glyphSize ?? TILE_ICON[size];
  return (
    <View
      style={[
        styles.tile,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: look.fill },
      ]}>
      {look.lineIcon ? (
        <LineIcon name={look.lineIcon} size={glyph} color={look.ink} strokeWidth={1.9} />
      ) : look.icon ? (
        <MaterialCommunityIcons
          name={getMoodIconName(look.icon, mood.iconStyle) as keyof typeof MaterialCommunityIcons.glyphMap}
          size={glyph}
          color={look.ink}
        />
      ) : null}
    </View>
  );
}

/** The drawn icon for a category's glyph, where the drawings have one. */
const CATEGORY_LINE_ICONS: Partial<Record<string, LineIconName>> = {
  'silverware-fork-knife': 'food',
  bus: 'car',
  airplane: 'plane',
  'cart-outline': 'cart',
  'file-document-outline': 'doc',
  'play-circle-outline': 'film',
  'gift-outline': 'gift',
  'dots-horizontal': 'dots',
  'tag-outline': 'tag',
  'percent-outline': 'pct',
  'chart-line': 'trend',
};

/** A spending category's own tile: its tint and its icon. */
export const categoryLook = (category: string | null | undefined, mode: ThemeMode): TileLook => {
  const visual = categoryVisual(category, 'expense');
  const tile = categoryTile(visual, mode);
  const lineIcon = CATEGORY_LINE_ICONS[visual.icon];
  return {
    fill: tile.background,
    ink: tile.foreground,
    ...(lineIcon ? { lineIcon } : { icon: visual.icon }),
  };
};

/**
 * The raised card: white on the ground, radius 24, held 16 from the edges.
 * `lifted` is the deeper shadow the drawings give the one card that sits half
 * on the tinted block (the trend chart).
 */
export function RaisedCard({
  children,
  lifted = false,
  style,
  testID,
}: {
  children: ReactNode;
  lifted?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const { colors, shadows } = useThemeTokens();
  return (
    <View
      testID={testID}
      style={[
        styles.card,
        { backgroundColor: colors.card, borderColor: colors.edge },
        lifted ? shadows.lifted : shadows.raised,
        style,
      ]}>
      {children}
    </View>
  );
}

/**
 * One row of a raised card that opens something: a round tile, a title, an
 * optional line under it and a chevron. The regular row is 60 tall with a 40
 * tile; `compact` is the 58 row with a 36 tile the drawings use for plain
 * links ("Where it went", "Reviews").
 */
export function CardRow({
  look,
  title,
  sub,
  onPress,
  compact = false,
  divider = false,
  accessibilityLabel,
  testID,
}: {
  look: TileLook;
  title: string;
  sub?: string;
  onPress: () => void;
  compact?: boolean;
  /** The 1 px rule above the row, inset past the tile. */
  divider?: boolean;
  accessibilityLabel?: string;
  testID?: string;
}) {
  const { colors } = useThemeTokens();
  return (
    <>
      {divider ? (
        <View
          style={[
            styles.divider,
            { marginLeft: compact ? 62 : 66, backgroundColor: colors.border },
          ]}
        />
      ) : null}
      <PressableView
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        onPress={onPress}
        style={[styles.row, compact && styles.rowCompact]}
        pressedStyle={styles.pressed}>
        <Tile look={look} size={compact ? 36 : 40} />
        <View style={styles.rowText}>
          {/* The drawings cut a long title with an ellipsis. The app's own
              titles run longer than the samples ("Wooden street looks like a
              monthly payment"), so they may take a second line. */}
          <ThemedText variant="rowTitle" numberOfLines={2}>
            {title}
          </ThemedText>
          {sub ? (
            <ThemedText variant="rowSub" tone="muted" numberOfLines={2}>
              {sub}
            </ThemedText>
          ) : null}
        </View>
        <LineIcon name="chev" size={18} color={colors.muted} />
      </PressableView>
    </>
  );
}

/**
 * A refresh that failed while the page still shows what it had (board
 * R34-Insights-States, "A refresh that failed"): the red notice with a round
 * raised tile and a raised button.
 */
export function RefreshFailedNotice({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  const { colors } = useThemeTokens();
  const motion = useMotion();
  return (
    <Animated.View
      testID="error-banner"
      accessibilityRole="alert"
      entering={motion.revealEntering()}
      style={[styles.notice, { backgroundColor: colors.negativeSurface }]}>
      <View style={[styles.noticeTile, { backgroundColor: colors.card }]}>
        <LineIcon name="xc" size={19} color={colors.negative} strokeWidth={1.9} />
      </View>
      <ThemedText style={[styles.noticeText, { color: colors.text }]}>
        {getFriendlyErrorMessage(message, message)}
      </ThemedText>
      <Button
        variant="raised"
        height={44}
        label="Retry"
        onPress={onRetry}
        style={styles.noticeButton}
      />
    </Animated.View>
  );
}

/**
 * The tab with nothing to show (board R34-Insights-States, "Did not load"):
 * an 84 circle in the soft tint inside its halo, a title, a line, one button.
 */
export function TabEmptyState({
  look,
  title,
  message,
  actionLabel,
  onAction,
}: {
  look: Pick<TileLook, 'lineIcon' | 'icon'>;
  title: string;
  message: string;
  actionLabel: string;
  onAction: () => void;
}) {
  const { colors } = useThemeTokens();
  return (
    <View style={styles.empty}>
      <View style={[styles.emptyHalo, { backgroundColor: colors.halo }]}>
        <View style={[styles.emptyCircle, { backgroundColor: colors.soft }]}>
          {look.lineIcon ? (
            <LineIcon name={look.lineIcon} size={34} color={colors.accentInk} strokeWidth={1.7} />
          ) : look.icon ? (
            <MaterialCommunityIcons name={look.icon} size={34} color={colors.accentInk} />
          ) : null}
        </View>
      </View>
      <ThemedText accessibilityRole="header" style={[styles.emptyTitle, { color: colors.text }]}>
        {title}
      </ThemedText>
      <ThemedText tone="muted" style={styles.emptyMessage}>
        {getFriendlyErrorMessage(message, message)}
      </ThemedText>
      <Button
        variant="primary"
        height={48}
        label={actionLabel}
        onPress={onAction}
        style={styles.emptyButton}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  tile: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: {
    marginHorizontal: SCREEN_GUTTER,
    borderRadius: CARD_RADIUS,
    borderWidth: 1,
  },
  divider: {
    height: 1,
    marginRight: 16,
  },
  row: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  rowCompact: {
    minHeight: 58,
  },
  rowText: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  notice: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: SCREEN_GUTTER,
    padding: 10,
    borderRadius: 20,
  },
  noticeTile: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  noticeText: {
    flex: 1,
    minWidth: 0,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '700',
  },
  noticeButton: {
    paddingLeft: 17,
    paddingRight: 17,
  },
  empty: {
    alignItems: 'center',
    marginTop: 110,
    marginHorizontal: 32,
  },
  // The drawing rings the circle with 10 of the halo colour.
  emptyHalo: {
    width: 104,
    height: 104,
    borderRadius: 52,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyCircle: {
    width: 84,
    height: 84,
    borderRadius: 42,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: {
    marginTop: 16,
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '800',
    textAlign: 'center',
  },
  emptyMessage: {
    marginTop: 6,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '500',
    textAlign: 'center',
  },
  emptyButton: {
    marginTop: 18,
    paddingLeft: 19,
    paddingRight: 19,
  },
  pressed: {
    opacity: 0.7,
  },
});
