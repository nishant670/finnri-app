import { useCallback, useRef, useState } from 'react';

import { PledgeSheet, type PledgeRequest } from '@/components/goals/PledgeSheet';
import { useAppDialog } from '@/components/ui/AppDialogProvider';
import { useAuthStore } from '@/hooks/use-auth-store';
import { useSetAside } from '@/hooks/use-set-aside';
import { getFriendlyErrorMessage } from '@/lib/api-error';
import { fetchGoal } from '@/lib/goals';
import type { MoneyCheckFinding } from '@/lib/money-check';

/**
 * The two jobs a goal leak offers (B4b), shared by the money check and the
 * goal screen: "Pledge ₹X a month" (a budget for the goal, P2) and "Set aside
 * ₹X" for freed or left-over money (the prefilled shared form, P3). `onDone`
 * runs once the job itself went through, with the finding it was for, so the
 * caller can mark that finding fixed.
 *
 * Each job carries its own finding: a pledge in its request, a set-aside in
 * the one form that is open. A later tap cancels an earlier one still
 * loading, so a job can never mark another finding fixed.
 */
export function useLeakActions({ onDone }: { onDone: (finding: MoneyCheckFinding) => void }) {
  const dialog = useAppDialog();
  const token = useAuthStore((state) => state.token);
  const [pledgeRequest, setPledgeRequest] = useState<
    (PledgeRequest & { finding: MoneyCheckFinding }) | null
  >(null);
  const setAsideFor = useRef<MoneyCheckFinding | null>(null);
  const sequence = useRef(0);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  const setAside = useSetAside({
    onSaved: () => {
      const finding = setAsideFor.current;
      setAsideFor.current = null;
      if (finding) onDoneRef.current(finding);
    },
    onCancel: () => {
      setAsideFor.current = null;
    },
  });

  const pledge = useCallback((finding: MoneyCheckFinding) => {
    if (finding.action.type !== 'pledge') return;
    sequence.current += 1;
    setPledgeRequest({
      finding,
      category: finding.action.category,
      usual: finding.action.usual,
      suggested: finding.action.suggested_amount,
      goalId: finding.action.goal_id ?? finding.goal_share?.goal_id ?? null,
    });
  }, []);

  const openSetAside = useCallback(
    async (finding: MoneyCheckFinding) => {
      if (finding.action.type !== 'set_aside' || !token) return;
      const mine = ++sequence.current;
      const { goal_id: goalId, amount } = finding.action;
      try {
        // Fresh, so the milestone check starts from where the goal is now.
        const { goal } = await fetchGoal(token, goalId);
        if (mine !== sequence.current) return;
        setAsideFor.current = finding;
        setAside.open(goal, 'set_aside', { amount });
      } catch (err) {
        if (mine !== sequence.current) return;
        await dialog.alert({
          title: 'Goal not found',
          message: getFriendlyErrorMessage(err, 'Unable to open this goal.'),
          tone: 'error',
        });
      }
    },
    [dialog, setAside, token]
  );

  const sheets = (
    <>
      <PledgeSheet
        request={pledgeRequest}
        onClose={() => setPledgeRequest(null)}
        onPledged={() => {
          const finding = pledgeRequest?.finding;
          setPledgeRequest(null);
          if (finding) onDoneRef.current(finding);
        }}
      />
      {setAside.modal}
    </>
  );

  return { pledge, setAside: openSetAside, sheets };
}
