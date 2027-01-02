import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/Button';
import { LineIcon, type LineIconName } from '@/components/ui/LineIcon';
import { PressableView } from '@/components/ui/PressableView';
import { Fonts } from '@/constants/theme';
import { useAudioLevel } from '@/hooks/use-audio-level';
import { useMotion } from '@/hooks/use-motion';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { haptics } from '@/lib/haptics';
import { CAPTURE_HINTS, useSpeakLanguage } from '@/lib/speak-language';
import { MAX_RECORDING_SECONDS, MAX_ITEMS_PER_PROMPT, RECORDING_WARN_SECONDS } from '@/lib/voice-batch';
import type { AudioRecorder } from 'expo-audio';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, TextInput, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

/**
 * ## The rings
 *
 * Both rings ride one clock — a single 0..1 shared value looping on the UI
 * thread — and the second is read half a period behind the first. That is what
 * "shared clock" buys: two independent timers drift apart within seconds and
 * the pair starts reading as two unrelated animations, whereas one clock keeps
 * them permanently interleaved, so a ring is always mid-flight and the mic
 * never has a dead frame.
 *
 * What the clock does *not* control is how far a ring travels or how bright it
 * gets. That is `level`, sampled from the recorder's metering — so the motion
 * is a property of the room rather than of the component, which is the whole
 * point. Silence gives a barely-there ripple; a spoken sentence pushes the
 * rings out and lights them up on the syllables.
 *
 * Idle keeps a slow single-ring breathe, because it was doing real work as an
 * affordance: it is what makes the mic look like it wants pressing. It is
 * deliberately a different *character* from the recording state — slower,
 * fixed reach, one ring — so that "it is moving" cannot be mistaken for "it is
 * hearing you". The old card ran the same ripple in both states, which is
 * precisely why it proved nothing.
 */

/**
 * How long one ring takes to travel out and fade. A loop period, not a `Motion`
 * duration — the tokens describe how fast a thing responds to you, and these
 * describe a cadence, the same reason the caret blink and the splash gradient
 * have their own numbers.
 */
const RING_PERIOD_IDLE_MS = 1800;
const RING_PERIOD_RECORDING_MS = 900;

/** How far past the button a ring reaches, as a scale delta. */
const IDLE_REACH = 0.14;
const QUIET_REACH = 0.06;
const LOUD_REACH = 0.5;

/** Peak opacity at the start of a ring's travel, before it fades outward. */
const IDLE_OPACITY = 0.16;
const QUIET_OPACITY = 0.1;
const LOUD_OPACITY = 0.42;

/** The button holds this while recording, per the spec. */
const RECORDING_BUTTON_SCALE = 1.04;

/** The mic, and the 8dp halo ring drawn around it (board R25-A-Home). */
const MIC_SIZE = 72;
const MIC_HALO = 8;
const MIC_FRAME = MIC_SIZE + MIC_HALO * 2;

/**
 * How much of the card's foot stays page-coloured behind the low-credit line:
 * the line itself and the card's round corners above it. The line sits under
 * the card, on the page; without this the feed would show through its words
 * while it scrolls past a card that is held open.
 */
const NOTE_BACKDROP = 84;

/** How long a sample prompt stays up before the next one fades in. */
const PROMPT_ROTATE_MS = 2600;

/**
 * Reduced motion still has to answer "is it listening". Nothing moves, so the
 * rings hold at a visible radius instead — a state, not an animation, next to
 * the "Listening..." label that was already there.
 */
const STILL_REACH = 0.18;
const STILL_OPACITY = 0.2;

