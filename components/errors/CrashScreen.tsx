import { MaterialCommunityIcons } from '@expo/vector-icons';
import { type ErrorBoundaryProps, usePathname, useRouter, useSegments } from 'expo-router';
import React, { useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/Button';
import { useAuthStore } from '@/hooks/use-auth-store';
import { useBottomInset } from '@/hooks/use-bottom-inset';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { reportHandledError } from '@/lib/crash-reporting';
import { noteSessionTrouble } from '@/lib/session-popups';

/**
 * What a render error shows instead of a white screen (APP-2).
 *
 * Two boundaries use it:
 *
 * - `ScreenCrashBoundary`, handed to the root Stack as
 *   `unstable_screenErrorBoundary`. Expo Router wraps every leaf screen in it,
 *   tab screens included, so a crash takes out one screen and nothing else: the
 *   tab bar stays, Back still works, and the app lock (`RelockOverlay`, mounted
 *   beside the Stack) keeps guarding.
 * - `RootCrashBoundary`, exported from `app/_layout.tsx` as `ErrorBoundary`.
 *   The last resort, for a crash in the root layout or its providers. Nothing
 *   of the app is mounted under it, the lock included, so it offers nothing
 *   but a fresh start: retrying remounts the root layout, which replays the
 *   launch splash and sends the person to the PIN screen again if they have
 *   one.
 *
 * The report carries the route pattern (`entry/[id]`, never the id) and the
 * error itself. The error's message is not shown outside development: it can
 * quote whatever the screen was drawing.
 */

type Variant = 'screen' | 'root';

/** Routes where "Home" would walk past the PIN screen or a sign-in. */
const NO_HOME_ROUTES = new Set(['/lock', '/auth', '/onboarding']);

/**
 * The same crash, on the same route, is reported once per this long. A screen
 * that throws on every render throws a new Error each time Try again is
 * tapped, and each would otherwise be one more report of the same thing.
 */
const REPORT_AGAIN_AFTER_MS = 10 * 60 * 1000;
const lastReported = new Map<string, number>();

/** For tests: forget which crashes have been reported. */
export const forgetReportedCrashes = () => lastReported.clear();

function useReportOnce(error: Error, boundary: Variant) {
  const segments = useSegments();
  const route = segments.join('/') || 'index';
  const reported = useRef<Error | null>(null);
  useEffect(() => {
    if (reported.current === error) return;
    reported.current = error;
    noteSessionTrouble();
    const key = `${boundary}|${route}|${error.name}|${error.message}`;
    const now = Date.now();
    const last = lastReported.get(key);
    if (last !== undefined && now - last < REPORT_AGAIN_AFTER_MS) return;
    lastReported.set(key, now);
    reportHandledError(error, { where: 'ErrorBoundary', boundary, route });
  }, [boundary, error, route]);
}

function CrashScreen({ error, retry, variant }: ErrorBoundaryProps & { variant: Variant }) {
  const { colors } = useThemeTokens();
  const router = useRouter();
  const pathname = usePathname();
  const signedIn = useAuthStore((state) => Boolean(state.user));
  const topInset = useSafeAreaInsets().top;
  const bottomInset = useBottomInset(24);
  useReportOnce(error, variant);

  // Home for a signed-in person on some other screen, and never from the PIN
  // screen or a sign-in step: from there it would skip the lock. The root
  // boundary has no Home: its Try again replays the launch, which routes them
  // itself (`resolveInitialRoute`), to the PIN screen first if they have one.
  const canGoHome = variant === 'screen' && signedIn && pathname !== '/' && !NO_HOME_ROUTES.has(pathname);

  const goHome = () => {
    if (router.canDismiss()) router.dismissTo('/');
    else router.replace('/');
  };

  return (
    <View
      testID="crash-screen"
      style={[
        styles.root,
        { backgroundColor: colors.background, paddingTop: topInset + 24, paddingBottom: bottomInset },
      ]}>
      <View style={styles.body}>
        <View style={[styles.icon, { backgroundColor: colors.secondary }]}>
          <MaterialCommunityIcons name="alert-circle-outline" size={34} color={colors.accent} />
        </View>
        <ThemedText variant="sectionTitle" style={styles.center} accessibilityRole="header">
          Something went wrong
        </ThemedText>
        <ThemedText tone="mutedStrong" style={[styles.center, styles.message]}>
          {variant === 'root'
            ? 'Finnri hit a problem. Your entries are safe.'
            : 'This screen hit a problem. Your entries are safe.'}
        </ThemedText>
        {__DEV__ ? (
          <ThemedText tone="muted" style={[styles.center, styles.message]} numberOfLines={4}>
            {error.message}
          </ThemedText>
        ) : null}
      </View>
      <View style={styles.actions}>
        <Button label="Try again" onPress={() => void retry()} />
        {canGoHome ? (
          <Button label="Go to Home" variant="outline" height={48} onPress={goHome} />
        ) : null}
      </View>
    </View>
  );
}

export function ScreenCrashBoundary(props: ErrorBoundaryProps) {
  return <CrashScreen {...props} variant="screen" />;
}

export function RootCrashBoundary(props: ErrorBoundaryProps) {
  return <CrashScreen {...props} variant="root" />;
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    paddingHorizontal: 24,
  },
  body: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  icon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  center: {
    textAlign: 'center',
  },
  message: {
    marginTop: 8,
  },
  actions: {
    gap: 12,
  },
});
