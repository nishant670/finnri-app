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
import { LineIcon } from '@/components/ui/LineIcon';
import { PressableView } from '@/components/ui/PressableView';
import { getMoodIconName } from '@/constants/theme';
import { useMotion } from '@/hooks/use-motion';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { categoryTile, categoryVisual } from '@/lib/categories';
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
 *
 * Visual refresh (board R38-Home-States, "Cards that can appear"): a raised
 * card with the charge's round category tile, its amount without a minus
 * (money in keeps its green plus), two 46dp buttons across the foot, and the
 * waiting charges as two fading edges under it.
 */
export function AutopayReviewCard({
  items,
  onConfirm,
  onFix,
  onOpen,
  onSeeAll,
  hideAmounts = false,
}: AutopayReviewCardProps) {
  const tokens = useThemeTokens();
  const theme = tokens.colors;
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
  const visual = categoryVisual(top.subscription?.category, charge.isIncome ? 'income' : 'expense');
  const tile = categoryTile(visual, tokens.mode);
  const edge = { backgroundColor: theme.card, borderColor: theme.edge };

  return (
    <View style={styles.wrap} testID="autopay-review-card">
      {/* The charges still waiting, as card edges under the top one. */}
      {waiting >= 2 ? <View pointerEvents="none" style={[styles.edge, styles.edgeFar, edge]} /> : null}
      {waiting >= 1 ? <View pointerEvents="none" style={[styles.edge, styles.edgeNear, edge]} /> : null}

      <View style={styles.stage}>
        <Animated.View
          pointerEvents="none"
          style={[styles.cue, styles.cueLeading, { backgroundColor: theme.accent }, confirmCueStyle]}>
          <LineIcon name="checkc" size={22} color={theme.onAccent} />
          <ThemedText style={[styles.cueLabel, { color: theme.onAccent }]}>Confirm</ThemedText>
        </Animated.View>
        <Animated.View
          pointerEvents="none"
          style={[styles.cue, styles.cueTrailing, { backgroundColor: theme.sunk }, fixCueStyle]}>
          <ThemedText style={[styles.cueLabel, { color: theme.text }]}>Fix it</ThemedText>
          <LineIcon name="pencil" size={22} color={theme.text} />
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
            style={[
              styles.card,
              { backgroundColor: theme.card, borderColor: theme.edge },
              tokens.shadows.raised,
              frontStyle,
            ]}>
            <View style={styles.head}>
              <LineIcon name="bankcheck" size={17} color={theme.accentInk} />
              <ThemedText numberOfLines={1} style={[styles.headTitle, { color: theme.text }]}>
                {title}
              </ThemedText>
              {items.length > 1 ? (
                <PressableView
                  testID="autopay-review-see-all"
                  accessibilityRole="button"
                  accessibilityLabel={`See all ${items.length} autopay payments`}
                  onPress={guard(onSeeAll)}
                  style={styles.seeAll}
                  pressedStyle={styles.pressed}>
                  <ThemedText style={[styles.seeAllLabel, { color: theme.text }]}>
                    {`1 of ${items.length} · See all`}
                  </ThemedText>
                  <LineIcon name="chev" size={16} color={theme.text} />
                </PressableView>
              ) : null}
            </View>

            <PressableView
              accessibilityRole="button"
              accessibilityLabel={`Open ${charge.name}`}
              onPress={guard(() => onOpen(top))}
              style={styles.charge}
              pressedStyle={styles.pressed}>
              <View style={[styles.tile, { backgroundColor: tile.background }]}>
                <MaterialCommunityIcons
                  name={getMoodIconName(visual.icon, tokens.mood.iconStyle) as any}
                  size={22}
                  color={tile.foreground}
                />
              </View>
              <View style={styles.chargeText}>
                <ThemedText numberOfLines={1} style={[styles.name, { color: theme.text }]}>
                  {charge.name}
                </ThemedText>
                {charge.meta ? (
                  <ThemedText tone="muted" numberOfLines={1} style={styles.meta}>
                    {charge.meta}
                  </ThemedText>
                ) : null}
              </View>
              {/* Money out has no minus; money in keeps its green plus. */}
              <ThemedText
                style={[styles.amount, { color: charge.isIncome ? theme.positive : theme.text }]}>
                {charge.isIncome ? charge.amountLabel : charge.plainAmountLabel}
              </ThemedText>
            </PressableView>

            <View style={styles.actions}>
              <Button
                label="Fix it"
                variant="sunk"
                height={44}
                disabled={busy}
                onPress={guard(fix)}
                style={styles.action}
              />
              <Button
                label="Confirm"
                height={44}
                loading={busy}
                onPress={guard(() => void confirm())}
                style={styles.action}
              />
            </View>
            {!learned ? (
              <ThemedText tone="muted" style={styles.hint}>
                Or swipe: right confirms, left fixes
              </ThemedText>
            ) : null}
          </Animated.View>
        </GestureDetector>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    marginHorizontal: 16,
    marginBottom: 24,
  },
  stage: {
    position: 'relative',
  },
  card: {
    borderRadius: 24,
    borderWidth: 1,
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  // Each waiting charge shows 8 of itself under the card, narrower and fainter
  // the further back it is.
  edge: {
    position: 'absolute',
    height: 28,
    borderWidth: 1,
    borderBottomLeftRadius: 16,
    borderBottomRightRadius: 16,
  },
  edgeNear: {
    bottom: -8,
    left: 12,
    right: 12,
    opacity: 0.7,
  },
  edgeFar: {
    bottom: -16,
    left: 26,
    right: 26,
    opacity: 0.4,
  },
  cue: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: 24,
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
  cueLabel: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '800',
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headTitle: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '700',
  },
  seeAll: {
    minWidth: 44,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  seeAllLabel: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '800',
  },
  charge: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  tile: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chargeText: {
    flex: 1,
    minWidth: 0,
  },
  name: {
    fontSize: 16,
    lineHeight: 21,
    fontWeight: '800',
  },
  meta: {
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '500',
  },
  amount: {
    fontSize: 18,
    lineHeight: 20,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  actions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 14,
  },
  // 46 tall, as drawn: between two of the shared button's own heights.
  action: {
    flex: 1,
    height: 46,
    borderRadius: 23,
    paddingLeft: 18,
    paddingRight: 18,
  },
  hint: {
    marginTop: 10,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
    textAlign: 'center',
  },
  pressed: {
    opacity: 0.6,
  },
});
