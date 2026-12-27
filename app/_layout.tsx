import { DarkTheme, DefaultTheme, ThemeProvider } from 'expo-router/react-navigation';
import { Stack, usePathname, useRouter } from 'expo-router';
import { useColorScheme as useNativeWindColorScheme } from 'nativewind';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import Constants from 'expo-constants';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider, initialWindowMetrics } from 'react-native-safe-area-context';
import 'react-native-reanimated';

// Must load before any component calls setColorScheme: NativeWind reads the
// compiled darkMode setting from this stylesheet and throws without it.
import '../global.css';

import { RootCrashBoundary, ScreenCrashBoundary } from '@/components/errors/CrashScreen';
import { RelockOverlay } from '@/components/security/RelockOverlay';
import { AppUpdateWatcher } from '@/components/update/AppUpdateWatcher';
import { FinnriSplashScreen } from '@/components/SplashScreen';
import { TransactionDeleteProvider } from '@/components/transactions/TransactionDeleteProvider';
import { AppToastHost } from '@/components/ui/AppToastHost';
import { AppDialogProvider } from '@/components/ui/AppDialogProvider';
import { DatePickerProvider } from '@/components/ui/DatePickerProvider';
import { useAppMoodStore } from '@/hooks/use-app-mood-store';
import { useAuthStore } from '@/hooks/use-auth-store';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useMotion } from '@/hooks/use-motion';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { startAnalytics, track } from '@/lib/analytics';
import { analyticsScreen } from '@/lib/analytics-screens';
import { startInstallAnalytics } from '@/lib/install-analytics';
import { installApiSessionGuard } from '@/lib/api-session';
import { initCrashReporting, reportHandledError } from '@/lib/crash-reporting';
import { secureLocalSecurityPin } from '@/lib/security';
import { takeInstallReferrerInvite } from '@/lib/install-referrer-invite';
import { beginLaunch, settleLaunchFor } from '@/lib/launch-handoff';
import { unlockApp } from '@/lib/app-relock';
import { useAppUpdateStore } from '@/lib/app-update';
import { hasCompletedOnboarding } from '@/lib/onboarding';
import { noteRatingEligibleSince } from '@/lib/rating-prompt';
import { startRecentsPrivacy } from '@/lib/recents-privacy';
import {
  isNewPushTap,
  openAfterLaunch,
  markAppLaunching,
  markAppOpen,
  markPushTapRead,
  openPushDestination,
  pushTapDestination,
} from '@/lib/push-tap';

export const unstable_settings = {
  anchor: '(tabs)',
};

/**
 * APP-2: the last resort, for a crash in this layout or its providers. Screen
 * crashes stop at the Stack's `unstable_screenErrorBoundary` below, inside the
 * providers and beside the app lock. See `components/errors/CrashScreen`.
 */
export const ErrorBoundary = RootCrashBoundary;

// Before anything else that can throw. A crash during startup is the one this
// app most needs to hear about and the one a late init would miss.
initCrashReporting();

// Prevent the splash screen from auto-hiding before asset loading is complete.
SplashScreen.preventAutoHideAsync();
// The in-app intro's first frame repeats the native splash exactly, so the
// native one goes at once. A fade showed both marks at the same time.
// `fade` is iOS-only; Android fades for `duration` ms (400 by default), so the
// zero is what does it there. Not a motion timing: it removes one.
// eslint-disable-next-line no-restricted-syntax
SplashScreen.setOptions({ fade: false, duration: 0 });

/** Longest the native splash may stay if the intro never reports its first frame. */
const NATIVE_SPLASH_BACKSTOP_MS = 3000;

/**
 * One frame's grace on top of a transition's own duration. The transition is
 * finished by then and the splash can come down without showing its tail.
 */
const FRAME_MS = 16;

/**
 * Resolves once the persisted auth store has been read off disk. Until it has,
 * `user` is `undefined` — indistinguishable from a signed-out user, which is
 * how a returning user ends up looking at Welcome.
 */
