import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import {
  discardQueued,
  flushQueued,
  listQueued,
  type DiscardResult,
  type QueuedSave,
} from '@/lib/offline-queue';
import { notifyTransactionsChanged } from '@/lib/transaction-events';

/**
 * Home's view of the saves waiting on this phone (`lib/offline-queue.ts`). It
 * sends them when Home opens with a session, whenever the app comes back to
 * the foreground, and when asked (after another save gets through, or "Send
 * now"). Nothing sends while the app is closed.
 */
export function useOfflineQueue(token: string | null | undefined, owner: string | null | undefined) {
  const [items, setItems] = useState<QueuedSave[]>([]);
  const [isSending, setIsSending] = useState(false);
  const current = useRef({ token, owner });
  current.current = { token, owner };

  const refresh = useCallback(async () => {
    const who = current.current.owner;
    setItems(who ? await listQueued(who) : []);
  }, []);

  const flush = useCallback(async () => {
    const { token: session, owner: who } = current.current;
    if (!session || !who) return;
    if (!(await listQueued(who)).some((item) => item.state === 'waiting')) {
      await refresh();
      return;
    }
    setIsSending(true);
    try {
      const result = await flushQueued(session, who);
      if (result.saved.length > 0 || result.dropped > 0) notifyTransactionsChanged();
    } finally {
      setIsSending(false);
      await refresh();
    }
  }, [refresh]);

  const discard = useCallback(
    async (idempotencyKey: string): Promise<DiscardResult> => {
      const session = current.current.token;
      if (!session) return 'offline';
      const result = await discardQueued(session, idempotencyKey);
      if (result === 'already_saved') notifyTransactionsChanged();
      await refresh();
      return result;
    },
    [refresh]
  );

  useEffect(() => {
    void flush();
  }, [flush, owner, token]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void flush();
    });
    return () => subscription.remove();
  }, [flush]);

  return { items, isSending, refresh, flush, discard };
}
