import { MaterialCommunityIcons } from '@expo/vector-icons';
import {
  ActivityIndicator,
  Platform,
  StyleSheet,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { PressableView } from '@/components/ui/PressableView';
import { useThemeTokens } from '@/hooks/use-theme-tokens';

/**
 * The pill heights the redesign boards use, each with its own label size:
 * 36 for "+ Add" on a summary line, 40 for an empty state's Add, 44 inside a
 * card ("Settle up"), 48 for a screen's bottom bar, 50 for a sheet's Save.
 */
export type ButtonHeight = 36 | 40 | 44 | 48 | 50 | 52;

const LABEL_SIZE: Record<ButtonHeight, { fontSize: number; lineHeight: number }> = {
  36: { fontSize: 13, lineHeight: 18 },
  40: { fontSize: 13, lineHeight: 18 },
  44: { fontSize: 14, lineHeight: 18 },
  48: { fontSize: 15, lineHeight: 20 },
  50: { fontSize: 15, lineHeight: 20 },
  52: { fontSize: 15, lineHeight: 20 },
};

/**
 * The visual refresh's button kinds (board kit, `btn`). `primary` is the
 * accent fill on its coloured shadow, one per screen; 52 tall by default.
 * `outline` is the older name for the quiet button beside it and draws as
 * `raised`.
 */
export type ButtonVariant =
  | 'primary'
  | 'outline'
  | 'raised'
  | 'soft'
  | 'sunk'
  | 'danger'
  | 'dangerSoft'
  | 'ghost';

type ButtonProps = Omit<PressableProps, 'children' | 'style'> & {
  label: string;
  variant?: ButtonVariant;
  height?: ButtonHeight;
  icon?: keyof typeof MaterialCommunityIcons.glyphMap;
  /** Shows a spinner in place of the icon and blocks presses; the label stays. */
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
};

/**
 * The redesign's pill button, in its two weights.
 *
 * Text on the primary fill is `onAccent`, which is dark on Finnri and Mint and
 * white on Sky and Plum (palette update, 11 Oct) — never a literal white.
 */
export function Button({
  label,
  variant = 'primary',
  height,
  icon,
  loading = false,
  disabled,
  style,
  accessibilityState,
  ...props
}: ButtonProps) {
  const { colors, shadows, mode } = useThemeTokens();
  const primary = variant === 'primary';
  const kind = variant === 'outline' ? 'raised' : variant;
  const size = height ?? (primary ? 52 : 36);
  const look = {
    primary: { fill: colors.accent, ink: colors.onAccent },
    raised: { fill: colors.card, ink: colors.text },
    soft: { fill: colors.soft, ink: colors.text },
    sunk: { fill: colors.sunk, ink: colors.text },
    danger: { fill: colors.negative, ink: colors.onNegative },
    dangerSoft: { fill: colors.negativeSurface, ink: colors.negative },
    ghost: { fill: 'transparent', ink: colors.text },
  }[kind];
  const ink = look.ink;
  // A raised pill sits on a shadow in light. Dark has none, so there it
  // keeps a ring a step stronger than a card's hairline.
  const ring = kind === 'raised' && mode === 'dark' ? colors.borderStrong : 'transparent';
  const lift = liftFor(kind, Boolean(disabled) || loading, shadows);
  const iconSize = size >= 44 ? 18 : 16;
  const inactive = Boolean(disabled) || loading;

  return (
    <PressableView
      accessibilityRole="button"
      accessibilityState={{ disabled: Boolean(disabled), busy: loading, ...accessibilityState }}
      disabled={inactive}
      pressedStyle={styles.pressed}
      style={[
        styles.base,
        {
          height: size,
          borderRadius: size / 2,
          gap: size >= 48 ? 8 : 6,
          // The 36 pill is drawn tighter on the icon side, so "+ Add" sits
          // optically centred. The tall ones are usually stretched to share a
          // row ("Repeat for today" beside "Edit"), where the boards give the
          // label all the width they can.
          paddingLeft: size === 36 ? (icon ? 10 : 14) : size === 40 ? 16 : 12,
          paddingRight: size === 36 ? 14 : size === 40 ? 16 : 12,
          backgroundColor: look.fill,
          borderColor: ring,
          opacity: disabled && !loading ? 0.45 : 1,
        },
        lift,
        style,
      ]}
      {...props}>
      {loading ? (
        <ActivityIndicator size="small" color={ink} />
      ) : icon ? (
        <MaterialCommunityIcons name={icon} size={iconSize} color={ink} />
      ) : null}
      <ThemedText
        numberOfLines={1}
        // Two pills share a bar ("Repeat for today" beside "Edit"); on a narrow
        // phone the label gives up a little size before it gives up words.
        // iOS only: Android's auto-fit breaks the line before the last word
        // and, with one line allowed, drops it without an ellipsis — "Add
        // manually" drew as "Add", off-centre in a box sized for both words.
        // There a label that cannot fit ends in "…" instead.
        adjustsFontSizeToFit={Platform.OS === 'ios'}
        minimumFontScale={0.85}
        style={[LABEL_SIZE[size], { flexShrink: 1, color: ink, fontWeight: primary || size >= 48 ? '800' : '700' }]}>
        {label}
      </ThemedText>
    </PressableView>
  );
}

/** The coloured shadow under the primary pill and the soft one under a raised pill; none while it cannot be pressed. */
function liftFor(
  kind: Exclude<ButtonVariant, 'outline'>,
  inactive: boolean,
  shadows: ReturnType<typeof useThemeTokens>['shadows']
) {
  if (inactive) return shadows.none;
  if (kind === 'primary') return shadows.button;
  if (kind === 'raised') return shadows.raised;
  return shadows.none;
}

/** The sheet's or screen's one accent action: 52 tall, 15/800 on the accent. */
export function PrimaryButton(props: Omit<ButtonProps, 'variant'>) {
  return <Button {...props} variant="primary" />;
}

const styles = StyleSheet.create({
  pressed: {
    opacity: 0.85,
  },
  base: {
    alignItems: 'center',
    borderWidth: 1,
    flexDirection: 'row',
    justifyContent: 'center',
  },
});
