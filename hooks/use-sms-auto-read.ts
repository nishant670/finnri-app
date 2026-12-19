import { useEffect } from 'react';
import { AppState } from 'react-native';

import { useAuthStore } from '@/hooks/use-auth-store';
import { track } from '@/lib/analytics';
import { readNewBankTexts, smsAutoReadAvailable } from '@/lib/sms-auto-read';

/**
 * B7 route A, R2: bank texts are read when the app opens and each time it
 * comes back to the front, never in the background. Does nothing unless the
 * person turned it on (`lib/sms-auto-read.ts`). Reading only drafts into the
 * inbox on the phone; nothing is sent or saved.
 */
export function useSmsAutoRead(ready: boolean) {
  const owner = useAuthStore((state) => state.user?.uuid ?? null);

  useEffect(() => {
    if (!ready || !owner || !smsAutoReadAvailable()) return undefined;
    const read = () => {
      void readNewBankTexts(owner).then((result) => {
        if (result.status === 'lost_permission') track('sms_auto_read', 'lost');
        else if (result.status === 'read' && result.summary.added + result.summary.unreadable > 0)
          track('sms_texts_added', 'auto');
      });
    };
    read();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') read();
    });
    return () => subscription.remove();
  }, [owner, ready]);
}
