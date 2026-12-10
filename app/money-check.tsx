import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { HueTile } from '@/components/insights/insight-ui';
import { ScreenHeader } from '@/components/navigation/ScreenHeader';
import { ThemedText } from '@/components/themed-text';
import {
  TransactionFormModal,
  type EntryForm,
} from '@/components/transactions/TransactionFormModal';
import { useAppDialog } from '@/components/ui/AppDialogProvider';
import { Button } from '@/components/ui/Button';
import { PressableView } from '@/components/ui/PressableView';
import { SkeletonFrame, SkeletonRows } from '@/components/ui/Skeleton';
import { StateView } from '@/components/ui/StateView';
import { useAuthStore } from '@/hooks/use-auth-store';
import { useBottomInset } from '@/hooks/use-bottom-inset';
import { useLeakActions } from '@/hooks/use-leak-actions';
import { useRemindFriend } from '@/hooks/use-remind-friend';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { fetchAccounts, type Account } from '@/lib/accounts';
import { track } from '@/lib/analytics';
import { getFriendlyErrorMessage } from '@/lib/api-error';
import { deleteEntry, fetchEntry } from '@/lib/entries';
import { haptics } from '@/lib/haptics';
import { createDefaultEntryForm, resolveAccountForEntry } from '@/lib/home-capture';
import { formatMoney, toAmountString } from '@/lib/money';
import {
  FINDING_ICONS,
  aWeekFrom,
  decideFinding,
  decisionLabel,
  fetchMoneyCheck,
  findingsLine,
  goalShareLine,
  lastClosedMonth,
  monthName,
  shiftMonth,
  type MoneyCheck,
  type MoneyCheckDecision,
  type MoneyCheckFinding,
} from '@/lib/money-check';
import {
  describeLikelyDuplicate,
  saveNewTransaction,
  type TransactionSaveProgress,
} from '@/lib/transaction-composer';
import { notifyTransactionsChanged } from '@/lib/transaction-events';
import { formatDateLabel, type ApiEntry } from '@/lib/transactions';

const CHECK_HUE = '#D97706';
const INFO_HUE = '#64748B';

const toParam = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

const entryDay = (entry: ApiEntry) => {
  const day = typeof entry.date === 'string' ? entry.date.slice(0, 10) : '';
  const parsed = new Date(`${day}T12:00:00`);
  return Number.isNaN(parsed.getTime())
    ? day
    : parsed.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};

/**
 * The money check (B4): last month's "Anything I'm missing?" over what the
 * user logged. Each finding opens to the entries behind it, why it was
 * flagged, and one-tap jobs; fixing or dismissing one is remembered, and it
 * moves to "Done this month" so finishing the list feels like progress.
 */
