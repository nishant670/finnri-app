import type { ReactNode } from 'react';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  interpolate,
  runOnJS,
  useAnimatedReaction,
  useAnimatedStyle,
  useReducedMotion,
  type SharedValue,
} from 'react-native-reanimated';

import { ThemedText } from '@/components/themed-text';
import { LineIcon } from '@/components/ui/LineIcon';
import { PressableView } from '@/components/ui/PressableView';
import { useThemeTokens } from '@/hooks/use-theme-tokens';

/**
 * The capture card, shrinking to a bar as the feed scrolls under it.
 *
 * The mic card never changed size, so on an 812dp screen it and the header
 * owned the first viewport outright and the feed started below the fold —
 * permanently, no matter how far you scrolled. This gives that space back
 * after the first flick without moving capture off the screen: at rest it is
 * the full card, and collapsed it is a 60dp bar with the mic still on it
 * (visual refresh, board R25-A-Home-Scrolled).
 *
 * ## Why the collapse distance is not the 120px the backlog asked for
 *
 * The header block is pinned above a scroll view whose frame never changes, so
 * the feed scrolls 1:1 with the finger while this block shrinks. For the top of
 * the feed to stay glued to the bottom of the shrinking card, the card has to
 * lose exactly one pixel of height per pixel scrolled — so the scroll range
 * *is* the collapse distance (the card's height − 60).
 *
 * Collapsing over a shorter 120px would run the card up faster than the content
 * beneath it, opening a gap between the bar and the first row that then closes
 * again as you kept scrolling. Same class of correction as S5: the stated
 * number described the intent, not a mechanism that works.
 *
 * ## Nothing behind it
 *
 * The card and the bar float: the tinted block shows above them and the feed
 * passes below. The region that clips the collapse is therefore see-through,
 * lets touches through where it is empty, and is a little taller than what it
 * holds, so the soft shadow under the card is not cut off by the clip.
 */

/** Height of the collapsed bar, as drawn. */
export const CAPTURE_PILL_HEIGHT = 60;

/** Horizontal inset, matching the capture card's own `marginHorizontal: 16`. */
const CAPTURE_INSET = 16;

/** The bar is fully formed before the card is completely gone. */
const CROSSFADE_END = 0.55;

/** The gap between the month and the card, as drawn. It belongs to this region so the shadow has room above too. */
const TOP_GAP = 14;

/** See-through room under the card, inside the clip, for its shadow. */
const SHADOW_ROOM = 28;

/**
 * What the whole capture region shrinks to: the gap above and the bar.
 *
 * Exported because the screen has to guarantee the collapse can *finish*: the
 * scroll range it needs is the expanded height minus this, and a feed shorter
 * than that strands the crossfade half-done. See `app/(tabs)/index.tsx`.
 */
export const CAPTURE_COLLAPSED_HEIGHT = TOP_GAP + CAPTURE_PILL_HEIGHT;

type CollapsibleCaptureProps = {
  scrollY: SharedValue<number>;
  /** The full capture card plus anything that should collapse away with it. */
  children: ReactNode;
  /** Expand back to the card and put the cursor in the text field. */
  onExpand: () => void;
  /** Start or stop recording straight from the bar. */
  onMicPress: () => void;
  /**
   * Open manual entry from the bar (P11). The floating + is gone, so the bar
   * that stays on screen while scrolling carries both ways in.
   */
  onAddPress?: () => void;
  /** Scan a bill from the bar (cleaner screens, 17 Dec): the card's third way in. */
  onScanPress?: () => void;
  isRecording: boolean;
  /**
   * Held open regardless of scroll — while recording, or with a draft or a
   * finished recording in hand, collapsing the card would hide controls the
   * user is in the middle of using. Home also locks it on a feed too short to
   * be worth reclaiming space from; see `MIN_ENTRIES_FOR_COLLAPSE` there.
   */
  locked?: boolean;
  /**
   * Reports the expanded height (the gap above and the card) so the list can
   * pad itself to match.
   */
  onExpandedHeightChange: (height: number) => void;
};

