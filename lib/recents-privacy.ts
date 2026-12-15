import { requireOptionalNativeModule } from 'expo';

import { useAuthStore } from '@/hooks/use-auth-store';

import { hasAppLock } from './app-relock';

/**
 * SEC-9: with an app lock on, Android's app switcher (Recents) shows no picture
 * of the app, so balances can't be read there without the PIN.
 *
 * Only the Recents picture: the person can still take screenshots and share
 * their screen. Android 13 and up; earlier versions have no such setting and
 * the native side does nothing there.
 */
type RecentsModule = { setHiddenInRecents?: (hidden: boolean) => void };

/**
 * Android only; `null` on iOS, web and Expo Go. A build from before this
 * existed has the module without the method.
 */
const nativeModule = requireOptionalNativeModule<RecentsModule>('FinnriTheme');

/**
 * Follows the app lock: the saved user being read at launch, sign-in, sign-out,
 * and the lock switched on or off in Security. The native side sets it again on
 * a recreated activity. Returns the unsubscribe, which leaves the setting as it
 * is: a crashed root layout must not uncover the app.
 */
export function startRecentsPrivacy(): () => void {
  let hidden = hasAppLock();
  nativeModule?.setHiddenInRecents?.(hidden);
  return useAuthStore.subscribe(() => {
    const next = hasAppLock();
    if (next === hidden) return;
    hidden = next;
    nativeModule?.setHiddenInRecents?.(next);
  });
}
