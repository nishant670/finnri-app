import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { Stack, useFocusEffect, useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { useAppDialog } from '@/components/ui/AppDialogProvider';
import { Colors, withAlpha } from '@/constants/theme';
import { Button, PrimaryButton } from '@/components/ui/Button';
import { LabelRow } from '@/components/ui/LabelRow';
import { PressableView } from '@/components/ui/PressableView';
import { SCREEN_GUTTER } from '@/components/ui/theme-primitives';
import { SheetCloseButton } from '@/components/ui/SheetCloseButton';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { categoryTile } from '@/lib/categories';
import { paymentModeVisual } from '@/lib/payment-modes';
import { useColorScheme } from '@/hooks/use-color-scheme';

import { DEFAULT_CURRENCY } from '@/constants/Currency';
import {
  TransactionFormModal,
  type EMILink,
  type EntryForm,
} from '@/components/transactions/TransactionFormModal';
import { AnimatedBottomSheet } from '@/components/ui/AnimatedBottomSheet';
import { EntryDetailSkeleton } from '@/components/transactions/TransactionListSkeleton';
import { ReceiptViewer } from '@/components/transactions/ReceiptViewer';
import { useTransactionDelete } from '@/components/transactions/TransactionDeleteProvider';
import { useAuthStore } from '@/hooks/use-auth-store';
import { decodeFrame, useSharedElementTarget } from '@/hooks/use-shared-element';
import { useBottomInset } from '@/hooks/use-bottom-inset';
import {
  Account,
  fetchAccounts,
  normalizeAccountType,
  paymentModeForAccountType,
} from '@/lib/accounts';
import { fetchCardEMIPlans } from '@/lib/emi-plans';
import { fetchSubscriptions, revertSubscriptionOccurrence } from '@/lib/subscriptions';
import { fetchEntry, updateEntry } from '@/lib/entries';
import {
  buildTransactionPayload,
  createRecurringFromForm,
  DuplicateSaveCancelled,
  SaveStopped,
  describeLikelyDuplicate,
  editCouldDuplicate,
  findLikelyDuplicate,
  saveNewTransaction,
  type TransactionSaveProgress,
} from '@/lib/transaction-composer';
import { buildRepeatForm } from '@/lib/repeat-entry';
import { isPdfAttachment, resolveAttachmentForDisplay } from '@/lib/uploads';
import {
  budgetAlertDialog,
  fetchNewUnreadBudgetNotification,
  fetchUnreadBudgetNotificationIds,
} from '@/lib/notifications';
import {
  fetchSplitBills,
  fetchSplitFriends,
  fetchSplitGroups,
  type SplitBill,
  type SplitFriend,
  type SplitGroup,
} from '@/lib/splits';
import { notifyTransactionsChanged, subscribeTransactionsChanged } from '@/lib/transaction-events';
import { eventLabel, useEvents } from '@/lib/events';
import {
  describeLoggedBy,
  entryMonthRange,
  openFilteredTransactions,
} from '@/lib/transaction-links';
import {
  normalizeDateLabel,
  formatDateLabel,
  parseDateLabel,
  toTitleCase,
  resolveCategoryMetadata,
} from '@/lib/transactions';
import { formatTime, rowTimeLabel } from '@/lib/datetime';
import { formatMoney, toAmountInputValue } from '@/lib/money';
import {
  isRefundAlreadyRecorded,
  isRefundRecordedEdit,
  receiveRefund,
  updateRefundStatus,
  type RefundReceiveInput,
} from '@/lib/refundables';
import { RefundReceiveSheet } from '@/components/transactions/RefundReceiveSheet';
import { haptics } from '@/lib/haptics';
import { ApiError, getFriendlyErrorMessage } from '@/lib/api-error';
import type { ApiEntry } from '@/lib/transactions';

/** Longer than any push animation, so it only ever fires when the event did not. */
const PUSH_SETTLE_FALLBACK_MS = 900;

export default function TransactionDetailsScreen() {
  const dialog = useAppDialog();
  const sheetBottom = useBottomInset(40);
  const router = useRouter();
  const params = useLocalSearchParams<{
    id: string;
    name?: string;
    category?: string;
    amount?: string;
    entryType?: 'income' | 'expense';
    section?: string;
    mode?: string;
    notes?: string;
    merchant?: string;
    dateLabel?: string;
    tag?: string;
    edit?: string;
    repeat?: string;
    originIcon?: string;
    originAmount?: string;
    reviewFocus?: 'category' | 'account' | '';
    reviewFields?: string;
    categorySuggestions?: string;
    /** Set by an autopay charge's Fix it: saving here marks that charge fixed. */
    autopayOccurrence?: string;
  }>();

  const { token } = useAuthStore();
  const events = useEvents((state) => state.events);
  const loadEvents = useEvents((state) => state.load);
  const [transaction, setTransaction] = useState<any>(null); // Using any to be flexible with API response initially
  const [isLoading, setIsLoading] = useState(true);
  const [isEditModalVisible, setIsEditModalVisible] = useState(false);
  const [isDeleteConfirmVisible, setIsDeleteConfirmVisible] = useState(false);
  const { requestDelete } = useTransactionDelete();
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [accountsLoaded, setAccountsLoaded] = useState(false);
  const [isRepeatModalVisible, setIsRepeatModalVisible] = useState(false);
  const [repeatForm, setRepeatForm] = useState<EntryForm | null>(null);
  const repeatIdempotencyKey = useRef<string | null>(null);
  const repeatSaveProgress = useRef<TransactionSaveProgress>({});
  const repeatRequested = useRef(false);
  // What an EMI-tagged entry is already tied to: a card's EMI plan, or a bank EMI
  // that repeats as an auto-debit. Shown in the edit sheet.
  const [emiLink, setEmiLink] = useState<EMILink | null>(null);
  const [splitBill, setSplitBill] = useState<SplitBill | null>(null);
  const [splitFriends, setSplitFriends] = useState<SplitFriend[]>([]);
  const [splitGroups, setSplitGroups] = useState<SplitGroup[]>([]);
  // A refund's two ends (9 Dec): the income entry that recorded money coming
  // back to this expense, or — on that income entry — the expense it refunds.
  const [linkedRefund, setLinkedRefund] = useState<ApiEntry | null>(null);
  const [refundedExpense, setRefundedExpense] = useState<ApiEntry | null>(null);
  const [isRefundSheetVisible, setIsRefundSheetVisible] = useState(false);
  const [refundSubmitting, setRefundSubmitting] = useState(false);
  const [refundError, setRefundError] = useState<string | null>(null);
  // Each open starts the sheet afresh; closing keeps it mounted so it can slide away.
  const [refundSheetKey, setRefundSheetKey] = useState(0);
  // A ref, not state: two taps in one frame both see state as it was.
  const refundSubmittingRef = useRef(false);
  // Bumped on a reload, so the linked refund or expense is fetched again too.
  const [refundLinkVersion, setRefundLinkVersion] = useState(0);


  const colorScheme = useColorScheme() ?? 'light';
  const theme = Colors[colorScheme];
  const entryID = Number(params.id);

  /**
   * Arriving with `edit=1` — from the row's swipe action — opens the sheet, but
   * only once this screen has finished being pushed.
   *
   * **Not a nicety: without the wait the sheet does not open at all.** The push
   * runs for `motion.exitDuration('sheet')`, and the entry that satisfies this
   * condition (the fetch landing) reliably falls inside it. The sheet's own
   * entrance is a Reanimated spring assigned to a shared value, and a spring
   * started while the native stack is still animating the screen it lives on is
   * lost — `visible` goes true, the modal mounts, and the panel stays parked at
   * `SCREEN_HEIGHT` off the bottom of the screen. What you get is the detail
   * screen with an invisible sheet on top of it, which is what C5's Edit action
   * did on every tap.
   *
   * `transitionEnd` rather than a timeout, because the number would be a second
   * copy of the navigator's duration — and the two would drift the first time
   * C6's 240ms is retuned. `e.data.closing` is checked so a *pop* cannot open
   * a sheet on the way out.
   */
  const navigation = useNavigation();
  const [pushSettled, setPushSettled] = useState(false);

  /**
   * C9 — the icon and the amount arrive from the row that was tapped.
   *
   * Two elements rather than one, and they are not the same kind of thing: the
   * icon is a box and scales by width, the amount is *text* and scales by
   * height. The row says `-₹150` and this screen says `₹150`, so a width ratio
   * would scale the figure by the width of a minus sign.
   *
   * Both degrade to nothing when the screen was reached any other way — a deep
   * link, the Edit action, the notification feed — because there is no frame to
   * come from and a transition out of nowhere is worse than none.
   */
  const heroIconRef = useRef<View>(null);
  const heroAmountRef = useRef<View>(null);
  const originIcon = useMemo(() => decodeFrame(params.originIcon), [params.originIcon]);
  const originAmount = useMemo(() => decodeFrame(params.originAmount), [params.originAmount]);
  const iconTravel = useSharedElementTarget(heroIconRef, originIcon, 'width', pushSettled);
  const amountTravel = useSharedElementTarget(heroAmountRef, originAmount, 'height', pushSettled);

  /**
   * Going back plays the travel in reverse, then pops.
   *
   * Both halves are asked to reverse and the *pop* waits for the icon only —
   * they run on the same clock and finish together, and threading two
   * completions into one navigation is a race with nothing to gain. The amount
   * is simply told to go home at the same moment.
   */
  const dismiss = useCallback(() => {
    amountTravel.reverse(() => {});
    iconTravel.reverse(() => router.back());
  }, [amountTravel, iconTravel, router]);

  // The hardware and gesture back have to play it too, or the one route out
  // that most people use is the one that snaps.
  //
  // Only while this sheet is the screen in front. The listener outlives a push
  // on top of it (the "Past … entries" list, say), and Android hands a back
  // press to the newest listener first: back on that list played this sheet's
  // reverse travel and then popped the *list*, so the sheet came back with its
  // icon and amount parked where the Home row had been (device, 9 Dec).
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!iconTravel.active || !navigation.isFocused()) return false;
      dismiss();
      return true;
    });
    return () => subscription.remove();
  }, [dismiss, iconTravel.active, navigation]);

  useEffect(() => {
    const unsubscribe = navigation.addListener(
      // @ts-expect-error — `transitionEnd` is a native-stack event and is not in
      // the base navigation event map that expo-router's types expose.
      'transitionEnd',
      (event: { data?: { closing?: boolean } }) => {
        if (!event?.data?.closing) setPushSettled(true);
      }
    );
    // A backstop for the transparent modal this screen became with P15: if a
    // platform skips `transitionEnd` for that presentation, Edit and Repeat
    // from a row's swipe would otherwise never open.
    const fallback = setTimeout(() => setPushSettled(true), PUSH_SETTLE_FALLBACK_MS);
    return () => {
      unsubscribe();
      clearTimeout(fallback);
    };
  }, [navigation]);

  // Once only, like Repeat below: the refetch after a save hands back a new
  // `transaction`, and re-running this reopened the form that had just saved
  // (seen from an autopay charge's Fix it, 9 Dec).
  const editRequested = useRef(false);
  useEffect(() => {
    if (params.edit === '1' && !editRequested.current && transaction && !isLoading && pushSettled) {
      editRequested.current = true;
      setIsEditModalVisible(true);
    }
  }, [isLoading, params.edit, pushSettled, transaction]);

  // Hydrate state from params initially, then update with API data
  const displayData = transaction || {
    id: params.id,
    title: params.name,
    category: params.category,
    amount: Number(params.amount ?? 0),
    type: params.entryType,
    mode: params.mode,
    notes: params.notes,
    merchant: params.merchant,
    date: params.dateLabel, // formatted date label
    tag: params.tag,
    // missing fields from params will be undefined
  };

  const fetchTransactionDetails = useCallback(async () => {
    if (!token || !params.id) return;
    try {
      const data = await fetchEntry(token, params.id);
      // Normalize API data to match display structure
      const normalized = {
        ...data,
        // Ensure consistency in naming
        title: data.title,
        type: data.type,
        amount: Number(data.amount),
        date: data.date ? normalizeDateLabel(data.date) : params.dateLabel,
        rawDate: data.date,
        time: formatTime(data.time),
        tag: data.tag ? toTitleCase(data.tag) : data.tag,
      };
      setTransaction(normalized);
      return 'loaded' as const;
    } catch (error) {
      console.error('Failed to fetch transaction details', error);
      return error instanceof ApiError && error.status === 404 ? ('gone' as const) : ('failed' as const);
    } finally {
      setIsLoading(false);
    }
  }, [params.dateLabel, params.id, token]);

  const fetchSplitDetails = useCallback(async () => {
    if (!token || !Number.isFinite(entryID) || entryID <= 0) {
      return;
    }

    try {
      const [bills, friends, groups] = await Promise.all([
        fetchSplitBills(token),
        fetchSplitFriends(token),
        fetchSplitGroups(token),
      ]);
      setSplitBill(bills.find((bill) => Number(bill.entry_id) === entryID) ?? null);
      setSplitFriends(friends);
      setSplitGroups(groups);
    } catch (error) {
      console.error('Failed to fetch split details', error);
      setSplitBill(null);
      setSplitFriends([]);
      setSplitGroups([]);
    }
  }, [entryID, token]);

  useEffect(() => {
    void fetchTransactionDetails();
    if (token) {
      fetchAccounts(token)
        .then(setAccounts)
        .catch(() => setAccounts([]))
        .finally(() => setAccountsLoaded(true));
      void fetchSplitDetails();
    }
  }, [fetchSplitDetails, fetchTransactionDetails, token]);

  const refundEntryID = transaction?.refund_entry_id ?? null;
  // The money is in the ledger. Shown even if the Refundable tag went since
  // (an older server let an edit drop it), so Undo stays in reach.
  const refundRecorded = Boolean(refundEntryID);
  const refundOfEntryID = transaction?.refund_of_entry_id ?? null;
  useEffect(() => {
    if (!token || !refundEntryID) {
      setLinkedRefund(null);
      return;
    }
    let live = true;
    fetchEntry(token, refundEntryID)
      .then((entry) => live && setLinkedRefund(entry))
      .catch(() => live && setLinkedRefund(null));
    return () => {
      live = false;
    };
  }, [refundEntryID, refundLinkVersion, token]);
  useEffect(() => {
    if (!token || !refundOfEntryID) {
      setRefundedExpense(null);
      return;
    }
    let live = true;
    fetchEntry(token, refundOfEntryID)
      .then((entry) => live && setRefundedExpense(entry))
      .catch(() => live && setRefundedExpense(null));
    return () => {
      live = false;
    };
  }, [refundLinkVersion, refundOfEntryID, token]);

  /**
   * A refund and its expense are two screens that change each other: Undo on
   * one deletes the other, deleting the refund reopens the expense. Neither
   * screen reloaded, so the one underneath kept showing what was undone. Both
   * now reload when a transaction changes and on coming back into view; an
   * entry that is gone by then closes.
   */
  const reloadRef = useRef<() => Promise<void>>(async () => undefined);
  reloadRef.current = async () => {
    const result = await fetchTransactionDetails();
    if (result === 'gone') {
      if (navigation.isFocused() && router.canGoBack()) router.back();
      return;
    }
    setRefundLinkVersion((version) => version + 1);
    await fetchSplitDetails();
  };
  useEffect(() => subscribeTransactionsChanged(() => void reloadRef.current()), []);
  const focusedOnce = useRef(false);
  useFocusEffect(
    useCallback(() => {
      // The first focus is the mount, which already loads.
      if (!focusedOnce.current) {
        focusedOnce.current = true;
        return;
      }
      void reloadRef.current();
    }, [])
  );

  /** Back, when the screen below is that entry: View expense from its own refund. */
  const openEntry = (id: number) => {
    const state = navigation.getState();
    const below = state && state.index > 0 ? state.routes[state.index - 1] : undefined;
    const belowID = (below?.params as { id?: string | number } | undefined)?.id;
    if (below?.name === 'entry/[id]' && String(belowID) === String(id)) {
      router.back();
      return;
    }
    router.push({ pathname: '/entry/[id]', params: { id: String(id) } });
  };

  const amountValue = Math.abs(Number(displayData.amount || 0));
  const reviewFields = String(params.reviewFields ?? '')
    .split(',')
    .map((field) => field.trim())
    .filter(Boolean);
  const isReviewEdit = params.edit === '1' && reviewFields.length > 0;
  /**
   * Opened by an autopay charge's Fix it on Home or in Needs you. The edit form
   * is the whole errand, so closing it or saving returns there rather than
   * leaving the read-only detail to close as well. The form calls onClose
   * after a save too, so going back there covers both, once.
   */
  const isAutopayFix = params.edit === '1' && Boolean(params.autopayOccurrence);
  const categorySuggestions = useMemo(() => {
    if (!params.categorySuggestions) return [];
    try {
      const parsed = JSON.parse(params.categorySuggestions);
      return Array.isArray(parsed)
        ? parsed.filter(
            (item): item is string => typeof item === 'string' && item.trim().length > 0
          )
        : [];
    } catch {
      return [];
    }
  }, [params.categorySuggestions]);

  const meta = resolveCategoryMetadata(displayData.category, displayData.type);
  const isIncomeEntry = String(displayData.type ?? '').toLowerCase() === 'income';
  const entryEventId = displayData.event_id ?? null;
  useEffect(() => {
    if (token && entryEventId != null) void loadEvents(token);
  }, [entryEventId, loadEvents, token]);
  const entryEvent =
    entryEventId != null ? (events.find((event) => event.id === entryEventId) ?? null) : null;
  const icon = meta.icon;
  const iconColor = meta.color;
  const bgColor = meta.bgColor;

  const receiptUrl = displayData.attachment || null;
  const [displayReceiptUrl, setDisplayReceiptUrl] = useState<string | null>(null);
  const [isReceiptViewerOpen, setIsReceiptViewerOpen] = useState(false);

  useEffect(() => {
    let active = true;
    setDisplayReceiptUrl(null);
    if (!receiptUrl || !token)
      return () => {
        active = false;
      };
    resolveAttachmentForDisplay(token, receiptUrl)
      .then((url) => {
        if (active) setDisplayReceiptUrl(url);
      })
      .catch(() => {
        if (active) setDisplayReceiptUrl(null);
      });
    return () => {
      active = false;
    };
  }, [receiptUrl, token]);

  /**
   * A photo opens in the app's own viewer (board R4-ReceiptViewer). A PDF still
   * goes to the system's viewer: there is no PDF renderer in the app.
   */
  const handleOpenReceipt = async () => {
    if (!displayReceiptUrl) return;
    if (!isPdfAttachment(receiptUrl)) {
      setIsReceiptViewerOpen(true);
      return;
    }
    try {
      await WebBrowser.openBrowserAsync(displayReceiptUrl);
    } catch {
      void dialog.alert({
        title: 'Receipt unavailable',
        message: 'This receipt could not be opened right now.',
        tone: 'error',
      });
    }
  };

  const loadEmiLink = useCallback(async () => {
    if (!token || !transaction || transaction.tag !== 'EMI') {
      setEmiLink(null);
      return;
    }
    try {
      const account = accounts.find((item) => item.id === transaction.account_id);
      if (account && normalizeAccountType(account.type) === 'credit_card') {
        const plans = await fetchCardEMIPlans(token, account.id);
        const plan = plans.find(
          (item) =>
            item.source_entry_id === entryID ||
            item.installments?.some((installment) => installment.entry_id === entryID)
        );
        setEmiLink(
          plan ? { kind: 'plan', plan, onOpen: () => router.push(`/emi-plans/${plan.id}`) } : null
        );
        return;
      }
      // A bank EMI has no foreign key to its recurring payment, so it is found
      // by what identifies one: an EMI-tagged recurring payment on the same
      // account for the same amount, under this entry's title or merchant.
      const subscriptions = await fetchSubscriptions(token, 'all');
      const names = [transaction.title, transaction.merchant]
        .map((value) => String(value ?? '').trim().toLowerCase())
        .filter(Boolean);
      const match = subscriptions.find(
        (item) =>
          item.transaction_tag === 'EMI' &&
          item.account_id === transaction.account_id &&
          Number(item.amount) === Number(transaction.amount) &&
          names.includes(item.name.trim().toLowerCase())
      );
      setEmiLink(match ? { kind: 'recurring', subscription: match } : null);
    } catch {
      // The sheet still works without it; it just offers the repeat again.
      setEmiLink(null);
    }
  }, [accounts, entryID, router, token, transaction]);

  useEffect(() => {
    void loadEmiLink();
  }, [loadEmiLink]);

  const handleEdit = () => {
    setIsEditModalVisible(true);
  };

  const handleDelete = () => {
    setIsDeleteConfirmVisible(true);
  };

  /** After a save that may have crossed a budget: offer to go and look. */
  const offerBudgetAlert = async (budgetNotificationIds: Set<number>) => {
    if (!token) return;
    const notification = await fetchNewUnreadBudgetNotification(token, budgetNotificationIds).catch(
      () => null
    );
    if (
      notification &&
      (await dialog.confirm({
        ...budgetAlertDialog(notification),
      }))
    ) {
      router.push('/budgets');
    }
  };

  const closeDeleteConfirm = () => {
    setIsDeleteConfirmVisible(false);
  };

  /**
   * Reached from an autopay charge's Fix it: the charge counts as fixed only
   * once something was saved or deleted here, so closing the form unchanged
   * leaves it on Home's card. A failure is quiet; the card asks again.
   */
  const markAutopayFixed = async () => {
    const occurrenceID = Number(params.autopayOccurrence);
    if (!token || !Number.isInteger(occurrenceID) || occurrenceID <= 0) return;
    await revertSubscriptionOccurrence(token, occurrenceID).catch(() => undefined);
  };

  const confirmDelete = () => {
    void markAutopayFixed();
    requestDelete({
      id: params.id,
      name: displayData.title || displayData.merchant || 'Untitled transaction',
    });
    setIsDeleteConfirmVisible(false);
    router.back();
  };

  const handleSaveUpdate = async (formData: EntryForm) => {
    try {
      if (!token) throw new Error('Please sign in again.');

      if (editInitialData && editCouldDuplicate(editInitialData, formData)) {
        const match = await findLikelyDuplicate(token, formData, formData.accountId, String(params.id));
        if (match && !(await dialog.confirm(describeLikelyDuplicate(match)))) {
          throw new DuplicateSaveCancelled();
        }
      }

      const payload = await buildTransactionPayload(token, formData, {
        refundStatus: displayData.refund_status ?? 'pending',
      });
      if (!formData.splitEnabled && splitBill) payload.split = null;

      if (!token) throw new Error('Please sign in again.');
      const budgetNotificationIds =
        formData.type === 'Expense'
          ? await fetchUnreadBudgetNotificationIds(token).catch(() => new Set<number>())
          : new Set<number>();
      await updateEntry(token, params.id, payload);
      // Awaited so Home's refetch on return no longer lists the charge.
      await markAutopayFixed();

      // An EMI that was not repeating can start to, from here: the same record a
      // new transaction creates. Skipped when one is already tied to this entry.
      if (formData.subscriptionEnabled && formData.subscriptionBillingInterval && !emiLink) {
        const account = accounts.find((item) => item.id === formData.accountId) ?? null;
        await createRecurringFromForm(token, formData, account);
      }

      // Refresh logic
      await fetchTransactionDetails();
      await fetchSplitDetails();
      notifyTransactionsChanged();
      setIsEditModalVisible(false);
      if (isReviewEdit) {
        router.back();
        return;
      }
      if (formData.type === 'Expense') {
        await offerBudgetAlert(budgetNotificationIds);
      }
    } catch (error) {
      if (error instanceof DuplicateSaveCancelled) throw error;
      // Untagging the refund, or moving it off received, while its money is
      // recorded: the refund entry and any split change would be left behind.
      if (isRefundRecordedEdit(error)) {
        await dialog.alert({
          title: 'Undo the refund first',
          message:
            "This expense's refund is recorded. Undo it on this screen first, then make this change.",
          tone: 'error',
        });
        throw new SaveStopped();
      }
      console.error(error);
      throw error instanceof Error ? error : new Error("Couldn't update this transaction.");
    }
  };

  /**
   * A new transaction, not an update: the same save Home does, so a repeat
   * gets the same idempotency, EMI and budget handling as any other entry.
   */
  const handleSaveRepeat = async (formData: EntryForm) => {
    if (!token) throw new Error('Please sign in again before saving this transaction.');
    if (!repeatIdempotencyKey.current) {
      repeatIdempotencyKey.current = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    }
    const budgetNotificationIds =
      formData.type === 'Expense'
        ? await fetchUnreadBudgetNotificationIds(token).catch(() => new Set<number>())
        : new Set<number>();
    const { convertedToEMI } = await saveNewTransaction({
      token,
      form: formData,
      account: accounts.find((account) => account.id === formData.accountId) ?? null,
      idempotencyKey: repeatIdempotencyKey.current,
      progress: repeatSaveProgress.current,
    });
    repeatIdempotencyKey.current = null;
    repeatSaveProgress.current = {};
    notifyTransactionsChanged();
    setIsRepeatModalVisible(false);
    // This entry has done its job. Back on the list, the copy is the first row
    // under Today — which is the confirmation, without a toast to say so.
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/transactions');
    }
    if (formData.type === 'Expense' && !convertedToEMI) {
      void offerBudgetAlert(budgetNotificationIds);
    }
  };

  const hasMerchant = Boolean(displayData.merchant) && displayData.merchant !== 'Unknown Location';
  const splitParticipants = splitBill?.participants ?? [];
  const splitExpectedBack = splitParticipants
    .filter((participant) => participant.direction === 'friend_owes_user')
    .reduce((sum, participant) => sum + Number(participant.share_amount || 0), 0);
  const splitYouOwe = splitParticipants
    .filter((participant) => participant.direction === 'user_owes_friend')
    .reduce((sum, participant) => sum + Number(participant.share_amount || 0), 0);

  /** Mark received opens the sheet that records the money; see RefundReceiveSheet. */
  const openRefundSheet = () => {
    setRefundError(null);
    setRefundSheetKey((key) => key + 1);
    setIsRefundSheetVisible(true);
  };

  const handleReceiveRefund = async (input: RefundReceiveInput) => {
    if (!token || refundSubmittingRef.current) return;
    refundSubmittingRef.current = true;
    setRefundSubmitting(true);
    setRefundError(null);
    const recorded = () => {
      haptics.saved();
      setIsRefundSheetVisible(false);
      // Reloads this screen too, through the subscription above.
      notifyTransactionsChanged();
    };
    try {
      await receiveRefund(token, params.id, input);
      recorded();
    } catch (error) {
      // A retry after a lost answer: the first send recorded it.
      if (isRefundAlreadyRecorded(error)) {
        recorded();
        return;
      }
      haptics.rejected();
      setRefundError(getFriendlyErrorMessage(error, "Couldn't record this refund. Try again in a moment."));
    } finally {
      refundSubmittingRef.current = false;
      setRefundSubmitting(false);
    }
  };

  const handleWriteOffRefund = async () => {
    if (!token || !displayData.refundable_amount) return;
    if (
      !(await dialog.confirm({
        title: 'Write off refund?',
        tone: 'warning',
        message: 'This closes the reminder and keeps the original expense unchanged.',
        confirmLabel: 'Write off',
        cancelLabel: 'Cancel',
      }))
    ) {
      return;
    }
    try {
      await updateRefundStatus(token, params.id, 'written_off');
      notifyTransactionsChanged();
      await fetchTransactionDetails();
    } catch (error) {
      await dialog.alert({
        title: 'Refund not updated',
        message: getFriendlyErrorMessage(error, 'Could not write this refund off.'),
        tone: 'error',
      });
    }
  };

  /** Back to expected: the refund entry goes and the split gets its shares back. */
  const handleReopenRefund = async () => {
    if (!token) return;
    const recorded = Boolean(transaction?.refund_entry_id);
    const shared = Boolean(transaction?.refund_split);
    if (
      !(await dialog.confirm({
        title: 'Undo this refund?',
        tone: 'warning',
        message: recorded
          ? `The refund comes out of your transactions${shared ? ' and the split goes back to what it was' : ''}. The money shows as expected back again.`
          : 'The money shows as expected back again.',
        confirmLabel: 'Undo',
        cancelLabel: 'Cancel',
      }))
    ) {
      return;
    }
    try {
      await updateRefundStatus(token, params.id, 'pending');
      notifyTransactionsChanged();
      await Promise.all([fetchTransactionDetails(), fetchSplitDetails()]);
    } catch (error) {
      await dialog.alert({
        title: 'Refund not updated',
        message: getFriendlyErrorMessage(error, 'Could not undo this refund.'),
        tone: 'error',
      });
    }
  };

  /**
   * The mode this entry was paid with, falling back to what its account says.
   *
   * Entries the API wrote itself (card EMI instalments, statement lines) used
   * to arrive with a card linked and no mode: the view read "Not set · HDFC
   * Millennium" and Edit offered Cash, which a save would then have written
   * (9 Dec). The API now fills the mode; this keeps an older row honest too.
   */
  const effectiveMode =
    displayData.mode ||
    paymentModeForAccountType(
      accounts.find((account) => account.id === displayData.account_id)?.type
    ) ||
    '';

  // Prepare initial form data for Modal
  const editInitialData: EntryForm = {
    title: displayData.title || '',
    amount: amountValue.toString(),
    type: displayData.type ? (toTitleCase(displayData.type) ?? 'Expense') : 'Expense',
    mode: effectiveMode || 'Cash',
    category: isReviewEdit ? (displayData.category ?? '') : displayData.category || 'Food',
    date: displayData.date || formatDateLabel(new Date()),
    time: displayData.time || formatTime(new Date()) || '',
    notes: displayData.notes || '',
    tag: displayData.tag || 'General',
    currency: displayData.currency || DEFAULT_CURRENCY,
    accountId: displayData.account_id || null,
    account:
      displayData.account?.name ||
      accounts.find((account) => account.id === displayData.account_id)?.name ||
      '',
    merchant: displayData.merchant || '',
    eventId: displayData.event_id ?? null,
    attachment: displayData.attachment || null,
    splitEnabled: Boolean(splitBill),
    splitGroupId: splitBill?.group_id ?? null,
    splitGroupName: '',
    splitParticipants: splitParticipants.map((participant) => ({
      friendId: participant.friend_id,
      friendName: participant.friend?.name ?? '',
      shareAmount: toAmountInputValue(participant.share_amount),
      direction: participant.direction,
    })),
    refundableAmount:
      displayData.refundable_amount != null
        ? toAmountInputValue(displayData.refundable_amount)
        : '',
    refundExpectedOn: displayData.refund_expected_on
      ? normalizeDateLabel(displayData.refund_expected_on)
      : '',
    refundReminderEnabled: Boolean(displayData.refund_reminder_at),
    emiTenureMonths: '',
    emiRatePct: '',
    emiTotalInstalments: '',
    emiPaidInstalments: '',
    subscriptionEnabled: false,
    subscriptionName: '',
    subscriptionMerchant: '',
    subscriptionCategory: '',
    subscriptionAmount: '',
    subscriptionBillingInterval: '',
    subscriptionNextDueDate: '',
    subscriptionReminderDays: '3',
    subscriptionCancelBeforeDue: false,
    subscriptionCancelOnDate: '',
    subscriptionAutopay: false,
    subscriptionNotes: '',
  };

  /**
   * Repeat waits for the saved entry and the accounts. The row's params carry
   * no account or time, and the sheet drops an account it cannot find in its
   * list — so opening any earlier would repeat the spend into the wrong place.
   */
  const repeatReady = Boolean(transaction) && accountsLoaded;

  const openRepeat = () => {
    if (!repeatReady) return;
    repeatIdempotencyKey.current = null;
    repeatSaveProgress.current = {};
    setRepeatForm(
      buildRepeatForm(
        { ...editInitialData, category: displayData.category || 'Food' },
        {
          accountType:
            displayData.account?.type ??
            accounts.find((account) => account.id === displayData.account_id)?.type,
        }
      )
    );
    setIsRepeatModalVisible(true);
  };

  // `repeat=1` comes from the row's swipe action, and waits for the push to
  // land for the same reason `edit=1` does. Once only: the refetch after a save
  // must not open it again.
  useEffect(() => {
    if (params.repeat === '1' && !repeatRequested.current && repeatReady && pushSettled) {
      repeatRequested.current = true;
      openRepeat();
    }
    // `openRepeat` is rebuilt every render; the ref is what keeps this to once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.repeat, pushSettled, repeatReady]);

  /**
   * The skeleton is for arriving with *nothing*, which on this screen is rarer
   * than it looks.
   *
   * A tap on a row hands over the title, the amount, the category and the date
   * as params — that is what `displayData` hydrates from, and it is why the
   * hero can be drawn in the first frame. Gating the whole screen on the fetch
   * replaces content the screen already has with placeholders for it, which is
   * a slower screen wearing the costume of a faster one. It also breaks C9
   * outright: the icon the row travels into does not exist until the fetch
   * lands, by which point the screen has finished arriving and the travel plays
   * to an audience that has already looked away.
   *
   * A deep link from a notification carries only an id, and that is the case
   * the skeleton is for.
   */
  const hasPreview = Boolean(params.name || params.amount);

  const tile = categoryTile({ color: iconColor, bgColor }, colorScheme);
  const accountName =
    displayData.account?.name ||
    accounts.find((account) => account.id === displayData.account_id)?.name ||
    '';
  /** "Bills · Sun, 11 Oct, 8:53 pm" (board R4-Detail-Proposals). */
  const heroCaption = (() => {
    const day = parseDateLabel(displayData.date);
    const date = day
      ? day.toLocaleDateString('en-GB', {
          weekday: 'short',
          day: 'numeric',
          month: 'short',
        })
      : displayData.date || 'No date';
    const time = displayData.time ? rowTimeLabel(displayData.time) : '';
    return [
      displayData.category || (isIncomeEntry ? 'Income' : 'Expense'),
      [date, time].filter(Boolean).join(', '),
    ].join(' · ');
  })();

  const loggedBy = describeLoggedBy(transaction?.source, transaction?.source_text);
  const loggedWords = loggedBy?.words ?? '';
  const linkMonth = entryMonthRange(displayData.date);

  if (isLoading && !transaction && !hasPreview) {
    return (
      <DetailSheetFrame onDismiss={dismiss}>
        <Stack.Screen options={{ headerShown: false }} />
        <EntryDetailSkeleton />
      </DetailSheetFrame>
    );
  }

  return (
    <DetailSheetFrame onDismiss={dismiss}>
      <Stack.Screen options={{ headerShown: false }} />

      <ScrollView style={styles.sheetScroll} contentContainerStyle={styles.scroll}>
        {/* HERO (board R4-Detail-Proposals): the icon, the title over one
            caption, and the amount at the end of the row. */}
        <View style={styles.hero}>
          <Animated.View
            ref={heroIconRef}
            collapsable={false}
            onLayout={iconTravel.onLayout}
            style={[styles.heroIcon, { backgroundColor: tile.background }, iconTravel.style]}>
            <MaterialCommunityIcons name={icon as any} size={24} color={tile.foreground} />
          </Animated.View>

          <View style={styles.flex}>
            <ThemedText numberOfLines={2} style={[styles.heroTitle, { color: theme.text }]}>
              {displayData.title || 'Untitled transaction'}
            </ThemedText>
            <ThemedText tone="muted" numberOfLines={1} style={styles.heroCaption}>
              {heroCaption}
            </ThemedText>
          </View>

          <Animated.View
            ref={heroAmountRef}
            collapsable={false}
            onLayout={amountTravel.onLayout}
            style={amountTravel.style}>
            <ThemedText
              numberOfLines={1}
              style={[styles.amount, { color: isIncomeEntry ? theme.positive : theme.text }]}>
              {formatMoney(isIncomeEntry ? amountValue : -amountValue, { sign: 'always' })}
            </ThemedText>
          </Animated.View>
        </View>

        {/* How it was logged, in the user's own words (P14). */}
        {loggedBy ? (
          <View
            testID="entry-logged-by"
            style={[styles.card, styles.loggedBy, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <View style={[styles.loggedTile, { backgroundColor: theme.secondary }]}>
              <MaterialCommunityIcons name={loggedBy.icon} size={20} color={theme.text} />
            </View>
            <View style={styles.flex}>
              <ThemedText tone="muted" style={styles.caption}>
                {loggedBy.label}
              </ThemedText>
              {loggedWords ? (
                <ThemedText style={[styles.loggedWords, { color: theme.text }]}>
                  {`“${loggedWords}”`}
                </ThemedText>
              ) : null}
            </View>
          </View>
        ) : null}

        {/* DETAILS: read-only rows; an empty field has no row. */}
        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <LabelRow
            label="Category"
            value={displayData.category || 'Uncategorised'}
            icon={icon as any}
            iconColor={tile.foreground}
          />
          <LabelRow
            label={isIncomeEntry ? 'Received via' : 'Paid with'}
            value={effectiveMode || 'Not set'}
            icon={paymentModeVisual(effectiveMode).icon}
            iconColor={theme.text}
            detail={`· ${accountName || 'no account linked'}`}
            divider
          />
          {hasMerchant ? (
            <LabelRow
              label="Merchant"
              value={displayData.merchant}
              icon="storefront-outline"
              iconColor={theme.text}
              divider
            />
          ) : null}
          {/* Not on income: every tag but General is about money going out. */}
          {!isIncomeEntry && displayData.tag ? (
            <LabelRow label="Tag" value={displayData.tag} divider />
          ) : null}
          {!isIncomeEntry && entryEvent ? (
            <LabelRow
              testID="entry-event-row"
              label="Event"
              value={eventLabel(entryEvent)}
              icon="party-popper"
              iconColor={theme.text}
              divider
              onPress={() =>
                router.push({ pathname: '/events/[id]', params: { id: String(entryEvent.id) } })
              }
            />
          ) : null}
          {displayData.notes ? (
            <LabelRow label="Note" divider>
              <ThemedText style={[styles.note, { color: theme.text }]}>{displayData.notes}</ThemedText>
            </LabelRow>
          ) : null}
        </View>

        {splitBill && (
          <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <View style={styles.splitHeader}>
              <View style={[styles.splitTile, { backgroundColor: theme.selectedFill }]}>
                <MaterialCommunityIcons name="account-multiple-outline" size={20} color={theme.text} />
              </View>
              <View style={styles.flex}>
                <ThemedText tone="muted" style={styles.caption}>
                  Split with
                </ThemedText>
                <ThemedText style={[styles.rowTitle, { color: theme.text }]}>
                  {splitBill.group?.name || 'Friends'}
                </ThemedText>
              </View>
              <ThemedText style={[styles.rowAmount, { color: theme.text }]}>
                {formatMoney(splitBill.total_amount || amountValue, { sign: 'never' })}
              </ThemedText>
            </View>
            {splitParticipants.map((participant) => (
              <LabelRow
                key={`${participant.friend_id}-${participant.direction}`}
                label={participant.direction === 'friend_owes_user' ? 'Owes you' : 'You owe'}
                divider>
                <ThemedText numberOfLines={1} style={[styles.flex, styles.rowValue, { color: theme.text }]}>
                  {participant.friend?.name || 'Friend'}
                </ThemedText>
                <ThemedText style={[styles.rowValue, { color: theme.text }]}>
                  {formatMoney(participant.share_amount, { sign: 'never' })}
                </ThemedText>
              </LabelRow>
            ))}
            <View style={[styles.splitTotals, { borderTopColor: theme.border }]}>
              <View style={styles.flex}>
                <ThemedText tone="muted" style={styles.caption}>
                  Owed to you
                </ThemedText>
                <ThemedText tone="positive" style={styles.rowAmount}>
                  {formatMoney(splitExpectedBack, { sign: 'never' })}
                </ThemedText>
              </View>
              <View style={styles.flex}>
                <ThemedText tone="muted" style={styles.caption}>
                  You owe
                </ThemedText>
                <ThemedText tone="negative" style={styles.rowAmount}>
                  {formatMoney(splitYouOwe, { sign: 'never' })}
                </ThemedText>
              </View>
            </View>
          </View>
        )}

        {/* PAPER TRAIL (board R4-Receipt): a labelled row with the whole bill as
            a thumbnail, instead of a 220px crop that cut its top and bottom. */}
        {receiptUrl ? (
          <View>
            <ThemedText tone="muted" accessibilityRole="header" style={styles.sectionLabel}>
              Receipt
            </ThemedText>
            <PressableView
              testID="entry-receipt"
              onPress={handleOpenReceipt}
              accessibilityRole="button"
              accessibilityLabel={isPdfAttachment(receiptUrl) ? 'Open bill PDF' : 'View bill photo'}
              disabled={!displayReceiptUrl}
              style={[styles.card, styles.receiptCard, styles.receiptRow, { backgroundColor: theme.card, borderColor: theme.border }]}
              pressedStyle={styles.pressed}>
              {isPdfAttachment(receiptUrl) ? (
                <View style={[styles.receiptThumb, styles.receiptThumbIcon, { borderColor: theme.border, backgroundColor: theme.track }]}>
                  <MaterialCommunityIcons name="file-pdf-box" size={26} color={theme.text} />
                </View>
              ) : (
                <View style={[styles.receiptThumb, { borderColor: theme.border, backgroundColor: '#FFFFFF' }]}>
                  {displayReceiptUrl ? (
                    <Image
                      source={{ uri: displayReceiptUrl }}
                      style={styles.receiptImage}
                      contentFit="cover"
                      contentPosition="top"
                      transition={150}
                    />
                  ) : null}
                </View>
              )}
              <View style={styles.flex}>
                <ThemedText style={[styles.receiptTitle, { color: theme.text }]}>
                  {isPdfAttachment(receiptUrl) ? 'Bill PDF' : 'Bill photo'}
                </ThemedText>
                <ThemedText tone="muted" style={styles.caption}>
                  {displayReceiptUrl ? (isPdfAttachment(receiptUrl) ? 'Tap to open' : 'Tap to view') : 'Loading…'}
                </ThemedText>
              </View>
              <MaterialCommunityIcons
                name={isPdfAttachment(receiptUrl) ? 'open-in-new' : 'chevron-right'}
                size={16}
                color={theme.muted}
              />
            </PressableView>
          </View>
        ) : null}

        {displayData.refundable_amount && displayData.refund_status === 'pending' && !refundRecorded ? (
          <View style={[styles.card, styles.refund, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <ThemedText style={[styles.rowTitle, { color: theme.text }]}>
              {formatMoney(Number(displayData.refundable_amount))} expected back
            </ThemedText>
            <ThemedText tone="muted" style={styles.caption}>
              Expected{' '}
              {displayData.refund_expected_on
                ? normalizeDateLabel(displayData.refund_expected_on)
                : 'date not set'}
            </ThemedText>
            <View style={styles.refundActions}>
              <Button
                label="Mark received"
                variant="outline"
                height={40}
                style={styles.flex}
                testID="entry-refund-mark-received"
                onPress={openRefundSheet}
              />
              <Button
                label="Write off"
                variant="outline"
                height={40}
                style={styles.flex}
                onPress={() => void handleWriteOffRefund()}
              />
            </View>
          </View>
        ) : null}

        {refundRecorded || (displayData.refundable_amount && displayData.refund_status === 'received') ? (
          <RefundOutcomeCard
            testID="entry-refund-received"
            title={
              linkedRefund
                ? `${formatMoney(Number(linkedRefund.amount))} refund received`
                : displayData.refundable_amount
                  ? `${formatMoney(Number(displayData.refundable_amount))} marked received`
                  : 'Refund received'
            }
            lines={[
              linkedRefund
                ? [
                    normalizeDateLabel(linkedRefund.date),
                    formatTime(linkedRefund.time),
                    refundLandedIn(linkedRefund, accounts),
                  ]
                    .filter(Boolean)
                    .join(' · ')
                : transaction?.refund_entry_id
                  ? 'Loading the refund…'
                  : `${resolvedOn(transaction?.refund_resolved_at) ?? 'Earlier'} · not in your transactions yet`,
              ...refundSplitLines(transaction?.refund_split, splitParticipants),
            ]}
            actions={
              transaction?.refund_entry_id
                ? [
                    {
                      label: 'View refund',
                      testID: 'entry-refund-view',
                      onPress: () => openEntry(Number(transaction.refund_entry_id)),
                    },
                    { label: 'Undo', testID: 'entry-refund-undo', onPress: () => void handleReopenRefund() },
                  ]
                : [
                    { label: 'Record the money', testID: 'entry-refund-record', onPress: openRefundSheet },
                    { label: 'Undo', testID: 'entry-refund-undo', onPress: () => void handleReopenRefund() },
                  ]
            }
          />
        ) : null}

        {displayData.refundable_amount && displayData.refund_status === 'written_off' ? (
          <RefundOutcomeCard
            testID="entry-refund-written-off"
            title={`${formatMoney(Number(displayData.refundable_amount))} written off`}
            lines={[
              `${resolvedOn(transaction?.refund_resolved_at) ?? 'Earlier'} · not coming back`,
            ]}
            actions={[{ label: 'Undo', testID: 'entry-refund-undo', onPress: () => void handleReopenRefund() }]}
          />
        ) : null}

        {refundOfEntryID ? (
          <RefundOutcomeCard
            testID="entry-refund-of"
            title={
              refundedExpense?.title
                ? `Refund for “${refundedExpense.title}”`
                : 'Refund for an expense'
            }
            lines={[
              refundedExpense
                ? `${formatMoney(Number(refundedExpense.amount))} paid ${normalizeDateLabel(refundedExpense.date)}`
                : 'Loading the expense…',
              'Deleting this refund puts it back to expected on the expense.',
            ]}
            actions={[
              {
                label: 'View expense',
                testID: 'entry-refund-view-expense',
                onPress: () => openEntry(Number(refundOfEntryID)),
              },
            ]}
          />
        ) : null}

        {/* Where to look next (P16): this category this month, and entries
            like this one. */}
        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <LinkRow
            testID="entry-link-category"
            label={`${displayData.category || 'Uncategorised'} in ${linkMonth.label}`}
            onPress={() =>
              openFilteredTransactions({
                category: displayData.category || undefined,
                type: isIncomeEntry ? 'Income' : 'Expense',
                startDate: linkMonth.start,
                endDate: linkMonth.end,
              })
            }
          />
          {displayData.title ? (
            <LinkRow
              testID="entry-link-similar"
              label={`Past “${displayData.title}” entries`}
              divider
              onPress={() => openFilteredTransactions({ q: displayData.title })}
            />
          ) : null}
        </View>

        {/* Delete stays out of the bottom bar, as a plain row under the cards. */}
        <PressableView
          accessibilityRole="button"
          onPress={handleDelete}
          style={styles.deleteRow}
          pressedStyle={styles.pressed}>
          <MaterialCommunityIcons name="trash-can-outline" size={20} color={theme.negative} />
          <ThemedText tone="negative" style={styles.deleteLabel}>
            Delete transaction
          </ThemedText>
        </PressableView>
      </ScrollView>

      {/* The bar: an outlined secondary beside the screen's one orange action. */}
      <View
        style={[styles.bar, { backgroundColor: theme.background, borderTopColor: theme.border }]}>
        <Button
          testID="entry-repeat-button"
          label="Repeat for today"
          variant="outline"
          icon="repeat"
          height={48}
          accessibilityHint="Opens a copy of this transaction dated today"
          disabled={!repeatReady}
          onPress={openRepeat}
          style={styles.flex}
        />
        <PrimaryButton
          label="Edit"
          icon="pencil-outline"
          height={48}
          onPress={handleEdit}
          style={styles.flex}
        />
      </View>

      <TransactionFormModal
        visible={isEditModalVisible}
        onClose={() => {
          setIsEditModalVisible(false);
          if (isAutopayFix) router.back();
        }}
        initialData={editInitialData}
        onSave={handleSaveUpdate}
        isEdit={true}
        emiLink={emiLink}
        accounts={accounts}
        splitFriends={splitFriends}
        splitGroups={splitGroups}
        authToken={token}
        onManageAccounts={() => router.push('/money?segment=accounts')}
        initialFocus={params.reviewFocus || undefined}
        categorySuggestions={categorySuggestions}
        aiReview={
          isReviewEdit
            ? {
                missingFields: reviewFields.map((field) =>
                  field === 'account' ? 'accountId' : field
                ),
              }
            : undefined
        }
      />

      <TransactionFormModal
        visible={isRepeatModalVisible}
        onClose={() => setIsRepeatModalVisible(false)}
        initialData={repeatForm ?? undefined}
        onSave={handleSaveRepeat}
        heading="Repeat transaction"
        accounts={accounts}
        splitFriends={splitFriends}
        splitGroups={splitGroups}
        authToken={token}
        onManageAccounts={() => router.push('/money?segment=accounts')}
      />

      <RefundReceiveSheet
        key={`refund-${params.id}-${refundSheetKey}`}
        visible={isRefundSheetVisible}
        expense={
          displayData.refundable_amount
            ? {
                title: displayData.title,
                amount: displayData.amount,
                refundable_amount: displayData.refundable_amount,
                mode: effectiveMode,
                account_id: transaction?.account_id ?? null,
              }
            : null
        }
        splitBill={splitBill}
        accounts={accounts}
        submitting={refundSubmitting}
        error={refundError}
        onClose={() => setIsRefundSheetVisible(false)}
        onConfirm={(input) => void handleReceiveRefund(input)}
        onAddAccount={() => {
          setIsRefundSheetVisible(false);
          router.push('/money?segment=accounts');
        }}
      />

      <AnimatedBottomSheet
        visible={isDeleteConfirmVisible}
        onClose={closeDeleteConfirm}
        backdropOpacity={0.45}>
        <View
          className="rounded-t-[32px] border px-6 pt-5"
          style={{ backgroundColor: theme.card, borderColor: theme.border, paddingBottom: sheetBottom }}>
          <View className="mx-auto mb-6 h-1.5 w-12 rounded-full bg-gray-200 dark:bg-gray-700" />

          <View className="items-center">
            <View
              className="mb-5 h-16 w-16 items-center justify-center rounded-full"
              style={{
                backgroundColor: colorScheme === 'dark' ? 'rgba(255,107,107,0.16)' : '#FFE7E7',
              }}>
              <MaterialCommunityIcons name="trash-can-outline" size={30} color="#FF6B6B" />
            </View>

            <ThemedText className="text-center text-xl font-black" style={{ color: theme.text }}>
              Delete this transaction?
            </ThemedText>
            <ThemedText tone="muted" className="mt-2 text-center text-sm font-semibold leading-5">
              It will leave this screen now, with 5 seconds to Undo. After that it is removed from
              your activity, insights, and any split linked to it.
            </ThemedText>
          </View>

          <View
            className="my-6 rounded-3xl border p-4"
            style={{ backgroundColor: theme.secondary, borderColor: theme.border }}>
            <View className="flex-row items-center justify-between gap-4">
              <View className="flex-1">
                <ThemedText
                  tone="muted"
                  className="text-[10px] font-black uppercase tracking-widest">
                  Transaction
                </ThemedText>
                <ThemedText
                  numberOfLines={1}
                  className="mt-1 text-base font-black"
                  style={{ color: theme.text }}>
                  {displayData.title || displayData.merchant || 'Untitled transaction'}
                </ThemedText>
              </View>
              <ThemedText className="text-base font-black" style={{ color: theme.text }}>
                {formatMoney(amountValue, { sign: 'never' })}
              </ThemedText>
            </View>
          </View>

          <View className="gap-3">
            <Pressable
              accessibilityRole="button"
              onPress={confirmDelete}
              className="h-14 items-center justify-center rounded-full"
              style={{ backgroundColor: theme.negative }}>
              <View className="flex-row items-center gap-2">
                <MaterialCommunityIcons name="trash-can-outline" size={19} color={theme.onNegative} />
                <ThemedText className="text-base font-black" style={{ color: theme.onNegative }}>
                  Delete
                </ThemedText>
              </View>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              onPress={closeDeleteConfirm}
              className="h-12 items-center justify-center rounded-full"
              style={{
                backgroundColor: colorScheme === 'dark' ? 'rgba(255,255,255,0.06)' : '#F7F2F3',
              }}>
              <ThemedText className="text-sm font-black" style={{ color: theme.text }}>
                Cancel
              </ThemedText>
            </Pressable>
          </View>
        </View>
      </AnimatedBottomSheet>
      <ReceiptViewer
        visible={isReceiptViewerOpen}
        uri={displayReceiptUrl}
        subtitle={[
          displayData.title || 'Transaction',
          formatMoney(amountValue, { sign: 'never' }),
        ].join(' · ')}
        onClose={() => setIsReceiptViewerOpen(false)}
        onShareError={() =>
          void dialog.alert({
            title: 'Could not share',
            message: 'The bill photo could not be shared right now.',
            tone: 'error',
          })
        }
      />
    </DetailSheetFrame>
  );
}

/**
 * The detail as a sheet over the list it came from (P15): a dimmed backdrop
 * that closes it, and the sheet's own handle, title and ×.
 */
function DetailSheetFrame({
  onDismiss,
  children,
}: {
  onDismiss: () => void;
  children: React.ReactNode;
}) {
  const { colors } = useThemeTokens();
  return (
    <View style={styles.frame}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Close transaction"
        onPress={onDismiss}
        style={[StyleSheet.absoluteFill, { backgroundColor: withAlpha('#000000', 0.32) }]}
      />
      <SafeAreaView
        edges={['bottom']}
        style={[styles.sheet, { backgroundColor: colors.background }]}>
        <View style={[styles.handle, { backgroundColor: colors.borderStrong }]} />
        <View style={styles.sheetHeader}>
          <ThemedText accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
            Transaction
          </ThemedText>
          <SheetCloseButton onPress={onDismiss} />
        </View>
        {children}
      </SafeAreaView>
    </View>
  );
}

/** "9 Dec 2026" for a refund settled at that moment. */
function resolvedOn(at: string | null | undefined): string | null {
  if (!at) return null;
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** "into Cash" — the account a refund landed in, else how it came back. */
function refundLandedIn(entry: ApiEntry, accounts: Account[]): string {
  const account =
    entry.account?.name ?? accounts.find((candidate) => candidate.id === entry.account_id)?.name;
  if (account) return `into ${account}`;
  return entry.mode ? `by ${entry.mode}` : '';
}

/** One line per friend whose share a shared refund cut: "Biwi's share ₹4,000 → ₹2,000". */
function refundSplitLines(
  adjustment: ApiEntry['refund_split'],
  participants: { friend_id: number; friend?: { name?: string } }[]
): string[] {
  if (!adjustment) return [];
  return adjustment.shares.map((cut) => {
    const name =
      participants.find((participant) => participant.friend_id === cut.friend_id)?.friend?.name?.trim() ||
      'Friend';
    return `${name}'s share ${formatMoney(Number(cut.before))} → ${formatMoney(Number(cut.after))}`;
  });
}

/** What became of money expected back, and what can be done about it. */
function RefundOutcomeCard({
  title,
  lines,
  actions,
  testID,
}: {
  title: string;
  lines: string[];
  actions: { label: string; onPress: () => void; testID?: string }[];
  testID?: string;
}) {
  const { colors } = useThemeTokens();
  return (
    <View
      testID={testID}
      style={[styles.card, styles.refund, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <ThemedText style={[styles.rowTitle, { color: colors.text }]}>{title}</ThemedText>
      {lines.filter(Boolean).map((line, index) => (
        <ThemedText key={`${index}-${line}`} tone="muted" style={styles.caption}>
          {line}
        </ThemedText>
      ))}
      {actions.length > 0 ? (
        <View style={styles.refundActions}>
          {actions.map((action) => (
            <Button
              key={action.label}
              testID={action.testID}
              label={action.label}
              variant="outline"
              height={40}
              style={styles.flex}
              onPress={action.onPress}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

function LinkRow({
  label,
  onPress,
  divider = false,
  testID,
}: {
  label: string;
  onPress: () => void;
  divider?: boolean;
  testID?: string;
}) {
  const { colors } = useThemeTokens();
  return (
    <PressableView
      testID={testID}
      accessibilityRole="link"
      onPress={onPress}
      style={[styles.linkRow, divider && { borderTopWidth: 1, borderTopColor: colors.border }]}
      pressedStyle={styles.pressed}>
      <ThemedText numberOfLines={1} style={[styles.linkLabel, { color: colors.text }]}>
        {label}
      </ThemedText>
      <MaterialCommunityIcons name="chevron-right" size={18} color={withAlpha(colors.text, 0.6)} />
    </PressableView>
  );
}

const styles = StyleSheet.create({
  frame: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    maxHeight: '92%',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    overflow: 'hidden',
  },
  handle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginVertical: 8,
  },
  sheetHeader: {
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: 20,
    paddingRight: 8,
  },
  title: {
    fontSize: 17,
    lineHeight: 22,
    fontWeight: '700',
  },
  sheetScroll: {
    flexGrow: 0,
  },
  scroll: {
    paddingBottom: 20,
  },
  hero: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingTop: 4,
    paddingHorizontal: 20,
  },
  heroIcon: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  amount: {
    fontSize: 24,
    lineHeight: 30,
    fontWeight: '700',
    letterSpacing: -0.3,
    fontVariant: ['tabular-nums'],
  },
  heroTitle: {
    fontSize: 17,
    lineHeight: 22,
    fontWeight: '600',
  },
  heroCaption: {
    marginTop: 2,
    fontSize: 13,
    lineHeight: 18,
  },
  loggedBy: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 12,
  },
  loggedTile: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loggedWords: {
    marginTop: 1,
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '500',
  },
  linkRow: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingLeft: 14,
    paddingRight: 12,
  },
  linkLabel: {
    flex: 1,
    fontSize: 14,
    lineHeight: 18,
    fontWeight: '500',
  },
  card: {
    marginTop: 12,
    marginHorizontal: SCREEN_GUTTER,
    borderWidth: 1,
    borderRadius: 16,
    overflow: 'hidden',
  },
  note: {
    flex: 1,
    paddingVertical: 14,
    fontSize: 14,
    lineHeight: 20,
  },
  flex: {
    flex: 1,
    minWidth: 0,
  },
  caption: {
    fontSize: 12,
    lineHeight: 16,
  },
  rowTitle: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
  },
  rowValue: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
  },
  rowAmount: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  splitHeader: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
  },
  splitTile: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  splitTotals: {
    flexDirection: 'row',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderTopWidth: 1,
  },
  sectionLabel: {
    marginTop: 20,
    marginHorizontal: SCREEN_GUTTER,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
  },
  receiptCard: {
    marginTop: 8,
  },
  receiptRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 10,
    paddingLeft: 10,
    paddingRight: 12,
  },
  receiptThumb: {
    width: 56,
    height: 72,
    borderRadius: 8,
    borderWidth: 1,
    overflow: 'hidden',
  },
  receiptImage: {
    width: '100%',
    height: '100%',
  },
  receiptThumbIcon: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  receiptTitle: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '500',
  },
  refund: {
    gap: 4,
    padding: 14,
  },
  refundActions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 8,
  },
  deleteRow: {
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 10,
    marginTop: 8,
    marginHorizontal: SCREEN_GUTTER,
    paddingHorizontal: 14,
  },
  deleteLabel: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '500',
  },
  bar: {
    flexDirection: 'row',
    gap: 10,
    paddingTop: 12,
    paddingHorizontal: SCREEN_GUTTER,
    paddingBottom: 20,
    borderTopWidth: 1,
  },
  pressed: {
    opacity: 0.7,
  },
});
