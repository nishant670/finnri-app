import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { InputRow, RowsCard, RowsNote } from '@/components/money/subscriptions/FormRows';
import {
  PaymentAccountPicker,
  selectPaymentMode,
  usablePayment,
} from '@/components/money/subscriptions/PaymentAccountPicker';
import { ThemedText } from '@/components/themed-text';
import { AnimatedBottomSheet } from '@/components/ui/AnimatedBottomSheet';
import { PrimaryButton } from '@/components/ui/Button';
import { useDatePicker } from '@/components/ui/DatePickerProvider';
import { LabelRow } from '@/components/ui/LabelRow';
import { PickerOptionList } from '@/components/ui/PickerSheet';
import { SheetCloseButton } from '@/components/ui/SheetCloseButton';
import { useBottomInset } from '@/hooks/use-bottom-inset';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { getAccountsForPaymentMode, type Account } from '@/lib/accounts';
import { toApiTime } from '@/lib/datetime';
import { formatMoney } from '@/lib/money';
import {
  planRefundShare,
  type RefundReceiveInput,
  type RefundShareBlock,
  type RefundShareCut,
} from '@/lib/refundables';
import type { SplitBill } from '@/lib/splits';
import { formatDueDateLabel, todayISO } from '@/lib/subscription-form';

/**
 * Where a refund can land. Unlike other income, a card refund goes back to the
 * card it was paid with, and a wallet refund (Amazon Pay, Paytm) to the wallet.
 */
export const REFUND_PAYMENT_MODES = ['Cash', 'Bank Account', 'UPI', 'Credit Card', 'Wallets'] as const;

export type RefundReceiveExpense = {
  title?: string | null;
  amount: number | string;
  refundable_amount?: number | string | null;
  mode?: string | null;
  account_id?: number | null;
};

/**
 * Where the sheet starts: the way the expense was paid. An account the mode's
 * picker does not list (an "other" account under Bank Account) would be sent while
 * the row read "Choose", so that falls back to the mode's default account.
 * With the accounts not loaded yet, the expense's own account stands.
 */
const startingPayment = (accounts: Account[], expense: RefundReceiveExpense | null) => {
  const start = usablePayment(
    accounts,
    expense?.mode ?? '',
    expense?.account_id ?? null,
    REFUND_PAYMENT_MODES
  );
  if (
    accounts.length > 0 &&
    start.accountID != null &&
    !getAccountsForPaymentMode(accounts, start.paymentMode).some((account) => account.id === start.accountID)
  ) {
    return { ...start, accountID: selectPaymentMode(accounts, start.paymentMode) };
  }
  return start;
};

const BLOCK_NOTE: Record<RefundShareBlock, string> = {
  'friend-paid': 'The split stays as it is: a refund can be shared only on a bill you paid.',
  'whole-bill': "The split stays as it is: a refund of the whole bill can't be shared.",
  'share-gone': "Sharing it would take someone's share to ₹0, so the split stays as it is.",
};

const isoOf = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

const dateOf = (iso: string) => {
  const [year, month, day] = iso.split('-').map(Number);
  return new Date(year, month - 1, day);
};

/** Parses what was typed in the amount row: "5,000" or "4500.50". */
const typedAmount = (value: string) => {
  const parsed = Number(value.replace(/[,\s₹]/g, ''));
  return Number.isFinite(parsed) ? Math.round(parsed * 100) / 100 : NaN;
};

const shareCaption = (cuts: RefundShareCut[]) => {
  if (cuts.length === 1) {
    const [cut] = cuts;
    return `${cut.name}'s share goes from ${formatMoney(cut.before)} to ${formatMoney(cut.after)}`;
  }
  const off = cuts.reduce((sum, cut) => sum + (cut.before - cut.after), 0);
  return `Everyone's share drops by their part · ${formatMoney(off)} off in all`;
};

type RefundReceiveSheetProps = {
  visible: boolean;
  /** Kept while the sheet slides away, so it does not empty mid-exit. */
  expense: RefundReceiveExpense | null;
  /** The expense's split, when it has one. */
  splitBill: SplitBill | null;
  accounts: Account[];
  submitting: boolean;
  error: string | null;
  onClose: () => void;
  onConfirm: (input: RefundReceiveInput) => void;
  onAddAccount: () => void;
};

/**
 * "Mark received" for money expected back (device feedback, 9 Dec).
 *
 * Marking a refund received used to flip a flag: nothing said when the money
 * came, it never reached the transactions or the account it landed in, and a
 * split expense kept charging friends their share of money that had come back.
 * This records how much came back, when, and where, as a Refund income entry
 * linked to the expense; and for a split expense, asks whether the refund is
 * shared the way the bill was.
 *
 * Mount it with a `key` per expense: the choices start from that expense.
 * Drawn like the Mark paid sheet.
 */
