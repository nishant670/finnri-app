import React, { useEffect, useState } from 'react';
import { Platform, StyleSheet, useColorScheme as useSystemColorScheme, useWindowDimensions, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';

import { FinnriLogoMark } from '@/components/FinnriLogoMark';
import { FinnriWordmark } from '@/components/FinnriWordmark';
import { SPLASH_TILE_DP } from '@/constants/brand';
import { Colors, Fonts, getMoodColors } from '@/constants/theme';
import { useAppMoodStore } from '@/hooks/use-app-mood-store';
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
/** How long the finished intro stays on screen before Home takes over. */
const HOLD_MS = 650;
/** Android 13: the first version that lets the app pick its splash style. */
const SPLASH_THEME_API = 33;

/**
 * The background Android drew the native splash on, when it can't be the
 * user's mood: before Android 13 the system only knows the manifest's style,
 * the default Finnri mood in the phone's light or dark. `null` where it matches.
 */
function useManifestSplashGround(): string | null {
  const phoneDark = useSystemColorScheme() === 'dark';
  if (Platform.OS !== 'android' || Number(Platform.Version) >= SPLASH_THEME_API) return null;
  return getMoodColors('finnri')[phoneDark ? 'dark' : 'light'].background;
}

/** True once the stored mood is loaded, so the first frame draws the user's background. */
function useMoodHydrated() {
  const [hydrated, setHydrated] = useState(() => useAppMoodStore.persist.hasHydrated());
  useEffect(() => {
    if (hydrated) return undefined;
    const stop = useAppMoodStore.persist.onFinishHydration(() => setHydrated(true));
    // It may have finished between the first render and this effect.
    if (useAppMoodStore.persist.hasHydrated()) setHydrated(true);
    return stop;
  }, [hydrated]);
  return hydrated;
}

/**
 * The launch intro, continuing the native splash without a seam.
 *
 * Android draws the native splash before any JS runs: the charcoal logo tile
 * (the launcher icon's) on the user's mood background, light or dark
 * (`plugins/withFinnriSplashThemes.js`). This screen's first frame is exactly
 * that, the same background and a tile of the same size in the same place, so
 * the hand-off can't be seen. Then the tile settles to its intro size and rises,
 * the tagline's two halves follow, then the wordmark.
 *
 * Before Android 13 the native splash can only use the default mood, so the
 * intro starts on that and fades to the user's own background as the tile moves.
 * Nothing is drawn until the stored mood has loaded, or the first frame would
 * be the default mood and then jump.
 *
 * Reduced motion shows the finished frame at once.
 */
export function FinnriSplashScreen({ onFirstFrame, onAnimationComplete }: FinnriSplashScreenProps) {
  const theme = Colors[useColorScheme() ?? 'light'];
  const motion = useMotion();
  const hydrated = useMoodHydrated();
  const manifestGround = useManifestSplashGround();
  const fromGround = manifestGround && manifestGround.toUpperCase() !== theme.background.toUpperCase() ? manifestGround : null;
  // The window until the first layout, then this view's own size: under
  // edge-to-edge it is the whole screen, which is what the native splash
  // centres its logo in, and some phones' window height leaves out the
  // navigation bar.
  const window = useWindowDimensions();
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const width = size?.width ?? window.width;
  const height = size?.height ?? window.height;

  const tileScale = useSharedValue(1);
  const ground = useSharedValue(1);
  const lift = useSharedValue(0);
  const line1 = useSharedValue(0);
  const line2 = useSharedValue(0);
  const footer = useSharedValue(0);

  useEffect(() => {
    // Waits for the first layout: every position below comes from it, and
    // starting on the window's guess could shift the tile mid-move.
    if (!size || !hydrated) return undefined;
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
    // Runs once per launch, as soon as the size and the mood are known.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size !== null && hydrated]);

  const start = () => {
    const settle = motion.enter('intro');
    tileScale.value = withTiming(TILE / SPLASH_TILE_DP, settle);
    lift.value = withTiming(-LIFT, settle);
    ground.value = withTiming(0, settle);

    // The words start once the tile has mostly arrived.
    const after = Math.round(motion.duration('intro') * 0.6);
    const reveal = motion.enter('base');
    line1.value = withDelay(after + motion.stagger(0, 'intro'), withTiming(1, reveal));
    line2.value = withDelay(after + motion.stagger(1, 'intro'), withTiming(1, reveal));
    footer.value = withDelay(after + motion.stagger(2, 'intro'), withTiming(1, reveal));

    const total = after + motion.stagger(2, 'intro') + motion.duration('base') + HOLD_MS;
    return setTimeout(() => onAnimationComplete?.(), total);
  };

  const groundStyle = useAnimatedStyle(() => ({ opacity: ground.value }));
  const tileStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: lift.value }, { scale: tileScale.value }],
  }));
  const rise = (value: { value: number }) => {
    'worklet';
    return { opacity: value.value, transform: [{ translateY: (1 - value.value) * 8 }] };
  };
  const line1Style = useAnimatedStyle(() => rise(line1));
  const line2Style = useAnimatedStyle(() => rise(line2));
  const footerStyle = useAnimatedStyle(() => ({ opacity: footer.value * 0.35 }));

  const centreX = width / 2;
  const centreY = height / 2;

  return (
    <View
      style={[styles.container, { backgroundColor: theme.background }]}
      onLayout={(event) => setSize(event.nativeEvent.layout)}
      accessible
      accessibilityRole="image"
      accessibilityLabel="Finnri. Track money. Save money.">
      {fromGround ? (
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { backgroundColor: fromGround }, groundStyle]}
        />
      ) : null}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.centred,
          { left: centreX - SPLASH_TILE_DP / 2, top: centreY - SPLASH_TILE_DP / 2 },
          tileStyle,
        ]}>
        <FinnriLogoMark size={SPLASH_TILE_DP} />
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
