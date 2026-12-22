import { MaterialCommunityIcons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import { createPressGuard } from '@/components/money/RecurringSwipeRow';
import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/Button';
import { PressableView } from '@/components/ui/PressableView';
import { useMotion } from '@/hooks/use-motion';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { formatRelativeDay } from '@/lib/datetime';
import { haptics } from '@/lib/haptics';
import { formatMoneyOrMask, MASKED_AMOUNT_SPOKEN } from '@/lib/money';
import type { SubscriptionOccurrence } from '@/lib/subscriptions';

/** How far the card must travel before letting go confirms or opens Fix it. */
export const AUTOPAY_SWIPE_COMMIT = 96;
/** Set once the person has swiped a card, so the nudge and the hint stop. */
export const AUTOPAY_SWIPE_LEARNED_KEY = 'finnri_autopay_swipe_learned';
const NUDGE_TRAVEL = 28;
const NUDGE_DELAY_MS = 700;
const MAX_TILT_DEG = 6;

/**
 * What one autopay charge is, in words a person can check against their bank:
 * the name, the amount with its direction, and when and from where. With
 * `hideAmount` (stealth mode on Home) the amount is the mask, sign kept.
 */
export function describeAutopayCharge(item: SubscriptionOccurrence, hideAmount = false) {
  const entry = item.entry;
  const name = entry?.title?.trim() || item.subscription?.name?.trim() || 'Autopay payment';
  const isIncome = (entry?.type ?? item.subscription?.kind) === 'income';
  const amount = Number(entry?.amount ?? item.subscription?.amount ?? 0);
  const day = formatRelativeDay(entry?.date ?? item.due_date);
  const account = entry?.account?.name ?? item.subscription?.account?.name ?? null;
  const meta = [day, account ? (isIncome ? `to ${account}` : `from ${account}`) : null]
    .filter(Boolean)
    .join(' · ');
  return {
    name,
    isIncome,
    amountLabel: formatMoneyOrMask(isIncome ? amount : -amount, hideAmount, { sign: 'always' }),
    /** No sign, for a line that already says what it is ("Netflix ₹649"). */
    plainAmountLabel: formatMoneyOrMask(Math.abs(amount), hideAmount),
    /** For screen readers: never the digits the screen hides. */
    amountSpoken: hideAmount
      ? MASKED_AMOUNT_SPOKEN
      : formatMoneyOrMask(isIncome ? amount : -amount, false, { sign: 'always' }),
    meta,
  };
}

/** Which way a finished drag answers the charge, or null when it falls short. */
export function autopaySwipeOutcome(translationX: number): 'confirm' | 'fix' | null {
  'worklet';
  if (translationX >= AUTOPAY_SWIPE_COMMIT) return 'confirm';
  if (translationX <= -AUTOPAY_SWIPE_COMMIT) return 'fix';
  return null;
}

type AutopayReviewCardProps = {
  items: SubscriptionOccurrence[];
  /** Resolves once the charge is confirmed; rejects to put the card back. */
  onConfirm: (item: SubscriptionOccurrence) => Promise<void>;
  onFix: (item: SubscriptionOccurrence) => void;
  onOpen: (item: SubscriptionOccurrence) => void;
  /** Needs you, where every charge is listed and Confirm all lives. */
  onSeeAll: () => void;
  /** Stealth mode: the charge's amount is masked. */
  hideAmounts?: boolean;
};

/**
 * The autopay review: one charge at a time (device feedback 9 Dec). It lives
 * under "Needs you" in Notifications since the cleaner-screens change (C4,
 * 17 Dec); Home names the top charge on its Needs-you line.
 *
 * A list of every charge repeated Needs you and grew with each autopay, so
 * Home now shows only the top charge, with the rest stacked behind it. Swipe
 * right to confirm, left to fix; the buttons do the same for anyone who does
 * not swipe or uses a screen reader. A confirmed card flies off and the next
 * one comes forward, so an answer can't look like nothing happened. Confirm
 * all stays in Needs you.
 *
 * Fix it only opens the edit form; the entry screen marks the charge fixed
 * once that form is saved, so closing it unchanged keeps the card.
 */
export function AutopayReviewCard({
  items,
  onConfirm,
  onFix,
  onOpen,
  onSeeAll,
  hideAmounts = false,
}: AutopayReviewCardProps) {
  const theme = useThemeTokens().colors;
  const motion = useMotion();
  const { width } = useWindowDimensions();
  const travel = useSharedValue(0);
  const [busy, setBusy] = useState(false);
  const [learned, setLearned] = useState(true);
  const pressGuard = useRef<ReturnType<typeof createPressGuard> | null>(null);
  if (!pressGuard.current) pressGuard.current = createPressGuard();
  const { grab, release, guard } = pressGuard.current;

  const top = items[0];
  const topId = top?.id;

  useEffect(() => {
    let cancelled = false;
    void AsyncStorage.getItem(AUTOPAY_SWIPE_LEARNED_KEY).then((value) => {
      if (!cancelled) setLearned(value === '1');
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // A new top card starts centred: the last one left by flying off.
  useEffect(() => {
    travel.value = 0;
  }, [topId, travel]);

  // Until the first swipe, each new card nudges once to show it moves.
  useEffect(() => {
    if (learned || topId === undefined || motion.reduced) return;
    travel.value = withDelay(
      NUDGE_DELAY_MS,
      withSequence(
        withTiming(NUDGE_TRAVEL, motion.enter('base')),
        withTiming(-NUDGE_TRAVEL / 2, motion.enter('base')),
        withTiming(0, motion.exit('base'))
      )
    );
  }, [learned, motion, topId, travel]);

  const markLearned = () => {
    if (learned) return;
    setLearned(true);
    void AsyncStorage.setItem(AUTOPAY_SWIPE_LEARNED_KEY, '1');
  };

  const confirm = async () => {
    if (!top || busy) return;
    setBusy(true);
    haptics.select();
    travel.value = withTiming(width, motion.exit('base'));
    try {
      await onConfirm(top);
    } catch {
      travel.value = motion.springTo(0);
    } finally {
      setBusy(false);
    }
  };

  const fix = () => {
    if (!top || busy) return;
    haptics.select();
    travel.value = motion.springTo(0);
    onFix(top);
  };

  const settle = (outcome: 'confirm' | 'fix' | null) => {
    markLearned();
    if (outcome === 'confirm') void confirm();
    else if (outcome === 'fix') fix();
  };

  const pan = Gesture.Pan()
    .enabled(!busy)
    .activeOffsetX([-12, 12])
    .failOffsetY([-12, 12])
    .onStart(() => {
      runOnJS(grab)();
    })
    .onUpdate((event) => {
      travel.value = event.translationX;
    })
    .onEnd((event) => {
      const outcome = autopaySwipeOutcome(event.translationX);
      if (outcome !== 'confirm') travel.value = motion.springTo(0);
      runOnJS(settle)(outcome);
    })
    .onFinalize(() => {
      runOnJS(release)();
    });

  const frontStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: travel.value },
      {
        rotate: `${interpolate(travel.value, [-width, 0, width], [-MAX_TILT_DEG, 0, MAX_TILT_DEG], 'clamp')}deg`,
      },
    ],
  }));
  const confirmCueStyle = useAnimatedStyle(() => ({
    opacity: interpolate(travel.value, [0, AUTOPAY_SWIPE_COMMIT], [0, 1], 'clamp'),
  }));
  const fixCueStyle = useAnimatedStyle(() => ({
    opacity: interpolate(travel.value, [0, -AUTOPAY_SWIPE_COMMIT], [0, 1], 'clamp'),
  }));

  if (!top) return null;

  const charge = describeAutopayCharge(top, hideAmounts);
  const waiting = items.length - 1;
  const title = charge.isIncome ? 'Income added for you' : 'Autopay added this';

  return (
    <View className="mx-4 mb-6" testID="autopay-review-card">
      {/* The charges still waiting, as card edges under the top one. */}
      {waiting >= 2 ? (
        <View
          pointerEvents="none"
          style={[styles.edge, { bottom: -12, left: 18, right: 18, backgroundColor: theme.card, borderColor: theme.border }]}
        />
      ) : null}
      {waiting >= 1 ? (
        <View
          pointerEvents="none"
          style={[styles.edge, { bottom: -6, left: 9, right: 9, backgroundColor: theme.card, borderColor: theme.border }]}
        />
      ) : null}

      <View style={styles.stage}>
        <Animated.View
          pointerEvents="none"
          style={[styles.cue, styles.cueLeading, { backgroundColor: theme.accent }, confirmCueStyle]}>
          <MaterialCommunityIcons name="check-circle-outline" size={22} color={theme.onAccent} />
          <ThemedText variant="captionStrong" style={{ color: theme.onAccent }}>
            Confirm
          </ThemedText>
        </Animated.View>
        <Animated.View
          pointerEvents="none"
          style={[styles.cue, styles.cueTrailing, { backgroundColor: theme.secondary }, fixCueStyle]}>
          <ThemedText variant="captionStrong" style={{ color: theme.text }}>
            Fix it
          </ThemedText>
          <MaterialCommunityIcons name="pencil-outline" size={22} color={theme.text} />
        </Animated.View>

        <GestureDetector gesture={pan}>
          <Animated.View
            key={top.id}
            testID={`autopay-review-${top.id}`}
            accessible
            accessibilityLabel={`${title}: ${charge.name}, ${charge.amountSpoken}${charge.meta ? `, ${charge.meta}` : ''}`}
            // One focusable card for a screen reader, so everything inside it
            // is offered as an action: grouping hides the inner controls.
            accessibilityActions={[
              { name: 'activate', label: `Open ${charge.name}` },
              { name: 'confirm', label: 'Confirm' },
              { name: 'fix', label: 'Fix it' },
              ...(items.length > 1 ? [{ name: 'seeAll', label: `See all ${items.length}` }] : []),
            ]}
            onAccessibilityAction={(event) => {
              const action = event.nativeEvent.actionName;
              if (action === 'activate') onOpen(top);
              if (action === 'confirm') void confirm();
              if (action === 'fix') fix();
              if (action === 'seeAll') onSeeAll();
            }}
            style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }, frontStyle]}>
            <View className="flex-row items-center gap-2">
              <MaterialCommunityIcons name="bank-check" size={18} color={theme.accent} />
              <ThemedText variant="captionStrong" className="flex-1" numberOfLines={1}>
                {title}
              </ThemedText>
              {items.length > 1 ? (
                <PressableView
                  testID="autopay-review-see-all"
                  accessibilityRole="button"
                  accessibilityLabel={`See all ${items.length} autopay payments`}
                  onPress={guard(onSeeAll)}
                  pressedStyle={{ opacity: 0.6 }}
                  hitSlop={8}>
                  <ThemedText variant="captionStrong" style={{ color: theme.accentText }}>
                    {`1 of ${items.length} · See all`}
                  </ThemedText>
                </PressableView>
              ) : null}
            </View>

            <PressableView
              accessibilityRole="button"
              accessibilityLabel={`Open ${charge.name}`}
              onPress={guard(() => onOpen(top))}
              pressedStyle={{ opacity: 0.6 }}
              className="mt-2 flex-row items-start gap-3">
              <View className="flex-1">
                <ThemedText className="font-bold" numberOfLines={1}>
                  {charge.name}
                </ThemedText>
                {charge.meta ? (
                  <ThemedText tone="muted" className="mt-0.5 text-xs" numberOfLines={1}>
                    {charge.meta}
                  </ThemedText>
                ) : null}
              </View>
              <ThemedText className="font-bold" tone={charge.isIncome ? 'positive' : 'default'}>
                {charge.amountLabel}
              </ThemedText>
            </PressableView>

            <View className="mt-3 flex-row items-center gap-2">
              <Button label="Fix it" variant="outline" height={36} disabled={busy} onPress={guard(fix)} />
              <Button label="Confirm" height={36} loading={busy} onPress={guard(() => void confirm())} />
              {!learned ? (
                <ThemedText tone="muted" className="ml-1 flex-1 text-[11px]" numberOfLines={2}>
                  Or swipe: right confirms, left fixes
                </ThemedText>
              ) : null}
            </View>
          </Animated.View>
        </GestureDetector>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  stage: {
    position: 'relative',
  },
  card: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
  },
  edge: {
    position: 'absolute',
    top: 10,
    borderRadius: 16,
    borderWidth: 1,
  },
  cue: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 20,
  },
  cueLeading: {
    justifyContent: 'flex-start',
  },
  cueTrailing: {
    justifyContent: 'flex-end',
  },
});
