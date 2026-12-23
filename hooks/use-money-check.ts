import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { useAuthStore } from '@/hooks/use-auth-store';
import { fetchMoneyCheck, type MoneyCheck } from '@/lib/money-check';

/**
 * Last month's money check for Insights, whatever period it shows, so it loads
 * on its own. Null until it has an answer and when it cannot run (offline): a
 * line that only says "couldn't load" is not worth the space.
 */
export function useMoneyCheck(enabled: boolean) {
  const token = useAuthStore((state) => state.token);
  const [check, setCheck] = useState<MoneyCheck | null>(null);

  useFocusEffect(
    useCallback(() => {
      if (!token || !enabled) return;
      let live = true;
      fetchMoneyCheck(token)
        .then((next) => {
          if (live) setCheck(next);
        })
        .catch(() => {
          if (live) setCheck(null);
        });
      return () => {
        live = false;
      };
    }, [enabled, token])
  );

  return enabled ? check : null;
}
