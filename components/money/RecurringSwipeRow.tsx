import { MaterialCommunityIcons } from '@expo/vector-icons';
import type { ReactNode } from 'react';
import { useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { interpolate, runOnJS, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';

import { ThemedText } from '@/components/themed-text';
import { useMotion } from '@/hooks/use-motion';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { haptics } from '@/lib/haptics';

/** How far a row must travel before letting go opens its sheet. */
export const SWIPE_COMMIT_DISTANCE = 84;
const RESISTANCE = 0.25;
const MAX_TRAVEL = 120;
/** How long after a swipe a tap on the row is taken as part of it. */
const PRESS_QUIET_MS = 400;

/**
 * Keeps a swipe from also counting as a tap. Only a drag that took over (the
 * pan's onStart) counts: the pan finalizes after every touch, a plain tap
 * included, so stamping the time there would swallow ordinary taps.
 */
export function createPressGuard(clock: () => number = () => Date.now()) {
  let swiping = false;
  let swipedAt = Number.NEGATIVE_INFINITY;
  return {
    /** The drag took over the touch. */
    grab: () => {
      swiping = true;
    },
    /** The touch ended, whether or not it became a drag. */
    release: () => {
      if (swiping) swipedAt = clock();
      swiping = false;
    },
    guard:
      (action: () => void) =>
      (): void => {
        if (swiping || clock() - swipedAt < PRESS_QUIET_MS) return;
        action();
      },
  };
}

/**
 * Which sheet a finished drag opens, or null when it falls short. Rightward
 * travel is positive. Kept separate from the gesture so it can be tested.
 */
export function swipeOutcome(translationX: number, canMarkPaid: boolean): 'markPaid' | 'actions' | null {
  'worklet';
  if (translationX >= SWIPE_COMMIT_DISTANCE && canMarkPaid) return 'markPaid';
  if (translationX <= -SWIPE_COMMIT_DISTANCE) return 'actions';
  return null;
}

/**
 * P75: a recurring row you can swipe. Right opens Mark paid, left opens the
 * row's actions. Both only open the sheet a tap would reach, so nothing is
 * logged until it is confirmed there, and the row springs back either way.
 *
 * Same gesture contract as `SwipeActionRow`: horizontal intent wins at 12px,
 * vertical intent yields to the list at 12px.
 *
 * `children` gets `guardPress`: wrap the row's own tap in it, so letting go of
 * a swipe is never also read as a tap (on web the press has already begun
 * when the drag takes over, and fires on release).
 */
export function RecurringSwipeRow({
  markPaidLabel,
  canMarkPaid,
  onMarkPaid,
  onActions,
  children,
}: {
  /** "Mark paid", or "Mark received" for income. */
  markPaidLabel: string;
  /** Only active items can be marked; a cancelled one swipes left only. */
  canMarkPaid: boolean;
  onMarkPaid: () => void;
  onActions: () => void;
  children: (guardPress: (action: () => void) => () => void) => ReactNode;
}) {
  const { colors } = useThemeTokens();
  const motion = useMotion();
  const travel = useSharedValue(0);
  const pressGuard = useRef<ReturnType<typeof createPressGuard> | null>(null);
  if (!pressGuard.current) pressGuard.current = createPressGuard();
  const { grab, release, guard: guardPress } = pressGuard.current;

  const settle = (outcome: 'markPaid' | 'actions' | null) => {
    if (outcome === 'markPaid') onMarkPaid();
    if (outcome === 'actions') onActions();
  };

  const pan = Gesture.Pan()
    .activeOffsetX([-12, 12])
    .failOffsetY([-12, 12])
    .onStart(() => {
      runOnJS(grab)();
    })
    .onUpdate((event) => {
      let next = event.translationX;
      if (next > 0 && !canMarkPaid) next *= RESISTANCE;
      if (Math.abs(next) > SWIPE_COMMIT_DISTANCE) {
        const over = Math.abs(next) - SWIPE_COMMIT_DISTANCE;
        next = Math.sign(next) * Math.min(MAX_TRAVEL, SWIPE_COMMIT_DISTANCE + over * RESISTANCE);
      }
      travel.value = next;
    })
    .onEnd((event) => {
      const outcome = swipeOutcome(event.translationX, canMarkPaid);
      travel.value = motion.springTo(0);
      if (outcome) {
        runOnJS(haptics.select)();
        runOnJS(settle)(outcome);
      }
    })
    .onFinalize(() => {
      runOnJS(release)();
    });

  const frontStyle = useAnimatedStyle(() => ({ transform: [{ translateX: travel.value }] }));
  const leadingStyle = useAnimatedStyle(() => ({
    opacity: interpolate(travel.value, [0, SWIPE_COMMIT_DISTANCE], [0, 1], 'clamp'),
  }));
  const trailingStyle = useAnimatedStyle(() => ({
    opacity: interpolate(travel.value, [0, -SWIPE_COMMIT_DISTANCE], [0, 1], 'clamp'),
  }));

  return (
    <GestureDetector gesture={pan}>
      <View style={styles.stage}>
        {canMarkPaid ? (
          <Animated.View
            pointerEvents="none"
            style={[styles.underlay, styles.leading, { backgroundColor: colors.accent }, leadingStyle]}>
            <MaterialCommunityIcons name="check-circle-outline" size={20} color={colors.onAccent} />
            <ThemedText variant="micro" style={{ color: colors.onAccent }}>
              {markPaidLabel}
            </ThemedText>
          </Animated.View>
        ) : null}
        <Animated.View
          pointerEvents="none"
          style={[styles.underlay, styles.trailing, { backgroundColor: colors.secondary }, trailingStyle]}>
          <MaterialCommunityIcons name="dots-horizontal" size={20} color={colors.text} />
          <ThemedText variant="micro" style={{ color: colors.text }}>
            Actions
          </ThemedText>
        </Animated.View>
        <Animated.View style={[{ backgroundColor: colors.card }, frontStyle]}>{children(guardPress)}</Animated.View>
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  stage: {
    position: 'relative',
    overflow: 'hidden',
  },
  underlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 20,
  },
  leading: {
    justifyContent: 'flex-start',
  },
  trailing: {
    justifyContent: 'flex-end',
  },
});