export default function MoneyCheckScreen() {
  const { colors } = useThemeTokens();
  const router = useRouter();
  const dialog = useAppDialog();
  const bottomInset = useBottomInset(24);
  const token = useAuthStore((state) => state.token);
  const params = useLocalSearchParams<{ month?: string }>();
  const latest = lastClosedMonth();
  const [month, setMonth] = useState(() => {
    const requested = toParam(params.month);
    return requested && /^\d{4}-\d{2}$/.test(requested) && requested <= latest ? requested : latest;
  });
  const [check, setCheck] = useState<MoneyCheck | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const remindFriend = useRemindFriend();
  // Pledge and set aside (B4b): once the job is done, the finding is fixed.
  const leakActions = useLeakActions({
    onDone: (finding) => void decideRef.current(finding, 'fixed', {}, true),
  });

  useEffect(() => {
    track('money_check_opened');
  }, []);

  // Only the latest request may write: tapping back twice quickly must not
  // let November's late answer land under October's label.
  const request = useRef(0);
  const load = useCallback(async () => {
    if (!token) return;
    const mine = ++request.current;
    setError(null);
    try {
      const next = await fetchMoneyCheck(token, month);
      if (mine === request.current) setCheck(next);
    } catch (err) {
      if (mine === request.current) {
        setError(getFriendlyErrorMessage(err, 'Unable to run the money check.'));
      }
    } finally {
      if (mine === request.current) setLoading(false);
    }
  }, [month, token]);

  useEffect(() => {
    // A new month starts blank, so its skeleton or its error shows, never the
    // last month's findings under the new label.
    setCheck(null);
    setLoading(true);
    setOpenKey(null);
    void load();
  }, [load]);

  const decide = useCallback(
    async (
      finding: MoneyCheckFinding,
      decision: MoneyCheckDecision,
      extra: { snooze_until?: string; apply?: boolean } = {},
      // The fix itself (a delete, a logged bill) already went through: the
      // finding goes away on its own, so a failed "mark done" is not an
      // error to report — doing it again would delete or log twice.
      afterWrite = false
    ) => {
      if (!token) return;
      setBusyKey(finding.key);
      try {
        await decideFinding(token, {
          key: finding.key,
          decision,
          ...extra,
          month: check?.month,
          finding,
        });
        track('money_check_decided', finding.kind);
        haptics.saved();
      } catch (err) {
        if (afterWrite) {
          // Once more: a set-aside is dated this month, so only the decision
          // stops last month's prompt offering the same money again.
          await decideFinding(token, {
            key: finding.key,
            decision,
            ...extra,
            month: check?.month,
            finding,
          }).catch(() => undefined);
        } else {
          await dialog.alert({
            title: 'Not saved',
            message: getFriendlyErrorMessage(err, 'Unable to save that.'),
            tone: 'error',
          });
        }
      } finally {
        setBusyKey(null);
        setOpenKey(null);
        await load();
      }
    },
    [check?.month, dialog, load, token]
  );
  const decideRef = useRef(decide);
  decideRef.current = decide;

  // "Log it" on a missed bill: the shared form, prefilled from the last time.
  const [logFinding, setLogFinding] = useState<MoneyCheckFinding | null>(null);
  const [logForm, setLogForm] = useState<EntryForm>(createDefaultEntryForm);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const logKey = useRef<string | null>(null);
  const logProgress = useRef<TransactionSaveProgress>({});

  const openLog = (finding: MoneyCheckFinding) => {
    if (finding.action.type !== 'log_missing') return;
    const { prefill } = finding.action;
    logKey.current = null;
    logProgress.current = {};
    setLogForm({
      ...createDefaultEntryForm(),
      title: prefill.title,
      amount: prefill.amount > 0 ? toAmountString(prefill.amount) : '',
      ...(prefill.category ? { category: prefill.category } : {}),
      ...(prefill.mode ? { mode: prefill.mode } : {}),
      accountId: prefill.account_id,
      merchant: prefill.merchant,
      // On the day it was due: logged today it would land in this month and
      // leave last month's gap where it was.
      ...(prefill.date ? { date: formatDateLabel(new Date(`${prefill.date}T12:00:00`)) } : {}),
    });
    setLogFinding(finding);
    if (token) {
      void fetchAccounts(token)
        .then(setAccounts)
        .catch(() => setAccounts([]));
    }
  };

  const saveLog = async (form: EntryForm) => {
    if (!token || !logFinding) throw new Error('Please sign in again before saving this.');
    if (!logKey.current) logKey.current = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    await saveNewTransaction({
      token,
      form,
      account: resolveAccountForEntry(accounts, form),
      idempotencyKey: logKey.current,
      progress: logProgress.current,
      confirmDuplicate: (match) => dialog.confirm(describeLikelyDuplicate(match)),
    });
    logKey.current = null;
    logProgress.current = {};
    const finding = logFinding;
    setLogFinding(null);
    notifyTransactionsChanged();
    await decide(finding, 'fixed', {}, true);
  };

  const deleteOne = async (finding: MoneyCheckFinding, entry: ApiEntry) => {
    if (!token || entry.id == null) return;
    const confirmed = await dialog.confirm({
      title: `Delete ${entry.title || 'this entry'}?`,
      message: `${formatMoney(Number(entry.amount ?? 0))} on ${entryDay(entry)}. The other one stays.`,
      confirmLabel: 'Delete',
      destructive: true,
    });
    if (!confirmed) return;
    setBusyKey(finding.key);
    try {
      await deleteEntry(token, entry.id);
      notifyTransactionsChanged();
    } catch (err) {
      setBusyKey(null);
      await dialog.alert({
        title: 'Not deleted',
        message: getFriendlyErrorMessage(err, 'Unable to delete this entry.'),
        tone: 'error',
      });
      return;
    }
    await decide(finding, 'fixed', {}, true);
  };

  const canGoForward = month < latest;
  const label = monthName(month);

  return (
    <SafeAreaView
      style={[styles.flex, { backgroundColor: colors.background }]}
      edges={['top', 'left', 'right']}>
      <ScreenHeader title="Money check" onBack={() => router.back()} />
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.content, { paddingBottom: bottomInset }]}>
        <View style={styles.switcher}>
          <PressableView
            testID="money-check-previous"
            accessibilityRole="button"
            accessibilityLabel={`Check ${monthName(shiftMonth(month, -1))}`}
            hitSlop={8}
            onPress={() => setMonth(shiftMonth(month, -1))}
            pressedStyle={styles.pressed}
            style={styles.switchButton}>
            <MaterialCommunityIcons name="chevron-left" size={24} color={colors.text} />
          </PressableView>
          <ThemedText style={[styles.monthLabel, { color: colors.text }]}>{label}</ThemedText>
          <PressableView
            testID="money-check-next"
            accessibilityRole="button"
            accessibilityLabel={
              canGoForward ? `Check ${monthName(shiftMonth(month, 1))}` : 'No later month yet'
            }
            accessibilityState={{ disabled: !canGoForward }}
            disabled={!canGoForward}
            hitSlop={8}
            onPress={() => setMonth(shiftMonth(month, 1))}
            pressedStyle={styles.pressed}
            style={[styles.switchButton, !canGoForward && styles.disabled]}>
            <MaterialCommunityIcons name="chevron-right" size={24} color={colors.text} />
          </PressableView>
        </View>

        {loading && !check ? (
          <SkeletonFrame label="Checking" testID="money-check-skeleton">
            <SkeletonRows count={3} showAmount lines={2} />
          </SkeletonFrame>
        ) : error && !check ? (
          <StateView
            icon="wifi-off"
            title="The check did not run"
            message={error}
            actionLabel="Try again"
            onAction={() => void load()}
          />
        ) : check ? (
          <>
            <View style={styles.summary}>
              <ThemedText
                testID="money-check-summary"
                style={[styles.summaryTitle, { color: colors.text }]}>
                {findingsLine(check)}
              </ThemedText>
              {check.fees_ytd > 0 ? (
                <ThemedText tone="muted" style={styles.body}>
                  {formatMoney(check.fees_ytd)} in fees and interest this year
                </ThemedText>
              ) : null}
              <ThemedText tone="muted" style={styles.small}>
                Based on what you logged. Finnri never sees your bank.
              </ThemedText>
            </View>

            {check.findings.length === 0 ? (
              <View
                style={[
                  styles.card,
                  styles.empty,
                  { backgroundColor: colors.card, borderColor: colors.border },
                ]}>
                <MaterialCommunityIcons
                  name="check-decagram-outline"
                  size={28}
                  color={colors.positive}
                />
                <ThemedText style={[styles.body, styles.center, { color: colors.text }]}>
                  Checked for double entries, fees, price rises, missed bills, refunds and money
                  friends owe you.
                </ThemedText>
              </View>
            ) : (
              <View
                style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
                {check.findings.map((finding, index) => (
                  <FindingRow
                    key={finding.key}
                    finding={finding}
                    divider={index > 0}
                    open={openKey === finding.key}
                    busy={busyKey === finding.key}
                    onToggle={() =>
                      setOpenKey((current) => (current === finding.key ? null : finding.key))
                    }
                    onDecide={(decision, extra) => void decide(finding, decision, extra)}
                    onDeleteOne={(entry) => void deleteOne(finding, entry)}
                    onLog={() => openLog(finding)}
                    onRemind={() => {
                      if (finding.action.type !== 'remind_friend') return;
                      void remindFriend(
                        { id: finding.action.friend_id, name: finding.action.friend_name },
                        finding.amount
                      );
                    }}
                    onOpenEntry={(id) =>
                      router.push({ pathname: '/entry/[id]', params: { id: String(id) } })
                    }
                    onOpenHistory={(merchant) =>
                      router.push({ pathname: '/merchant-history', params: { merchant } })
                    }
                    onPledge={() => leakActions.pledge(finding)}
                    onSetAside={() => void leakActions.setAside(finding)}
                  />
                ))}
              </View>
            )}

            {check.done.length > 0 ? (
              <View>
                <ThemedText tone="muted" style={styles.sectionTitle}>
                  Done this month
                </ThemedText>
                <View
                  style={[
                    styles.card,
                    { backgroundColor: colors.card, borderColor: colors.border },
                  ]}>
                  {check.done.map((finding, index) => (
                    <View
                      key={finding.key}
                      testID={`money-check-done-${finding.key}`}
                      style={[
                        styles.doneRow,
                        index > 0 && { borderTopWidth: 1, borderTopColor: colors.border },
                      ]}>
                      <MaterialCommunityIcons name="check" size={18} color={colors.positive} />
                      <ThemedText numberOfLines={1} tone="muted" style={[styles.flex, styles.body]}>
                        {finding.title}
                      </ThemedText>
                      <ThemedText tone="muted" style={styles.small}>
                        {decisionLabel(finding.decision)}
                      </ThemedText>
                    </View>
                  ))}
                </View>
              </View>
            ) : null}
          </>
        ) : null}
      </ScrollView>

      <TransactionFormModal
        visible={logFinding != null}
        onClose={() => setLogFinding(null)}
        initialData={logForm}
        onSave={saveLog}
        mode="manual"
        accounts={accounts}
        authToken={token}
        onManageAccounts={() => router.push('/money?segment=accounts')}
      />
      {leakActions.sheets}
    </SafeAreaView>
  );
}

