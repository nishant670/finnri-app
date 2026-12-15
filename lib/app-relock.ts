import { create } from 'zustand';

import { useAuthStore } from '@/hooks/use-auth-store';

import { beginLaunch, isLaunchSettled } from './launch-handoff';
import { markAppLaunching } from './push-tap';

/**
 * SEC-9: the app lock again after time in the background.
 *
 * The PIN screen (`app/lock.tsx`) only ever guarded a cold start. Someone
 * handed the phone with Finnri in Recents saw everything. Now, once the app
 * has been in the background for `RELOCK_AFTER_MS`, coming back shows the PIN
 * over whatever screen was open (`components/security/RelockOverlay.tsx`), and
 * unlocking returns to that same screen with nothing lost.
 *
 * While it is up the launch counts as unsettled again, so everything that
 * arrives is held exactly as it is behind the cold-start PIN screen: links and
 * push taps (`lib/push-tap`, `app/+native-intent.ts`) and the widget's hand-off
 * (`lib/launch-handoff`). Unlocking opens them; Switch account drops them.
 *
 * An hour, the owner's call (12 Dec): Finnri shows what people logged and moves
 * no money, so coming back within the hour never asks again. The lock is for
 * a phone left or handed over, not for every trip to another app.
 */
export const RELOCK_AFTER_MS = 60 * 60 * 1000;

type RelockState = {
  /** The PIN is showing over the app. */
  locked: boolean;
  /** When the app last went to the background; null while it is in front. */
  backgroundedAt: number | null;
};

export const useAppRelock = create<RelockState>(() => ({ locked: false, backgroundedAt: null }));

/** Whether this person has an app lock at all: the cold start's own test. */
export const hasAppLock = (): boolean => {
  const user = useAuthStore.getState().user;
  return !!user && !!(user.has_pin || user.biometrics_enabled);
};

/** The app went to the background (or was otherwise left). */
export const noteBackgrounded = (now = Date.now()) => {
  if (useAppRelock.getState().backgroundedAt === null) {
    useAppRelock.setState({ backgroundedAt: now });
  }
};

/**
 * The app is back in front, or something (a link) has reached it. Locks if
 * it was away long enough. Returns whether the app is now locked.
 *
 * Never during a launch that has not settled: the cold start's own PIN screen
 * (or the splash) is in charge then.
 */
export const relockIfDue = (now = Date.now()): boolean => {
  const { locked, backgroundedAt } = useAppRelock.getState();
  if (locked) return true;
  if (backgroundedAt === null || now - backgroundedAt < RELOCK_AFTER_MS) return false;
  if (!hasAppLock() || !isLaunchSettled()) {
    useAppRelock.setState({ backgroundedAt: null });
    return false;
  }
  // Hold everything that arrives from here on, as behind the cold-start lock.
  beginLaunch();
  markAppLaunching();
  useAppRelock.setState({ locked: true, backgroundedAt: null });
  return true;
};

/** The app is in front again: lock if due, and stop the clock either way. */
export const noteForegrounded = (now = Date.now()) => {
  const locked = relockIfDue(now);
  useAppRelock.setState({ backgroundedAt: null });
  return locked;
};

/** The PIN was entered, or the person switched account: the overlay goes. */
export const unlockApp = () => useAppRelock.setState({ locked: false, backgroundedAt: null });

export const isAppRelocked = () => useAppRelock.getState().locked;

/**
 * Runs `listener` each time the re-lock is passed, for the checks that stood
 * aside while it was up (a pending invite, a gift, the after-update notes).
 *
 * A tick late and only while still signed in: Switch account unlocks and then
 * signs out in the same breath, and nothing should be fetched for the person
 * who just left. Returns the unsubscribe.
 */
export const onAppUnlocked = (listener: () => void) =>
  useAppRelock.subscribe((state, previous) => {
    if (!previous.locked || state.locked) return;
    setTimeout(() => {
      if (!useAppRelock.getState().locked && useAuthStore.getState().token) listener();
    }, 0);
  });
