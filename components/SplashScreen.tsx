import React, { useEffect, useState } from 'react';
import { StyleSheet, useColorScheme as useSystemColorScheme, useWindowDimensions, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

import { FinnriWordmark } from '@/components/FinnriWordmark';
import {
  BRAND,
  FINNRI_MARK_PATH,
  FINNRI_TILE_MARK_RATIO,
  SPLASH_MARK_HEIGHT_DP,
  finnriMarkTransform,
} from '@/constants/brand';
import { Colors, Fonts } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useMotion } from '@/hooks/use-motion';

interface FinnriSplashScreenProps {
  /** Its first frame is on screen: the native splash can go. */
  onFirstFrame?: () => void;
  onAnimationComplete?: () => void;
}

/** The logo tile the intro settles into. */
const TILE = 88;
/** How far the tile rises from the centre to make room for the tagline. */
const LIFT = 32;
/** The tile's corner, as a share of its side (the brand's 22.5 on 100). */
const TILE_RADIUS = 0.225;
/** Ground behind the native splash in dark mode (app.json, expo-splash-screen). */
const NATIVE_DARK_GROUND = '#1A1A1A';
/** How long the finished intro stays on screen before Home takes over. */
const HOLD_MS = 650;

/**
 * The launch intro, continuing the native splash without a seam.
 *
 * Android draws the native splash before any JS runs: coral with the bare mark
 * (or ink with a coral mark in dark mode). This screen's first frame is exactly
 * that, the same colours and a mark of the same size in the same place, so the
 * hand-off can't be seen. Then, in one move, the coral draws itself in around
 * the mark until it is the logo tile, the mark settling at the brand's ratio
 * inside it; the tagline's two halves follow, then the wordmark.
 *
 * In dark mode the native splash has no coral ground, so the tile grows in
 * from the mark instead and the mark turns from coral to charcoal on it.
 * Reduced motion shows the finished frame at once.
 */
