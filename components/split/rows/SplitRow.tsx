import { MaterialCommunityIcons } from '@expo/vector-icons';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { GroupAvatar } from '@/components/split/GroupAvatar';
import { ThemedText } from '@/components/themed-text';
import { LineIcon, type LineIconName } from '@/components/ui/LineIcon';
import { PressableView } from '@/components/ui/PressableView';
import { type CategoryTintName } from '@/constants/theme';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { getMonogram } from '@/lib/monogram';

export type SplitRowTone = 'muted' | 'default' | 'negative' | 'warning' | 'positive';

type SplitRowProps = {
  /** The 40 picture on the left: a person, a group, a tile. */
  leading: ReactNode;
  title: string;
  /** The quiet line under the title: words, or a line with a coloured part in it. */
  meta?: ReactNode;
  /** How many lines a worded `meta` may wrap to. */
  metaLines?: number;
  /** Top right, in ink: the money. */
  amount?: string;
  /** Under the amount, in its tone: which way the money goes. */
  status?: string;
  statusTone?: SplitRowTone;
  /** A tag at the row's end, inside what is pressed. */
  trailing?: ReactNode;
  /** A chevron at the very end; up or down when the row opens more rows under itself. */
  chevron?: boolean;
  expanded?: boolean;
  /** A control at the row's end, outside what is pressed: the row's one button. */
  accessory?: ReactNode;
  /** Under the two lines: the button, when large text leaves it no room beside the name. */
  children?: ReactNode;
  /** 64 for a friend or a group, 62 for a line of activity or an EMI. */
  minHeight?: number;
  onPress?: () => void;
  onLongPress?: () => void;
  testID?: string;
  accessibilityLabel?: string;
};

/**
 * A row of a card on the Splits tab (boards R33-Splits-Tab, R42-New): the
 * shared list row's shape, with the things these rows are drawn with that it
 * cannot hold yet: a 62 or 64 height, a coloured part in the quiet line, a tag
 * or a button at the end. No shadow and no fill: the card holding the rows
 * carries both.
 */
export function SplitRow({
  leading,
  title,
  meta,
  metaLines = 1,
  amount,
  status,
  statusTone = 'muted',
  trailing,
  chevron = false,
  expanded,
  accessory,
  children,
  minHeight = 64,
  onPress,
  onLongPress,
  testID,
  accessibilityLabel,
}: SplitRowProps) {
  const { colors } = useThemeTokens();
  const statusColor =
    statusTone === 'positive'
      ? colors.positive
      : statusTone === 'negative'
        ? colors.negative
        : statusTone === 'warning'
          ? colors.warning
          : statusTone === 'default'
            ? colors.text
            : colors.muted;

  const body = (
    <>
      {leading}
      <View style={styles.text}>
        <ThemedText numberOfLines={1} variant="rowTitle">
          {title}
        </ThemedText>
        {typeof meta !== 'string' ? (
          meta
        ) : meta ? (
          <ThemedText tone="muted" numberOfLines={metaLines} variant="rowSub">
            {meta}
          </ThemedText>
        ) : null}
        {children}
      </View>
      {amount || status ? (
        <View style={styles.figure}>
          {amount ? (
            <ThemedText numberOfLines={1} variant="amount" style={styles.amount}>
              {amount}
            </ThemedText>
          ) : null}
          {status ? (
            <ThemedText numberOfLines={1} style={[styles.status, { color: statusColor }]}>
              {status}
            </ThemedText>
          ) : null}
        </View>
      ) : null}
      {trailing}
      {chevron ? (
        <LineIcon
          name={expanded === undefined ? 'chev' : expanded ? 'chevu' : 'chevd'}
          size={18}
          color={colors.muted}
        />
      ) : null}
    </>
  );

  const rowStyle = [styles.row, { minHeight }, accessory ? styles.rowBeforeAccessory : null];
  const target = onPress ? (
    <PressableView
      testID={testID}
      accessibilityRole="button"
      accessibilityState={expanded === undefined ? undefined : { expanded }}
      accessibilityLabel={accessibilityLabel ?? [title, amount, status].filter(Boolean).join(', ')}
      onPress={onPress}
      onLongPress={onLongPress}
      style={rowStyle}
      pressedStyle={styles.pressed}>
      {body}
    </PressableView>
  ) : (
    <View testID={testID} accessibilityLabel={accessibilityLabel} style={rowStyle}>
      {body}
    </View>
  );

  if (!accessory) return target;
  return (
    <View style={styles.withAccessory}>
      {target}
      {accessory}
    </View>
  );
}

