import { useEffect } from 'react';
import { Pressable, StyleSheet, type SwitchProps, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { useMotion } from '@/hooks/use-motion';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { haptics } from '@/lib/haptics';

/** The drawn switch: a 50 by 30 track with a 24 knob, 3 in from each end. */
const TRACK_WIDTH = 50;
const TRACK_HEIGHT = 30;
const KNOB = 24;
const INSET = 3;
const TRAVEL = TRACK_WIDTH - KNOB - INSET * 2;
/** The track is 30 tall; the touch target is 44. */
const HIT_SLOP = { top: 7, bottom: 7, left: 4, right: 4 };
/** The knob when on, in every mood and in dark: the one white in the drawings. */
const KNOB_ON = '#FFFFFF';

/**
 * Finnri's own switch, with the tap it always deserved.
 *
 * It takes React Native's `Switch` props so every screen that draws one keeps
 * working, but it is drawn here and not by the platform: Android's stock
 * switch is small, grey-thumbed and cannot be shaped, and the redesign draws
 * one switch for every mood (accent track when on, the quiet "off" ink when
 * off, a white knob that turns the card colour when off). A caller's own
 * `trackColor` / `thumbColor` are therefore ignored on purpose: nine switches
 * had drifted into four colourings.
 *
 * The feedback belongs to the *control*, not to each screen that happens to
 * draw one. It fires on the value the switch is moving *to*, which is why
 * `toggle` takes a boolean at all — Android distinguishes `TOGGLE_ON` from
 * `TOGGLE_OFF`, and a switch that feels the same going both ways is a switch
 * you have to look at to know what you did.
 *
 * Deliberately fires before `onValueChange` rather than after: several of these
 * handlers are async and one of them prompts for biometrics, so waiting on the
 * outcome would put the tap anywhere between "immediately" and "after the
 * fingerprint sheet". The switch has already moved; the hand should say so.
 */
export function HapticSwitch({
  value = false,
  onValueChange,
  disabled = false,
  style,
  // Accepted and dropped: see above.
  trackColor: _trackColor,
  thumbColor: _thumbColor,
  ios_backgroundColor: _iosBackgroundColor,
  onChange: _onChange,
  ...rest
}: SwitchProps) {
  const { colors, shadows } = useThemeTokens();
  const motion = useMotion();
  const progress = useSharedValue(value ? 1 : 0);
  const duration = motion.duration('base');

  useEffect(() => {
    progress.value = withTiming(value ? 1 : 0, { duration });
  }, [duration, progress, value]);

  const change = (next: boolean) => {
    if (disabled) return;
    haptics.toggle(next);
    void onValueChange?.(next);
  };

  // Two flat layers cross-fade (off under on) instead of a colour being
  // recomputed each frame: opacity and a slide are all that animate.
  const onStyle = useAnimatedStyle(() => ({ opacity: progress.value }));
  const knobStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: progress.value * TRAVEL }],
  }));

  return (
    <Pressable
      accessibilityRole="switch"
      hitSlop={HIT_SLOP}
      {...rest}
      // Screens and tests read `value` and drive `valueChange` on a switch, as
      // they did on the platform's; a tap is the same thing with the value
      // flipped. Neither is a View prop, so the platform ignores both.
      {...({ onValueChange: change, value } as object)}
      accessibilityState={{ checked: value, disabled }}
      disabled={disabled}
      onPress={() => change(!value)}
      style={[
        { width: TRACK_WIDTH, height: TRACK_HEIGHT, flexShrink: 0 },
        disabled ? { opacity: 0.5 } : null,
        style,
      ]}>
      <View
        pointerEvents="none"
        style={{
          flex: 1,
          borderRadius: TRACK_HEIGHT / 2,
          justifyContent: 'center',
          paddingHorizontal: INSET,
          backgroundColor: colors.off,
          overflow: 'hidden',
        }}>
        <Animated.View
          style={[StyleSheet.absoluteFill, { backgroundColor: colors.accent }, onStyle]}
        />
        <Animated.View
          style={[
            { width: KNOB, height: KNOB, borderRadius: KNOB / 2, backgroundColor: colors.card },
            shadows.knob,
            knobStyle,
          ]}>
          <Animated.View
            style={[
              StyleSheet.absoluteFill,
              { borderRadius: KNOB / 2, backgroundColor: KNOB_ON },
              onStyle,
            ]}
          />
        </Animated.View>
      </View>
    </Pressable>
  );
}