const waitForAuthHydration = () =>
  new Promise<void>((resolve) => {
    if (useAuthStore.persist.hasHydrated()) {
      resolve();
      return;
    }
    const unsubscribe = useAuthStore.persist.onFinishHydration(() => {
      unsubscribe();
      resolve();
    });
  });

/**
 * Where a cold start belongs. Only meaningful after hydration.
 */
const resolveInitialRoute = async () => {
  const currentUser = useAuthStore.getState().user;
  // A PIN saved by 1.10 or earlier moves to encrypted storage. Nothing waits for it.
  void secureLocalSecurityPin(currentUser?.uuid);

  if (currentUser) {
    return currentUser.has_pin || currentUser.biometrics_enabled ? '/lock' : '/(tabs)';
  }

  // Installed from a group invite link: open that invite rather than the
  // generic welcome. It sends a signed-out user through sign-in and back.
  const inviteToken = await takeInstallReferrerInvite();
  if (inviteToken) {
    return { pathname: '/invite/split/[token]', params: { token: inviteToken } } as const;
  }

  return (await hasCompletedOnboarding()) ? '/auth' : '/onboarding';
};

export default function RootLayout() {
  const colorScheme = useColorScheme();
  const { setColorScheme } = useNativeWindColorScheme();
  const appearance = useAppMoodStore((state) => state.appearance);
  const themeTokens = useThemeTokens();
  const motion = useMotion();
  const [isAppReady, setIsAppReady] = useState(false);
  const [showCustomSplash, setShowCustomSplash] = useState(true);
  const { clearAuth, token } = useAuthStore();
  const router = useRouter();
  const pathname = usePathname();
  const navigationTheme = useMemo(
    () => ({
      ...(colorScheme === 'dark' ? DarkTheme : DefaultTheme),
      colors: {
        ...(colorScheme === 'dark' ? DarkTheme.colors : DefaultTheme.colors),
        primary: themeTokens.colors.accent,
        background: themeTokens.colors.background,
        card: themeTokens.colors.card,
        text: themeTokens.colors.text,
        border: themeTokens.colors.border,
      },
    }),
    [colorScheme, themeTokens.colors]
  );

  // Before Home first renders (it waits for `isAppReady`, set just below), so
  // the Home mounted under the splash holds any widget hand-off until the
  // launch knows where it is going (`lib/launch-handoff`). A fresh MainActivity
  // in a live process remounts this layout with the store still saying
  // "settled" from the last launch, hence the reset. Push taps and incoming
  // links are held on the same terms (`lib/push-tap`, `app/+native-intent.ts`):
  // nothing opens over the splash or the PIN screen.
  //
  // A re-lock left up by the last mount goes too (Try again after a root
  // crash keeps the module's state): this launch routes to the PIN screen
  // itself, behind the splash, and two PIN screens asked for it twice. Safe
  // because nothing is shown before that routing but the splash, and a
  // signed-in person with a lock always gets `/lock` (`resolveInitialRoute`).
  useEffect(() => {
    unlockApp();
    beginLaunch();
    markAppLaunching();
    void noteRatingEligibleSince();
  }, []);

  useEffect(() => {
    // Simulate asset loading or just wait for the custom splash
    const prepare = async () => {
      try {
        // Artificial delay to show native splash for a moment if needed
        // but SplashScreen.hideAsync() is usually called when fonts are ready.
        setIsAppReady(true);
      } catch (e) {
        console.warn(e);
      }
    };
    prepare();
  }, []);

  /**
   * `(tabs)` is the cold-start route. There is no `app/index.tsx`, and a group
   * is transparent to the router, so `(tabs)/index` owns `/` — Home mounts
   * under the splash on every launch, whoever the user turns out to be.
   *
   * Everything that decides where they actually belong therefore has to finish
   * while the splash is still covering Home, and the splash has to outlive the
   * transition that follows. Hiding it first, then awaiting hydration and the
   * onboarding flag, is what put a second of somebody else's Home in front of
   * a user on their way to Welcome — and the `fade` these screens are
   * registered with made the handover a visible cross-dissolve rather than a
   * cut, which is the part that read as a bug rather than as a slow launch.
   */
  const handleCustomSplashComplete = useCallback(async () => {
    await waitForAuthHydration();
    const initialRoute = await resolveInitialRoute();
    // To Home: the Home under the splash stays (the replace below doesn't remount
    // it) and takes the widget's hand-off now. To the PIN screen: unsettled until
    // it is passed, since this replace unmounts the Home under the splash.
    // Anywhere else: dropped. See `lib/launch-handoff`.
    settleLaunchFor(initialRoute);
    router.replace(initialRoute);
    // The PIN screen says so itself once it has been passed.
    // A link that started the app opens now, over Home; signed out, only an
    // invite does (`openAfterLaunch`).
    const signedIn = Boolean(useAuthStore.getState().user);
    if (initialRoute !== '/lock') {
      markAppOpen(
        openAfterLaunch({
          signedIn,
          push: (destination) => router.push(destination),
          replace: (destination) => router.replace(destination),
        })
      );
    }

    // `replace` commits on the next frame and the screen's own animation runs
    // after that, both of them behind the splash. `exitDuration` is what the
    // Stack below is configured with, so the two cannot drift apart, and it is
    // 0 under reduced motion — where the navigation is instant and there is
    // nothing to wait for either.
    setTimeout(() => {
      setShowCustomSplash(false);
      useAppUpdateStore.getState().markEntered();
    }, motion.exitDuration('sheet') + FRAME_MS);
  }, [motion, router]);

  /**
   * The native splash goes only once the intro has drawn its first frame,
   * which repeats it exactly; hiding it on "ready" left a frame with neither.
   * The timer is a backstop so a launch can never stay on the native splash.
   */
  const hideNativeSplash = useCallback(() => {
    void SplashScreen.hideAsync();
  }, []);
  useEffect(() => {
    if (!isAppReady) return undefined;
    const backstop = setTimeout(hideNativeSplash, NATIVE_SPLASH_BACKSTOP_MS);
    return () => clearTimeout(backstop);
  }, [hideNativeSplash, isAppReady]);

  // With an app lock on, Recents shows no picture of the app (SEC-9).
  useEffect(() => startRecentsPrivacy(), []);

  useEffect(() => {
    const stopInstall = startInstallAnalytics();
    const stopProduct = startAnalytics();
    return () => {
      stopProduct();
      stopInstall();
    };
  }, []);

  useEffect(() => {
    const screen = analyticsScreen(pathname);
    if (isAppReady && token && screen) track('screen_opened', screen);
  }, [isAppReady, pathname, token]);

  useEffect(() => {
    return installApiSessionGuard(() => {
      clearAuth();
      router.replace('/auth');
    });
  }, [clearAuth, router]);

  /**
   * NativeWind gets the preference, not the resolved mode. Its setter calls
   * `Appearance.setColorScheme`, which overrides what React Native reports as
   * the phone's setting — so handing it `colorScheme` pinned Match phone to
   * whatever the phone said at launch. `'system'` clears that override.
   */
  useEffect(() => {
    setColorScheme(appearance);
  }, [appearance, setColorScheme]);

  useEffect(() => {
    if (!token || Constants.appOwnership === 'expo') return;

    let responseSubscription: { remove: () => void } | undefined;
    let cancelled = false;
    const handleTap = (response: import('expo-notifications').NotificationResponse) => {
      const { identifier, content } = response.notification.request;
      if (!isNewPushTap(identifier)) return;
      openPushDestination(pushTapDestination(content.data), (destination) => router.push(destination));
      // Tapping a friend's-EMI reminder is seeing it: its row is marked read,
      // which is what the plan's owner is shown as "Seen".
      void markPushTapRead(token, content.data).catch(() => undefined);
    };
    void Promise.all([import('expo-notifications'), import('@/lib/push-notifications')])
      .then(([Notifications, { registerForPushNotifications, takeLaunchPushResponse }]) => {
        if (cancelled) return;
        // A phone that can't register gets no push at all, so a failure here is
        // reported rather than dropped. On Android it was silent for months:
        // without a Firebase config Expo can't issue a push token.
        void registerForPushNotifications(token, { requestPermission: false }).catch((error: unknown) => {
          console.warn('Push registration failed', error);
          reportHandledError(error, { where: 'registerForPushNotifications' });
        });
        // A tap opens what tapping the same notification in the list opens. The
        // server sends the type and destination it stores on the notification,
        // so the two can't drift apart.
        responseSubscription = Notifications.addNotificationResponseReceivedListener(handleTap);
        const launchResponse = takeLaunchPushResponse();
        if (launchResponse) handleTap(launchResponse);
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
      responseSubscription?.remove();
    };
  }, [router, token]);

  if (!isAppReady) {
    return null;
  }

  return (
    // The gesture layer the audit found missing entirely. `react-native-gesture-handler`
    // has been a dependency all along — react-navigation pulls it in — but nothing in
    // the app had ever imported it, and on Android its handlers do nothing at all
    // unless a `GestureHandlerRootView` is above them. One root here, so a row on any
    // screen can be swiped without each screen remembering to provide one.
    <GestureHandlerRootView style={{ flex: 1 }}>
      {/* Expo Router mounts a `SafeAreaProvider` of its own, but it passes
          `initialMetrics` only on web and under test — on a device the value is
          `undefined`, so the provider starts with *no* insets and fills them in
          only once the native view has measured itself.

          `initialWindowMetrics` is read straight off the native module when the
          JS bundle loads, so a provider seeded with it hands out correct insets
          on the very first frame. Nesting is the supported way to override:
          the inner provider wins for its subtree, which is the whole app.

          This is what lets a screen read its insets from JS and lay out right
          the first time, instead of being re-padded natively a beat later —
          see `OnboardingScreenWrapper` for the reflow that cost. */}
      <SafeAreaProvider initialMetrics={initialWindowMetrics}>
      <ThemeProvider value={navigationTheme}>
      {/* Above the delete provider because that provider raises dialogs of its
          own. One host for the whole app is what makes the themed dialog the
          cheap option — see `AppDialogProvider`; every flow that ended on a
          stock Android box ended there because reaching for `Alert.alert` was
          less work than wiring a themed one up by hand. */}
      <AppDialogProvider>
      {/* The same for dates: every date picker in the app is this one themed
          calendar, never the platform dialog. See `DatePickerProvider`. */}
      <DatePickerProvider>
      <TransactionDeleteProvider>
      {showCustomSplash && (
        <FinnriSplashScreen onFirstFrame={hideNativeSplash} onAnimationComplete={handleCustomSplashComplete} />
      )}
      {/* Every screen, tab screens included, sits in its own error boundary, so
          a render error replaces that one screen with a way out and a report,
          while the tab bar, Back and the RelockOverlay below keep working.
          Layouts are not screens: a crash in a nested `_layout` (the tab bar's
          own, say) goes to the root `ErrorBoundary` above, whose Try again
          replays the launch, PIN screen included. */}
      <Stack
        unstable_screenErrorBoundary={ScreenCrashBoundary}
        screenOptions={{
          headerShown: false,
          animation: 'slide_from_right',
          // A native stack has one duration for both directions, so the two
          // halves of the `sheet` token cannot both apply — and the exit is the
          // half that binds. A push that is slightly quicker than the vocabulary
          // asks for costs nothing; a pop held to entrance length is the lag
          // `EXIT_RATIO` exists to prevent, on the one gesture the user makes
          // most. 240ms is `sheet`'s exit exactly, which is also the number the
          // audit asked for, arrived at from the tokens rather than by hand.
          animationDuration: motion.exitDuration('sheet'),
          gestureEnabled: true,
          fullScreenGestureEnabled: true,
          contentStyle: { backgroundColor: themeTokens.colors.background },
        }}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="onboarding" options={{ gestureEnabled: false, animation: 'fade' }} />
        <Stack.Screen
          name="modal"
          options={{
            presentation: 'modal',
            title: 'Modal',
            headerShown: true,
            animation: 'slide_from_bottom',
          }}
        />
        <Stack.Screen
          name="accounts/manage"
          options={{ presentation: 'modal', title: 'Account', animation: 'slide_from_bottom' }}
        />
        <Stack.Screen
          name="transfers/manage"
          options={{ presentation: 'modal', title: 'Transfer', animation: 'slide_from_bottom' }}
        />
        <Stack.Screen name="accounts/[id]" />
        <Stack.Screen name="cards" />
        <Stack.Screen name="bills" options={{ gestureEnabled: false }} />
        <Stack.Screen name="batch" options={{ gestureEnabled: false }} />
        <Stack.Screen name="statements/index" />
        <Stack.Screen name="statements/review" />
        <Stack.Screen name="statements/[id]" />
        <Stack.Screen name="emi-plans/[id]" />
        <Stack.Screen name="split/emi-requests/[id]" />
        <Stack.Screen name="split/emi-adjustments/[id]" />
        <Stack.Screen name="auth" options={{ gestureEnabled: false, animation: 'fade' }} />
        <Stack.Screen name="transactions/index" />
        <Stack.Screen name="events/index" />
        <Stack.Screen name="events/[id]" />
        <Stack.Screen name="goals/[id]" />
        <Stack.Screen name="lock" options={{ gestureEnabled: false, animation: 'fade' }} />
        <Stack.Screen name="edit-profile" />
        <Stack.Screen name="security" />
        <Stack.Screen name="change-pin" />
        <Stack.Screen name="invite/split/[token]" />
        <Stack.Screen name="notifications" />
        <Stack.Screen name="insight-detail" />
        <Stack.Screen name="recurring-review" />
        <Stack.Screen name="weekly-review" />
        <Stack.Screen name="monthly-review" />
        <Stack.Screen name="money-check" />
        <Stack.Screen name="budgets" />
        <Stack.Screen name="subscriptions" />
        <Stack.Screen name="billing" />
        <Stack.Screen name="purchase-history" />
        <Stack.Screen name="ai-usage" />
        <Stack.Screen name="ai-credits" />
        <Stack.Screen name="ask" />
        <Stack.Screen name="tools" />
        <Stack.Screen name="plan-purchase/index" />
        <Stack.Screen name="plan-purchase/month" />
        <Stack.Screen name="plan-purchase/room" />
        <Stack.Screen name="plan-purchase/plan" />
        <Stack.Screen name="about-finnri" />
        <Stack.Screen name="whats-new" />
        <Stack.Screen name="help-support" />
        <Stack.Screen name="feedback" />
        <Stack.Screen name="upcoming" />
        {/* One bank-text inbox on the stack: a share that arrives while it is
            open (or held behind the app lock) brings this one back to the
            top rather than pushing a second copy. */}
        <Stack.Screen name="sms-inbox" dangerouslySingular />
        {/* The one screen in the app that does not slide, and C9 is the reason.
            Its icon and amount are drawn on top of where the tapped row's were
            and released towards where they belong, and two elements can only
            read as one object if the screens behind them are not also sliding
            past each other — a push turns the travel into two things moving in
            different directions at once.

            Under reduced motion there is no travel to coordinate, so the screen
            goes back to the push every other screen uses. That is the degrade
            the task asks for: the plain push, not a half-played transition. */}
        {/* P15: the detail is a sheet over the list, so the screen under it
            stays drawn — transparent, with the sheet's own backdrop. It still
            fades in for C9's travel; reduced motion slides the sheet up, the
            way every other sheet arrives. */}
        <Stack.Screen
          name="entry/[id]"
          options={{
            presentation: 'transparentModal',
            animation: motion.reduced ? 'slide_from_bottom' : 'fade',
            contentStyle: { backgroundColor: 'transparent' },
          }}
        />
      </Stack>
      <StatusBar style={colorScheme === 'dark' ? 'light' : 'dark'} />
      <AppToastHost />
      <AppUpdateWatcher />
      <RelockOverlay />
      </TransactionDeleteProvider>
      </DatePickerProvider>
      </AppDialogProvider>
      </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
