import { MaterialCommunityIcons } from '@expo/vector-icons';
import type { ReactNode } from 'react';
import {
  StyleSheet,
  TextInput,
  View,
  type AccessibilityState,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { Button, PrimaryButton } from '@/components/ui/Button';
import { LineIcon, type LineIconName } from '@/components/ui/LineIcon';
import { PressableView } from '@/components/ui/PressableView';
import { Segments } from '@/components/ui/Segments';
import { CARD_RADIUS, SCREEN_GUTTER } from '@/components/ui/theme-primitives';
import { Fonts } from '@/constants/theme';
import { useMotion } from '@/hooks/use-motion';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { getFriendlyErrorMessage } from '@/lib/api-error';


/** P23: one Balances list, people first and groups under them, then Activity. */
export type ActiveSection = 'balances' | 'activity';

export function SplitScreenFrame({
  embedded,
  backgroundColor,
  children,
}: {
  embedded: boolean;
  backgroundColor: string;
  children: ReactNode;
}) {
  if (embedded) {
    return <>{children}</>;
  }

  return (
    <SafeAreaView className="flex-1" edges={['top', 'left', 'right']} style={{ backgroundColor }}>
      {children}
    </SafeAreaView>
  );
}

export function SearchField({
  value,
  onChangeText,
  onClear,
}: {
  value: string;
  onChangeText: (value: string) => void;
  onClear: () => void;
}) {
  const { colors, shadows } = useThemeTokens();
  return (
    <View style={[styles.search, { backgroundColor: colors.card, borderColor: colors.edge }, shadows.raised]}>
      <LineIcon name="search" size={19} color={colors.muted} />
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder="Search groups, friends, activity"
        placeholderTextColor={colors.muted}
        autoCapitalize="none"
        // What was typed is bold; the hint stays quiet.
        style={[styles.searchInput, { color: colors.text, fontFamily: Fonts.body, fontWeight: value ? '700' : '500' }]}
      />
      {value ? (
        <PressableView
          accessibilityRole="button"
          accessibilityLabel="Clear search"
          onPress={onClear}
          style={styles.searchClear}
          pressedStyle={styles.pressed}>
          <LineIcon name="x" size={18} color={colors.muted} />
        </PressableView>
      ) : null}
    </View>
  );
}

export function SegmentedSections({
  activeSection,
  onChange,
  activityBadge = false,
}: {
  activeSection: ActiveSection;
  onChange: (section: ActiveSection) => void;
  /**
   * "Somebody else did something you have not seen", not "something happened".
   *
   * The distinction is the whole design of this dot. Activity records every
   * expense, friend and group the user has ever made themselves, so a dot fed
   * by the feed would light on the first launch and stay lit for the life of
   * the account — a permanent unread marker is the same as no marker. What
   * feeds it instead is the reader's unread *split notifications*, which are
   * only ever written about them by another member and which reading clears.
   */
  activityBadge?: boolean;
}) {
  return (
    <Segments
      active={activeSection}
      options={[
        { key: 'balances', label: 'Balances', testID: 'split-section-balances' },
        { key: 'activity', label: 'Activity', badge: activityBadge, testID: 'split-section-activity' },
      ]}
      onChange={onChange}
    />
  );
}

/**
 * A section's heading on the Splits tab (board R33-Splits-Tab): its name at
 * 16/800, and a link on the right where the section has one.
 */
export function SplitSectionHead({ title, accessory }: { title: string; accessory?: ReactNode }) {
  return (
    <View style={styles.sectionHead}>
      <ThemedText accessibilityRole="header" numberOfLines={1} variant="sectionTitle" style={styles.sectionTitle}>
        {title}
      </ThemedText>
      {accessory}
    </View>
  );
}

/**
 * A link in words, as the boards draw one: bold ink, a small drawn icon before
 * it or a chevron after it, and a 44 target.
 */
export function SplitTextLink({
  label,
  icon,
  chevron,
  active = false,
  onPress,
  testID,
  accessibilityLabel,
  accessibilityState,
}: {
  label: string;
  icon?: LineIconName;
  chevron?: LineIconName;
  /** A choice is set behind this link: it sits on the soft tint. */
  active?: boolean;
  onPress: () => void;
  testID?: string;
  accessibilityLabel?: string;
  accessibilityState?: AccessibilityState;
}) {
  const { colors } = useThemeTokens();
  return (
    <PressableView
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={accessibilityState}
      onPress={onPress}
      style={styles.link}
      pressedStyle={styles.pressed}>
      {/* The 44 target stays; the tint, when a choice is set, is the 36 pill inside it. */}
      <View style={[styles.linkInner, active && styles.linkActive, active && { backgroundColor: colors.soft }]}>
        {icon ? <LineIcon name={icon} size={17} color={colors.text} /> : null}
        <ThemedText style={styles.linkLabel}>{label}</ThemedText>
        {chevron ? <LineIcon name={chevron} size={16} color={colors.text} /> : null}
      </View>
    </PressableView>
  );
}

export function SettledHint({
  settledCount,
  onShowSettled,
  noun = 'group',
}: {
  settledCount: number;
  onShowSettled: () => void;
  /** What is hidden: Groups hides groups, Friends hides friends. */
  noun?: 'group' | 'friend';
}) {
  if (settledCount <= 0) return null;

  return (
    <View style={styles.settled}>
      <ThemedText tone="muted" style={styles.settledText}>
        {noun === 'friend' ? "Hiding friends you're settled up with." : 'Hiding groups that are settled up.'}
      </ThemedText>
      <SplitTextLink
        icon="eye"
        label={`Show ${settledCount} settled-up ${noun}${settledCount === 1 ? '' : 's'}`}
        onPress={onShowSettled}
      />
    </View>
  );
}

/** The balance filter, on the right of a section's heading. Tinted while one is set. */
export function BalanceFilterButton({ active, onPress }: { active: boolean; onPress: () => void }) {
  return (
    <SplitTextLink
      testID="split-balance-filter"
      icon="filter"
      label="Filter"
      active={active}
      accessibilityLabel="Filter split balances"
      accessibilityState={{ selected: active }}
      onPress={onPress}
    />
  );
}

/**
 * "New group" beside the Groups heading on Balances. With friends and groups
 * on one list, the header's button adds a friend, so a group needs its own way
 * in once the empty "Create your first group" card has gone.
 */
export function NewGroupButton({ onPress }: { onPress: () => void }) {
  return (
    <SplitTextLink
      testID="split-new-group"
      icon="plus"
      label="New group"
      accessibilityLabel="New group"
      onPress={onPress}
    />
  );
}

/**
 * One card holding a section's rows; each row draws its own divider. The
 * split screens that are not redrawn yet (a group's page) use this one, so it
 * keeps the look it had; the Splits tab uses `SplitRowsCard`.
 */
export function SplitListCard({ children }: { children: ReactNode }) {
  const theme = useThemeTokens().colors;
  return (
    <View style={[styles.listCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
      {children}
    </View>
  );
}

/**
 * The Splits tab's card of rows (board R33-Splits-Tab): raised, with a rule
 * between the rows (`SplitRowDivider`). The shadow is the card's: no row
 * carries one.
 */
export function SplitRowsCard({ children }: { children: ReactNode }) {
  const { colors, shadows } = useThemeTokens();
  return (
    <View style={[styles.rowsCard, { backgroundColor: colors.card, borderColor: colors.edge }, shadows.raised]}>
      {/* Clipped one view in, so the corners round the rows without cutting the card's own shadow. */}
      <View style={styles.rowsClip}>{children}</View>
    </View>
  );
}

/** The rule between two rows of a card: it starts past the row's tile and stops short of the edge. */
export function SplitRowDivider() {
  const { colors } = useThemeTokens();
  return <View style={[styles.rowDivider, { backgroundColor: colors.border }]} />;
}

/** A small tinted label at the end of a row: "Needs you". */
export function SplitTag({ label }: { label: string }) {
  const { colors } = useThemeTokens();
  return (
    <View style={[styles.tag, { backgroundColor: colors.warningSurface }]}>
      <ThemedText numberOfLines={1} style={[styles.tagLabel, { color: colors.warning }]}>
        {label}
      </ThemedText>
    </View>
  );
}

/**
 * A section with nothing in it: a tinted tile, what to do, and the one button
 * that does it. The split screens that are not redrawn yet (a group's page)
 * use this one, so it keeps the look it had; the Splits tab uses
 * `SplitDayOneCard`.
 */
export function SplitEmptyCard({
  icon,
  title,
  message,
  actionLabel,
  onAction,
}: {
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
  title: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  const theme = useThemeTokens().colors;
  return (
    <View style={[styles.emptyCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
      <View style={styles.emptyHead}>
        <View style={[styles.emptyTile, { backgroundColor: theme.selectedFill }]}>
          <MaterialCommunityIcons name={icon} size={22} color={theme.text} />
        </View>
        <View style={styles.emptyText}>
          <ThemedText style={[styles.emptyTitle, { color: theme.text }]}>{title}</ThemedText>
          <ThemedText tone="muted" style={styles.emptyMessage}>
            {message}
          </ThemedText>
        </View>
      </View>
      {actionLabel && onAction ? <PrimaryButton label={actionLabel} onPress={onAction} /> : null}
    </View>
  );
}

/**
 * A section of the Splits tab with nothing in it yet (board R33-Splits-Tab,
 * "Splits on day one"): a round tinted tile, what to do, and the one quiet
 * button that does it. No button where there is nothing to press.
 */
export function SplitDayOneCard({
  icon,
  title,
  message,
  actionLabel,
  onAction,
}: {
  icon: LineIconName;
  title: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  const { colors, shadows } = useThemeTokens();
  return (
    <View style={[styles.dayOneCard, { backgroundColor: colors.card, borderColor: colors.edge }, shadows.raised]}>
      <View style={styles.dayOneHead}>
        <View style={[styles.dayOneTile, { backgroundColor: colors.soft }]}>
          <LineIcon name={icon} size={21} color={colors.accentInk} strokeWidth={1.9} />
        </View>
        <View style={styles.emptyText}>
          <ThemedText style={styles.dayOneTitle}>{title}</ThemedText>
          <ThemedText tone="muted" style={styles.dayOneMessage}>
            {message}
          </ThemedText>
        </View>
      </View>
      {actionLabel && onAction ? (
        <Button variant="soft" height={44} icon="plus" label={actionLabel} onPress={onAction} />
      ) : null}
    </View>
  );
}

/**
 * A search or a filter that found nothing in a section (board R33-Splits-Tab,
 * "Searching"): two quiet lines under the section's heading, not a card.
 */
export function SplitNoMatch({ title, message }: { title: string; message: string }) {
  return (
    <View style={styles.noMatch}>
      <ThemedText tone="muted" style={styles.noMatchLine}>
        {title}
      </ThemedText>
      <ThemedText tone="muted" style={styles.noMatchLine}>
        {message}
      </ThemedText>
    </View>
  );
}

/**
 * Something on the Splits tab went wrong (board R33-Splits-Tab, "Things to
 * confirm"): a red-tinted notice with what happened, and a way to try again
 * where there is one. Said once, in the app's own words for the failure.
 */
export function SplitErrorNotice({
  title,
  message,
  onRetry,
  retryLabel = 'Retry',
  style,
  testID = 'error-banner',
}: {
  /** What did not happen ("Splits did not load"), over the reason. Without it the reason is the one line. */
  title?: string;
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const { colors } = useThemeTokens();
  const motion = useMotion();
  const text = getFriendlyErrorMessage(message, message);
  return (
    <Animated.View
      // Keyed on its words, so a second, different failure arrives again.
      key={text}
      testID={testID}
      accessibilityRole="alert"
      entering={motion.revealEntering()}
      style={[styles.notice, { backgroundColor: colors.negativeSurface }, style]}>
      <View style={[styles.noticeTile, { backgroundColor: colors.card, borderColor: colors.edge }]}>
        <LineIcon name="xc" size={19} color={colors.negative} strokeWidth={1.9} />
      </View>
      <View style={styles.noticeText}>
        <ThemedText style={styles.noticeTitle}>{title ?? text}</ThemedText>
        {title ? (
          <ThemedText tone="muted" style={styles.noticeSub}>
            {text}
          </ThemedText>
        ) : null}
      </View>
      {onRetry ? (
        <Button
          variant="raised"
          height={44}
          label={retryLabel}
          onPress={onRetry}
          style={styles.noticeAction}
        />
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  search: {
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 4,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderRadius: 18,
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    height: 48,
    paddingVertical: 0,
    fontSize: 15,
  },
  // A 44 target round the 18 cross, pulled back so the cross sits 14 from the edge.
  searchClear: {
    width: 44,
    height: 44,
    marginRight: -13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionHead: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 14,
    marginBottom: 2,
    marginHorizontal: SCREEN_GUTTER,
  },
  sectionTitle: {
    flexShrink: 1,
    letterSpacing: -0.1,
  },
  link: {
    minWidth: 44,
    minHeight: 44,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  linkInner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  linkActive: {
    minHeight: 36,
    paddingHorizontal: 12,
    borderRadius: 18,
  },
  linkLabel: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '800',
  },
  settled: {
    alignItems: 'center',
    marginTop: 10,
    marginHorizontal: SCREEN_GUTTER,
  },
  settledText: {
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '500',
    textAlign: 'center',
  },
  listCard: {
    marginHorizontal: SCREEN_GUTTER,
    borderWidth: 1,
    borderRadius: 16,
    overflow: 'hidden',
  },
  rowsCard: {
    marginHorizontal: SCREEN_GUTTER,
    borderWidth: 1,
    borderRadius: CARD_RADIUS,
  },
  rowsClip: {
    borderRadius: CARD_RADIUS - 1,
    overflow: 'hidden',
  },
  rowDivider: {
    height: 1,
    marginLeft: 66,
    marginRight: 16,
  },
  tag: {
    height: 26,
    flexShrink: 0,
    justifyContent: 'center',
    paddingHorizontal: 10,
    borderRadius: 13,
  },
  tagLabel: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
  },
  emptyCard: {
    gap: 16,
    marginHorizontal: SCREEN_GUTTER,
    padding: 16,
    borderWidth: 1,
    borderRadius: 16,
  },
  emptyHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  emptyTile: {
    width: 40,
    height: 40,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  emptyTitle: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '700',
  },
  emptyMessage: {
    fontSize: 13,
    lineHeight: 18,
  },
  dayOneCard: {
    gap: 12,
    marginHorizontal: SCREEN_GUTTER,
    padding: 14,
    borderWidth: 1,
    borderRadius: CARD_RADIUS,
  },
  dayOneHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  dayOneTile: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayOneTitle: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '800',
  },
  dayOneMessage: {
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '500',
  },
  noMatch: {
    marginHorizontal: 20,
  },
  noMatchLine: {
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '500',
  },
  notice: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: 20,
  },
  noticeTile: {
    width: 40,
    height: 40,
    borderWidth: 1,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  noticeText: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  noticeTitle: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '700',
  },
  noticeSub: {
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '500',
  },
  noticeAction: {
    flexShrink: 0,
    paddingLeft: 17,
    paddingRight: 17,
  },
  pressed: {
    opacity: 0.7,
  },
});
