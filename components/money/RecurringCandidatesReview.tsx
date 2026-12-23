import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';

import { RecurringCandidatesCard } from '@/components/money/RecurringCandidatesCard';
import { ThemedText } from '@/components/themed-text';
import { PressableView } from '@/components/ui/PressableView';
import { useScrollReveal } from '@/components/ui/RevealScrollView';
import { SCREEN_GUTTER } from '@/components/ui/theme-primitives';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { haptics } from '@/lib/haptics';
import type { DashboardRecurringCandidate } from '@/lib/insights';

const REVEAL_KEY = 'recurring-review';

/** How long a link here keeps following the card while the list above it is still loading in. */
const FOLLOW_MS = 4000;

/**
 * "2 payments look recurring · Review": one line, with the full card behind
 * it (cleaner screens, 23 Dec). The card used to stand open on every visit.
 */
export function RecurringCandidatesReview({
  candidates,
  open,
  onToggle,
  reveal: shouldReveal,
  onRevealed,
  onTracked,
  onDismissed,
}: {
  candidates: DashboardRecurringCandidate[];
  open: boolean;
  onToggle: () => void;
  /** A link opened the card: scroll to it, then call `onRevealed` so it happens once. */
  reveal: boolean;
  onRevealed: () => void;
  onTracked: (createdCount: number) => void;
  onDismissed: () => void;
}) {
  const { colors } = useThemeTokens();
  const reveal = useScrollReveal();
  const followUntil = useRef(0);

  useEffect(() => {
    if (!shouldReveal) return;
    followUntil.current = Date.now() + FOLLOW_MS;
    // If it was open and laid out already, no layout will follow to act on.
    reveal?.now(REVEAL_KEY);
    onRevealed();
  }, [onRevealed, reveal, shouldReveal]);

  const target = reveal?.target(REVEAL_KEY);
  const count = candidates.length;
  const title = count === 1 ? '1 payment looks recurring' : `${count} payments look recurring`;

  const toggle = () => {
    haptics.select();
    followUntil.current = 0;
    if (!open) reveal?.expect(REVEAL_KEY);
    onToggle();
  };

  return (
    <View
      {...target}
      onLayout={() => {
        if (Date.now() < followUntil.current) reveal?.expect(REVEAL_KEY);
        target?.onLayout();
      }}
      style={styles.wrap}>
      <PressableView
        testID="recurring-review-line"
        accessibilityRole="button"
        accessibilityLabel={`${title}. ${open ? 'Hide' : 'Review'}`}
        accessibilityState={{ expanded: open }}
        onPress={toggle}
        style={[styles.line, { backgroundColor: colors.card, borderColor: colors.border }]}
        pressedStyle={styles.pressed}>
        <MaterialCommunityIcons name="repeat-variant" size={18} color={colors.text} />
        <ThemedText style={[styles.title, { color: colors.text }]}>{title}</ThemedText>
        <ThemedText style={[styles.action, { color: colors.text }]}>{open ? 'Hide' : 'Review'}</ThemedText>
        <MaterialCommunityIcons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.text} />
      </PressableView>
      {open ? (
        <RecurringCandidatesCard candidates={candidates} onTracked={onTracked} onDismissed={onDismissed} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: 10,
    marginHorizontal: SCREEN_GUTTER,
  },
  line: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    paddingLeft: 14,
    paddingRight: 10,
    borderWidth: 1,
    borderRadius: 14,
  },
  title: {
    flex: 1,
    minWidth: 0,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '500',
  },
  action: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.7,
  },
});
