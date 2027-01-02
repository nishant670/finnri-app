import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/Button';
import { LineIcon } from '@/components/ui/LineIcon';
import { PressableView } from '@/components/ui/PressableView';
import { useMotion } from '@/hooks/use-motion';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import type { ParseFailure } from '@/lib/parse';

/**
 * The one thing on Home that explains a failed capture.
 *
 * What it replaces was a single red sentence — "I could not turn that into a
 * clean transaction" — sitting above a card that still offered to *Process* the
 * recording it had just failed on. It named no cause the user could act on, it
 * showed nothing of what was heard, and the only way forward was to retype the
 * sentence from memory and hope.
 *
 * So this is deliberately not a banner. A failed capture is a small dead end
 * and needs the three things that get someone out of one: what happened, what
 * was heard, and a press that does something. The retry is the primary action
 * because it is usually the answer — most failures here are the model producing
 * an unusable reply to a perfectly clear sentence — and it is withheld entirely
 * when the sentence itself was the problem, since spending another credit to
 * arrive back here is worse than saying so.
 *
 * The examples are tappable and land in the capture field rather than
 * submitting. A person who just had a sentence rejected should get to look at
 * the replacement before it costs them anything.
 *
 * Visual refresh (board R38-Home-States, "Cards when something went wrong"):
 * a raised card like any other, not a red panel. What was heard sits in a
 * sunk well, the examples are 44dp sunk pills, and the two ways on are a pair
 * of buttons along the foot.
 */

const CARD_DROP = 10;

type ParseErrorCardProps = {
  failure: ParseFailure;
  onRetry: () => void;
  onDismiss: () => void;
  onUseExample: (text: string) => void;
  onAddManually: () => void;
  isRetrying?: boolean;
  /**
   * The failure was a recording, and it is still held for Try again. This card
   * is then the only place on Home that says so (the capture card goes back
   * to the mic), and its × throws the recording away.
   */
  keptRecording?: boolean;
  style?: object;
};

export function ParseErrorCard({
  failure,
  onRetry,
  onDismiss,
  onUseExample,
  onAddManually,
  isRetrying = false,
  keptRecording = false,
  style,
}: ParseErrorCardProps) {
  const { colors, shadows } = useThemeTokens();
  const motion = useMotion();
  const arrival = useSharedValue(0);

  // Re-runs on a new message: a second failure with different wording is also
  // new, and a silent text swap inside a card already on screen reads as if
  // nothing happened.
  useEffect(() => {
    arrival.value = 0;
    arrival.value = withTiming(1, motion.enter('base'));
  }, [arrival, motion, failure.title, failure.message]);

  const arrivalStyle = useAnimatedStyle(() => ({
    opacity: arrival.value,
    transform: [{ translateY: interpolate(arrival.value, [0, 1], [-CARD_DROP, 0]) }],
  }));

  return (
    <Animated.View
      testID="parse-error-card"
      accessibilityRole="alert"
      style={[
        styles.card,
        { backgroundColor: colors.card, borderColor: colors.edge },
        shadows.raised,
        style,
        arrivalStyle,
      ]}>
      <View style={styles.head}>
        <View style={[styles.tile, { backgroundColor: colors.sunk }]}>
          <LineIcon name={keptRecording ? 'mic' : 'info'} size={21} color={colors.text} strokeWidth={1.9} />
        </View>
        <View style={styles.headText}>
          <ThemedText style={[styles.title, { color: colors.text }]}>{failure.title}</ThemedText>
          <ThemedText tone="muted" style={styles.message}>
            {failure.message}
          </ThemedText>
          {keptRecording ? (
            <ThemedText tone="muted" style={styles.message}>
              Your recording is saved for Try again.
            </ThemedText>
          ) : null}
        </View>
        <PressableView
          accessibilityRole="button"
          accessibilityLabel={keptRecording ? 'Discard recording' : 'Dismiss'}
          onPress={onDismiss}
          style={styles.close}
          pressedStyle={styles.pressed}>
          <LineIcon name="x" size={18} color={colors.muted} />
        </PressableView>
      </View>

      {failure.heard ? (
        <View style={[styles.well, { backgroundColor: colors.sunk }]}>
          <ThemedText tone="muted" style={[styles.eyebrow, styles.wellLabel]}>
            WHAT FINNRI HEARD
          </ThemedText>
          <ThemedText numberOfLines={3} style={[styles.heard, { color: colors.text }]}>
            {failure.heard}
          </ThemedText>
        </View>
      ) : null}

      {failure.examples.length > 0 ? (
        <View style={styles.section}>
          <ThemedText tone="muted" style={[styles.eyebrow, styles.examplesLabel]}>
            TRY SAYING
          </ThemedText>
          <View style={styles.examples}>
            {failure.examples.map((example) => (
              <PressableView
                key={example}
                accessibilityRole="button"
                onPress={() => onUseExample(example)}
                style={[styles.example, { backgroundColor: colors.sunk }]}
                pressedStyle={styles.pressed}>
                <ThemedText numberOfLines={2} style={[styles.exampleText, { color: colors.text }]}>
                  {example}
                </ThemedText>
              </PressableView>
            ))}
          </View>
        </View>
      ) : null}

      <View style={styles.actions}>
        {failure.canRetry ? (
          <Button
            label="Try again"
            icon="refresh"
            height={44}
            loading={isRetrying}
            onPress={onRetry}
            style={styles.action}
          />
        ) : null}
        <Button
          label="Add manually"
          variant="sunk"
          height={44}
          onPress={onAddManually}
          style={styles.action}
        />
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: 14,
    borderRadius: 24,
    borderWidth: 1,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  tile: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headText: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '800',
  },
  message: {
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '500',
  },
  // Out to the card's corner: the × is a 44dp target with an 18dp mark.
  close: {
    width: 44,
    height: 44,
    marginTop: -6,
    marginRight: -8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  well: {
    marginTop: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 18,
  },
  section: {
    marginTop: 12,
  },
  eyebrow: {
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  wellLabel: {
    marginBottom: 4,
  },
  examplesLabel: {
    marginBottom: 8,
  },
  heard: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '600',
  },
  examples: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  example: {
    maxWidth: '100%',
    minHeight: 44,
    paddingVertical: 6,
    paddingHorizontal: 14,
    borderRadius: 22,
    justifyContent: 'center',
  },
  exampleText: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '700',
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
  pressed: {
    opacity: 0.7,
  },
});