type FindingRowProps = {
  finding: MoneyCheckFinding;
  divider: boolean;
  open: boolean;
  busy: boolean;
  onToggle: () => void;
  onDecide: (
    decision: MoneyCheckDecision,
    extra?: { snooze_until?: string; apply?: boolean }
  ) => void;
  onDeleteOne: (entry: ApiEntry) => void;
  onLog: () => void;
  onRemind: () => void;
  onOpenEntry: (id: number) => void;
  onOpenHistory: (merchant: string) => void;
  onPledge: () => void;
  onSetAside: () => void;
};

function FindingRow({
  finding,
  divider,
  open,
  busy,
  onToggle,
  onDecide,
  onDeleteOne,
  onLog,
  onRemind,
  onOpenEntry,
  onOpenHistory,
  onPledge,
  onSetAside,
}: FindingRowProps) {
  const { colors } = useThemeTokens();
  const token = useAuthStore((state) => state.token);
  const [entries, setEntries] = useState<ApiEntry[] | null>(null);
  const entryKey = finding.entry_ids.join(',');

  // A reloaded finding with other entries behind it reads them again.
  useEffect(() => {
    setEntries(null);
  }, [entryKey]);

  // The entries behind a finding load when it opens, at most a handful.
  useEffect(() => {
    if (!open || entries || !token || finding.entry_ids.length === 0) return;
    let live = true;
    Promise.all(finding.entry_ids.slice(0, 8).map((id) => fetchEntry(token, id).catch(() => null)))
      .then((rows) => {
        if (live) setEntries(rows.filter((row): row is ApiEntry => row !== null));
      })
      .catch(() => {
        if (live) setEntries([]);
      });
    return () => {
      live = false;
    };
  }, [entries, finding.entry_ids, open, token]);

  const { action } = finding;
  const isDuplicate = action.type === 'resolve_duplicate';

  return (
    <View style={divider ? { borderTopWidth: 1, borderTopColor: colors.border } : null}>
      <PressableView
        testID={`money-check-finding-${finding.key}`}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`${finding.title}, ${formatMoney(finding.amount)}`}
        onPress={onToggle}
        pressedStyle={styles.pressed}
        style={styles.row}>
        <HueTile
          icon={FINDING_ICONS[finding.kind] as never}
          hue={finding.severity === 'warning' ? CHECK_HUE : INFO_HUE}
        />
        <View style={styles.rowText}>
          <ThemedText numberOfLines={2} style={[styles.rowTitle, { color: colors.text }]}>
            {finding.title}
          </ThemedText>
          {finding.body ? (
            <ThemedText tone="muted" numberOfLines={open ? undefined : 1} style={styles.small}>
              {finding.body}
            </ThemedText>
          ) : null}
          {goalShareLine(finding.goal_share, finding.body) ? (
            <ThemedText
              testID={`money-check-share-${finding.key}`}
              style={[styles.small, styles.bold, { color: colors.text }]}>
              {goalShareLine(finding.goal_share, finding.body)}
            </ThemedText>
          ) : null}
        </View>
        <ThemedText style={[styles.amount, { color: colors.text }]}>
          {formatMoney(finding.amount)}
        </ThemedText>
        <MaterialCommunityIcons
          name={open ? 'chevron-up' : 'chevron-down'}
          size={18}
          color={colors.muted}
        />
      </PressableView>

      {open ? (
        <View style={styles.detail}>
          {finding.entry_ids.length > 0 ? (
            entries === null ? (
              <ActivityIndicator color={colors.muted} />
            ) : (
              <View style={[styles.entries, { borderColor: colors.border }]}>
                {entries.map((entry, index) => (
                  <View
                    key={String(entry.id)}
                    style={[
                      styles.entry,
                      index > 0 && { borderTopWidth: 1, borderTopColor: colors.border },
                    ]}>
                    <PressableView
                      accessibilityRole="button"
                      accessibilityLabel={`Open ${entry.title || entry.merchant || 'this entry'}`}
                      onPress={() => onOpenEntry(Number(entry.id))}
                      pressedStyle={styles.pressed}
                      style={styles.entryMain}>
                      <ThemedText numberOfLines={1} style={[styles.body, { color: colors.text }]}>
                        {entry.title || entry.merchant || entry.category || 'Entry'}
                      </ThemedText>
                      <ThemedText tone="muted" style={styles.small}>
                        {[entryDay(entry), entry.account?.name ?? entry.mode]
                          .filter(Boolean)
                          .join(' · ')}
                      </ThemedText>
                    </PressableView>
                    <ThemedText style={[styles.body, { color: colors.text }]}>
                      {formatMoney(Number(entry.amount ?? 0))}
                    </ThemedText>
                    {isDuplicate ? (
                      <Button
                        testID={`money-check-delete-${entry.id}`}
                        accessibilityLabel={`Delete ${entry.title || 'this entry'} on ${entryDay(entry)}`}
                        label="Delete"
                        variant="outline"
                        height={36}
                        disabled={busy}
                        onPress={() => onDeleteOne(entry)}
                      />
                    ) : null}
                  </View>
                ))}
              </View>
            )
          ) : null}

          {finding.why ? (
            <ThemedText tone="muted" style={styles.small}>
              <ThemedText style={[styles.small, styles.bold, { color: colors.text }]}>
                Why:{' '}
              </ThemedText>
              {finding.why}
            </ThemedText>
          ) : null}

          <View style={styles.actions}>
            {action.type === 'resolve_duplicate' ? (
              <Button
                testID="money-check-both-real"
                label="Both are real"
                variant="outline"
                height={40}
                loading={busy}
                onPress={() => onDecide('dismissed')}
              />
            ) : null}
            {action.type === 'update_plan' ? (
              <>
                <Button
                  testID="money-check-update-plan"
                  label={`Update plan to ${formatMoney(action.new_amount)}`}
                  height={40}
                  loading={busy}
                  onPress={() => onDecide('fixed', { apply: true })}
                />
                <Button
                  label="Leave it"
                  variant="outline"
                  height={40}
                  disabled={busy}
                  onPress={() => onDecide('dismissed')}
                />
              </>
            ) : null}
            {action.type === 'open_history' ? (
              <>
                <Button
                  label="See history"
                  height={40}
                  onPress={() => onOpenHistory(action.merchant)}
                />
                <Button
                  label="Got it"
                  variant="outline"
                  height={40}
                  loading={busy}
                  onPress={() => onDecide('dismissed')}
                />
              </>
            ) : null}
            {action.type === 'log_missing' ? (
              <>
                <Button
                  testID="money-check-log-it"
                  label="Log it"
                  icon="plus"
                  height={40}
                  onPress={onLog}
                />
                <Button
                  label="Not this month"
                  variant="outline"
                  height={40}
                  loading={busy}
                  onPress={() => onDecide('dismissed')}
                />
              </>
            ) : null}
            {action.type === 'open_entry' ? (
              <>
                <Button label="Open it" height={40} onPress={() => onOpenEntry(action.entry_id)} />
                <Button
                  label="Remind me in a week"
                  variant="outline"
                  height={40}
                  loading={busy}
                  onPress={() => onDecide('snoozed', { snooze_until: aWeekFrom() })}
                />
              </>
            ) : null}
            {action.type === 'remind_friend' ? (
              <>
                <Button
                  testID="money-check-remind"
                  label="Remind"
                  icon="share-variant"
                  height={40}
                  onPress={onRemind}
                />
                <Button
                  label="Later"
                  variant="outline"
                  height={40}
                  loading={busy}
                  onPress={() => onDecide('snoozed', { snooze_until: aWeekFrom() })}
                />
              </>
            ) : null}
            {action.type === 'pledge' ? (
              <>
                <Button
                  testID="money-check-pledge"
                  label={
                    action.suggested_amount > 0
                      ? `Pledge ${formatMoney(action.suggested_amount)} a month`
                      : 'Pledge to cut it'
                  }
                  height={40}
                  onPress={onPledge}
                />
                <Button
                  label="Not now"
                  variant="outline"
                  height={40}
                  accessibilityLabel={`Not now: ${finding.title}`}
                  loading={busy}
                  onPress={() => onDecide('dismissed')}
                />
              </>
            ) : null}
            {action.type === 'set_aside' ? (
              <>
                <Button
                  testID="money-check-set-aside"
                  label={`Set aside ${formatMoney(action.amount)}`}
                  icon="piggy-bank-outline"
                  height={40}
                  onPress={onSetAside}
                />
                <Button
                  label="Not now"
                  variant="outline"
                  height={40}
                  accessibilityLabel={`Not now: ${finding.title}`}
                  loading={busy}
                  onPress={() => onDecide('dismissed')}
                />
              </>
            ) : null}
            {action.type === 'review_entries' || action.type === 'unknown' ? (
              <Button
                label="Got it"
                variant="outline"
                height={40}
                loading={busy}
                onPress={() => onDecide('dismissed')}
              />
            ) : null}
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  content: {
    gap: 14,
    paddingHorizontal: 16,
    paddingTop: 8,
  },
  switcher: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  switchButton: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabled: {
    opacity: 0.3,
  },
  monthLabel: {
    minWidth: 140,
    textAlign: 'center',
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '600',
  },
  summary: {
    gap: 4,
  },
  summaryTitle: {
    fontSize: 20,
    lineHeight: 26,
    fontWeight: '700',
  },
  card: {
    borderWidth: 1,
    borderRadius: 16,
    overflow: 'hidden',
  },
  empty: {
    alignItems: 'center',
    gap: 10,
    padding: 20,
  },
  row: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  rowText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  rowTitle: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
  },
  amount: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
  },
  detail: {
    gap: 10,
    paddingHorizontal: 14,
    paddingBottom: 14,
  },
  entries: {
    borderWidth: 1,
    borderRadius: 12,
    overflow: 'hidden',
  },
  entry: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  entryMain: {
    flex: 1,
    minWidth: 0,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  doneRow: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
  },
  sectionTitle: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
    marginBottom: 8,
  },
  body: {
    fontSize: 14,
    lineHeight: 20,
  },
  small: {
    fontSize: 12,
    lineHeight: 16,
  },
  bold: {
    fontWeight: '700',
  },
  center: {
    textAlign: 'center',
  },
  pressed: {
    opacity: 0.7,
  },
});