export function CollapsibleCapture({
  scrollY,
  children,
  onExpand,
  onMicPress,
  onAddPress,
  onScanPress,
  isRecording,
  locked = false,
  onExpandedHeightChange,
}: CollapsibleCaptureProps) {
  const { colors, shadows } = useThemeTokens();
  const reducedMotion = useReducedMotion();
  /** The card's own height, without the gap above or the room below. */
  const [cardHeight, setCardHeight] = useState(0);
  const [pillActive, setPillActive] = useState(false);

  // Reduced motion keeps the card open. A scroll-linked resize is finger-driven
  // rather than autonomous, but it is still a large moving surface, and the
  // honest degrade is no movement at all — the screen simply behaves the way it
  // did before this component existed.
  const collapsible = !reducedMotion && !locked && cardHeight > CAPTURE_PILL_HEIGHT;
  const collapseDistance = collapsible ? cardHeight - CAPTURE_PILL_HEIGHT : 0;

  const containerStyle = useAnimatedStyle(() => {
    if (!collapsible) {
      return { height: cardHeight ? TOP_GAP + cardHeight + SHADOW_ROOM : undefined };
    }
    return {
      height:
        TOP_GAP +
        SHADOW_ROOM +
        interpolate(scrollY.value, [0, collapseDistance], [cardHeight, CAPTURE_PILL_HEIGHT], 'clamp'),
    };
  });

  const cardStyle = useAnimatedStyle(() => {
    if (!collapsible) return { opacity: 1 };
    const progress = interpolate(scrollY.value, [0, collapseDistance], [0, 1], 'clamp');
    return { opacity: interpolate(progress, [0, CROSSFADE_END], [1, 0], 'clamp') };
  });

  const pillStyle = useAnimatedStyle(() => {
    if (!collapsible) return { opacity: 0 };
    const progress = interpolate(scrollY.value, [0, collapseDistance], [0, 1], 'clamp');
    return { opacity: interpolate(progress, [CROSSFADE_END, 1], [0, 1], 'clamp') };
  });

  /**
   * Which of the two faces is the one you can touch.
   *
   * This has to be React state, not a value returned from `useAnimatedStyle`.
   * `pointerEvents` is not an animatable property: Reanimated applies whatever
   * the style evaluates to on the first pass and never updates it again, so a
   * pill that started life untouchable stayed untouchable and every tap on it
   * did nothing. One state change per threshold crossing is cheap and, unlike
   * the animated-style version, actually happens.
   */
  useAnimatedReaction(
    () => collapsible && scrollY.value >= collapseDistance * CROSSFADE_END,
    (collapsed, previous) => {
      if (collapsed !== previous) runOnJS(setPillActive)(collapsed);
    },
    [collapsible, collapseDistance]
  );

  return (
    <Animated.View pointerEvents="box-none" style={[styles.clip, containerStyle]}>
      {/* The card is measured where it sits. Its height changes with state —
          the text field opening, "Listening…" appearing — and a constant here
          would be wrong for every state but one. */}
      <Animated.View
        style={[styles.card, cardStyle]}
        pointerEvents={pillActive ? 'none' : 'auto'}
        onLayout={(event) => {
          const height = Math.round(event.nativeEvent.layout.height);
          if (height > 0 && height !== cardHeight) {
            setCardHeight(height);
            onExpandedHeightChange(TOP_GAP + height);
          }
        }}>
        {children}
      </Animated.View>

      <Animated.View style={[styles.bar, pillStyle]} pointerEvents={pillActive ? 'auto' : 'none'}>
        {/* The label, camera, +, and mic are siblings: a button inside a button is
            invalid on web and confuses screen readers. */}
        <View
          style={[
            styles.pill,
            { backgroundColor: colors.card, borderColor: colors.edge },
            shadows.lifted,
          ]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Expand capture and write an expense"
            onPress={onExpand}
            style={styles.pillLabelTarget}>
            <ThemedText tone="muted" numberOfLines={1} style={styles.pillLabel}>
              {isRecording ? 'Listening…' : 'Log an expense'}
            </ThemedText>
          </Pressable>
          {onScanPress && !isRecording ? (
            <PressableView
              testID="capture-bar-scan"
              accessibilityRole="button"
              accessibilityLabel="Scan a bill"
              onPress={onScanPress}
              style={styles.pillButton}
              pressedStyle={styles.pressed}>
              <LineIcon name="camera" size={21} color={colors.text} />
            </PressableView>
          ) : null}
          {onAddPress && !isRecording ? (
            <PressableView
              accessibilityRole="button"
              accessibilityLabel="Add manually"
              onPress={onAddPress}
              style={styles.pillButton}
              pressedStyle={styles.pressed}>
              <LineIcon name="plus" size={21} color={colors.text} />
            </PressableView>
          ) : null}
          <View style={styles.pillMicSlot}>
            <View pointerEvents="none" style={[styles.pillMicHalo, { backgroundColor: colors.halo }]} />
            <PressableView
              accessibilityRole="button"
              accessibilityLabel={isRecording ? 'Stop recording' : 'Start recording'}
              onPress={onMicPress}
              style={[styles.pillButton, { backgroundColor: colors.accent }]}
              pressedStyle={styles.pressed}>
              {isRecording ? (
                <View style={[styles.stop, { backgroundColor: colors.onAccent }]} />
              ) : (
                <LineIcon name="mic" size={21} color={colors.onAccent} strokeWidth={2.1} />
              )}
            </PressableView>
          </View>
        </View>
      </Animated.View>
    </Animated.View>
  );
}

/**
 * Board R25-A-Home-Scrolled: a 60dp bar in the card's colour on the lifted
 * shadow; the camera and the + with no ring of their own, and the mic as a
 * 44dp accent circle in its halo at the end.
 */
const styles = StyleSheet.create({
  clip: {
    overflow: 'hidden',
  },
  card: {
    marginTop: TOP_GAP,
  },
  bar: {
    position: 'absolute',
    left: CAPTURE_INSET,
    right: CAPTURE_INSET,
    bottom: SHADOW_ROOM,
    height: CAPTURE_PILL_HEIGHT,
  },
  pill: {
    height: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingLeft: 4,
    paddingRight: 8,
    borderRadius: CAPTURE_PILL_HEIGHT / 2,
    borderWidth: 1,
  },
  pillLabelTarget: {
    flex: 1,
    alignSelf: 'stretch',
    justifyContent: 'center',
    paddingLeft: 18,
  },
  pillLabel: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '500',
  },
  pillButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillMicSlot: {
    width: 44,
    height: 44,
    marginLeft: 6,
  },
  /** The mic's ring: 5 wider than the button all round, and not part of its layout. */
  pillMicHalo: {
    position: 'absolute',
    top: -5,
    left: -5,
    right: -5,
    bottom: -5,
    borderRadius: 27,
  },
  stop: {
    width: 14,
    height: 14,
    borderRadius: 4,
  },
  pressed: {
    opacity: 0.7,
  },
});
