import { Colors, Fonts } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';

import { FinnriLogoMark } from '@/components/FinnriLogoMark';
import { FinnriWordmark } from '@/components/FinnriWordmark';

interface FinnriSplashScreenProps {
  onAnimationComplete?: () => void;
}

export function FinnriSplashScreen({ onAnimationComplete }: FinnriSplashScreenProps) {
  const colorScheme = useColorScheme() ?? 'light';
  const theme = Colors[colorScheme];
  
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const scaleAnim = useRef(new Animated.Value(0.9)).current;
  const slideAnim = useRef(new Animated.Value(10)).current;

  useEffect(() => {
    let completionTimer: ReturnType<typeof setTimeout> | undefined;
    const animation = Animated.parallel([
      Animated.timing(fadeAnim, {
        toValue: 1,
        duration: 800,
        useNativeDriver: true,
      }),
      Animated.spring(scaleAnim, {
        toValue: 1,
        friction: 8,
        tension: 40,
        useNativeDriver: true,
      }),
      Animated.timing(slideAnim, {
        toValue: 0,
        duration: 800,
        useNativeDriver: true,
      }),
    ]);

    animation.start(({ finished }) => {
      if (finished) {
        completionTimer = setTimeout(() => {
          onAnimationComplete?.();
        }, 1500);
      }
    });

    return () => {
      animation.stop();
      if (completionTimer) {
        clearTimeout(completionTimer);
      }
    };
  }, [fadeAnim, onAnimationComplete, scaleAnim, slideAnim]);

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <Animated.View 
        style={[
          styles.content,
          { 
            opacity: fadeAnim,
            transform: [{ scale: scaleAnim }]
          }
        ]}
      >
        {/* Logo Container */}
        <FinnriLogoMark size={100} style={styles.logoContainer} />

        {/* Tagline */}
        <Animated.View style={{ transform: [{ translateY: slideAnim }] }}>
          <Text style={[styles.tagline, { color: theme.text, fontFamily: Fonts.title }]}>
            Track money. Save money.
          </Text>
        </Animated.View>
      </Animated.View>

      {/* Footer: the outlined wordmark (the brand never types the name). */}
      <View style={styles.footer}>
        <FinnriWordmark height={16} color={theme.text} style={{ opacity: 0.35 }} />
      </View>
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
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    alignItems: 'center',
  },
  // Size, radius and ground come from the mark itself; what is left here is
  // only what this screen adds on top of it. No shadow: the brand rules keep
  // the mark flat.
  logoContainer: {
    marginBottom: 24,
  },
  tagline: {
    fontSize: 18,
    fontWeight: '600',
    letterSpacing: -0.5,
  },
  footer: {
    position: 'absolute',
    bottom: 50,
  },
});
