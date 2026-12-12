import { useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';

import {
  TransactionFormModal,
  type EntryForm,
} from '@/components/transactions/TransactionFormModal';
import { useAppDialog } from '@/components/ui/AppDialogProvider';
import { useAuthStore } from '@/hooks/use-auth-store';
import { fetchAccounts, type Account } from '@/lib/accounts';
import { track } from '@/lib/analytics';
import {
  SAVINGS_CATEGORY,
  SAVINGS_TAG,
  crossedMilestone,
  fetchGoal,
  milestoneMessage,
  monthAmountLeft,
  useGoals,
  type Goal,
} from '@/lib/goals';
import { createDefaultEntryForm, resolveAccountForEntry } from '@/lib/home-capture';
import { toAmountString } from '@/lib/money';
import {
  describeLikelyDuplicate,
  saveNewTransaction,
  type TransactionSaveProgress,
} from '@/lib/transaction-composer';
import { notifyTransactionsChanged } from '@/lib/transaction-events';

export type SetAsideKind = 'set_aside' | 'take_out';

/**
 * "Set aside" and "Take out" for a goal: the shared transaction form,
 * prefilled. A set-aside is an expense tagged Savings with this month's
 * remaining amount; a take-out is income on the same goal. Nothing moves the
 * goal until the user saves, and a milestone crossed is celebrated once.
 */
export function useSetAside(
  options: {
    onSaved?: (goal: Goal | null) => void;
    /** The form was closed without saving. */
    onCancel?: () => void;
  } = {}
) {
  const router = useRouter();
  const dialog = useAppDialog();
  const token = useAuthStore((state) => state.token);
  const replaceGoal = useGoals((state) => state.replace);
  const [visible, setVisible] = useState(false);
  const [form, setForm] = useState<EntryForm>(createDefaultEntryForm);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const goalRef = useRef<Goal | null>(null);
  const kindRef = useRef<SetAsideKind>('set_aside');
  const idempotencyKey = useRef<string | null>(null);
  const progress = useRef<TransactionSaveProgress>({});
  const { onSaved } = options;

  const open = useCallback(
    (goal: Goal, kind: SetAsideKind = 'set_aside', prefill: { amount?: number } = {}) => {
      goalRef.current = goal;
      kindRef.current = kind;
      idempotencyKey.current = null;
      progress.current = {};
      // Freed or left-over money (B4b) names its own amount.
      const left = prefill.amount ?? (kind === 'set_aside' ? monthAmountLeft(goal) : 0);
      setForm({
        ...createDefaultEntryForm(),
        type: kind === 'take_out' ? 'Income' : 'Expense',
        title: kind === 'take_out' ? `Took out of ${goal.name}` : `Set aside for ${goal.name}`,
        amount: left > 0 ? toAmountString(left) : '',
        category: SAVINGS_CATEGORY,
        tag: kind === 'take_out' ? 'General' : SAVINGS_TAG,
        goalId: goal.id,
        purposeType: 'savings',
      });
      setVisible(true);
      if (token) {
        void fetchAccounts(token)
          .then(setAccounts)
          .catch(() => setAccounts([]));
      }
    },
    [token]
  );

  const save = useCallback(
    async (formData: EntryForm) => {
      if (!token) throw new Error('Please sign in again before saving this.');
      if (!idempotencyKey.current) {
        idempotencyKey.current = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      }
      await saveNewTransaction({
        token,
        form: formData,
        account: resolveAccountForEntry(accounts, formData),
        idempotencyKey: idempotencyKey.current,
        progress: progress.current,
        confirmDuplicate: (match) => dialog.confirm(describeLikelyDuplicate(match)),
      });
      idempotencyKey.current = null;
      progress.current = {};
      setVisible(false);
      notifyTransactionsChanged();

      const before = goalRef.current;
      const goalId = formData.goalId ?? null;
      if (kindRef.current === 'set_aside' && goalId != null) track('goal_set_aside');
      let after: Goal | null = null;
      if (goalId != null) {
        try {
          after = (await fetchGoal(token, goalId)).goal;
          replaceGoal(after);
        } catch {
          after = null;
        }
      }
      onSaved?.(after);
      if (before && after && before.id === after.id) {
        const milestone = crossedMilestone(before.progress.percent, after.progress.percent);
        if (milestone != null) {
          track('goal_milestone', String(milestone));
          void dialog.alert({ ...milestoneMessage(after, milestone), tone: 'success' });
        }
      }
    },
    [accounts, dialog, onSaved, replaceGoal, token]
  );

  const modal = (
    <TransactionFormModal
      visible={visible}
      onClose={() => {
        setVisible(false);
        options.onCancel?.();
      }}
      initialData={form}
      onSave={save}
      mode="manual"
      accounts={accounts}
      authToken={token}
      onManageAccounts={() => router.push('/money?segment=accounts')}
    />
  );

  return { open, modal };
}
