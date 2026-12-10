import { useCallback, useRef, useState } from 'react';

import { PledgeSheet, type PledgeRequest } from '@/components/goals/PledgeSheet';
import { useAppDialog } from '@/components/ui/AppDialogProvider';
import { useAuthStore } from '@/hooks/use-auth-store';
import { useSetAside } from '@/hooks/use-set-aside';
import { getFriendlyErrorMessage } from '@/lib/api-error';
import { fetchGoal, useGoals } from '@/lib/goals';
import type { MoneyCheckFinding } from '@/lib/money-check';

/**
 * The two jobs a goal leak offers (B4b), shared by the money check and the
 * goal screen: "Pledge ₹X a month" (a budget for the goal, P2) and "Set aside
 * ₹X" for freed or left-over money (the prefilled shared form, P3). `onDone`
 * runs once the job itself went through, so the caller can mark the finding
 * fixed and reload.
 */
export function useLeakActions({ onDone }: { onDone: (finding: MoneyCheckFinding) => void }) {
  const dialog = useAppDialog();
  const token = useAuthStore((state) => state.token);
  const goals = useGoals((state) => state.goals);
  const [pledgeRequest, setPledgeRequest] = useState<PledgeRequest | null>(null);
  const pending = useRef<MoneyCheckFinding | null>(null);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  const finish = useCallback(() => {
    const finding = pending.current;
    pending.current = null;
    if (finding) onDoneRef.current(finding);
  }, []);

  const setAside = useSetAside({
    onSaved: () => finish(),
  });

  const pledge = useCallback((finding: MoneyCheckFinding) => {
    if (finding.action.type !== 'pledge') return;
    pending.current = finding;
    setPledgeRequest({
      category: finding.action.category,
      usual: finding.action.usual,
      suggested: finding.action.suggested_amount,
      goalId: finding.action.goal_id ?? finding.goal_share?.goal_id ?? null,
    });
  }, []);

  const openSetAside = useCallback(
    async (finding: MoneyCheckFinding) => {
      if (finding.action.type !== 'set_aside' || !token) return;
      const { goal_id: goalId, amount } = finding.action;
      pending.current = finding;
      try {
        const goal =
          goals.find((item) => item.id === goalId) ?? (await fetchGoal(token, goalId)).goal;
        setAside.open(goal, 'set_aside', { amount });
      } catch (err) {
        pending.current = null;
        await dialog.alert({
          title: 'Goal not found',
          message: getFriendlyErrorMessage(err, 'Unable to open this goal.'),
          tone: 'error',
        });
      }
    },
    [dialog, goals, setAside, token]
  );

  const sheets = (
    <>
      <PledgeSheet
        request={pledgeRequest}
        onClose={() => {
          pending.current = null;
          setPledgeRequest(null);
        }}
        onPledged={() => {
          setPledgeRequest(null);
          finish();
        }}
      />
      {setAside.modal}
    </>
  );

  return { pledge, setAside: openSetAside, sheets };
}
