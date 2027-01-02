import type { MaterialCommunityIcons } from '@expo/vector-icons';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { LineIcon } from '@/components/ui/LineIcon';
import { PressableView } from '@/components/ui/PressableView';
import { useThemeTokens } from '@/hooks/use-theme-tokens';

export type GetStartedStep = {
  key: 'log' | 'accounts' | 'budget' | 'lock';
  title: string;
  detail: string;
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
  done: boolean;
};

/**
 * The three set-up steps a new Home offers, in order (P5). Each is done when
 * the thing exists: an account other than cash, any budget, a PIN lock.
 */
export const getStartedSteps = ({
  hasAccount,
  hasBudget,
  hasLock,
  firstWeekLog,
}: {
  hasAccount: boolean;
  hasBudget: boolean;
  hasLock: boolean;
  /**
   * Day 1 of the first week (B3): "Log 3 entries", first, while the server
   * says that step is on. Absent otherwise.
   */
  firstWeekLog?: { logged: number; target: number } | null;
}): GetStartedStep[] => [
  ...(firstWeekLog
    ? [
        {
          key: 'log' as const,
          title: `Log ${firstWeekLog.target} entries (${Math.min(firstWeekLog.logged, firstWeekLog.target)}/${firstWeekLog.target})`,
          detail: 'Your first leak shows up on day 3',
          icon: 'pencil-plus-outline' as const,
          done: firstWeekLog.logged >= firstWeekLog.target,
        },
      ]
    : []),
  {
    key: 'accounts',
    title: 'Add your accounts',
    detail: 'Drafts pick the right bank or card',
    icon: 'bank-outline',
    done: hasAccount,
  },
  {
    key: 'budget',
    title: 'Set a monthly budget',
    detail: 'See what is left as you spend',
    icon: 'target',
    done: hasBudget,
  },
  {
    key: 'lock',
    title: 'Turn on app lock',
    detail: 'PIN or fingerprint to open Finnri',
    icon: 'lock-outline',
    done: hasLock,
  },
];

/**
 * "Get started" on an empty Home (P5; visual refresh, board R38-Home-States,
 * "Home, day one"): one raised card with its heading and "N of 4 done"
 * inside, then 60dp rows, each a round tick box, a title and what it gets
 * you, and a chevron. A finished step keeps its row with the box ticked, so
 * the count and the list agree.
 */
