import AsyncStorage from '@react-native-async-storage/async-storage';
import { router } from 'expo-router';
import { useCallback } from 'react';
import { Share } from 'react-native';

import { useAppDialog } from '@/components/ui/AppDialogProvider';
import { useAuthStore } from '@/hooks/use-auth-store';
import { fetchShareLink, remindMessageWithLink, settleUrl } from '@/lib/split-share';

/** Asked once per phone: a reminder is a bad moment to be asked twice. */
const UPI_PROMPT_KEY = 'finnri_upi_id_prompt_shown';

const upiPromptShown = async () => {
  try {
    return (await AsyncStorage.getItem(UPI_PROMPT_KEY)) === '1';
  } catch {
    return true;
  }
};

const markUpiPromptShown = async () => {
  try {
    await AsyncStorage.setItem(UPI_PROMPT_KEY, '1');
  } catch {
    // Asking again on a later reminder is the only cost.
  }
};

/**
 * Remind (B5): the share sheet with what the friend owes and their private
 * link, where they can see the expenses and pay by UPI. The first time, with
 * no UPI ID saved, it offers to add one. If the link can't be made (offline),
 * the reminder still goes, without it.
 */
export function useRemindFriend() {
  const token = useAuthStore((state) => state.token);
  const upiId = useAuthStore((state) => state.user?.upi_id ?? '');
  const { confirm } = useAppDialog();

  return useCallback(
    async (friend: { id: number; name: string }, amount: number) => {
      if (!upiId && !(await upiPromptShown())) {
        await markUpiPromptShown();
        const firstName = friend.name.trim().split(/\s+/)[0] || 'your friend';
        const add = await confirm({
          title: 'Add your UPI ID?',
          message: `Then ${firstName} can pay you in one tap from the reminder's link. You can also add it later in your profile.`,
          confirmLabel: 'Add UPI ID',
          cancelLabel: 'Send without it',
          iconName: 'qrcode',
        });
        if (add) {
          router.push('/edit-profile');
          return;
        }
      }

      let link: string | null = null;
      if (token) {
        try {
          link = settleUrl((await fetchShareLink(token, friend.id)).token);
        } catch {
          link = null;
        }
      }
      try {
        await Share.share({ message: remindMessageWithLink(friend.name, amount, link) });
      } catch {
        // Closing the sheet, or a share target failing, is not an app error.
      }
    },
    [confirm, token, upiId]
  );
}
