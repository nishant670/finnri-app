import { MaterialCommunityIcons } from '@expo/vector-icons';
import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { LineIcon, type LineIconName } from '@/components/ui/LineIcon';
import { PressableView } from '@/components/ui/PressableView';
import { CARD_RADIUS } from '@/components/ui/theme-primitives';
import { getMoodIconName } from '@/constants/theme';
import { useThemeTokens } from '@/hooks/use-theme-tokens';

/** `neutral` is the sunk tile with an ink icon; `accent` the soft tile; `danger` the red one. */
type TileTone = 'neutral' | 'accent' | 'danger';

/**
 * The round tile a settings row leads with (board R35-Profile-Tab): sunk
 * with its icon in ink. `lineIcon` draws one of the refresh's own icons;
 * without it the `icon` glyph is used, in the App mood's icon style.
 */
export function NeutralTile({
  icon,
  lineIcon,
  size = 36,
  tone = 'neutral',
}: {
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
  lineIcon?: LineIconName;
  size?: number;
  tone?: TileTone;
}) {
  const theme = useThemeTokens();
  const { colors } = theme;
  const look = {
    neutral: { fill: colors.sunk, ink: colors.text },
    accent: { fill: colors.soft, ink: colors.accentInk },
    danger: { fill: colors.negativeSurface, ink: colors.negative },
  }[tone];
  // The Icon style setting (App mood) swaps glyphs for their outline versions.
  const name = getMoodIconName(icon, theme.mood.iconStyle) as keyof typeof MaterialCommunityIcons.glyphMap;
  const glyph = Math.round(size / 2);
  return (
    <View style={[styles.tile, { width: size, height: size, borderRadius: size / 2, backgroundColor: look.fill }]}>
      {lineIcon ? (
        <LineIcon name={lineIcon} size={glyph - 1} color={look.ink} strokeWidth={1.9} />
      ) : (
        <MaterialCommunityIcons name={name} size={glyph} color={look.ink} />
      )}
    </View>
  );
}

/**
 * One settings row, 62 tall: a 40 round tile, title, caption, then a chevron
 * when it opens something or an accessory (a switch) when it changes
 * something here.
 */
export function SettingsRow({
  icon,
  lineIcon,
  tileTone = 'neutral',
  title,
  subtitle,
  onPress,
  accessory,
  divider = false,
  tone = 'default',
  disabled = false,
  testID,
  accessibilityLabel,
}: {
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
  /** One of the refresh's drawn icons, in place of `icon`. */
  lineIcon?: LineIconName;
  /** `accent` tints the tile for the one row a screen leads with (Plans & credits). */
  tileTone?: 'neutral' | 'accent';
  title: string;
  subtitle?: string;
  onPress?: () => void;
  accessory?: ReactNode;
  /** The 1 px rule above the row, inset past the tile (every row in a card but the first). */
  divider?: boolean;
  /**
   * `negative` for a destructive row in a list: red title and icon, no tile
   * tint. `danger` for one in an actions sheet (boards R5-AcctActions,
   * R5-RecurringActions): a red-tinted tile, a red title, and a chevron.
   */
  tone?: 'default' | 'negative' | 'danger';
  /** Greys the row out and ignores presses; say why in `subtitle`. */
  disabled?: boolean;
  testID?: string;
  accessibilityLabel?: string;
}) {
  const { colors } = useThemeTokens();
  const negative = tone === 'negative';
  const danger = tone === 'danger';
  return (
    <View>
      {divider ? <View style={[styles.divider, { backgroundColor: colors.border }]} /> : null}
      <PressableView
        testID={testID}
        accessibilityRole={onPress ? 'button' : undefined}
        accessibilityLabel={accessibilityLabel}
        accessibilityState={disabled ? { disabled: true } : undefined}
        disabled={!onPress || disabled}
        onPress={onPress}
        style={[styles.row, disabled && styles.disabled]}
        pressedStyle={styles.pressed}>
        {negative ? (
          <View style={styles.bareIcon}>
            {lineIcon ? (
              <LineIcon name={lineIcon} size={20} color={colors.negative} strokeWidth={1.9} />
            ) : (
              <MaterialCommunityIcons name={icon} size={20} color={colors.negative} />
            )}
          </View>
        ) : (
          <NeutralTile icon={icon} lineIcon={lineIcon} size={40} tone={danger ? 'danger' : tileTone} />
        )}
        <View style={styles.text}>
          <ThemedText
            numberOfLines={1}
            variant="rowTitle"
            style={
              negative
                ? [styles.negativeTitle, { color: colors.negative }]
                : danger
                  ? { color: colors.negative }
                  : null
            }>
            {title}
          </ThemedText>
          {subtitle ? (
            <ThemedText tone="muted" numberOfLines={2} variant="rowSub">
              {subtitle}
            </ThemedText>
          ) : null}
        </View>
        {accessory ??
          (onPress && !negative && !disabled ? (
            <LineIcon name="chev" size={18} color={colors.muted} strokeWidth={1.8} />
          ) : null)}
      </PressableView>
    </View>
  );
}

/**
 * A section of settings: its 16/800 title over a raised card of rows (board
 * R35-Profile-Tab). It has no side margins of its own; the screen's gutter
 * holds it. `style` places it (the 14 above a section on Profile).
 */
export function SettingsSection({
  title,
  children,
  style,
}: {
  title?: string;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors, shadows } = useThemeTokens();
  return (
    <View style={style}>
      {title ? (
        <View style={styles.sectionHead}>
          <ThemedText accessibilityRole="header" variant="sectionTitle" style={styles.sectionTitle}>
            {title}
          </ThemedText>
        </View>
      ) : null}
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.edge }, shadows.raised]}>
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  tile: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  bareIcon: {
    width: 20,
    alignItems: 'center',
  },
  // 14 padding, the 40 tile and the 12 gap: the rule starts where the text does.
  divider: {
    height: 1,
    marginLeft: 66,
    marginRight: 16,
  },
  row: {
    minHeight: 62,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 8,
    paddingHorizontal: 14,
  },
  text: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  // A destructive row in a list reads a step heavier than its neighbours.
  negativeTitle: {
    fontWeight: '700',
  },
  sectionHead: {
    minHeight: 44,
    marginBottom: 2,
    justifyContent: 'center',
  },
  sectionTitle: {
    letterSpacing: -0.1,
  },
  card: {
    borderWidth: 1,
    borderRadius: CARD_RADIUS,
    overflow: 'hidden',
  },
  disabled: {
    opacity: 0.6,
  },
  pressed: {
    opacity: 0.7,
  },
});
