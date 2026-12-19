import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, Platform, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { TrayHeader, TrayRowShell, trayStyles } from '@/components/tray/TrayParts';
import {
  TransactionFormModal,
  type EntryForm,
} from '@/components/transactions/TransactionFormModal';
import { useAppDialog } from '@/components/ui/AppDialogProvider';
import { Button } from '@/components/ui/Button';
import { HapticSwitch } from '@/components/ui/HapticSwitch';
import { PressableView } from '@/components/ui/PressableView';
import { useAppSettingsStore } from '@/hooks/use-app-settings-store';
import { useAuthStore } from '@/hooks/use-auth-store';
import { useBottomInset } from '@/hooks/use-bottom-inset';
import { useSmsAutoReadSwitch } from '@/hooks/use-sms-auto-read-switch';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { accountForParsedDraft, fetchAccounts, type Account } from '@/lib/accounts';
import { isAppRelocked, relockIfDue, useAppRelock } from '@/lib/app-relock';
import { track } from '@/lib/analytics';
import { fetchBillingStatus, type BillingStatus } from '@/lib/billing';
import { captureCreditsFor } from '@/lib/credit-gate';
import { haptics } from '@/lib/haptics';
import {
  applyParsedDraftToForm,
  createBlankEntryForm,
  resolveAccountForEntry,
} from '@/lib/home-capture';
import { fetchMerchantSuggestions } from '@/lib/merchant-suggestions';
import { formatMoney } from '@/lib/money';
import {
  describeParseFailure,
  isParseAnswer,
  isParseBatch,
  parseEntryDraft,
  type ParseDraft,
} from '@/lib/parse';
import { BACKFILL_DAYS, readNewBankTexts } from '@/lib/sms-auto-read';
import {
  addReadings,
  clearInbox,
  describeAdded,
  inboxBatchId,
  inboxSession,
  joinInboxSession,
  saveInbox,
  showInboxSession,
  settleItems,
  updateItem,
  type InboxItem,
  type StoredInbox,
  smsInboxSource,
} from '@/lib/sms-inbox';
import { SKIP_LABELS, SMS_ENTRY_NOTE, readPastedTexts, smsDraft } from '@/lib/sms-parse';
import { dropSharedText, takeSharedText } from '@/lib/shared-text';
import { resolveSplitDraft } from '@/lib/split-draft';
import {
  DuplicateSaveCancelled,
  describeLikelyDuplicate,
  findLikelyDuplicate,
} from '@/lib/transaction-composer';
import { notifyTransactionsChanged } from '@/lib/transaction-events';
import {
  finishBeforeSaving,
  sendTraySave,
  type TraySaveRequest,
  type UnconfirmedSave,
} from '@/lib/tray-save';
import { formatDateLabel, parseDateLabel } from '@/lib/transactions';

/**
 * A row whose text gave no date is never kept in bulk: the form would date it
 * today. Opening it (and setting the date) is the only way it is kept.
 */
const needsDate = (item: InboxItem): boolean => !item.form && !draftFor(item)?.date;

/** What "Keep all" saves: readable, not a look-alike, and dated. */
const keepableInBulk = (item: InboxItem): boolean =>
  !!draftFor(item) && !item.duplicate && !needsDate(item);

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The draft a row stands for: the person's AI read if they asked for one, else the rules'. */
const draftFor = (item: InboxItem): ParseDraft | null =>
  item.aiDraft
    ? { ...item.aiDraft, note: SMS_ENTRY_NOTE, source_text: null }
    : item.reading
      ? smsDraft(item.reading)
      : null;

/**
 * B7 route C: bank texts pasted into Finnri, read on the phone,
 * kept or ignored one by one. Nothing is saved until the person keeps it. The
 * text itself stays on the phone unless the person chooses the paid "Read with
 * AI" for it (`readWithAi`, behind a confirm that says so): that sends that one
 * text to Finnri's AI reader. Plan: docs/sms-inbox/PLAN_2026-12-10.md.
 */
