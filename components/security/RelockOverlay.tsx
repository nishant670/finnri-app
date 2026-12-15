import { useRouter } from 'expo-router';
import React, { useEffect } from 'react';
import { AppState, Modal } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AuthPinLoginScreen } from '@/components/auth/AuthPinLoginScreen';
import { useAuthStore } from '@/hooks/use-auth-store';
import { usePinUnlock } from '@/hooks/use-pin-unlock';
import { LockSurfaceContext } from '@/hooks/use-relock-gate';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import {
  noteBackgrounded,
  noteForegrounded,
  unlockApp,
  useAppRelock,
} from '@/lib/app-relock';
import { settleLaunch, useLaunchHandoff } from '@/lib/launch-handoff';
import { unregisterPushDevice } from '@/lib/push-device';
import { markAppOpen } from '@/lib/push-tap';

/**
 * The app lock over a running app (SEC-9, `lib/app-relock.ts`).
 *
 * A full-screen modal rather than a route: the screen underneath, a half-filled
 * form included, is exactly where unlocking leaves the person. Being a modal it
 * also covers any sheet that was open. Back does nothing while it is up.
 *
 * Only what was open before it: on Android the modal shown last sits on top,
 * so every dialog and sheet waits for the unlock before it opens
 * (`useOpenAfterUnlock`). Its own content is exempt (`LockSurfaceContext`).
 *
 * Mounted once, at the root; it also watches the app going to the background
 * and coming back.
 */
export function RelockOverlay() {
  const router = useRouter();
  const locked = useAppRelock((state) => state.locked);
  const { token, clearAuth } = useAuthStore();
  const { colors } = useThemeTokens();

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'background') noteBackgrounded();
      else if (state === 'active') noteForegrounded();
    });
    return () => subscription.remove();
  }, []);

  const switchAccount = () => {
    // Whoever signs in next may not be this person: their bills must stop
    // reaching this phone now, and nothing held for them may open.
    if (token) void unregisterPushDevice(token);
    unlockApp();
    settleLaunch({ toHome: false });
    markAppOpen();
    clearAuth();
    router.replace('/auth');
  };

  const { handleUnlock, isLoading, error } = usePinUnlock({
    onUnlocked: () => {
      const { captureUri, typingRequested } = useLaunchHandoff.getState();
      unlockApp();
      settleLaunch({ toHome: true });
      // A widget recording or Type tap that arrived while locked is Home's.
      if (captureUri || typingRequested) router.navigate('/');
      // Links and push taps held behind the lock open now, over this screen.
      markAppOpen((destination) => router.push(destination));
    },
    onNoUser: switchAccount,
  });

  if (!locked) return null;

  return (
    <Modal
      visible
      animationType="none"
      statusBarTranslucent
      onRequestClose={() => undefined}
      testID="relock-overlay">
      <LockSurfaceContext.Provider value>
        <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
          <AuthPinLoginScreen
            onContinue={handleUnlock}
            onSecondary={switchAccount}
            isLoading={isLoading}
            errorMessage={error}
          />
        </SafeAreaView>
      </LockSurfaceContext.Provider>
    </Modal>
  );
}