type VoiceInputCardProps = {
  /**
   * Read for its metering only. The card never starts or stops it — that stays
   * with the screen that owns the permission prompt and the file.
   */
  recorder?: AudioRecorder | null;
  onMicPress: () => void;
  onMicLongPress?: () => void;
  isRecording: boolean;
  hasRecording: boolean;
  inputText: string;
  onChangeText: (text: string) => void;
  onProcess: () => void;
  onClear: () => void;
  isProcessing?: boolean;
  /**
   * Throws the clip away while it is still recording: the moment someone
   * hears themselves say the wrong amount. Nothing is sent, so nothing is
   * charged. Stopping (the mic button) sends straight away; there is no
   * "Use this" step after it any more.
   */
  onDiscardRecording?: () => void;
  /**
   * Stops a read that is under way. The draft sheet carries the same Cancel;
   * this one is for the moment before the sheet is up, or if it was closed.
   */
  onCancelProcessing?: () => void;
  /**
   * The last attempt on this recording came back as a failure. The failure
   * card below says so and offers Try again; this card goes back to the mic
   * so the two never both offer a retry.
   */
  hasFailed?: boolean;
  isTextInputVisible?: boolean;
  onToggleTextInput?: () => void;
  /**
   * The third way in, beside speaking and typing: a photo of the bill. It sat
   * in the corner of the add sheet, where it was easy to miss and could crowd
   * the title on a narrow phone.
   */
  onScanBill?: () => void;
  /**
   * Manual entry, as the capture card's last footer action (P2). It is free,
   * so it is also what the card offers once AI credits run out.
   */
  onAddManually?: () => void;
  /**
   * AI capture can't be paid for (P1). The card says so itself instead of a
   * separate block below it: the mic greys out, manual entry becomes the
   * card's one accent action, and the way to more credits sits at its foot.
   */
  creditBlock?: CaptureCreditBlock | null;
  /**
   * A quiet status line under the card while credits are running low, such
   * as "8 AI credits left today · View plans" (P1).
   */
  creditNote?: CaptureCreditNote | null;
};

export type CaptureCreditBlock = {
  title: string;
  message: string;
  /** "950 total credits left", or null when there is nothing to report. */
  footnote?: string | null;
  actionLabel: string;
  onAction: () => void;
  /** A refused capture can be put away; a balance that is gone cannot. */
  onDismiss?: () => void;
};

export type CaptureCreditNote = {
  text: string;
  actionLabel: string;
  onAction: () => void;
};