export function FinnriSplashScreen({ onFirstFrame, onAnimationComplete }: FinnriSplashScreenProps) {
  const theme = Colors[useColorScheme() ?? 'light'];
  // The native splash follows the phone, not the app's own appearance setting.
  const nativeDark = useSystemColorScheme() === 'dark';
  const motion = useMotion();
  // The window until the first layout, then this view's own size: under
  // edge-to-edge it is the whole screen, which is what the native splash
  // centres its mark in, and some phones' window height leaves out the
  // navigation bar.
  const window = useWindowDimensions();
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const width = size?.width ?? window.width;
  const height = size?.height ?? window.height;
  const tileScale = TILE / (Math.max(width, height) * 2.4);

  // A rounded square big enough that its corners sit off-screen at full size.
  const cover = Math.max(width, height) * 2.4;
  // The mark starts at the native splash's size and ends at the tile's ratio.
  const markEnd = (TILE * FINNRI_TILE_MARK_RATIO) / SPLASH_MARK_HEIGHT_DP;
  const markBox = SPLASH_MARK_HEIGHT_DP / FINNRI_TILE_MARK_RATIO;

  const coverScale = useSharedValue(nativeDark ? 0 : 1);
  const markScale = useSharedValue(1);
  const lift = useSharedValue(0);
  const ground = useSharedValue(nativeDark ? 1 : 0);
  const coralInk = useSharedValue(nativeDark ? 1 : 0);
  const line1 = useSharedValue(0);
  const line2 = useSharedValue(0);
  const footer = useSharedValue(0);

  useEffect(() => {
    // Waits for the first layout: every position below comes from it, and
    // starting on the window's guess could shift the mark mid-move.
    if (!size) return undefined;
    // Laid out, so this frame draws the native splash's picture. Hide the
    // native one behind it, then move from the frame after.
    let done: ReturnType<typeof setTimeout> | undefined;
    let next = 0;
    const first = requestAnimationFrame(() => {
      onFirstFrame?.();
      next = requestAnimationFrame(() => {
        done = start();
      });
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(next);
      if (done) clearTimeout(done);
    };
    // Runs once per launch, as soon as the size is known.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size !== null]);

  const start = () => {
    const settle = motion.enter('intro');
    coverScale.value = withTiming(tileScale, settle);
    markScale.value = withTiming(markEnd, settle);
    lift.value = withTiming(-LIFT, settle);
    ground.value = withTiming(0, settle);
    coralInk.value = withTiming(0, settle);

    // The words start once the tile has mostly arrived.
    const after = Math.round(motion.duration('intro') * 0.6);
    const reveal = motion.enter('base');
    line1.value = withDelay(after + motion.stagger(0, 'intro'), withTiming(1, reveal));
    line2.value = withDelay(after + motion.stagger(1, 'intro'), withTiming(1, reveal));
    footer.value = withDelay(after + motion.stagger(2, 'intro'), withTiming(1, reveal));

    const total = after + motion.stagger(2, 'intro') + motion.duration('base') + HOLD_MS;
    return setTimeout(() => onAnimationComplete?.(), total);
  };

  const coverStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: lift.value }, { scale: coverScale.value }],
  }));
  const markStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: lift.value }, { scale: markScale.value }],
  }));
  const coralMarkStyle = useAnimatedStyle(() => ({ opacity: coralInk.value }));
  const groundStyle = useAnimatedStyle(() => ({ opacity: ground.value }));
  const rise = (value: { value: number }) => {
    'worklet';
    return { opacity: value.value, transform: [{ translateY: (1 - value.value) * 8 }] };
  };
  const line1Style = useAnimatedStyle(() => rise(line1));
  const line2Style = useAnimatedStyle(() => rise(line2));
  const footerStyle = useAnimatedStyle(() => ({ opacity: footer.value * 0.35 }));

  const centreX = width / 2;
  const centreY = height / 2;
  const mark = (fill: string) => (
    <Svg width={markBox} height={markBox} viewBox="0 0 100 100">
      <Path d={FINNRI_MARK_PATH} fill={fill} transform={finnriMarkTransform(FINNRI_TILE_MARK_RATIO)} />
    </Svg>
  );

  return (
    <View
      style={[styles.container, { backgroundColor: theme.background }]}
      onLayout={(event) => setSize(event.nativeEvent.layout)}
      accessible
      accessibilityRole="image"
      accessibilityLabel="Finnri. Track money. Save money.">
      <Animated.View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { backgroundColor: NATIVE_DARK_GROUND }, groundStyle]}
      />
      <Animated.View
        pointerEvents="none"
        style={[
          styles.centred,
          {
            width: cover,
            height: cover,
            left: centreX - cover / 2,
            top: centreY - cover / 2,
            borderRadius: cover * TILE_RADIUS,
            backgroundColor: BRAND.coral,
          },
          coverStyle,
        ]}
      />
      <Animated.View
        pointerEvents="none"
        style={[
          styles.centred,
          { width: markBox, height: markBox, left: centreX - markBox / 2, top: centreY - markBox / 2 },
          markStyle,
        ]}>
        {mark(BRAND.charcoal)}
        <Animated.View style={[StyleSheet.absoluteFill, coralMarkStyle]}>{mark(BRAND.coral)}</Animated.View>
      </Animated.View>

      <View style={[styles.tagline, { top: centreY - LIFT + TILE / 2 + 24 }]}>
        <Animated.Text style={[styles.taglineText, { color: theme.text, fontFamily: Fonts.title }, line1Style]}>
          Track money.
        </Animated.Text>
        <Animated.Text style={[styles.taglineText, { color: theme.text, fontFamily: Fonts.title }, line2Style]}>
          Save money.
        </Animated.Text>
      </View>

      {/* Footer: the outlined wordmark (the brand never types the name). */}
      <Animated.View style={[styles.footer, footerStyle]}>
        <FinnriWordmark height={16} color={theme.text} />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 9999,
    overflow: 'hidden',
  },
  centred: {
    position: 'absolute',
  },
  tagline: {
    position: 'absolute',
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 6,
  },
  taglineText: {
    fontSize: 18,
    fontWeight: '600',
    letterSpacing: -0.5,
  },
  footer: {
    position: 'absolute',
    bottom: 50,
    left: 0,
    right: 0,
    alignItems: 'center',
  },
});