/**
 * The tints a person's initials are drawn on. The boards give each person a
 * colour of their own; the app keeps none per friend, so the name picks one of
 * these four and keeps it wherever that name is drawn. The warm yellow is left
 * out: it is the user's own, on Profile.
 */
const PERSON_TINTS: readonly CategoryTintName[] = ['move', 'shop', 'bills', 'fun'];

export const personTint = (name: string): CategoryTintName => {
  let sum = 0;
  for (const letter of name.trim().toLowerCase()) sum += letter.codePointAt(0) ?? 0;
  return PERSON_TINTS[sum % PERSON_TINTS.length];
};

/** A person on a row: their initials on their tint, round. */
export function SplitPersonLead({ name }: { name: string }) {
  const { tints } = useThemeTokens();
  const [fill, ink] = tints[personTint(name)];
  return (
    <View style={[styles.lead, styles.person, { backgroundColor: fill }]}>
      <ThemedText maxFontSizeMultiplier={1.2} style={[styles.initials, { color: ink }]}>
        {getMonogram(name, '?')}
      </ThemedText>
    </View>
  );
}

/** The drawn icon for a group's kind, where the drawings have one for it. */
const KIND_LINE_ICONS: Partial<Record<keyof typeof MaterialCommunityIcons.glyphMap, LineIconName>> = {
  airplane: 'plane',
  'home-outline': 'home',
  'heart-outline': 'heart',
  'format-list-bulleted': 'list',
  'party-popper': 'party',
  'silverware-fork-knife': 'food',
  'gift-outline': 'gift',
  'account-group-outline': 'users',
  'office-building-outline': 'building',
  'cart-outline': 'cart',
  'car-outline': 'car',
  'star-outline': 'star',
};

/**
 * A group on a row: its photo when it has one, else its kind on a tinted
 * rounded square, so a group never looks like a person. Home sits on the teal
 * tint and everything else on the warm one, as the two drawn groups do.
 */
export function SplitGroupLead({
  icon,
  photoUri,
}: {
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
  photoUri?: string | null;
}) {
  const { tints } = useThemeTokens();
  if (photoUri) return <GroupAvatar icon={icon} photoUri={photoUri} size={40} radius={12} />;
  const tint: CategoryTintName = icon === 'home-outline' ? 'bills' : 'goal';
  const [fill, ink] = tints[tint];
  const lineIcon = KIND_LINE_ICONS[icon];
  return (
    <View style={[styles.lead, styles.group, { backgroundColor: fill }]}>
      {lineIcon ? (
        <LineIcon name={lineIcon} size={20} color={ink} strokeWidth={1.9} />
      ) : (
        <MaterialCommunityIcons name={icon} size={20} color={ink} />
      )}
    </View>
  );
}

/** A round tinted tile with a drawn icon: an EMI, a line of activity with nobody to show. */
export function SplitTileLead({ icon, tint }: { icon: LineIconName; tint: CategoryTintName }) {
  const { tints } = useThemeTokens();
  const [fill, ink] = tints[tint];
  return (
    <View style={[styles.lead, styles.person, { backgroundColor: fill }]}>
      <LineIcon name={icon} size={19} color={ink} strokeWidth={1.9} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  // Beside its button the row takes the width that is left, and gives up its
  // own right edge: the button keeps the 14 from the card's.
  rowBeforeAccessory: {
    flex: 1,
    minWidth: 0,
    paddingRight: 12,
  },
  withAccessory: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingRight: 14,
  },
  text: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  figure: {
    flexShrink: 0,
    alignItems: 'flex-end',
  },
  amount: {
    fontVariant: ['tabular-nums'],
  },
  status: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
  },
  lead: {
    width: 40,
    height: 40,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  person: {
    borderRadius: 20,
  },
  group: {
    borderRadius: 12,
  },
  initials: {
    fontSize: 14,
    lineHeight: 18,
    fontWeight: '800',
  },
  pressed: {
    opacity: 0.7,
  },
});
