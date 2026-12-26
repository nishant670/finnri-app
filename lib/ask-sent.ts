import { useAuthStore } from '@/hooks/use-auth-store';

import { showAppToast } from './app-toast';
import { whenBackInApp } from './when-back';

/** Coming back from another app, people need a moment to find the question. */
export const SENT_QUESTION_MS = 8000;

/**
 * Android can't tell a sent message from a closed share sheet, so the person
 * is asked once they are back (the owner's choice, 23 Dec 2026). No answer
 * counts nothing. `onSent` runs only on Yes, and only for the account that
 * shared.
 */
export const askWhetherSent = (token: string, onSent: () => void) =>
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
        if (stillThem()) onSent();
      },
    });
  });