export function VoiceInputCard({
  recorder,
  onMicPress,
  onMicLongPress,
  isRecording,
  hasRecording,
  inputText,
  onChangeText,
  onProcess,
  onClear,
  isProcessing = false,
  onDiscardRecording,
  onCancelProcessing,
  hasFailed = false,
  isTextInputVisible = false,
  onToggleTextInput,
  onScanBill,
  onAddManually,
  creditBlock,
  creditNote,
}: VoiceInputCardProps) {
  const theme = useThemeTokens();
  const colors = theme.colors;
  const trimmedInput = inputText.trim();
  const canSubmitText = trimmedInput.length > 0 && !isRecording && !isProcessing;
  const shouldShowTextInput = isTextInputVisible || trimmedInput.length > 0;
  const textInputRef = useRef<TextInput>(null);
  const motion = useMotion();
  const level = useAudioLevel(recorder, isRecording);
  const clock = useSharedValue(0);
  const buttonScale = useSharedValue(1);
  const textEntryAnim = useSharedValue(shouldShowTextInput ? 1 : 0);
  const promptFade = useSharedValue(1);
  // In the language chosen on onboarding's "I mostly speak" (P69).
  const language = useSpeakLanguage();
  const samplePrompts = CAPTURE_HINTS[language];
  const [promptIndex, setPromptIndex] = useState(0);
  // The rotation runs off one long-lived interval, so the completion worklet
  // would otherwise close over whichever index was current when the effect last
  // ran and rotate 0 → 1 → 0 forever.
  const promptIndexRef = useRef(promptIndex);
  const micLongPressHandled = useRef(false);
  promptIndexRef.current = promptIndex;

  // The recording clock (P104): a whole day may run to 1:30. At 1:20 the bar
  // turns amber with one haptic; at 1:30 it stops and sends, as a tap would.
  const [elapsed, setElapsed] = useState(0);
  const autoStopped = useRef(false);
  useEffect(() => {
    if (!isRecording) {
      setElapsed(0);
      autoStopped.current = false;
      return undefined;
    }
    const started = Date.now();
    const timer = setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 250);
    return () => clearInterval(timer);
  }, [isRecording]);
  const nearEnd = isRecording && elapsed >= RECORDING_WARN_SECONDS;
  useEffect(() => {
    if (nearEnd) haptics.select();
  }, [nearEnd]);
  useEffect(() => {
    if (!isRecording || elapsed < MAX_RECORDING_SECONDS || autoStopped.current) return;
    autoStopped.current = true;
    onMicPress();
  }, [elapsed, isRecording, onMicPress]);
  const clockLabel = `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, '0')}`;

  // One clock, running on the UI thread, restarted only when the state it is
  // paced by changes. Linear on purpose: an eased ring speeds up and slows down
  // within its own travel, which reads as a heartbeat rather than a level.
  useEffect(() => {
    if (motion.reduced) {
      cancelAnimation(clock);
      clock.value = 0;
      return undefined;
    }

    clock.value = 0;
    clock.value = withRepeat(
      withTiming(1, {
        duration: isRecording ? RING_PERIOD_RECORDING_MS : RING_PERIOD_IDLE_MS,
        easing: Easing.linear,
      }),
      -1,
      false
    );

    return () => cancelAnimation(clock);
  }, [clock, isRecording, motion.reduced]);

  // Scales up on record and *holds* — it is a state the button is in, not a
  // flourish it performs, so it springs to 1.04 and stays until recording ends.
  useEffect(() => {
    buttonScale.value = motion.springTo(isRecording ? RECORDING_BUTTON_SCALE : 1);
  }, [buttonScale, isRecording, motion]);

  useEffect(() => {
    textEntryAnim.value = withTiming(shouldShowTextInput ? 1 : 0, motion.enter('base'));

    if (shouldShowTextInput) {
      const focusTimeout = setTimeout(() => textInputRef.current?.focus(), 160);
      return () => clearTimeout(focusTimeout);
    }

    return undefined;
  }, [motion, shouldShowTextInput, textEntryAnim]);

  useEffect(() => {
    if (isRecording) return undefined;

    // Both configs and the next index are resolved out here, on the JS thread.
    // A `withTiming` completion callback is a worklet running on the UI
    // runtime, so anything it reaches for has to be a value captured at
    // creation — calling `motion.enter()` or reading a ref from inside it
    // throws "Tried to synchronously call a Remote Function".
    const fadeOut = motion.exit('base');
    const fadeIn = motion.enter('base');

    const interval = setInterval(() => {
      const nextIndex = (promptIndexRef.current + 1) % samplePrompts.length;
      promptFade.value = withTiming(0, fadeOut, (finished) => {
        'worklet';
        if (!finished) return;
        runOnJS(setPromptIndex)(nextIndex);
        promptFade.value = withTiming(1, fadeIn);
      });
    }, PROMPT_ROTATE_MS);

    return () => clearInterval(interval);
  }, [isRecording, motion, promptFade, promptIndexRef, samplePrompts.length]);

  /**
   * A ring's whole appearance, from the clock and the level. `phase` is where
   * this ring is in its travel; ring 1 sits half a period behind ring 0, which
   * is what keeps one of them always visible.
   */
  const useRingStyle = (phaseOffset: number) =>
    useAnimatedStyle(() => {
      if (motion.reduced) {
        return {
          opacity: isRecording ? STILL_OPACITY : 0,
          transform: [{ scale: isRecording ? 1 + STILL_REACH : 1 }],
        };
      }

      const phase = (clock.value + phaseOffset) % 1;
      const reach = isRecording
        ? interpolate(level.value, [0, 1], [QUIET_REACH, LOUD_REACH])
        : IDLE_REACH;
      // Idle shows one ring: a second one adds motion without adding meaning,
      // and the pair is what the recording state uses to say "still hearing".
      const peak = isRecording
        ? interpolate(level.value, [0, 1], [QUIET_OPACITY, LOUD_OPACITY])
        : phaseOffset === 0
          ? IDLE_OPACITY
          : 0;

      return {
        opacity: (1 - phase) * peak,
        transform: [{ scale: 1 + phase * reach }],
      };
    }, [isRecording, motion.reduced]);

  const innerRingStyle = useRingStyle(0);
  const outerRingStyle = useRingStyle(0.5);

  const buttonScaleStyle = useAnimatedStyle(() => ({
    transform: [{ scale: buttonScale.value }],
  }));

  const promptStyle = useAnimatedStyle(() => ({ opacity: promptFade.value }));

  const textEntryStyle = useAnimatedStyle(() => ({
    opacity: textEntryAnim.value,
    transform: [{ translateY: interpolate(textEntryAnim.value, [0, 1], [-8, 0]) }],
  }));
  // Three ways in don't fit side by side on a narrow phone, so each stacks its
  // icon over its label.
  const stacked = Boolean(onScanBill && onAddManually);
  const busy = isProcessing || isRecording;
  // The card has two faces: the mic, and the field you type in. Listening
  // always shows the mic, whichever one was up when it started.
  const typing = shouldShowTextInput && !isRecording;

  const cardStyle = [
    styles.card,
    { backgroundColor: colors.card, borderColor: colors.edge },
    theme.shadows.lifted,
  ];

  /** One of the foot's equal shares: a small drawn icon and its label. */
  const footAction = (
    label: string,
    icon: LineIconName,
    onPress: (() => void) | undefined,
    options: {
      testID?: string;
      hint?: string;
      disabled?: boolean;
      /** Icon over label; side by side only where two ways in have the room. */
      stack?: boolean;
    } = {}
  ) => {
    const stack = options.stack ?? true;
    return (
      <PressableView
        testID={options.testID}
        accessibilityRole="button"
        accessibilityHint={options.hint}
        onPress={onPress}
        disabled={options.disabled}
        style={[styles.footerAction, stack && styles.footerActionStacked, options.disabled && styles.inactive]}
        pressedStyle={styles.pressed}>
        <LineIcon name={icon} size={18} color={colors.muted} />
        <ThemedText
          numberOfLines={1}
          adjustsFontSizeToFit
          style={[styles.footerLabel, { color: colors.text }]}>
          {label}
        </ThemedText>
      </PressableView>
    );
  };
  const footDivider = <View style={[styles.footerDivider, { backgroundColor: colors.border }]} />;

  // Out of AI credits (P1, board R38-Home-Capture). Not shown over a
  // recording or a parse already under way: those finish first.
  if (creditBlock && !isRecording && !isProcessing && !hasRecording) {
    return (
      <View style={[cardStyle, styles.cardBlocked]} accessibilityRole="alert">
        <View style={styles.hero}>
          <View style={styles.micFrame}>
            <View
              accessible
              accessibilityRole="button"
              accessibilityLabel="Voice capture paused"
              accessibilityState={{ disabled: true }}
              style={[styles.mic, { backgroundColor: colors.sunk }]}>
              <LineIcon name="mic" size={30} color={colors.muted} />
            </View>
          </View>
          <View style={styles.heroText}>
            <ThemedText style={[styles.title, { color: colors.text }]}>{creditBlock.title}</ThemedText>
            <ThemedText tone="muted" style={styles.body}>
              {creditBlock.message}
            </ThemedText>
          </View>
          {creditBlock.onDismiss ? (
            <PressableView
              accessibilityRole="button"
              accessibilityLabel="Dismiss"
              onPress={creditBlock.onDismiss}
              style={styles.dismiss}
              pressedStyle={styles.pressed}>
              <LineIcon name="x" size={18} color={colors.muted} />
            </PressableView>
          ) : null}
        </View>
        <View style={styles.blockedActions}>
          <Button
            label={creditBlock.actionLabel}
            height={44}
            onPress={creditBlock.onAction}
            style={[styles.blockedButton, styles.blockedMain]}
          />
          {onAddManually ? (
            <Button
              label="Add manually"
              variant="sunk"
              icon="plus"
              height={44}
              onPress={onAddManually}
              style={styles.blockedButton}
            />
          ) : null}
        </View>
        {creditBlock.footnote ? (
          <ThemedText tone="muted" style={styles.footnote}>
            {creditBlock.footnote}
          </ThemedText>
        ) : null}
      </View>
    );
  }

  // A clip being read. Stopping the mic sends it straight away, so this is
  // usually under the draft sheet; it shows when the sheet is not up.
  if (hasRecording && !isRecording && isProcessing) {
    return (
      <View style={cardStyle}>
        <View style={styles.hero}>
          <View style={styles.micFrame}>
            <View style={[styles.mic, { backgroundColor: colors.soft }]}>
              <ActivityIndicator color={colors.accentInk} />
            </View>
          </View>
          <View style={styles.heroText}>
            <ThemedText
              accessibilityLiveRegion="polite"
              style={[styles.title, { color: colors.text }]}>
              Reading your recording…
            </ThemedText>
            <ThemedText tone="muted" style={styles.body}>
              This takes a few seconds.
            </ThemedText>
          </View>
        </View>
        {onCancelProcessing ? (
          <View style={[styles.footer, { borderTopColor: colors.border }]}>
            {footAction('Cancel', 'x', onCancelProcessing)}
          </View>
        ) : (
          <View style={styles.noFooter} />
        )}
      </View>
    );
  }

  // A clip that was never sent: only when a send was refused before it went
  // out (credits, for one). A failed read falls through to the mic below, and
  // the failure card carries the retry.
  if (hasRecording && !isRecording && !hasFailed) {
    return (
      <View style={cardStyle}>
        <View style={styles.hero}>
          <View style={styles.micFrame}>
            <View style={[styles.micHalo, { backgroundColor: colors.halo }]} />
            <View style={[styles.mic, { backgroundColor: colors.soft }]}>
              <LineIcon name="mic" size={30} color={colors.accentInk} strokeWidth={2} />
            </View>
          </View>
          <View style={styles.heroText}>
            <ThemedText style={[styles.title, { color: colors.text }]}>Recording not sent</ThemedText>
          </View>
        </View>

        <View style={[styles.footer, { borderTopColor: colors.border }]}>
          {footAction('Send', 'send', onProcess)}
          {footDivider}
          {footAction('Discard', 'trash', onClear)}
        </View>
      </View>
    );
  }

  return (
    <View>
      {creditNote && !typing ? (
        <View
          pointerEvents="none"
          style={[styles.noteBackdrop, { backgroundColor: colors.background }]}
        />
      ) : null}
      <View style={cardStyle}>
        {typing ? (
          <Animated.View style={[styles.typeFace, textEntryStyle]}>
            <View style={styles.typeRow}>
              <View style={[styles.field, { borderColor: colors.accent, backgroundColor: colors.sunk }]}>
                <TextInput
                  ref={textInputRef}
                  accessibilityLabel="Type what you spent or earned"
                  placeholder="chai 20, auto 60, lunch 450 on card"
                  placeholderTextColor={colors.muted}
                  value={inputText}
                  onChangeText={onChangeText}
                  editable={!busy}
                  multiline
                  returnKeyType="send"
                  onSubmitEditing={() => {
                    if (canSubmitText) {
                      onProcess();
                    }
                  }}
                  style={[styles.input, { color: colors.text }]}
                />
                {/* With words in it the × clears them; empty, it folds the field
                    away again — the same toggle "Type instead" opened it with. */}
                {trimmedInput || onToggleTextInput ? (
                  <PressableView
                    accessibilityRole="button"
                    accessibilityLabel={trimmedInput ? 'Clear typed expense' : 'Close typing'}
                    onPress={trimmedInput ? onClear : onToggleTextInput}
                    disabled={isProcessing}
                    style={styles.iconButton}
                    pressedStyle={styles.pressed}>
                    <LineIcon name="x" size={18} color={colors.muted} />
                  </PressableView>
                ) : null}
              </View>
              <PressableView
                accessibilityRole="button"
                accessibilityLabel="Parse typed expense"
                onPress={onProcess}
                disabled={!canSubmitText}
                style={[
                  styles.sendButton,
                  { backgroundColor: canSubmitText ? colors.accent : colors.sunk },
                  isProcessing ? styles.sending : null,
                ]}
                pressedStyle={styles.pressed}>
                {isProcessing && trimmedInput ? (
                  <ActivityIndicator color={colors.onAccent} size="small" />
                ) : (
                  <LineIcon
                    name="send"
                    size={22}
                    color={canSubmitText ? colors.onAccent : colors.off}
                    strokeWidth={2.1}
                  />
                )}
              </PressableView>
            </View>
            <ThemedText tone="muted" style={styles.typeHelp}>
              Several at once is fine: “chai 20, auto 60, lunch 450 on card”
            </ThemedText>
          </Animated.View>
        ) : (
          <View style={styles.hero}>
            {/* Mic Button */}
            <Animated.View style={[styles.micFrame, buttonScaleStyle]}>
              <View pointerEvents="none" style={[styles.micHalo, { backgroundColor: colors.halo }]} />
              <Animated.View
                pointerEvents="none"
                style={[styles.pulseRing, { backgroundColor: colors.accent }, outerRingStyle]}
              />
              <Animated.View
                pointerEvents="none"
                style={[styles.pulseRing, { backgroundColor: colors.accent }, innerRingStyle]}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={isRecording ? 'Stop recording' : 'Record an expense'}
                accessibilityState={{ busy: isRecording }}
                onPressIn={() => {
                  micLongPressHandled.current = false;
                }}
                onLongPress={() => {
                  if (!onMicLongPress || isRecording) return;
                  micLongPressHandled.current = true;
                  onMicLongPress();
                }}
                delayLongPress={450}
                onPress={() => {
                  if (micLongPressHandled.current) {
                    micLongPressHandled.current = false;
                    return;
                  }
                  onMicPress();
                }}
                style={[styles.mic, { backgroundColor: colors.accent }, theme.shadows.button]}>
                {isRecording ? (
                  <View style={[styles.stop, { backgroundColor: colors.onAccent }]} />
                ) : (
                  <LineIcon name="mic" size={30} color={colors.onAccent} strokeWidth={2} />
                )}
              </Pressable>
            </Animated.View>

            <View style={styles.heroText}>
              <ThemedText
                numberOfLines={1}
                accessibilityLiveRegion="polite"
                style={[styles.title, { color: colors.text }]}>
                {isRecording ? 'Listening…' : 'Tap and speak'}
              </ThemedText>
              <ThemedText tone="muted" style={styles.body}>
                {isRecording
                  ? `Say your whole day in one go. Several expenses are fine, up to ${MAX_ITEMS_PER_PROMPT}.`
                  : 'Talk the way you normally would. Finnri sorts it out.'}
              </ThemedText>
              {isRecording ? (
                // Where the sample line was: how long it has run, and how long it may.
                <View style={styles.timer}>
                  <View
                    accessibilityRole="progressbar"
                    accessibilityLabel="Recording time"
                    accessibilityValue={{ min: 0, max: MAX_RECORDING_SECONDS, now: elapsed }}
                    style={[styles.timerTrack, { backgroundColor: colors.sunk }]}>
                    <View
                      style={[
                        styles.timerFill,
                        {
                          width: `${Math.min(100, (elapsed / MAX_RECORDING_SECONDS) * 100)}%`,
                          backgroundColor: nearEnd ? colors.warning : colors.accent,
                        },
                      ]}
                    />
                  </View>
                  <ThemedText style={[styles.timerText, { color: colors.text }]}>{clockLabel}</ThemedText>
                  <ThemedText style={[styles.timerText, { color: nearEnd ? colors.warning : colors.muted }]}>
                    {nearEnd ? `${Math.max(0, MAX_RECORDING_SECONDS - elapsed)} s left` : 'up to 1:30'}
                  </ThemedText>
                </View>
              ) : (
                <Animated.Text
                  numberOfLines={1}
                  style={[styles.sample, { color: colors.text }, promptStyle]}>
                  {`“${samplePrompts[promptIndex]}”`}
                </Animated.Text>
              )}
            </View>
          </View>
        )}

        {isRecording ? (
          // While it records, the footer's other ways in are off anyway; its
          // job is the way out. Discarding sends nothing, so it costs nothing;
          // Done is the mic's own stop, which sends.
          <View style={[styles.footer, { borderTopColor: colors.border }]}>
            {onDiscardRecording ? (
              <>
                {footAction('Discard', 'x', onDiscardRecording, {
                  testID: 'voice-discard-recording',
                  hint: 'Stops listening and throws the recording away. Nothing is sent.',
                })}
                {footDivider}
              </>
            ) : null}
            {footAction('Done', 'check', onMicPress, {
              testID: 'voice-done-recording',
              hint: 'Stops listening and sends the recording.',
            })}
          </View>
        ) : (
          <View style={[styles.footer, { borderTopColor: colors.border }]}>
            {typing
              ? // Back to the mic: what is typed goes, as it does with the ×.
                footAction(
                  'Speak instead',
                  'mic',
                  () => {
                    if (trimmedInput) onClear();
                    if (isTextInputVisible) onToggleTextInput?.();
                  },
                  { testID: 'speak-instead-home', disabled: busy, stack: stacked }
                )
              : footAction('Type instead', 'pencil', onToggleTextInput, { disabled: busy, stack: stacked })}
            {onScanBill ? (
              <>
                {footDivider}
                {footAction('Scan a bill', 'camera', onScanBill, {
                  testID: 'scan-bill-home',
                  hint: 'Photograph a bill or pick a photo, and Finnri fills in the entry.',
                  disabled: busy,
                  stack: stacked,
                })}
              </>
            ) : null}
            {onAddManually ? (
              <>
                {footDivider}
                {footAction('Add manually', 'plus', onAddManually, {
                  testID: 'add-manually-home',
                  disabled: busy,
                  stack: stacked,
                })}
              </>
            ) : null}
          </View>
        )}
      </View>
      {creditNote && !typing ? (
        <PressableView
          accessibilityRole="button"
          accessibilityLabel={`${creditNote.text}. ${creditNote.actionLabel}`}
          onPress={creditNote.onAction}
          style={styles.note}
          pressedStyle={styles.pressed}>
          <LineIcon name="sparkle" size={14} color={colors.warning} />
          <ThemedText tone="muted" numberOfLines={1} style={styles.noteText}>
            {creditNote.text}
          </ThemedText>
          <View style={styles.noteAction}>
            <ThemedText style={[styles.noteLabel, { color: colors.text }]}>
              {creditNote.actionLabel}
            </ThemedText>
            <LineIcon name="chev" size={16} color={colors.text} />
          </View>
        </PressableView>
      ) : null}
    </View>
  );
}