export default function SmsInboxScreen() {
  const router = useRouter();
  const { from, read } = useLocalSearchParams<{ from?: string; read?: string }>();
  const [openedFrom] = useState(() => smsInboxSource(from));
  const openedTracked = useRef(false);
  const { token, user } = useAuthStore();
  const [owner] = useState(() => user?.uuid ?? null);
  const theme = useThemeTokens();
  const colors = theme.colors;
  const dialog = useAppDialog();
  const bottomInset = useBottomInset(16);
  const smartSorting = useAppSettingsStore((state) => state.smartSorting);
  const autoRead = useSmsAutoReadSwitch();

  const [inbox, setInbox] = useState<StoredInbox | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [billing, setBilling] = useState<BillingStatus | null>(null);
  const [pasted, setPasted] = useState('');
  const [notice, setNotice] = useState<string | null>(() => {
    // Just turned on (`app/sms-auto-read.tsx`): what the first read found.
    if (smsInboxSource(from) !== 'auto_read' || read == null) return null;
    const found = Number(read);
    return found > 0
      ? `Read the last ${BACKFILL_DAYS} days: ${found} to review`
      : `No bank payments found in the last ${BACKFILL_DAYS} days. New ones show up here when you open Finnri.`;
  });
  const [openHash, setOpenHash] = useState<string | null>(null);
  const [formData, setFormData] = useState<EntryForm | null>(null);
  const [busyHash, setBusyHash] = useState<string | null>(null);
  const [keepingAll, setKeepingAll] = useState(false);

  /**
   * The inbox, its unfinished saves and its "saving" flag are the person's,
   * shared with any other inbox screen open for them (`inboxSession`), so a
   * second screen pushed by a share can never hold a stale copy of the first.
   */
  const [session] = useState(() => inboxSession(owner));
  const inboxRef = session.inbox;
  /** Sent but not seen to finish; kept on disk with the inbox. */
  const unconfirmed: { current: UnconfirmedSave[] } = session.unconfirmed;
  const saving = session.saving;
  const accountsRef = useRef(accounts);
  accountsRef.current = accounts;
  const mounted = useRef(true);
  useEffect(
    () => () => {
      mounted.current = false;
    },
    []
  );

  useEffect(
    () =>
      joinInboxSession(owner, session, (next) => {
        if (mounted.current) setInbox(next);
      }),
    [owner, session]
  );

  const show = useCallback((next: StoredInbox) => showInboxSession(session, next), [session]);

  const persist = useCallback(async () => {
    const current = inboxRef.current;
    if (!current) return false;
    return saveInbox({ ...current, unconfirmed: unconfirmed.current });
  }, [inboxRef, unconfirmed]);

  const commit = useCallback(
    async (next: StoredInbox) => {
      show(next);
      return persist();
    },
    [persist, show]
  );

  const addText = useCallback(
    async (text: string, how: 'paste' | 'share') => {
      const current = inboxRef.current;
      if (!current || !text.trim()) return;
      // One per paste or share, however many texts it carries.
      track('sms_texts_added', how);
      const { inbox: next, summary } = addReadings(current, readPastedTexts(text));
      await commit(next);
      setNotice(describeAdded(summary, SKIP_LABELS));
    },
    [commit, inboxRef]
  );

  /**
   * A bank text shared to Finnri (`lib/shared-text`) goes in exactly as if it
   * had been pasted. Taken once the inbox is loaded, and again whenever the app
   * comes back to the front with this screen open: a share while the inbox is
   * showing reopens this same screen rather than a second one.
   *
   * Never while the app lock is back up over it (SEC-9): the text waits, and
   * is taken the moment the PIN is entered. `relockIfDue` rather than only
   * asking: this screen may hear "back to the front" before the lock does.
   */
  const takeShared = useCallback(() => {
    if (!inboxRef.current || relockIfDue()) return false;
    const shared = takeSharedText();
    if (shared) void addText(shared, 'share');
    return !!shared;
  }, [addText, inboxRef]);

  /**
   * `sms_inbox_opened`, once per screen. A share opens the plain path (the
   * link carries nothing), so a text taken on opening is what says it came
   * from one. Under the re-lock nothing is taken until the PIN is in, so the
   * event waits for that first look rather than going out unlabelled.
   */
  const reportOpened = useCallback(
    (tookShared: boolean) => {
      if (openedTracked.current) return;
      openedTracked.current = true;
      track('sms_inbox_opened', openedFrom ?? (tookShared ? 'share' : null));
    },
    [openedFrom]
  );

  /**
   * Reading the phone's bank texts (route A), when on: the inbox is the place
   * people go to see new ones, so it reads again on opening, pause or not.
   * The rows arrive through the shared session like any other change.
   */
  useEffect(() => {
    if (!owner || !autoRead.on) return;
    void readNewBankTexts(owner, { force: true }).then((result) => {
      if (result.status !== 'read' || !mounted.current) return;
      const found = result.summary.added + result.summary.unreadable;
      if (found > 0) {
        track('sms_texts_added', 'auto');
        setNotice(`Read ${found} new bank ${found === 1 ? 'text' : 'texts'}`);
      }
    });
  }, [autoRead.on, owner]);

  useEffect(() => {
    if (!owner) return;
    let alive = true;
    void session.ready.then(() => {
      const stored = inboxRef.current;
      if (!alive || !stored) return;
      setInbox(stored);
      const tookShared = takeShared();
      if (!isAppRelocked()) reportOpened(tookShared);
    });
    return () => {
      alive = false;
    };
  }, [inboxRef, owner, reportOpened, session, takeShared]);

  // Unlocked: a text shared while the PIN was up is taken now.
  useEffect(
    () =>
      useAppRelock.subscribe((state, previous) => {
        if (previous.locked && !state.locked) {
          const tookShared = takeShared();
          if (inboxRef.current) reportOpened(tookShared);
        }
      }),
    [inboxRef, reportOpened, takeShared]
  );

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') takeShared();
    });
    // In split screen Finnri never leaves the front, so the share's own link
    // (`<package>://sms-inbox`) is the only sign that a text is waiting.
    const links = Linking.addEventListener('url', ({ url }) => {
      if (/:\/\/sms-inbox(?:[/?#]|$)/.test(url)) takeShared();
    });
    return () => {
      subscription.remove();
      links.remove();
    };
  }, [takeShared]);

  // Reached signed out (a share after sign-out): the text is nobody's inbox's.
  useEffect(() => {
    if (!owner) dropSharedText();
  }, [owner]);

  useEffect(() => {
    if (!token) return;
    void fetchAccounts(token)
      .then((list) => mounted.current && setAccounts(list))
      .catch(() => undefined);
    void fetchBillingStatus(token)
      .then((status) => mounted.current && setBilling(status))
      .catch(() => undefined);
  }, [token]);

  /* ---- Forms -------------------------------------------------------------- */

  const baseForm = useCallback(
    (item: InboxItem): EntryForm | null => {
      if (item.form) return item.form;
      const draft = draftFor(item);
      if (!draft) return null;
      return applyParsedDraftToForm(createBlankEntryForm(), draft, {
        fallbackText: '',
        smartSorting,
        splitDraft: resolveSplitDraft(draft, [], []),
        hintedAccount: accountForParsedDraft(draft, accountsRef.current),
      });
    },
    [smartSorting]
  );

  /**
   * The person's own habit for this merchant wins over the rules' guess. Asked
   * only when they open or keep a row, and only the merchant's name is sent.
   */
  const withMerchantHabit = useCallback(
    async (item: InboxItem, form: EntryForm): Promise<EntryForm> => {
      if (item.form || !smartSorting || !token || !form.merchant.trim() || form.type !== 'Expense')
        return form;
      const suggestions = await fetchMerchantSuggestions(token, form.merchant, 3).catch(() => []);
      const match = suggestions.find((suggestion) => sameName(suggestion.merchant, form.merchant));
      return match
        ? { ...form, merchant: match.merchant, category: match.category || form.category }
        : form;
    },
    [smartSorting, token]
  );

  const requestFor = useCallback(
    (item: InboxItem, form: EntryForm): TraySaveRequest => ({
      key: item.hash,
      rowKeys: [item.hash],
      form,
      account: resolveAccountForEntry(accountsRef.current, form),
      source: item.aiDraft ? 'text' : 'manual',
      // Never the text: only the fields the person kept leave the phone.
      sourceText: '',
      aiRequestId: item.aiDraft?.ai_request_id ?? null,
      refund: null,
    }),
    []
  );

  const onSaved = useCallback(
    (sent: UnconfirmedSave) => {
      const current = inboxRef.current;
      if (current) show(settleItems(current, sent.rowKeys, 'kept'));
    },
    [inboxRef, show]
  );

  const send = useCallback(
    async (request: TraySaveRequest, askAboutDuplicate: boolean) => {
      if (!token) throw new Error('Please sign in again before saving.');
      await sendTraySave({
        token,
        batchId: inboxBatchId(inboxRef.current),
        request,
        unconfirmed,
        persist,
        onSaved,
        confirmDuplicate: askAboutDuplicate
          ? (match) => dialog.confirm(describeLikelyDuplicate(match))
          : undefined,
      });
    },
    [dialog, inboxRef, onSaved, persist, token, unconfirmed]
  );

  const finishFirst = useCallback(
    (planned: TraySaveRequest[]) =>
      finishBeforeSaving({
        planned,
        dialog,
        token,
        batchId: inboxBatchId(inboxRef.current),
        unconfirmed,
        persist,
        onSaved,
      }),
    [dialog, inboxRef, onSaved, persist, token, unconfirmed]
  );

  const openItem = useCallback(
    async (item: InboxItem) => {
      const form = baseForm(item);
      if (!form) return;
      setBusyHash(item.hash);
      const ready = await withMerchantHabit(item, form);
      if (!mounted.current) return;
      setBusyHash(null);
      setFormData(ready);
      setOpenHash(item.hash);
    },
    [baseForm, withMerchantHabit]
  );

  const closeForm = useCallback(() => {
    setOpenHash(null);
    setFormData(null);
  }, []);

  const keepDraft = useCallback(
    (data: EntryForm) => {
      const current = inboxRef.current;
      if (!current || !openHash) return;
      void commit(
        updateItem(current, openHash, (item) => ({ ...item, form: data, duplicate: null }))
      );
    },
    [commit, inboxRef, openHash]
  );

  const saveFromForm = useCallback(
    async (data: EntryForm) => {
      if (saving.current) throw new Error('Finnri is still saving. Try again in a moment.');
      const item = inboxRef.current?.items.find((candidate) => candidate.hash === openHash);
      if (!item) return;
      const request = requestFor(item, data);
      saving.current = true;
      try {
        const first = await finishFirst([request]);
        if (first === 'declined') throw new DuplicateSaveCancelled();
        if (first === 'clear') {
          await send(request, true);
          // Only a save made here. 'finished' was an earlier send settling
          // (saved before, or deleted since): this keep sent nothing.
          track('sms_draft_kept', 'one');
        }
        closeForm();
        haptics.saved();
        notifyTransactionsChanged();
      } finally {
        saving.current = false;
      }
    },
    [closeForm, finishFirst, inboxRef, openHash, requestFor, saving, send]
  );

  /* ---- Row actions -------------------------------------------------------- */

  const mayBeSaved = useCallback(
    (hash: string) => unconfirmed.current.some((sent) => sent.rowKeys.includes(hash)),
    [unconfirmed]
  );

  const ignore = useCallback(
    async (item: InboxItem) => {
      const current = inboxRef.current;
      // Keep all may be about to save this row: ignoring it now would still save it.
      if (!current || saving.current) return;
      if (mayBeSaved(item.hash)) {
        await dialog.alert({
          title: 'This one may be saved',
          message:
            "Finnri couldn't tell whether it was saved. Open it and save it again to settle it.",
          tone: 'warning',
        });
        return;
      }
      haptics.select();
      await commit(settleItems(current, [item.hash], 'ignored'));
      track('sms_draft_ignored');
    },
    [commit, dialog, inboxRef, mayBeSaved, saving]
  );

  const textPrice = captureCreditsFor(billing, 'text');

  const readWithAi = useCallback(
    async (item: InboxItem) => {
      if (!token) return;
      const go = await dialog.confirm({
        title: 'Read this text with AI?',
        message: `Finnri's rules couldn't read it. This sends this one text to Finnri's AI reader and uses ${textPrice} credits. Nothing is saved until you keep it.`,
        confirmLabel: `Read · ${textPrice} credits`,
        cancelLabel: 'Not now',
        tone: 'info',
        iconName: 'creation',
      });
      if (!go) return;
      setBusyHash(item.hash);
      try {
        const result = await parseEntryDraft({ token, hintText: item.text });
        if (isParseAnswer(result) || isParseBatch(result) || result.amount == null) {
          throw new Error("That text doesn't read as one payment.");
        }
        const current = inboxRef.current;
        if (!current) return;
        const next = updateItem(current, item.hash, (row) => ({ ...row, aiDraft: result }));
        await commit(next);
        const updated = next.items.find((row) => row.hash === item.hash);
        if (updated) await openItem(updated);
      } catch (error) {
        const failure =
          error instanceof Error && !('code' in error) ? null : describeParseFailure(error);
        await dialog.alert({
          title: failure?.title ?? "Couldn't read it",
          message:
            failure?.message ?? (error instanceof Error ? error.message : 'Try again in a moment.'),
          tone: 'error',
        });
      } finally {
        if (mounted.current) setBusyHash(null);
      }
    },
    [commit, dialog, inboxRef, openItem, textPrice, token]
  );

  const keepAll = useCallback(async () => {
    const current = inboxRef.current;
    if (!current || !token || saving.current) return;
    const rows = current.items.filter(keepableInBulk);
    if (rows.length === 0) return;
    const go = await dialog.confirm({
      title: `Keep ${rows.length} ${rows.length === 1 ? 'entry' : 'entries'}?`,
      message:
        'Each is saved with the details shown. Any that look already logged stay here for you to check.',
      confirmLabel: 'Keep all',
      cancelLabel: 'Go back',
      tone: 'info',
    });
    if (!go) return;
    saving.current = true;
    setKeepingAll(true);
    let kept = 0;
    let lookAlikes = 0;
    const failures: string[] = [];
    try {
      const planned: { item: InboxItem; request: TraySaveRequest }[] = [];
      for (const item of rows) {
        const form = baseForm(item);
        if (form)
          planned.push({ item, request: requestFor(item, await withMerchantHabit(item, form)) });
      }
      const first = await finishFirst(planned.map(({ request }) => request));
      if (first === 'declined') return;
      for (const { item, request } of planned) {
        if (!mounted.current) break;
        const stillHere = () => inboxRef.current?.items.some((row) => row.hash === item.hash);
        if (!stillHere()) continue;
        if (!mayBeSaved(item.hash)) {
          const match = await findLikelyDuplicate(
            token,
            request.form,
            request.account?.id ?? null
          ).catch(() => null);
          if (match) {
            lookAlikes += 1;
            const label = `Looks like "${match.name}" ${formatMoney(Math.abs(match.amount), { sign: 'never' })}${match.dateLabel ? ` on ${match.dateLabel}` : ''}, already logged`;
            const latest = inboxRef.current;
            if (latest)
              await commit(
                updateItem(latest, item.hash, (row) => ({
                  ...row,
                  form: request.form,
                  duplicate: label,
                }))
              );
            continue;
          }
        }
        // Checked again after the look-alike wait, right before sending.
        if (!stillHere()) continue;
        try {
          await send(request, false);
          kept += 1;
        } catch (error) {
          failures.push(error instanceof Error ? error.message : "Couldn't save.");
        }
      }
    } catch (error) {
      failures.push(error instanceof Error ? error.message : "Couldn't save.");
    } finally {
      saving.current = false;
      if (mounted.current) setKeepingAll(false);
    }
    if (kept > 0) {
      haptics.saved();
      notifyTransactionsChanged();
      track('sms_draft_kept', 'all');
    }
    const parts = [
      kept > 0 ? `Kept ${kept}` : null,
      lookAlikes > 0
        ? `${lookAlikes} look already logged: check ${lookAlikes === 1 ? 'it' : 'them'} below`
        : null,
    ].filter(Boolean);
    setNotice(parts.length > 0 ? parts.join(' · ') : null);
    if (failures.length > 0) {
      await dialog.alert({
        title: "Some weren't saved",
        message: `${failures.length} couldn't be saved and ${failures.length === 1 ? 'is' : 'are'} still here. ${failures[0]}`,
        tone: 'error',
      });
    }
  }, [
    baseForm,
    commit,
    dialog,
    finishFirst,
    inboxRef,
    mayBeSaved,
    requestFor,
    saving,
    send,
    token,
    withMerchantHabit,
  ]);

  const clearAll = useCallback(async () => {
    if (!owner) return;
    if (unconfirmed.current.length > 0) {
      await dialog.alert({
        title: 'A save is unfinished',
        message: 'Open the row marked "may be saved" and save it again first.',
        tone: 'warning',
      });
      return;
    }
    const go = await dialog.confirm({
      title: 'Clear the inbox?',
      message:
        'Deletes every bank text from this phone, and Finnri forgets which ones you kept or ignored. Saved entries stay.',
      confirmLabel: 'Clear',
      cancelLabel: 'Keep them',
      destructive: true,
    });
    if (!go) return;
    const cleared = await clearInbox(owner);
    unconfirmed.current = [];
    show(cleared);
    setNotice(null);
  }, [dialog, owner, show, unconfirmed]);

  /* ---- Layout ------------------------------------------------------------- */

  const items = inbox?.items ?? [];
  const readable = items.filter(keepableInBulk).length;
  const openRow = items.find((item) => item.hash === openHash) ?? null;

  if (!owner) {
    return (
      <SafeAreaView style={[styles.screen, { backgroundColor: colors.background }]}>
        <TrayHeader title="Bank texts" onClose={() => router.back()} />
        <ThemedText variant="body" style={styles.pad}>
          Sign in to review bank texts.
        </ThemedText>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.background }]} edges={['top']}>
      <TrayHeader
        title="Bank texts"
        chip={items.length > 0 ? `${items.length} to review` : null}
        onClose={() => router.back()}
      />
      <ScrollView
        style={styles.flex}
        contentContainerStyle={{ paddingBottom: bottomInset + 96 }}
        keyboardShouldPersistTaps="handled">
        <View style={[styles.privacy, { backgroundColor: colors.secondary }]}>
          <MaterialCommunityIcons name="cellphone-lock" size={18} color={colors.text} />
          <ThemedText variant="caption" style={styles.flex}>
            Read on your phone, free. A text leaves it only if you choose Read with AI. Nothing is
            saved until you keep it.
          </ThemedText>
        </View>

        {autoRead.available ? (
          <View
            testID="sms-auto-read-card"
            style={[styles.pasteCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.rowTop}>
              <View style={styles.flex}>
                <ThemedText variant="bodyStrong">Read bank texts</ThemedText>
                <ThemedText variant="caption" style={{ color: colors.muted }}>
                  {autoRead.on
                    ? 'Finnri reads new bank, card and UPI alerts on this phone each time you open it, and drafts them here.'
                    : 'Let Finnri read bank, card and UPI alerts in your SMS and draft them here. Texts stay on your phone.'}
                </ThemedText>
              </View>
              <HapticSwitch
                accessibilityLabel="Read bank texts"
                value={autoRead.on}
                onValueChange={(on) =>
                  void autoRead.setOn(on).then((off) => {
                    // What the read found is gone with it.
                    if (off && mounted.current) setNotice(null);
                  })
                }
              />
            </View>
          </View>
        ) : null}

        <View
          style={[styles.pasteCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <ThemedText variant="bodyStrong">Paste bank texts</ThemedText>
          <ThemedText variant="caption" style={{ color: colors.muted }}>
            Copy alerts from your messages app and paste them here. Several at once is fine.
            {Platform.OS === 'android'
              ? ' Or long-press an alert there, tap Share and pick Finnri.'
              : ''}
          </ThemedText>
          <TextInput
            value={pasted}
            onChangeText={setPasted}
            multiline
            placeholder="e.g. Sent Rs.250.00 From HDFC Bank A/C *1234 To SWIGGY On 10/12/26"
            placeholderTextColor={colors.muted}
            accessibilityLabel="Bank texts"
            style={[styles.input, { color: colors.text, borderColor: colors.border }]}
          />
          <Button
            label="Read texts"
            icon="text-search"
            height={44}
            disabled={!pasted.trim()}
            onPress={() => {
              const text = pasted;
              setPasted('');
              void addText(text, 'paste');
            }}
          />
          {notice ? (
            <ThemedText variant="caption" accessibilityLiveRegion="polite">
              {notice}
            </ThemedText>
          ) : null}
        </View>

        {items.length > 0 ? (
          <View
            style={[trayStyles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            {items.map((item, index) => (
              <InboxRow
                key={item.hash}
                index={index}
                item={item}
                form={item.form ?? null}
                busy={busyHash === item.hash}
                locked={keepingAll}
                maybeSaved={mayBeSaved(item.hash)}
                textPrice={textPrice}
                onOpen={() => void openItem(item)}
                onIgnore={() => void ignore(item)}
                onReadWithAi={() => void readWithAi(item)}
              />
            ))}
          </View>
        ) : inbox ? (
          <ThemedText variant="caption" style={[styles.pad, { color: colors.muted }]}>
            {autoRead.on
              ? 'Nothing to review. New bank texts show up here when you open Finnri.'
              : 'Nothing to review. Paste a bank text to start.'}
          </ThemedText>
        ) : null}

        {items.length > 0 ? (
          <PressableView
            accessibilityRole="button"
            onPress={() => void clearAll()}
            style={styles.clear}
            pressedStyle={styles.pressed}>
            <ThemedText variant="caption" style={[styles.link, { color: colors.muted }]}>
              Clear the inbox from this phone
            </ThemedText>
          </PressableView>
        ) : null}
      </ScrollView>

      {readable > 0 ? (
        <View
          style={[
            styles.footer,
            {
              paddingBottom: bottomInset,
              borderTopColor: colors.border,
              backgroundColor: colors.background,
            },
          ]}>
          <Button
            label={keepingAll ? 'Keeping…' : `Keep all ${readable}`}
            icon="check-all"
            loading={keepingAll}
            onPress={() => void keepAll()}
          />
        </View>
      ) : null}

      <TransactionFormModal
        visible={!!openRow && !!formData}
        onClose={closeForm}
        initialData={formData ?? undefined}
        onSave={saveFromForm}
        onDraftChange={keepDraft}
        keepDraftLabel="Back to the inbox"
        mode="manual"
        heading={
          openRow?.reading?.direction === 'credit' ? 'Check this money in' : 'Check this payment'
        }
        accounts={accounts}
        authToken={token}
      />
    </SafeAreaView>
  );
}

function InboxRow({
  index,
  item,
  form,
  busy,
  locked,
  maybeSaved,
  textPrice,
  onOpen,
  onIgnore,
  onReadWithAi,
}: {
  index: number;
  item: InboxItem;
  form: EntryForm | null;
  busy: boolean;
  /** Keep all is running: no row can be opened or ignored until it ends. */
  locked: boolean;
  maybeSaved: boolean;
  textPrice: number;
  onOpen: () => void;
  onIgnore: () => void;
  onReadWithAi: () => void;
}) {
  const { colors } = useThemeTokens();
  const draft = draftFor(item);

  if (!draft) {
    return (
      <TrayRowShell index={index} canDrop={!busy && !locked} onRemove={onIgnore} attention>
        <View style={styles.rowBody}>
          <ThemedText variant="bodyStrong">{"Couldn't read this one"}</ThemedText>
          <ThemedText variant="caption" numberOfLines={3} style={{ color: colors.muted }}>
            {item.text}
          </ThemedText>
          <View style={styles.actions}>
            <Button
              label={`Read with AI · ${textPrice} credits`}
              variant="outline"
              icon="creation"
              height={36}
              loading={busy}
              disabled={locked}
              onPress={onReadWithAi}
            />
            <Button
              label="Ignore"
              variant="outline"
              height={36}
              disabled={busy || locked}
              onPress={onIgnore}
            />
          </View>
        </View>
      </TrayRowShell>
    );
  }

  const income = (form?.type ?? (draft.type === 'income' ? 'Income' : 'Expense')) === 'Income';
  const amount = Number((form?.amount ?? String(draft.amount ?? '')).replace(/,/g, '')) || 0;
  const title = form?.title || draft.title || 'Payment';
  const dateLabel =
    form?.date ?? (draft.date ? formatDateLabel(parseDateLabel(draft.date) ?? new Date()) : null);
  const paidWith = form?.account || draft.account_hint || draft.mode;
  const detail = [dateLabel ?? 'No date in the text', paidWith].filter(Boolean).join(' · ');

  return (
    <TrayRowShell
      index={index}
      canDrop={!busy && !locked && !maybeSaved}
      onRemove={onIgnore}
      attention={!!item.duplicate}>
      <View style={styles.rowBody}>
        <PressableView
          accessibilityRole="button"
          accessibilityLabel={`${title}, ${formatMoney(amount, { sign: 'never' })}. Open to check and keep.`}
          onPress={onOpen}
          style={styles.rowTop}
          pressedStyle={styles.pressed}>
          <View style={styles.flex}>
            <ThemedText variant="bodyStrong" numberOfLines={1}>
              {title}
            </ThemedText>
            <ThemedText variant="caption" numberOfLines={1} style={{ color: colors.muted }}>
              {detail}
            </ThemedText>
          </View>
          <ThemedText
            variant="bodyStrong"
            style={[trayStyles.amount, income ? { color: colors.positive } : null]}>
            {`${income ? '+' : '−'}${formatMoney(amount, { sign: 'never' })}`}
          </ThemedText>
        </PressableView>
        {item.duplicate ? (
          <ThemedText variant="caption" style={{ color: colors.text }}>
            {item.duplicate}
          </ThemedText>
        ) : null}
        {needsDate(item) && !item.duplicate ? (
          <ThemedText variant="caption" style={{ color: colors.muted }}>
            The text has no date: open it to set one.
          </ThemedText>
        ) : null}
        {maybeSaved ? (
          <ThemedText variant="caption">
            May be saved already: open it and save to settle it.
          </ThemedText>
        ) : null}
        <View style={styles.actions}>
          <Button
            label="Keep"
            icon="check"
            height={36}
            loading={busy}
            disabled={locked}
            onPress={onOpen}
          />
          <Button
            label="Ignore"
            variant="outline"
            height={36}
            disabled={busy || locked || maybeSaved}
            onPress={onIgnore}
          />
        </View>
      </View>
    </TrayRowShell>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  flex: { flex: 1, minWidth: 0 },
  pad: { marginHorizontal: 20, marginTop: 16 },
  privacy: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: 16,
    marginTop: 8,
    marginBottom: 12,
    padding: 12,
    borderRadius: 14,
  },
  pasteCard: {
    marginHorizontal: 16,
    marginBottom: 16,
    padding: 16,
    borderRadius: 18,
    borderWidth: 1,
    gap: 10,
  },
  input: {
    minHeight: 96,
    maxHeight: 200,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    textAlignVertical: 'top',
    fontSize: 15,
  },
  rowBody: { flex: 1, paddingHorizontal: 16, paddingVertical: 12, gap: 8 },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  clear: { alignSelf: 'center', padding: 12, marginTop: 8 },
  link: { textDecorationLine: 'underline' },
  footer: { paddingHorizontal: 16, paddingTop: 12, borderTopWidth: 1 },
  pressed: { opacity: 0.7 },
});
