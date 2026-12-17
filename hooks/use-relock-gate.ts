import { createContext, useContext, useEffect, useRef, useState } from 'react';

import { onAppUnlocked, useAppRelock } from '@/lib/app-relock';

/**
 * True inside the re-lock itself (`RelockOverlay`), whose own dialogs and
 * sheets, if it ever has any, must show while it is up.
 */
export const LockSurfaceContext = createContext(false);

/**
 * Whether a modal surface (dialog, sheet, pop-up) may be on screen now, given
 * that it was asked to be: `visible` itself, except that nothing opens while
 * the re-lock is up (`lib/app-relock.ts`).
 *
 * On Android every RN `<Modal>` is its own window and the one shown last sits
 * on top. The PIN overlay is a Modal too, so a dialog raised after it by an
 * async callback (an invite fetched on return, a failed save's alert) used to
 * sit over the PIN screen, readable and tappable without the PIN. Now its
 * opening waits for the unlock and then happens as asked: a queued dialog is
 * shown late, never lost.
 *
 * A surface that was already open when the lock came up stays open: it was
 * shown first, so it is under the PIN screen, and closing it would unmount
 * whatever was half typed into it.
 */
export function useOpenAfterUnlock(visible: boolean): boolean {
  const locked = useAppRelock((state) => state.locked);
  const lockSurface = useContext(LockSurfaceContext);
  const [open, setOpen] = useState(visible && (!locked || lockSurface));
  const next = visible && (open || !locked || lockSurface);
  if (next !== open) setOpen(next);
  return next;
}

/**
 * Runs `callback` each time the re-lock is passed (see `onAppUnlocked`). The
 * latest callback is the one run, so it may close over fresh state.
 */
export function useOnAppUnlocked(callback: () => void) {
  const callbackRef = useRef(callback);
  useEffect(() => {
    callbackRef.current = callback;
  }, [callback]);
  useEffect(() => onAppUnlocked(() => callbackRef.current()), []);
}