/**
 * Board R25-A-Home and R38-Home-Capture: the card in its colour on the lifted
 * shadow, a 72dp mic in an 8dp halo, and a 60dp foot under a hairline.
 */
const styles = StyleSheet.create({
  // Not clipped: on a loud sentence the mic's rings travel past the card's
  // left edge, and cutting them off there reads as a rendering fault.
  card: {
    marginHorizontal: 16,
    borderRadius: 28,
    borderWidth: 1,
  },
  cardBlocked: {
    paddingBottom: 16,
  },
  // The mic sits 20 under the card's top and 26 in from its side; the halo
  // around it takes 8 of each, and of the 22 to the words.
  hero: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingTop: 12,
    paddingBottom: 6,
    paddingLeft: 18,
    paddingRight: 18,
  },
  micFrame: {
    width: MIC_FRAME,
    height: MIC_FRAME,
    borderRadius: MIC_FRAME / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  micHalo: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: MIC_FRAME / 2,
  },
  mic: {
    width: MIC_SIZE,
    height: MIC_SIZE,
    borderRadius: MIC_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stop: {
    width: 22,
    height: 22,
    borderRadius: 6,
  },
  pulseRing: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: 999,
  },
  heroText: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    fontSize: 20,
    lineHeight: 26,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  body: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '500',
  },
  // A plain Text (it fades), so it names the app's font itself.
  sample: {
    marginTop: 4,
    fontFamily: Fonts.body,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '700',
  },
  timer: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  timerTrack: { flex: 1, height: 6, borderRadius: 3, overflow: 'hidden' },
  timerFill: { height: 6, borderRadius: 3 },
  timerText: { fontSize: 12, lineHeight: 16, fontWeight: '700', fontVariant: ['tabular-nums'] },
  footer: {
    height: 60,
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    borderTopWidth: 1,
  },
  /** A state with no foot keeps the air the foot's margin gave. */
  noFooter: {
    height: 10,
  },
  // Equal shares, so two or three ways in sit evenly across the card.
  footerAction: {
    flex: 1,
    minWidth: 0,
    height: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 6,
  },
  footerActionStacked: {
    flexDirection: 'column',
    gap: 3,
  },
  footerDivider: {
    width: 1,
    height: 24,
  },
  footerLabel: {
    flexShrink: 1,
    fontSize: 13,
    lineHeight: 16,
    fontWeight: '600',
  },
  dismiss: {
    width: 44,
    height: 44,
    marginTop: -4,
    marginRight: -10,
    alignSelf: 'flex-start',
    alignItems: 'center',
    justifyContent: 'center',
  },
  blockedActions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 8,
    marginHorizontal: 16,
  },
  // 46 tall, as drawn: between two of the shared button's own heights.
  blockedButton: {
    height: 46,
    borderRadius: 23,
    paddingLeft: 18,
    paddingRight: 18,
  },
  blockedMain: {
    flex: 1,
  },
  footnote: {
    marginTop: 10,
    marginHorizontal: 20,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
    textAlign: 'center',
  },
  noteBackdrop: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: NOTE_BACKDROP,
  },
  note: {
    minHeight: 44,
    marginTop: 8,
    marginHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  noteText: {
    flex: 1,
    minWidth: 0,
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '600',
  },
  noteAction: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  noteLabel: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '800',
  },
  typeFace: {
    paddingTop: 16,
    paddingHorizontal: 16,
    paddingBottom: 6,
  },
  typeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  field: {
    flex: 1,
    minWidth: 0,
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: 14,
    paddingRight: 6,
    borderWidth: 2,
    borderRadius: 20,
  },
  // A plain TextInput, so it names the app's font itself.
  input: {
    flex: 1,
    minWidth: 0,
    maxHeight: 82,
    paddingTop: 12,
    paddingBottom: 12,
    fontFamily: Fonts.body,
    fontSize: 15,
    fontWeight: '600',
  },
  iconButton: {
    height: 36,
    width: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendButton: {
    height: 52,
    width: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sending: {
    opacity: 0.7,
  },
  typeHelp: {
    marginTop: 10,
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '500',
  },
  inactive: {
    opacity: 0.45,
  },
  pressed: {
    opacity: 0.7,
  },
});
