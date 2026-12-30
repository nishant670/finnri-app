import { useState } from 'react';

import { useAppDialog } from '@/components/ui/AppDialogProvider';
import { useAuthStore } from '@/hooks/use-auth-store';
import { getFriendlyErrorMessage } from '@/lib/api-error';
import { dueAdjustmentSum, undoEMIAdjustmentMonth } from '@/lib/emi-adjustments';
import { firstName, type EMIPayerDue } from '@/lib/emi-payer';
import { haptics } from '@/lib/haptics';

/**
 * A month's adjustment sum and its "Undo this month", for `EMIDueRow` on either
 * side's screen. A month adjusted against two EMIs is undone in one go.
 */
export function useUndoEMIMonth(
  otherName: string | null | undefined,
  onReload: () => Promise<void> | void
) {
  const { token } = useAuthStore();
  const dialog = useAppDialog();
  const [undoingId, setUndoingId] = useState<number | null>(null);

  const undo = async (due: EMIPayerDue) => {
    if (!token || undoingId) return;
    const name = firstName(otherName);
    const confirmed = await dialog.confirm({
      title: 'Undo this month?',
      message: `Both EMIs go back to their full amount for this month, and ${name} is told. Finnri will not adjust this month again; later months carry on.`,
      confirmLabel: 'Undo this month',
      cancelLabel: 'Keep it',
      tone: 'warning',
    });
    if (!confirmed) return;
    setUndoingId(due.id);
    try {
      for (const each of (due.adjustments ?? []).filter((item) => item.can_undo)) {
        await undoEMIAdjustmentMonth(token, each.offset_id);
      }
      haptics.saved();
    } catch (error) {
      haptics.rejected();
      void dialog.alert({
        title: 'That didn’t go through',
        message: getFriendlyErrorMessage(error, 'Unable to undo that right now.'),
        tone: 'error',
      });
    } finally {
      // Either way: the other person may have undone it first.
      await onReload();
      setUndoingId(null);
    }
  };

  return {
    rowProps: (due: EMIPayerDue) => ({
      sum: dueAdjustmentSum(due),
      undoing: undoingId === due.id,
      ...(due.adjustments?.some((each) => each.can_undo) ? { onUndo: () => void undo(due) } : null),
    }),
  };
}