export function RefundReceiveSheet({
  visible,
  expense,
  splitBill,
  accounts,
  submitting,
  error,
  onClose,
  onConfirm,
  onAddAccount,
}: RefundReceiveSheetProps) {
  const { colors } = useThemeTokens();
  const sheetBottom = useBottomInset(24);
  const { pickDate } = useDatePicker();
  const expected = Number(expense?.refundable_amount ?? 0);
  const [amountText, setAmountText] = useState(() => (expected > 0 ? String(expected) : ''));
  const [date, setDate] = useState(todayISO);
  const [payment, setPayment] = useState(() => startingPayment(accounts, expense));
  const [share, setShare] = useState<'share' | 'keep'>('share');

  const amount = typedAmount(amountText);
  const total = Number(expense?.amount ?? 0);
  const amountError =
    amountText.trim() === ''
      ? null
      : !(amount > 0)
        ? 'Enter how much came back.'
        : amount > total
          ? `It can't be more than the ${formatMoney(total)} you paid.`
          : null;
  const plan = planRefundShare(splitBill, amount > 0 && amountError == null ? amount : expected);
  const cuts = plan?.shareable ? plan.cuts : null;
  const shared = cuts != null && share === 'share';

  const confirm = () => {
    if (!(amount > 0) || amountError) return;
    onConfirm({
      amount,
      date,
      time: date === todayISO() ? (toApiTime(new Date()) ?? undefined) : undefined,
      account_id: payment.accountID,
      mode: payment.paymentMode,
      share_with_split: shared,
    });
  };

  return (
    <AnimatedBottomSheet
      visible={visible && expense != null}
      onClose={onClose}
      avoidKeyboard
      sheetStyle={{
        backgroundColor: colors.background,
        borderTopLeftRadius: 28,
        borderTopRightRadius: 28,
        maxHeight: '90%',
      }}>
      {expense ? (
        <ScrollView
          testID="refund-receive-sheet"
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[styles.sheet, { paddingBottom: sheetBottom }]}>
          <View style={[styles.handle, { backgroundColor: colors.borderStrong }]} />
          <View style={styles.header}>
            <ThemedText
              accessibilityRole="header"
              numberOfLines={1}
              style={[styles.title, { color: colors.text }]}>
              Refund received
            </ThemedText>
            <SheetCloseButton onPress={onClose} />
          </View>
          <ThemedText tone="muted" style={styles.lede}>
            {formatMoney(expected)} was expected back from {expense.title?.trim() || 'this expense'}. It is
            added to your transactions as a refund, linked to this one.
          </ThemedText>

          <RowsCard>
            <InputRow
              testID="refund-receive-amount"
              label="Amount"
              prefix="₹"
              keyboardType="decimal-pad"
              value={amountText}
              onChangeText={setAmountText}
              accessibilityLabel="Amount received"
            />
            <LabelRow
              testID="refund-receive-date"
              label="Received on"
              value={formatDueDateLabel(date)}
              icon="calendar-blank-outline"
              iconColor={colors.text}
              divider
              labelWidth={96}
              onPress={() => {
                void pickDate({ value: dateOf(date), title: 'Received on', maximumDate: new Date() }).then(
                  (picked) => {
                    if (picked) setDate(isoOf(picked));
                  }
                );
              }}
            />
            <PaymentAccountPicker
              testID="refund-receive-account"
              accounts={accounts}
              accountID={payment.accountID}
              paymentMode={payment.paymentMode}
              onChange={setPayment}
              onAddAccount={onAddAccount}
              accountLabel="Received in"
              modeLabel="Received via"
              modes={REFUND_PAYMENT_MODES}
              divider
            />
          </RowsCard>
          {amountError ? (
            <ThemedText tone="negative" style={styles.error}>
              {amountError}
            </ThemedText>
          ) : null}

          {splitBill ? (
            <View style={styles.split}>
              <ThemedText style={[styles.sectionTitle, { color: colors.text }]}>
                Split with {splitBill.group?.name || 'friends'}
              </ThemedText>
              {cuts ? (
                <>
                  <PickerOptionList
                    accessibilityLabel="Share the refund with the split"
                    selectedKey={share}
                    onSelect={(key) => setShare(key as 'share' | 'keep')}
                    options={[
                      {
                        key: 'share',
                        testID: 'refund-receive-share',
                        label: 'Split it the same way',
                        caption: shareCaption(cuts),
                      },
                      {
                        key: 'keep',
                        testID: 'refund-receive-keep',
                        label: 'Keep it all',
                        caption: 'It was all mine. The split stays as it is.',
                      },
                    ]}
                  />
                  <RowsNote>
                    {shared
                      ? 'Each person gets back their part of the refund, in the same ratio as the bill. If they already settled up, you will owe them the difference.'
                      : 'Nobody else gets any of it back.'}
                  </RowsNote>
                </>
              ) : (
                <>
                  <PickerOptionList
                    accessibilityLabel="Share the refund with the split"
                    selectedKey="keep"
                    onSelect={() => undefined}
                    options={[
                      {
                        key: 'keep',
                        testID: 'refund-receive-keep',
                        label: 'Keep it all',
                        caption: 'The split stays as it is.',
                      },
                    ]}
                  />
                  <RowsNote>
                    {plan && !plan.shareable ? BLOCK_NOTE[plan.reason] : 'Enter the amount to see the split.'}
                  </RowsNote>
                </>
              )}
            </View>
          ) : null}

          {error ? (
            <ThemedText tone="negative" style={styles.error}>
              {error}
            </ThemedText>
          ) : null}

          <PrimaryButton
            testID="refund-receive-confirm"
            label={amount > 0 ? `Record ${formatMoney(amount)} received` : 'Record refund'}
            loading={submitting}
            disabled={!(amount > 0) || amountError != null}
            onPress={confirm}
            style={styles.button}
          />
        </ScrollView>
      ) : null}
    </AnimatedBottomSheet>
  );
}

const styles = StyleSheet.create({
  sheet: {
    paddingHorizontal: 16,
  },
  handle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginVertical: 8,
  },
  header: {
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginLeft: 4,
    marginRight: -8,
  },
  title: {
    flex: 1,
    fontSize: 17,
    lineHeight: 22,
    fontWeight: '700',
  },
  lede: {
    marginHorizontal: 4,
    marginBottom: 12,
    fontSize: 13,
    lineHeight: 18,
  },
  split: {
    marginTop: 16,
    gap: 8,
  },
  sectionTitle: {
    marginHorizontal: 4,
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '700',
  },
  error: {
    marginTop: 10,
    marginHorizontal: 4,
    fontSize: 13,
    lineHeight: 18,
  },
  button: {
    marginTop: 16,
  },
});
