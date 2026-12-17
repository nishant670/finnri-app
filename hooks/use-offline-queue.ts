import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { useAuthStore } from '@/hooks/use-auth-store';
import { createEntry } from '@/lib/entries';
import {
  discardQueued,
  flushQueued,
  flushRunning,
  listSettledQueued,
  retryFailedQueued,
  type DiscardResult,
  type QueuedSave,
} from '@/lib/offline-queue';
import { notifyTransactionsChanged } from '@/lib/transaction-events';

/** How long after a save is kept on the phone it is first tried again. */
export const RETRY_FIRST_MS = 15_000;
/** The wait doubles after each try that gets nowhere, up to this. */
export const RETRY_MAX_MS = 120_000;

/** Read live, not from a render: an account switch counts at once. */
const readSession = () => {
  const { token, user } = useAuthStore.getState();
  return token && user?.uuid ? { token, owner: user.uuid } : null;
};

const isSession = (session: { token: string; owner: string }) => {
  const now = readSession();
  return now?.token === session.token && now.owner === session.owner;
};

/**
 * Home's view of the saves waiting on this phone (`lib/offline-queue.ts`). It
 * sends them when Home opens with a session, whenever the app comes back to
 * the foreground, and when asked (after another save gets through, or "Send
 * now"). Nothing sends while the app is closed.
 *
 * While the app is in front and something waits, it also tries again by
 * itself (MOB-6), so a save made in a dead spot goes once the network is back.
 * The try is the connectivity check: there is no network library. Those tries
 * are quiet, and there is no timer when nothing waits, the app is in the
 * background, or nobody is signed in. Home stays mounted under the other tabs
 * and screens, so this runs there too.
 */
export function useOfflineQueue(token: string | null | undefined, owner: string | null | undefined) {
  const [items, setItems] = useState<QueuedSave[]>([]);
  const [isSending, setIsSending] = useState(false);

  const refresh = useCallback(async () => {
    const session = readSession();
    const queued = session ? await listSettledQueued(session.owner) : [];
    // Read for someone who has since signed out: not for whoever is here now.
    if (session && !isSession(session)) return;
    setItems(queued);
  }, []);

  const mounted = useRef(false);
  const retry = useRef<{
    timer: ReturnType<typeof setTimeout> | null;
    /** Bumped by every arm and disarm, so only the newest sets a timer. */
    armed: number;
    delay: number;
    /** Bumped by every reset, so a try that began before one can't undo it. */
    resets: number;
  }>({ timer: null, armed: 0, delay: RETRY_FIRST_MS, resets: 0 }).current;

  /** The retry timer. `flush` ends by arming it, and it fires a quiet `flush`. */
  const { flush, arm, disarm, resetDelay } = useMemo(() => {
    const disarm = () => {
      retry.armed += 1;
      if (retry.timer) clearTimeout(retry.timer);
      retry.timer = null;
    };

    const resetDelay = () => {
      retry.resets += 1;
      retry.delay = RETRY_FIRST_MS;
    };

    /** Sets the next try, if there is anything to try and the app is in front. */
    const arm = async () => {
      disarm();
      const mine = retry.armed;
      const session = readSession();
      if (!session) return;
      const waiting = (await listSettledQueued(session.owner)).some(
        (item) => item.state === 'waiting'
      );
      if (mine !== retry.armed || !mounted.current) return;
      if (!waiting) {
        resetDelay();
        return;
      }
      if (AppState.currentState !== 'active' || !isSession(session)) return;
      retry.timer = setTimeout(() => {
        retry.timer = null;
        void flush({ quiet: true });
      }, retry.delay);
    };

    const flush = async ({ quiet = false }: { quiet?: boolean } = {}) => {
      const session = readSession();
      if (!session) return;
      const waiting = (await listSettledQueued(session.owner)).some(
        (item) => item.state === 'waiting'
      );
      if (!waiting) {
        await refresh();
        await arm();
        return;
      }
      const { resets } = retry;
      let answered = false;
      if (!quiet) setIsSending(true);
      try {
        const result = await flushQueued(
          session.token,
          session.owner,
          createEntry,
          () => mounted.current && isSession(session)
        );
        answered =
          result.saved.length > 0 || result.dropped > 0 || result.attention > 0 || result.failed > 0;
        if (result.saved.length > 0 || result.dropped > 0) notifyTransactionsChanged();
      } finally {
        if (answered) resetDelay();
        else if (quiet && retry.resets === resets) {
          retry.delay = Math.min(retry.delay * 2, RETRY_MAX_MS);
        }
        if (!quiet) setIsSending(false);
        // A quiet try that changed nothing leaves the card alone.
        if (!quiet || answered) await refresh();
        await arm();
      }
    };

    return { flush, arm, disarm, resetDelay };
  }, [refresh, retry]);

  const discard = useCallback(
    async (idempotencyKey: string): Promise<DiscardResult> => {
      const session = readSession();
      if (!session) return 'offline';
      const result = await discardQueued(session.token, idempotencyKey);
      if (result === 'already_saved') notifyTransactionsChanged();
      await refresh();
      await arm();
      return result;
    },
    [arm, refresh]
  );

  /**
   * "Try again" on a save parked after repeated server errors: it waits again
   * and is sent at once, with the backoff back at its start. A flush already
   * running may have passed it, so that one is let finish and, if the save
   * still waits, a new one sends it.
   */
  const retryFailed = useCallback(
    async (idempotencyKey: string) => {
      await retryFailedQueued(idempotencyKey);
      resetDelay();
      await refresh();
      await flushRunning();
      const session = readSession();
      const stillWaiting =
        !!session &&
        (await listSettledQueued(session.owner)).some(
          (item) => item.idempotencyKey === idempotencyKey && item.state === 'waiting'
        );
      if (stillWaiting) await flush();
      else {
        await refresh();
        await arm();
      }
    },
    [arm, flush, refresh, resetDelay]
  );

  /** A save was just kept on the phone: show it, and start trying again soon. */
  const noteKept = useCallback(async () => {
    resetDelay();
    await refresh();
    await arm();
  }, [arm, refresh, resetDelay]);

  const sendNow = useCallback(() => flush(), [flush]);

  useEffect(() => {
    mounted.current = true;
    resetDelay();
    if (token && owner) void flush();
    else void refresh();
    return () => {
      mounted.current = false;
      disarm();
    };
  }, [disarm, flush, owner, refresh, resetDelay, token]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        resetDelay();
        void flush();
      } else {
        disarm();
      }
    });
    return () => subscription.remove();
  }, [disarm, flush, resetDelay]);

  return { items, isSending, noteKept, flush: sendNow, discard, retryFailed };
}