export function GetStartedCard({
  steps,
  onOpen,
  compact = false,
  onDismiss,
}: {
  steps: GetStartedStep[];
  onOpen: (step: GetStartedStep) => void;
  /**
   * One row instead of three (device feedback 2026-11-17). Once something is
   * logged, the full card pushed the first transactions off a phone screen;
   * the row says how far set-up has got and opens the steps on a tap.
   */
  compact?: boolean;
  /** Shows a close button on the compact row. */
  onDismiss?: () => void;
}) {
  const { colors, shadows } = useThemeTokens();
  const done = steps.filter((step) => step.done).length;
  const [expanded, setExpanded] = useState(false);
  const cardStyle = [styles.card, { backgroundColor: colors.card, borderColor: colors.edge }, shadows.raised];

  const stepRows = (ruledFirst: boolean) =>
    steps.map((step, index) => (
      <View key={step.key}>
        {ruledFirst || index > 0 ? (
          <View style={[styles.rule, { backgroundColor: colors.border }]} />
        ) : null}
        <PressableView
          accessibilityRole="button"
          accessibilityState={{ checked: step.done }}
          accessibilityLabel={`${step.title}${step.done ? ', done' : ''}`}
          onPress={() => onOpen(step)}
          style={styles.row}
          pressedStyle={styles.pressed}>
          {step.done ? (
            <View style={[styles.box, { backgroundColor: colors.accent }]}>
              <LineIcon name="check" size={16} color={colors.onAccent} strokeWidth={2.6} />
            </View>
          ) : (
            <View style={[styles.box, styles.boxOpen, { borderColor: colors.off }]} />
          )}
          <View style={styles.text}>
            <ThemedText
              numberOfLines={1}
              style={[styles.title, { color: step.done ? colors.muted : colors.text }]}>
              {step.title}
            </ThemedText>
            <ThemedText tone="muted" numberOfLines={1} style={styles.detail}>
              {step.detail}
            </ThemedText>
          </View>
          {step.done ? null : <LineIcon name="chev" size={18} color={colors.muted} />}
        </PressableView>
      </View>
    ));

  if (compact) {
    return (
      <View testID="get-started-compact" style={[cardStyle, styles.compactSection]}>
        <View style={styles.compactRow}>
          <PressableView
            testID="get-started-toggle"
            accessibilityRole="button"
            accessibilityState={{ expanded }}
            accessibilityLabel={`Finish setting up, ${done} of ${steps.length} done`}
            onPress={() => setExpanded((open) => !open)}
            style={styles.compactMain}
            pressedStyle={styles.pressed}>
            <View style={[styles.tile, { backgroundColor: colors.soft }]}>
              <LineIcon name="flag" size={19} color={colors.accentInk} strokeWidth={1.9} />
            </View>
            <View style={styles.compactText}>
              <ThemedText numberOfLines={1} style={[styles.compactTitle, { color: colors.text }]}>
                Finish setting up
              </ThemedText>
              <View style={[styles.progressTrack, { backgroundColor: colors.sunk }]}>
                <View
                  style={[
                    styles.progressFill,
                    {
                      width: `${Math.round((done / Math.max(steps.length, 1)) * 100)}%`,
                      backgroundColor: colors.accent,
                    },
                  ]}
                />
              </View>
              <ThemedText tone="muted" style={styles.detail}>
                {done} of {steps.length} done
              </ThemedText>
            </View>
            <LineIcon name={expanded ? 'chevu' : 'chevd'} size={20} color={colors.muted} />
          </PressableView>
          {onDismiss ? (
            <PressableView
              testID="get-started-dismiss"
              accessibilityRole="button"
              accessibilityLabel="Hide Finish setting up"
              onPress={onDismiss}
              style={styles.close}
              pressedStyle={styles.pressed}>
              <LineIcon name="x" size={18} color={colors.muted} />
            </PressableView>
          ) : null}
        </View>
        {expanded ? stepRows(true) : null}
      </View>
    );
  }

  return (
    <View style={[cardStyle, styles.section]}>
      <View style={styles.header}>
        <ThemedText
          accessibilityRole="header"
          variant="sectionTitle"
          style={[styles.heading, { color: colors.text }]}>
          Get started
        </ThemedText>
        <ThemedText tone="muted" style={styles.count}>
          {done} of {steps.length} done
        </ThemedText>
      </View>
      {stepRows(false)}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: 16,
    borderWidth: 1,
    borderRadius: 24,
    overflow: 'hidden',
  },
  section: {
    marginBottom: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'baseline',
    paddingTop: 14,
    paddingHorizontal: 16,
    paddingBottom: 4,
  },
  heading: {
    flex: 1,
  },
  count: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
  },
  compactSection: {
    marginBottom: 12,
  },
  compactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    paddingLeft: 14,
    paddingRight: 4,
  },
  compactMain: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  compactText: {
    flex: 1,
    minWidth: 0,
    gap: 6,
  },
  compactTitle: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '800',
  },
  progressTrack: {
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
  },
  progressFill: {
    height: 6,
    borderRadius: 3,
  },
  close: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  /** Starts under the words, not the tick box. */
  rule: {
    height: 1,
    marginLeft: 52,
    marginRight: 16,
  },
  row: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  box: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxOpen: {
    borderWidth: 2,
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
    gap: 1,
  },
  title: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
  },
  detail: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
  },
  pressed: {
    opacity: 0.7,
  },
});
