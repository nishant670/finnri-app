import { useRouter } from 'expo-router';
import { useCallback } from 'react';

import { useAppDialog } from '@/components/ui/AppDialogProvider';
import { showAppToast } from '@/lib/app-toast';
import {
  BUDGET_EXCEEDED_TYPE,
  budgetAlertDialog,
  budgetNearingLine,
  fetchNewUnreadBudgetNotification,
} from '@/lib/notifications';
import { noteSessionQuestion } from '@/lib/session-popups';

/**
 * What a save says about the budget it just moved. Past the limit is a stop,
 * so it stays a dialog. Getting close is a line on the way past with a way to
 * look (owner, 17 and 23 Dec 2026): the alert is also unread behind the bell.
 *
 * `onNearing` lets Home put the line on its own Saved toast.
 */
export function useBudgetAlert(token: string | null | undefined, onNearing?: (line: string) => void) {
  const dialog = useAppDialog();
  const router = useRouter();

  return useCallback(
    async (previousIds: Set<number>) => {
      if (!token) return;
      const notification = await fetchNewUnreadBudgetNotification(token, previousIds).catch(() => null);
      if (!notification) return;
      if (notification.type !== BUDGET_EXCEEDED_TYPE) {
        const line = budgetNearingLine(notification);
        if (onNearing) onNearing(line);
        else showAppToast({ message: line, actionLabel: 'View', onAction: () => router.push('/budgets') });
        return;
      }
      noteSessionQuestion();
      if (await dialog.confirm(budgetAlertDialog(notification))) router.push('/budgets');
    },
    [dialog, onNearing, router, token]
  );
}
