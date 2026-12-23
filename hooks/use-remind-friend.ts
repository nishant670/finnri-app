import AsyncStorage from '@react-native-async-storage/async-storage';
import { router } from 'expo-router';
import { useCallback, useRef } from 'react';
import { Platform, Share } from 'react-native';

import { useAppDialog } from '@/components/ui/AppDialogProvider';
import { useAuthStore } from '@/hooks/use-auth-store';
import { showAppToast } from '@/lib/app-toast';
import { withDeadline } from '@/lib/deadline';
import { fetchShareLink, markFriendReminded, remindMessageWithLink, settleUrl } from '@/lib/split-share';
import { whenBackInApp } from '@/lib/when-back';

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
 * How long Remind waits for the private link. Android's fetch never gives up
 * on a half-open connection, and Remind used to open the share sheet at once:
 * past this the reminder goes without the link rather than the tap looking dead.
 */
export const SHARE_LINK_DEADLINE_MS = 6000;

/** Coming back from another app, people need a moment to find the question. */
export const SENT_QUESTION_MS = 8000;

/**
 * Android can't tell a sent reminder from a closed share sheet, so it is asked
 * (the owner's choice, 23 Dec 2026). No answer counts nothing, and Finnri's own
 * reminder goes out as planned.
 */
const askWhetherSent = (token: string, friendId: number) =>
  whenBackInApp(() => {
    // Signed out, or somebody else, by the time they came back.
    const stillThem = () => useAuthStore.getState().token === token;
    if (!stillThem()) return;
    showAppToast({
      message: 'Sent the reminder?',
      icon: 'bell-ring-outline',
      dwellMs: SENT_QUESTION_MS,
      actionLabel: 'Yes',
      onAction: () => {
        if (stillThem()) void markFriendReminded(token, friendId);
      },
    });
  });

type RemindOptions = {
  /**
   * Called just before "Add UPI ID" opens the profile. A caller inside a
   * sheet closes itself here: sheets are modals, and a pushed screen opens
   * underneath one.
   */
  beforeNavigate?: () => void;
};

/**
 * Remind (B5): the share sheet with what the friend owes and their private
 * link, where they can see the expenses and pay by UPI. The first time, with
 * no UPI ID saved, it offers to add one. If the link can't be made (offline),
 * the reminder still goes, without it.
 */
export function useRemindFriend({ beforeNavigate }: RemindOptions = {}) {
  const token = useAuthStore((state) => state.token);
  const upiId = useAuthStore((state) => state.user?.upi_id ?? '');
  const { confirm } = useAppDialog();
  // One reminder at a time: a second tap while the link is being made would
  // ask for a second link, and the server turns the first one off.
  const busy = useRef(false);

  return useCallback(
    async (friend: { id: number; name: string }, amount: number) => {
      if (busy.current) return;
      busy.current = true;
      try {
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
            beforeNavigate?.();
            router.push('/edit-profile');
            return;
          }
        }

        let link: string | null = null;
        if (token) {
          try {
            link = settleUrl((await withDeadline(fetchShareLink(token, friend.id), SHARE_LINK_DEADLINE_MS)).token);
          } catch {
            link = null;
          }
        }
        try {
          const result = await Share.share({ message: remindMessageWithLink(friend.name, amount, link) });
          // Only a reminder that went out holds back the automatic one
          // (SPL-AUTOREMIND). iOS says when the sheet was closed instead;
          // Android answers "shared" as the sheet opens, whatever follows.
          if (token && result?.action === Share.sharedAction) {
            if (Platform.OS === 'android') askWhetherSent(token, friend.id);
            else void markFriendReminded(token, friend.id);
          }
        } catch {
          // Closing the sheet, or a share target failing, is not an app error.
        }
      } finally {
        busy.current = false;
      }
    },
    [beforeNavigate, confirm, token, upiId]
  );
}
