import { MaterialCommunityIcons } from '@expo/vector-icons';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { LineIcon, type LineIconName } from '@/components/ui/LineIcon';
import { PressableView } from '@/components/ui/PressableView';
import { mixHex, type CategoryTintName } from '@/constants/theme';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { categoryTile } from '@/lib/categories';

export type ListRowTone = 'muted' | 'default' | 'negative' | 'warning' | 'positive';

type ListRowProps = {
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
  /** The tile's hue; the tile is a pale wash of it, the glyph the hue itself. */
  hue: string;
  /** One of the refresh's drawn tiles, in place of a wash of `hue`. */
  tint?: CategoryTintName;
  /** One of the refresh's drawn icons, in place of `icon`. */
  lineIcon?: LineIconName;
  title: string;
  /** The muted line under the title. */
  meta?: string;
  /** How many lines the meta may wrap to; one by default, for lists that scan. */
  metaLines?: number;
  /** Top right, 15/600: the money. */
  amount?: string;
  amountTone?: ListRowTone;
  /** Under the amount: a due date, a status. Red when overdue, amber when it needs action. */
  status?: string;
  statusTone?: ListRowTone;
  onPress?: () => void;
  onLongPress?: () => void;
  /** The 1dp rule above the row, inset past the tile (every row in a card but the first). */
  divider?: boolean;
  /** Shows a chevron in place of the amount column, for rows that open a choice. */
  chevron?: boolean;
  /** A row that opens more rows under itself: turns the chevron up or down, and says so aloud. */
  expanded?: boolean;
  /** Anything that belongs under the two lines — a progress bar. */
  children?: ReactNode;
  /** A control at the row's end, outside its press target — a delete button. */
  accessory?: ReactNode;
  /** Replaces the hue tile — a group's photo, a friend's initials. */
  leading?: ReactNode;
  testID?: string;
  accessibilityLabel?: string;
};

/** Inset of the divider: 14 padding + 40 tile + 12 gap, as on the transaction row. */
const DIVIDER_INSET = 66;

/**
 * The redesign's 60dp row for things that are not transactions — a due date,
 * an account, a budget, a recurring payment (boards R5-*): a 36dp tile, the
 * title and its caption, and the figure with its status on the right.
 */
export function ListRow({
  icon,
  hue,
  tint,
  lineIcon,
  title,
  meta,
  metaLines = 1,
  amount,
  amountTone = 'default',
  status,
  statusTone = 'muted',
  onPress,
  onLongPress,
  divider = false,
  chevron = false,
  expanded,
  children,
  accessory,
  leading,
  testID,
  accessibilityLabel,
}: ListRowProps) {
  const theme = useThemeTokens();
  const { colors } = theme;
  const tile = categoryTile({ color: hue, bgColor: mixHex('#FFFFFF', hue, 0.14), tint }, theme.mode);
  const toneColor = (tone: ListRowTone) =>
    tone === 'muted'
      ? colors.muted
      : tone === 'negative'
        ? colors.negative
        : tone === 'warning'
          ? colors.warning
          : tone === 'positive'
            ? colors.positive
            : colors.text;

  const body = (
    <>
      <View style={styles.row}>
        {leading ?? (
          <View style={[styles.tile, { backgroundColor: tile.background }]}>
            {lineIcon ? (
              <LineIcon name={lineIcon} size={20} color={tile.foreground} strokeWidth={1.9} />
            ) : (
              <MaterialCommunityIcons name={icon} size={20} color={tile.foreground} />
            )}
          </View>
        )}
        <View style={styles.text}>
          <View style={styles.line}>
            <ThemedText numberOfLines={1} style={[styles.title, { color: colors.text }]}>
              {title}
            </ThemedText>
            {amount ? (
              <ThemedText style={[styles.amount, { color: toneColor(amountTone) }]}>{amount}</ThemedText>
            ) : null}
          </View>
          {meta || status ? (
            <View style={styles.line}>
              <ThemedText tone="muted" numberOfLines={metaLines} style={[styles.meta, styles.flex]}>
                {meta}
              </ThemedText>
              {status ? (
                <ThemedText
                  numberOfLines={1}
                  style={[
                    styles.meta,
                    { color: toneColor(statusTone), fontWeight: statusTone === 'muted' ? '500' : '700' },
                  ]}>
                  {status}
                </ThemedText>
              ) : null}
            </View>
          ) : null}
          {children}
        </View>
        {chevron ? (
          <MaterialCommunityIcons
            name={expanded === undefined ? 'chevron-right' : expanded ? 'chevron-up' : 'chevron-down'}
            size={18}
            color={colors.muted}
          />
        ) : null}
      </View>
    </>
  );

  const target = !onPress ? (
    <View testID={testID} accessibilityLabel={accessibilityLabel} style={styles.flex}>
      {body}
    </View>
  ) : (
    <PressableView
      testID={testID}
      accessibilityRole="button"
      accessibilityState={expanded === undefined ? undefined : { expanded }}
      accessibilityLabel={accessibilityLabel ?? [title, amount, status].filter(Boolean).join(', ')}
      onPress={onPress}
      onLongPress={onLongPress}
      style={styles.flex}
      pressedStyle={styles.pressed}>
      {body}
    </PressableView>
  );

  return (
    <View>
      {divider ? <View style={[styles.divider, { backgroundColor: colors.border }]} /> : null}
      {accessory ? (
        <View style={styles.withAccessory}>
          {target}
          {accessory}
        </View>
      ) : (
        target
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  divider: {
    height: 1,
    marginLeft: DIVIDER_INSET,
  },
  row: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  tile: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  line: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
  },
  flex: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    flex: 1,
    minWidth: 0,
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
  },
  amount: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  meta: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
  },
  withAccessory: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingRight: 4,
  },
  pressed: {
    opacity: 0.7,
  },
});
