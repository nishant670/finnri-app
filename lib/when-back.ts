import { AppState } from 'react-native';

import { isAppRelocked, onAppUnlocked } from './app-relock';

let stopWaiting: (() => void) | null = null;

/**
 * Runs `callback` once, when the person comes back to Finnri from the app they
 * were just sent to. Call it after opening that app: on Android a share sheet
 * reports back as it opens, while Finnri may or may not have been left yet.
 *
 * Only the latest call waits. If the PIN is up on return, it runs after it.
 */
export const whenBackInApp = (callback: () => void) => {
  stopWaiting?.();
  let away = AppState.currentState !== 'active';
  let offUnlock: (() => void) | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const stop = () => {
    subscription.remove();
    offUnlock?.();
    if (timer) clearTimeout(timer);
    if (stopWaiting === stop) stopWaiting = null;
  };
  const run = () => {
    stop();
    callback();
  };
  const subscription = AppState.addEventListener('change', (state) => {
    if (state !== 'active') {
      away = true;
      return;
    }
    if (!away) return;
    subscription.remove();
    // A tick later, so the re-lock has decided whether the PIN comes first.
    timer = setTimeout(() => {
      if (isAppRelocked()) offUnlock = onAppUnlocked(run);
      else run();
    }, 0);
  });
  stopWaiting = stop;
};
