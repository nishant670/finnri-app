import { MaterialCommunityIcons } from '@expo/vector-icons';
import type { ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { PressableView } from '@/components/ui/PressableView';
import { Fonts } from '@/constants/theme';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import type { EMIDueTone } from '@/lib/emi-payer';
import { formatMoney } from '@/lib/money';

/** The ink for where a month stands. Red is late, amber is close or waiting. */
export function useEMIToneColor() {
  const { colors } = useThemeTokens();
  return (tone: EMIDueTone) =>
    tone === 'positive'
      ? colors.positive
      : tone === 'negative'
        ? colors.negative
        : tone === 'warning'
          ? colors.warning
          : colors.muted;
}

/**
 * One month of a friend's EMI, the same on both sides: which month and how
 * much, where it stands, what happened around it, and what can be done.
 */
export function EMIDueRow({
  label,
  amount,
  line,
  tone,
  detail,
  sum,
  onUndo,
  undoing = false,
  highlighted = false,
  children,
  testID,
}: {
  /** "EMI 2 of 6" */
  label: string;
  amount: number;
  line: string;
  tone: EMIDueTone;
  detail?: string | null;
  /** "₹10,000 − ₹1,500 Watch = ₹8,500": a month adjusted against another EMI. */
  sum?: string | null;
  /** Undo that adjustment. */
  onUndo?: () => void;
  undoing?: boolean;
  /** The month a notification was about. */
  highlighted?: boolean;
  /** The row's buttons. */
  children?: ReactNode;
  testID?: string;
}) {
  const { colors } = useThemeTokens();
  const toneColor = useEMIToneColor();
  return (
    <View
      testID={testID}
      accessibilityLabel={[label, formatMoney(amount), sum, line].filter(Boolean).join(', ')}
      style={[
        styles.row,
        {
          backgroundColor: colors.card,
          borderColor: highlighted ? colors.accent : colors.border,
          borderWidth: highlighted ? 1.5 : 1,
        },
      ]}>
      <View style={styles.head}>
        <ThemedText style={[styles.label, { color: colors.text }]}>{label}</ThemedText>
        <ThemedText style={[styles.label, { color: colors.text }]}>{formatMoney(amount)}</ThemedText>
      </View>
      {sum ? (
        <View style={styles.sum}>
          <ThemedText style={[styles.sumText, { color: colors.text }]}>{sum}</ThemedText>
          {onUndo ? (
            <PressableView
              accessibilityRole="button"
              accessibilityLabel={`Undo this month's adjustment, ${label}`}
              disabled={undoing}
              hitSlop={12}
              onPress={onUndo}
              style={{ opacity: undoing ? 0.5 : 1 }}
              pressedStyle={{ opacity: 0.6 }}>
              <ThemedText style={[styles.sumText, { color: colors.accentText }]}>Undo this month</ThemedText>
            </PressableView>
          ) : null}
        </View>
      ) : null}
      <ThemedText style={[styles.line, { color: toneColor(tone) }]}>{line}</ThemedText>
      {detail ? (
        <ThemedText style={[styles.detail, { color: colors.muted }]}>{detail}</ThemedText>
      ) : null}
      {children ? <View style={styles.actions}>{children}</View> : null}
    </View>
  );
}

type GlyphName = keyof typeof MaterialCommunityIcons.glyphMap;

/** A row's button. 44 tall, so two fit side by side and neither is a small target. */
export function EMIActionButton({
  label,
  icon,
  kind = 'outline',
  busy = false,
  disabled = false,
  onPress,
  accessibilityLabel,
  testID,
}: {
  label: string;
  icon?: GlyphName;
  /** `primary` is the one thing the row is asking for. */
  kind?: 'primary' | 'outline' | 'deny';
  busy?: boolean;
  disabled?: boolean;
  onPress: () => void;
  accessibilityLabel?: string;
  testID?: string;
}) {
  const { colors } = useThemeTokens();
  const primary = kind === 'primary';
  const ink = primary ? colors.onAccent : kind === 'deny' ? colors.negative : colors.text;
  return (
    <PressableView
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: disabled || busy, busy }}
      disabled={disabled || busy}
      onPress={onPress}
      pressedStyle={{ opacity: 0.75 }}
      style={[
        styles.button,
        {
          backgroundColor: primary ? colors.accent : 'transparent',
          borderColor: primary ? colors.accent : colors.borderStrong,
          opacity: disabled ? 0.5 : 1,
        },
      ]}>
      {busy ? (
        <ActivityIndicator color={ink} />
      ) : (
        <>
          {icon ? <MaterialCommunityIcons name={icon} size={17} color={ink} /> : null}
          <ThemedText numberOfLines={1} style={[styles.buttonLabel, { color: ink }]}>
            {label}
          </ThemedText>
        </>
      )}
    </PressableView>
  );
}

const styles = StyleSheet.create({
  row: {
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  label: {
    fontFamily: Fonts.title,
    fontSize: 15,
    lineHeight: 20,
  },
  line: {
    marginTop: 4,
    fontFamily: Fonts.title,
    fontSize: 13,
    lineHeight: 18,
  },
  sum: { marginTop: 4, flexDirection: 'row', flexWrap: 'wrap', columnGap: 12, rowGap: 6 },
  sumText: { fontFamily: Fonts.title, fontSize: 13, lineHeight: 18 },
  detail: {
    marginTop: 2,
    fontFamily: Fonts.body,
    fontSize: 12,
    lineHeight: 17,
  },
  actions: {
    marginTop: 12,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  button: {
    flexGrow: 1,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 14,
    borderRadius: 22,
    borderWidth: 1,
  },
  buttonLabel: {
    fontFamily: Fonts.title,
    fontSize: 13,
    lineHeight: 18,
  },
});
