import { MaterialCommunityIcons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ScreenHeader } from '@/components/navigation/ScreenHeader';
import { DateField, SheetLabel, SheetInput } from '@/components/statements/StatementFormSheet';
import { ThemedText } from '@/components/themed-text';
import { useAppDialog } from '@/components/ui/AppDialogProvider';
import { Button, PrimaryButton } from '@/components/ui/Button';
import { useDatePicker } from '@/components/ui/DatePickerProvider';
import { ErrorBanner } from '@/components/ui/ErrorBanner';
import { KeyboardAvoidingScreen } from '@/components/ui/KeyboardAvoidingScreen';
import { PressableView } from '@/components/ui/PressableView';
import { StateView } from '@/components/ui/StateView';
import { useAuthStore } from '@/hooks/use-auth-store';
import { useBottomInset } from '@/hooks/use-bottom-inset';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { getRunningBalance } from '@/lib/account-display';
import { fetchAccounts, type Account } from '@/lib/accounts';
import { getFriendlyErrorMessage } from '@/lib/api-error';
import { haptics } from '@/lib/haptics';
import { newIdempotencyKey, refreshAfterMoneyWriteConflict } from '@/lib/idempotency-key';
import { formatMoney } from '@/lib/money';
import { fromISODate, toISODate } from '@/lib/statement-dates';
import { notifyTransactionsChanged } from '@/lib/transaction-events';
import {
  createTransfer,
  deleteTransfer,
  fetchTransfer,
  parseTransferAmount,
  transferAccounts,
  transferFieldError,
  updateTransfer,
  type Transfer,
} from '@/lib/transfers';

/**
 * Move money between two of your own accounts (Money tab audit A3): cash
 * from an ATM, a wallet top-up, savings to a second bank. One account goes
 * down, the other up by the same amount; nothing here is spending or income.
 *
 * Deliberately not TransactionFormModal: a transfer has no category,
 * merchant, split, tag or "paid with", and showing those fields would invite
 * it to be read as an expense (docs/SHARED_TRANSACTION_COMPOSER.md covers
 * transaction-shaped forms; this is not one).
 */
