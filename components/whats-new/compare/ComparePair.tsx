import type { ComponentType, ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import type { WhatsNewCompare } from '@/lib/whats-new/types';

import { PREVIEW_LAYOUT_WIDTH } from '../previews/PreviewFrame';
import { HomeBefore, HomeNow } from './HomeCompare';
import { InsightsBefore, InsightsNow } from './InsightsCompare';
import { PopupsBefore, PopupsNow } from './PopupsCompare';

/** Each before/after pair, by the key a release names. */
export const COMPARES: Record<WhatsNewCompare, { before: ComponentType; now: ComponentType }> = {
  home: { before: HomeBefore, now: HomeNow },
  insights: { before: InsightsBefore, now: InsightsNow },
  popups: { before: PopupsBefore, now: PopupsNow },
};

const SCALE = 0.46;
const BORDER = 4;
const FRAME_WIDTH = Math.round(PREVIEW_LAYOUT_WIDTH * SCALE) + BORDER * 2;

function MiniPhone({ label, strong, children }: { label: string; strong?: boolean; children: ReactNode }) {
  const { colors, mode } = useThemeTokens();
  return (
    <View style={styles.column}>
      <View style={[styles.pill, { backgroundColor: strong ? colors.text : colors.card }]}>
        <ThemedText style={[styles.pillText, { color: strong ? colors.background : colors.text }]}>{label}</ThemedText>
      </View>
      <View
        style={[
          styles.frame,
          { borderColor: mode === 'dark' ? '#000000' : colors.text, backgroundColor: colors.background },
        ]}>
        <View style={styles.screen}>{children}</View>
      </View>
    </View>
  );
}

/**
 * A "New look" card's picture (C13, board R22-WhatsNew): the old screen and the
 * new one side by side, as two phone tops in a tinted band. Touches are off and
 * screen readers skip it: the card's title and text say what changed.
 */
export function ComparePair({ compare }: { compare: WhatsNewCompare }) {
  const { colors } = useThemeTokens();
  const { before: Before, now: Now } = COMPARES[compare];
  return (
    <View
      testID={`whats-new-compare-${compare}`}
      style={[styles.band, { backgroundColor: colors.secondary }]}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants">
      <MiniPhone label="Before">
        <Before />
      </MiniPhone>
      <MiniPhone label="Now" strong>
        <Now />
      </MiniPhone>
    </View>
  );
}

const styles = StyleSheet.create({
  band: {
    height: 236,
    paddingTop: 12,
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 12,
    overflow: 'hidden',
  },
  column: { alignItems: 'center', gap: 8 },
  pill: { height: 24, paddingHorizontal: 12, borderRadius: 12, justifyContent: 'center' },
  pillText: { fontSize: 12, lineHeight: 16, fontWeight: '700' },
  frame: {
    width: FRAME_WIDTH,
    height: 200,
    borderWidth: BORDER,
    borderBottomWidth: 0,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    overflow: 'hidden',
  },
  screen: {
    width: PREVIEW_LAYOUT_WIDTH,
    transform: [{ scale: SCALE }],
    transformOrigin: 'top left',
  },
});
