import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { StyleSheet } from 'react-native';

import { MarkPaidSheet, type MarkPaidChoice } from '@/components/money/subscriptions/MarkPaidSheet';
import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/Button';
import { useAppDialog } from '@/components/ui/AppDialogProvider';
import type { Account } from '@/lib/accounts';
import { getFriendlyErrorMessage } from '@/lib/api-error';
import { haptics } from '@/lib/haptics';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { formatMoney } from '@/lib/money';
import { dueAction } from '@/lib/money-overview';
import { RefundReceiveSheet, type RefundReceiveExpense } from '@/components/transactions/RefundReceiveSheet';
import { fetchEntry } from '@/lib/entries';
import { isRefundAlreadyRecorded, receiveRefund, type RefundReceiveInput } from '@/lib/refundables';
import { fetchSplitBillByEntry, type SplitBill } from '@/lib/splits';
import { todayISO } from '@/lib/subscription-form';
import { markSubscriptionPaid, type Subscription } from '@/lib/subscriptions';
import { notifyTransactionsChanged } from '@/lib/transaction-events';
import { dueStatusLabel, isIncomingDue, type UpcomingDue } from '@/lib/upcoming';

/**
 * Finishing a due where it is listed (P20): "Mark paid" opens the same sheet
 * the Recurring list uses, and "Got it" opens the sheet that records money
 * expected back as received — how much, when, where, and whether a split
 * shares it. Both reload the list through `onChanged`.
 */
export function useDueActions({
  token,
  accounts,
  subscriptions,
  onChanged,
}: {
  token: string | null | undefined;
  accounts: Account[];
  subscriptions: Subscription[];
  onChanged: () => void;
}) {
  const router = useRouter();
  const dialog = useAppDialog();
  const [payingFor, setPayingFor] = useState<Subscription | null>(null);
  const [isSheetVisible, setIsSheetVisible] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receivingId, setReceivingId] = useState<number | null>(null);

  const markPaid = async (choice: MarkPaidChoice) => {
    if (!token || !payingFor || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await markSubscriptionPaid(token, payingFor.id, todayISO(), choice);
      haptics.saved();
      setIsSheetVisible(false);
      if (choice.logTransaction) notifyTransactionsChanged();
      onChanged();
    } catch (paidError) {
      haptics.rejected();
      setError(getFriendlyErrorMessage(paidError, 'Unable to mark this paid.'));
    } finally {
      setSubmitting(false);
    }
  };

  // "Got it" used to flip the refund's status and nothing else, so the money
  // never reached the transactions (device, 9 Dec). It now loads the expense
  // and its split, then opens the sheet that records the money.
  const [refundFor, setRefundFor] = useState<{
    id: number;
    /** Each open starts the sheet afresh, even for the same refund. */
    openKey: number;
    expense: RefundReceiveExpense;
    split: SplitBill | null;
  } | null>(null);
  const [isRefundSheetVisible, setIsRefundSheetVisible] = useState(false);
  const [refundError, setRefundError] = useState<string | null>(null);
  // A ref, not state: two taps in one frame both see state as it was.
  const refundSubmitting = useRef(false);
  const [isRecordingRefund, setIsRecordingRefund] = useState(false);

  const gotIt = async (due: UpcomingDue) => {
    if (!token || receivingId !== null) return;
    setReceivingId(due.sourceID);
    try {
      const [entry, split] = await Promise.all([
        fetchEntry(token, due.sourceID),
        // Not caught: a split that failed to load would quietly drop "Split
        // it the same way". The endpoint answers null when there is none.
        fetchSplitBillByEntry(token, due.sourceID),
      ]);
      setRefundError(null);
      setRefundFor((current) => ({
        id: due.sourceID,
        openKey: (current?.openKey ?? 0) + 1,
        expense: {
          title: entry.title,
          amount: entry.amount ?? 0,
          refundable_amount: entry.refundable_amount,
          mode: entry.mode,
          account_id: entry.account_id ?? null,
        },
        split,
      }));
      setIsRefundSheetVisible(true);
    } catch (refundError) {
      haptics.rejected();
      void dialog.alert({
        title: "Couldn't open this refund",
        message: getFriendlyErrorMessage(refundError, 'Try again in a moment.'),
        tone: 'error',
      });
    } finally {
      setReceivingId(null);
    }
  };

  const recordRefund = async (input: RefundReceiveInput) => {
    if (!token || !refundFor || refundSubmitting.current) return;
    refundSubmitting.current = true;
    setIsRecordingRefund(true);
    setRefundError(null);
    const recorded = () => {
      haptics.saved();
      setIsRefundSheetVisible(false);
      notifyTransactionsChanged();
      onChanged();
    };
    try {
      await receiveRefund(token, refundFor.id, input);
      recorded();
    } catch (receiveError) {
      // A retry after a lost answer: the first send recorded it.
      if (isRefundAlreadyRecorded(receiveError)) {
        recorded();
        return;
      }
      haptics.rejected();
      setRefundError(getFriendlyErrorMessage(receiveError, "Couldn't record this refund."));
    } finally {
      refundSubmitting.current = false;
      setIsRecordingRefund(false);
    }
  };

  const accessoryFor = (due: UpcomingDue) => {
    const action = dueAction(due);
    if (action === 'got-it') {
      return (
        <Button
          testID={`due-got-it-${due.sourceID}`}
          label="Got it"
          variant="outline"
          height={36}
          loading={receivingId === due.sourceID}
          accessibilityLabel={`Got ${due.title} back`}
          onPress={() => void gotIt(due)}
        />
      );
    }
    if (action === 'mark-paid') {
      const subscription = subscriptions.find((item) => item.id === due.sourceID);
      if (!subscription) return undefined;
      return (
        <Button
          testID={`due-mark-paid-${due.sourceID}`}
          label={due.incoming ? 'Mark received' : 'Mark paid'}
          variant="outline"
          height={36}
          accessibilityLabel={`Mark ${due.title} ${due.incoming ? 'received' : 'paid'}`}
          onPress={() => {
            setError(null);
            setPayingFor(subscription);
            setIsSheetVisible(true);
          }}
        />
      );
    }
    return undefined;
  };

  const sheet = (
    <MarkPaidSheet
      key={payingFor?.id ?? 'none'}
      visible={isSheetVisible}
      subscription={payingFor}
      accounts={accounts}
      submitting={submitting}
      error={error}
      onClose={() => setIsSheetVisible(false)}
      onConfirm={(choice) => void markPaid(choice)}
      onAddAccount={() => {
        setIsSheetVisible(false);
        router.push('/accounts/manage');
      }}
    />
  );

  const refundSheet = (
    <RefundReceiveSheet
      key={refundFor ? `refund-${refundFor.id}-${refundFor.openKey}` : 'refund-none'}
      visible={isRefundSheetVisible}
      expense={refundFor?.expense ?? null}
      splitBill={refundFor?.split ?? null}
      accounts={accounts}
      submitting={isRecordingRefund}
      error={refundError}
      onClose={() => setIsRefundSheetVisible(false)}
      onConfirm={(input) => void recordRefund(input)}
      onAddAccount={() => {
        setIsRefundSheetVisible(false);
        router.push('/accounts/manage');
      }}
    />
  );

  return {
    accessoryFor,
    sheet: (
      <>
        {sheet}
        {refundSheet}
      </>
    ),
  };
}