export default function TransferScreen() {
  const { id, from, to } = useLocalSearchParams<{ id?: string; from?: string; to?: string }>();
  const editingId = id ? Number(id) : null;
  const isEditing = Boolean(editingId && editingId > 0);
  const { token } = useAuthStore();
  const theme = useThemeTokens().colors;
  const dialog = useAppDialog();
  const { pickDate } = useDatePicker();
  const footerPadding = useBottomInset(16);

  const [accounts, setAccounts] = useState<Account[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [fromId, setFromId] = useState<number | null>(from ? Number(from) : null);
  const [toId, setToId] = useState<number | null>(to ? Number(to) : null);
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(toISODate(new Date()));
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [stored, setStored] = useState<Transfer | null>(null);
  // One key per attempt to make this transfer, kept across retries.
  const saveKey = useRef<string | null>(null);

  const load = async () => {
    if (!token) return;
    setLoading(true);
    setLoadError(null);
    try {
      const [loaded, transfer] = await Promise.all([
        fetchAccounts(token),
        isEditing && editingId ? fetchTransfer(token, editingId) : Promise.resolve(null),
      ]);
      setAccounts(loaded);
      if (transfer) {
        setStored(transfer);
        setFromId(transfer.from_account_id);
        setToId(transfer.to_account_id);
        setAmount(String(transfer.amount));
        setDate(transfer.date);
        setNote(transfer.note);
      }
    } catch (failure) {
      setLoadError(getFriendlyErrorMessage(failure, "Couldn't load your accounts."));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // Loads once per screen; the params do not change while it is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  // Accounts that hold money; a transfer being edited keeps its own ends even
  // if one has since been linked to a bank.
  const choices = useMemo(() => {
    const eligible = transferAccounts(accounts);
    const keep = accounts.filter(
      (account) =>
        (account.id === stored?.from_account_id || account.id === stored?.to_account_id) &&
        !eligible.some((candidate) => candidate.id === account.id)
    );
    return [...eligible, ...keep];
  }, [accounts, stored]);

  const value = parseTransferAmount(amount);
  const canSave = Boolean(fromId && toId && fromId !== toId && value > 0 && !saving);

  const save = async () => {
    if (!token || !fromId || !toId || !canSave) return;
    setSaving(true);
    setError(null);
    const input = { from_account_id: fromId, to_account_id: toId, amount: value, date, note: note.trim() };
    try {
      if (isEditing && editingId) {
        await updateTransfer(token, editingId, input);
      } else {
        saveKey.current ??= newIdempotencyKey('transfer');
        await createTransfer(token, input, saveKey.current);
      }
      haptics.saved();
      notifyTransactionsChanged();
      router.back();
    } catch (failure) {
      const conflict = await refreshAfterMoneyWriteConflict(failure, load);
      if (conflict) {
        // The first send did save (its answer was lost): say so and leave,
        // rather than repeat a key the server will refuse every time.
        notifyTransactionsChanged();
        await dialog.alert({ title: 'Already saved', message: conflict });
        router.back();
        return;
      }
      haptics.rejected();
      setError(failure);
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!token || !editingId) return;
    // What is saved, not what the form may have been edited to.
    const savedFrom = accounts.find((account) => account.id === stored?.from_account_id);
    const savedTo = accounts.find((account) => account.id === stored?.to_account_id);
    const ok = await dialog.confirm({
      title: 'Delete this transfer?',
      message: `${formatMoney(stored?.amount ?? value)} goes back to ${savedFrom?.name ?? 'the first account'}, and ${savedTo?.name ?? 'the other account'} goes down by the same.`,
      confirmLabel: 'Delete',
      destructive: true,
    });
    if (!ok) return;
    setSaving(true);
    try {
      await deleteTransfer(token, editingId);
      haptics.removed();
      notifyTransactionsChanged();
      router.back();
    } catch (failure) {
      haptics.rejected();
      setError(failure);
    } finally {
      setSaving(false);
    }
  };

  const errorText = error ? getFriendlyErrorMessage(error, "Couldn't save this transfer.") : null;

  return (
    // The modal draws edge to edge on Android, so the header needs the status
    // bar's inset (the footer pads itself with useBottomInset).
    <SafeAreaView edges={['top', 'left', 'right']} style={[styles.screen, { backgroundColor: theme.background }]}>
      <ScreenHeader
        title={isEditing ? 'Edit transfer' : 'Transfer'}
        subtitle="Between your own accounts"
        onBack={() => router.back()}
      />
      {loading ? null : loadError ? (
        <StateView icon="wifi-off" title="Accounts did not load" message={loadError} actionLabel="Try again" onAction={() => void load()} />
      ) : choices.length < 2 ? (
        <StateView
          icon="swap-horizontal"
          title="Add another account first"
          message="A transfer moves money between two accounts that hold it: a bank account, a wallet or cash."
          actionLabel="Add an account"
          onAction={() => router.replace('/accounts/manage')}
        />
      ) : (
        <>
          <KeyboardAvoidingScreen showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
            <ThemedText tone="muted" style={styles.lede}>
              One account goes down and the other goes up by the same amount. It is not counted as spending
              or income.
            </ThemedText>
            {errorText ? <ErrorBanner message={errorText} style={{ marginTop: 12 }} /> : null}

            <SheetLabel>From</SheetLabel>
            <AccountChoices
              testID="transfer-from"
              accounts={choices}
              selectedId={fromId}
              disabledId={null}
              onSelect={(accountId) => {
                setFromId(accountId);
                if (accountId === toId) setToId(null);
              }}
            />
            <FieldError message={transferFieldError(error, 'from_account_id')} />

            <View style={styles.arrow}>
              <MaterialCommunityIcons name="arrow-down" size={18} color={theme.muted} />
            </View>

            <SheetLabel>To</SheetLabel>
            <AccountChoices
              testID="transfer-to"
              accounts={choices}
              selectedId={toId}
              disabledId={fromId}
              onSelect={setToId}
            />
            <FieldError message={transferFieldError(error, 'to_account_id')} />

            <SheetLabel>Amount</SheetLabel>
            <SheetInput value={amount} onChangeText={setAmount} placeholder="2,000" keyboardType="decimal-pad" icon="currency-inr" />
            <FieldError message={transferFieldError(error, 'amount')} />

            <SheetLabel>Date</SheetLabel>
            <DateField
              value={date}
              onPress={async () => {
                const selected = await pickDate({ title: 'Moved on', value: fromISODate(date) });
                if (selected) setDate(toISODate(selected));
              }}
            />

            <SheetLabel>Note (optional)</SheetLabel>
            <View style={[styles.noteBox, { backgroundColor: theme.background, borderColor: theme.border }]}>
              <TextInput
                accessibilityLabel="Note"
                value={note}
                onChangeText={setNote}
                maxLength={200}
                placeholder="ATM, wallet top-up"
                placeholderTextColor={theme.muted}
                style={[styles.noteInput, { color: theme.text }]}
              />
            </View>
            <FieldError message={transferFieldError(error, 'note')} />

            {isEditing ? (
              <Button
                testID="transfer-delete"
                label="Delete transfer"
                icon="trash-can-outline"
                variant="outline"
                onPress={() => void remove()}
                style={{ marginTop: 24 }}
              />
            ) : null}
          </KeyboardAvoidingScreen>
          <View style={[styles.footer, { borderTopColor: theme.border, backgroundColor: theme.background, paddingBottom: footerPadding }]}>
            <PrimaryButton
              testID="transfer-save"
              label={saving ? 'Saving…' : isEditing ? 'Save changes' : 'Move money'}
              loading={saving}
              disabled={!canSave}
              onPress={() => void save()}
            />
          </View>
        </>
      )}
    </SafeAreaView>
  );
}

function FieldError({ message }: { message: string | null }) {
  const theme = useThemeTokens().colors;
  if (!message) return null;
  return <ThemedText style={[styles.fieldError, { color: theme.negative }]}>{message}</ThemedText>;
}

function AccountChoices({
  accounts,
  selectedId,
  disabledId,
  onSelect,
  testID,
}: {
  accounts: Account[];
  selectedId: number | null;
  disabledId: number | null;
  onSelect: (id: number) => void;
  testID?: string;
}) {
  const theme = useThemeTokens().colors;
  const scrollRef = useRef<ScrollView>(null);
  const scrolledFor = useRef<number | null>(null);
  return (
    <ScrollView
      ref={scrollRef}
      horizontal
      showsHorizontalScrollIndicator={false}
      testID={testID}
      contentContainerStyle={styles.choices}>
      {accounts.map((account) => {
        const selected = account.id === selectedId;
        const disabled = account.id === disabledId;
        const balance = getRunningBalance(account);
        return (
          <PressableView
            key={account.id}
            // Opened from an account's page, that account is chosen already:
            // bring it into view once, even when it is last in the row.
            onLayout={
              selected && scrolledFor.current !== account.id
                ? (event) => {
                    scrolledFor.current = account.id;
                    scrollRef.current?.scrollTo({ x: Math.max(0, event.nativeEvent.layout.x - 16), animated: false });
                  }
                : undefined
            }
            accessibilityRole="radio"
            accessibilityState={{ selected, disabled }}
            accessibilityLabel={account.name}
            disabled={disabled}
            onPress={() => {
              haptics.select();
              onSelect(account.id);
            }}
            style={[
              styles.choice,
              {
                backgroundColor: selected ? theme.selectedFill : theme.card,
                borderColor: selected ? theme.selectedBorder : theme.border,
                ...(disabled ? { opacity: 0.4 } : null),
              },
            ]}
            pressedStyle={{ opacity: 0.7 }}>
            <ThemedText numberOfLines={1} style={[styles.choiceName, { color: theme.text, fontWeight: selected ? '700' : '500' }]}>
              {account.name}
            </ThemedText>
            {balance !== null ? (
              <ThemedText tone="muted" numberOfLines={1} style={styles.choiceMeta}>
                {formatMoney(balance)}
              </ThemedText>
            ) : null}
          </PressableView>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingHorizontal: 20, paddingBottom: 32 },
  lede: { fontSize: 13, lineHeight: 18, marginTop: 4 },
  arrow: { alignItems: 'center', marginTop: 10 },
  choices: { gap: 8, paddingVertical: 2 },
  choice: { minWidth: 96, maxWidth: 180, borderWidth: 1, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 10 },
  choiceName: { fontSize: 14, lineHeight: 18 },
  choiceMeta: { fontSize: 12, lineHeight: 16 },
  noteBox: { minHeight: 52, borderWidth: 1, borderRadius: 18, paddingHorizontal: 16, justifyContent: 'center' },
  noteInput: { fontSize: 15, paddingVertical: 12 },
  fieldError: { fontSize: 12, lineHeight: 16, marginTop: 6 },
  footer: { borderTopWidth: 1, paddingHorizontal: 20, paddingTop: 12 },
});
