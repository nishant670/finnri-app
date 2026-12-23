import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';

import { useAppDialog } from '@/components/ui/AppDialogProvider';
import { useAuthStore } from '@/hooks/use-auth-store';
import { track } from '@/lib/analytics';
import {
  loadAutoRead,
  smsAutoReadAvailable,
  subscribeAutoRead,
  turnOffAutoRead,
  type AutoReadState,
} from '@/lib/sms-auto-read';

/**
 * The "Read bank texts" switch (B7 route A, R9), the same in Settings and in
 * the inbox. On goes through the disclosure screen and Android's prompt
 * (`app/sms-auto-read.tsx`); off asks first, because it deletes the texts
 * still waiting for review. `available` is false off Android and on a build
 * without the reader, where no switch is shown.
 */
export function useSmsAutoReadSwitch() {
  const router = useRouter();
  const dialog = useAppDialog();
  const owner = useAuthStore((state) => state.user?.uuid ?? null);
  const available = smsAutoReadAvailable() && !!owner;
  const [state, setState] = useState<AutoReadState | null>(null);

  useEffect(() => {
    if (!available || !owner) return undefined;
    let alive = true;
    const refresh = () => void loadAutoRead(owner).then((next) => alive && setState(next));
    refresh();
    const stop = subscribeAutoRead(refresh);
    return () => {
      alive = false;
      stop();
    };
  }, [available, owner]);

  /** True when reading was turned off here; turning on happens on the disclosure screen. */
  const setOn = useCallback(
    async (on: boolean): Promise<boolean> => {
      if (!owner) return false;
      if (on) {
        router.push('/sms-auto-read');
        return false;
      }
      const go = await dialog.confirm({
        title: 'Stop reading bank texts?',
        message:
          'Finnri stops reading your SMS, and the bank texts it read that are still waiting for review are deleted from this phone. Entries you kept stay. To remove the permission too, use Android settings.',
        confirmLabel: 'Turn off',
        cancelLabel: 'Keep reading',
        destructive: true,
      });
      if (!go) return false;
      await turnOffAutoRead(owner);
      track('sms_auto_read', 'off');
      return true;
    },
    [dialog, owner, router]
  );

  return { available, on: !!state?.on, lastReadAt: state?.lastReadAt ?? 0, setOn };
}