/**
 * The second line of a due that can be finished in place: what it costs, then
 * how late it is in the status colour — "₹399 · 23 days overdue". The title
 * line stays the name alone, so a long name never hides the amount.
 */
export function DueStatusLine({ due }: { due: UpcomingDue }) {
  const { colors } = useThemeTokens();
  const isRefund = isIncomingDue(due);
  const amount =
    due.amount === null
      ? null
      : isRefund
        ? formatMoney(due.amount, { sign: 'always' })
        : formatMoney(due.amount);
  const status = dueStatusLabel(due);
  // Late money coming in is a nudge, not a debt.
  const tone =
    due.state === 'overdue'
      ? due.incoming
        ? colors.warning
        : colors.negative
      : due.state === 'scheduled'
        ? colors.muted
        : due.incoming
          ? colors.positive
          : colors.warning;
  return (
    <ThemedText numberOfLines={2} style={styles.line}>
      {amount ? (
        <ThemedText
          style={[styles.line, styles.amount, { color: isRefund ? colors.positive : colors.text }]}>
          {amount}
        </ThemedText>
      ) : null}
      {amount ? <ThemedText style={[styles.line, { color: colors.muted }]}> · </ThemedText> : null}
      <ThemedText style={[styles.line, styles.status, { color: tone }]}>{status}</ThemedText>
    </ThemedText>
  );
}

const styles = StyleSheet.create({
  line: {
    fontSize: 13,
    lineHeight: 18,
  },
  amount: {
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  status: {
    fontWeight: '600',
  },
});
