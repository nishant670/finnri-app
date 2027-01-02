import { MaterialCommunityIcons } from '@expo/vector-icons';
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  FlatList,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  type ListRenderItem,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { TransactionItem, type RowOrigin } from '@/components/home/TransactionItem';
import { ThemedText } from '@/components/themed-text';
import { AdvancedFilter } from '@/components/transactions/AdvancedFilter';
import {
  TransactionFormModal,
  type EntryForm,
} from '@/components/transactions/TransactionFormModal';
import { ListState } from '@/components/transactions/list/ListState';
import { TransactionListSkeleton } from '@/components/transactions/TransactionListSkeleton';
import {
  TransactionUndoToast,
  useTransactionDelete,
} from '@/components/transactions/TransactionDeleteProvider';
import { Fonts } from '@/constants/theme';
import { useAppDialog } from '@/components/ui/AppDialogProvider';
import { ErrorBanner } from '@/components/ui/ErrorBanner';
import { Button } from '@/components/ui/Button';
import { LineIcon } from '@/components/ui/LineIcon';
import { PickerOptionList, PickerSheet, type PickerOption } from '@/components/ui/PickerSheet';
import { PressableView } from '@/components/ui/PressableView';
import { RoundButton } from '@/components/ui/RoundButton';
import { INNER_BLOCK, TintedBlock } from '@/components/ui/TintedBlock';
import { SCREEN_GUTTER } from '@/components/ui/theme-primitives';
import { encodeFrame } from '@/hooks/use-shared-element';
import { AnimatedBottomSheet } from '@/components/ui/AnimatedBottomSheet';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { useAuthStore } from '@/hooks/use-auth-store';
import { useTransactionPages } from '@/hooks/use-transaction-pages';
import { Account, fetchAccounts, paymentModeForAccountType } from '@/lib/accounts';
import { getFriendlyErrorMessage } from '@/lib/api-error';
import { shareTransactionExport, type ExportFormat } from '@/lib/export';
import { haptics } from '@/lib/haptics';
import { createDefaultEntryForm, resolveAccountForEntry } from '@/lib/home-capture';
import { formatMoney, toAmountString } from '@/lib/money';
import {
  fetchUnreadBudgetNotificationIds,
} from '@/lib/notifications';
import {
  fetchSplitFriends,
  fetchSplitGroups,
  type SplitFriend,
  type SplitGroup,
} from '@/lib/splits';
import {
  describeLikelyDuplicate,
  saveNewTransaction,
  type TransactionSaveProgress,
} from '@/lib/transaction-composer';
import { ListRow } from '@/components/ui/ListRow';
import { notifyTransactionsChanged, subscribeTransactionsChanged } from '@/lib/transaction-events';
import { fetchTransfers, transferListTitle, type Transfer } from '@/lib/transfers';
import { buildTransactionListItems, type TransactionListItem } from '@/lib/transaction-list';
import { isAmountSort } from '@/lib/transactions';
import {
  QUICK_FILTERS,
  applyQuickFilter,
  clearFilterFields,
  describeFilters,
  isQuickFilterSelected,
  withoutQuickFilterChips,
  emptyFilterState,
  isFilterActive as hasFilterConstraints,
  toTransactionFilters,
  type TransactionFilterState,
} from '@/lib/transaction-filters';
import { Transaction } from '@/types/transaction';
import { EventPickerSheet } from '@/components/events/EventPickerSheet';
import { useBudgetAlert } from '@/hooks/use-budget-alert';
import { useBottomInset } from '@/hooks/use-bottom-inset';
import {
  EVENT_ENTRIES_PER_CALL,
  addEntriesToEvent,
  canJoinEvent,
  describeEventGrouping,
  eventLabel,
  removeEntriesFromEvent,
  useEvents,
  type FinnriEvent,
} from '@/lib/events';
import { fetchDashboard } from '@/lib/insights';
import { needsTransactionReview, reviewEditParams } from '@/lib/transaction-review';

/**
 * The header's ⋯ (beside +): what the screen offers now and then, so the bar
 * holds two buttons and the title keeps its middle.
 */
const MORE_OPTIONS: PickerOption[] = [
  { key: 'events', label: 'Events', caption: 'Group spending by occasion', icon: 'party-popper' },
  { key: 'export', label: 'Export', caption: 'Spreadsheet or PDF', icon: 'tray-arrow-up' },
];

/** Long enough for the row stagger to finish: eight steps of 28ms plus the fade. */
const ENTRANCE_WINDOW_MS = 800;

/** How long a just-saved row stays marked as new once it is on screen. Home's figure. */
const NEW_ROW_HIGHLIGHT_MS = 1200;

/** How long to wait for a just-saved row the filters may be hiding. */
const NEW_ROW_WAIT_MS = 5000;

/** Room under the last row (board R29-Txn-List), and the room the selection bar covers. */
const LIST_END = 36;
const SELECTING_LIST_END = 124;

/** A day's card, whose corners its first and last rows draw. */
const DAY_CARD_RADIUS = 24;

/**
 * Room round the chips inside their scroller, for the raised ones' shadow.
 * The scroller's own margins take it back, so the chips sit where drawn.
 */
const CHIP_ROOM_ABOVE = 4;
const CHIP_ROOM_BELOW = 14;

export default function TransactionsScreen() {
  const { colors: theme, shadows } = useThemeTokens();
  const { token } = useAuthStore();
  const {
    accountId: accountIdParam,
    review,
    start_date: routeStartDate,
    end_date: routeEndDate,
    category: routeCategory,
    type: routeType,
    q: routeSearch,
    mode: routeMode,
    event_id: routeEventIdParam,
    pickFor: pickForParam,
    compose: composeParam,
    export: exportParam,
  } = useLocalSearchParams<{
    accountId?: string;
    /**
     * "1" opens the add form straight away, on `accountId`'s account when
     * there is one (P61: "Add a transaction" on an account's page).
     */
    compose?: string;
    /** "1" opens the Export sheet (P38: Profile's "Export your data"). */
    export?: string;
    review?: string;
    start_date?: string;
    end_date?: string;
    category?: string;
    type?: string;
    q?: string;
    mode?: string;
    /** Only this event's expenses. */
    event_id?: string;
    /**
     * Opened from an event's "Add existing": the screen starts selecting, and
     * the one action puts the selection in that event.
     */
    pickFor?: string;
  }>();
  const routeEventId = routeEventIdParam ? Number(routeEventIdParam) : null;
  const pickForEventId = pickForParam ? Number(pickForParam) || null : null;
  const routeAccountId = accountIdParam ? Number(accountIdParam) : null;
  const reviewMode = review === '1';
  // The Insights charts plot expenses, so they arrive asking for expenses. An
  // unrecognised value is dropped rather than guessed at.
  const routeFilterType =
    routeType === 'Expense' || routeType === 'Income' ? routeType : null;

  // Logic States
  // A search arriving as a route param seeds both halves, so the first load
  // already carries it — waiting for the debounce would fetch the unfiltered
  // list first and show rows the answer that opened it did not count.
  const [searchQuery, setSearchQuery] = useState(routeSearch ?? '');
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState(routeSearch?.trim() ?? '');
  const [accounts, setAccounts] = useState<Account[]>([]);
  // Transfers between the user's own accounts, shown under their day but
  // never counted in it. Empty against an API without them.
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  /** The accounts have been asked for at least once, found or not (P61). */
  const [accountsLoaded, setAccountsLoaded] = useState(false);

  // Filter State — one object, the same shape the sheet edits and
  // `toTransactionFilters` turns into a query.
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [filters, setFilters] = useState<TransactionFilterState>(() => ({
    ...emptyFilterState,
    type: routeFilterType ?? 'All',
    category: routeCategory ?? null,
    mode: routeMode ?? null,
    accountId: Number.isFinite(routeAccountId) && routeAccountId ? routeAccountId : null,
    eventId: Number.isFinite(routeEventId) && routeEventId ? routeEventId : null,
    startDate: routeStartDate ?? null,
    endDate: routeEndDate ?? null,
  }));
  const [isExportOpen, setIsExportOpen] = useState(false);
  /** The header's ⋯: Events and Export, the screen's occasional actions. */
  const [isMoreOpen, setIsMoreOpen] = useState(false);
  const [exportingFormat, setExportingFormat] = useState<ExportFormat | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const patchFilters = useCallback(
    (updates: Partial<TransactionFilterState>) =>
      setFilters((prev) => ({ ...prev, ...updates })),
    []
  );

  useEffect(() => {
    patchFilters({
      accountId: Number.isFinite(routeAccountId) && routeAccountId ? routeAccountId : null,
    });
  }, [patchFilters, routeAccountId]);

  useEffect(() => {
    patchFilters({ startDate: routeStartDate ?? null, endDate: routeEndDate ?? null });
  }, [patchFilters, routeEndDate, routeStartDate]);

  // Arriving from a chart replaces the category and type filters rather than
  // merging with them: the screen can already be mounted with a stale category
  // chosen by hand, and the tap has to land on what the bar or slice showed.
  useEffect(() => {
    patchFilters({ category: routeCategory ?? null });
  }, [patchFilters, routeCategory]);

  useEffect(() => {
    patchFilters({ type: routeFilterType ?? 'All' });
  }, [patchFilters, routeFilterType]);

  useEffect(() => {
    const timeout = setTimeout(() => setDebouncedSearchQuery(searchQuery.trim()), 300);
    return () => clearTimeout(timeout);
  }, [searchQuery]);

  const query = useMemo(
    () => ({ ...toTransactionFilters(filters), q: debouncedSearchQuery || undefined }),
    [debouncedSearchQuery, filters]
  );

  /**
   * The list arrives a page at a time. It used to be one request for 100 rows,
   * all of them rendered at once into a ScrollView: every row a gesture
   * handler and a set of animated styles, mounted before the first frame, and
   * the rows past the hundredth simply missing.
   */
  const {
    transactions,
    total: matchCount,
    categoryCounts,
    hasMore,
    isLoading,
    error,
    isLoadingMore,
    loadMoreError,
    reload,
    refresh,
    loadMore,
    retryLoadMore,
  } = useTransactionPages({
    token,
    query,
    keep: reviewMode ? needsTransactionReview : undefined,
  });

  /**
   * Export what the list is currently showing.
   *
   * The same filter state the list was built from goes to the server, so the
   * file answers the question on screen rather than "everything you have ever
   * logged" — an export that quietly widened its own scope would be worse than
   * no export, because nothing about the resulting file says it did.
   */
  const runExport = useCallback(
    async (format: ExportFormat) => {
      if (!token || exportingFormat) return;
      setExportingFormat(format);
      setExportError(null);
      try {
        await shareTransactionExport(token, format, query);
        haptics.saved();
        setIsExportOpen(false);
      } catch (err) {
        haptics.rejected();
        setExportError(getFriendlyErrorMessage(err, 'Unable to export these transactions.'));
      } finally {
        setExportingFormat(null);
      }
    },
    [exportingFormat, query, token]
  );

  /**
   * Coming back to the list re-reads what it already shows, as it always has —
   * not every change elsewhere announces itself. The first focus is the mount,
   * which the new query is already loading. A change announced while the list
   * is behind another screen is left to that same re-read: answering it there
   * as well would fetch every page twice for one edit.
   */
  const isFocused = useRef(false);
  const hasFocused = useRef(false);
  useFocusEffect(
    useCallback(() => {
      isFocused.current = true;
      if (hasFocused.current) void refresh();
      hasFocused.current = true;
      if (token) {
        void fetchAccounts(token)
          .then(setAccounts)
          .catch(() => setAccounts([]))
          .finally(() => setAccountsLoaded(true));
        void fetchTransfers(token, { limit: 500 })
          .then((rows) => setTransfers(rows ?? []))
          .catch(() => setTransfers([]));
      }
      return () => {
        isFocused.current = false;
      };
    }, [refresh, token])
  );

  useEffect(
    () =>
      subscribeTransactionsChanged(() => {
        if (isFocused.current) void refresh();
      }),
    [refresh]
  );

  const [openSwipeId, setOpenSwipeId] = useState<string | null>(null);

  /**
   * Selecting, to put several expenses in an event at once — the way to group
   * an occasion's transactions after they were logged. A long press on an
   * expense starts it; arriving from an event's "Add existing" starts it empty.
   * Only expenses can be chosen, because only expenses belong to events.
   */
  const [isSelecting, setIsSelecting] = useState(pickForEventId !== null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [isEventPickerOpen, setIsEventPickerOpen] = useState(false);
  const [isGrouping, setIsGrouping] = useState(false);

  const startSelecting = useCallback((item: Transaction) => {
    if (!canJoinEvent(item)) return;
    haptics.select();
    setOpenSwipeId(null);
    setIsSelecting(true);
    setSelectedIds(new Set([item.id]));
  }, []);

  const toggleSelected = useCallback((item: Transaction) => {
    if (!canJoinEvent(item)) return;
    haptics.select();
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(item.id)) next.delete(item.id);
      else next.add(item.id);
      return next;
    });
  }, []);

  const stopSelecting = useCallback(() => {
    setIsSelecting(false);
    setSelectedIds(new Set());
  }, []);

  // Android's back ends a selection the way the header's ✕ does, rather than
  // leaving the screen with its filters. Arriving to pick for an event, the
  // selection is the screen, so back leaves as usual.
  useEffect(() => {
    if (!isSelecting || pickForEventId !== null) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      stopSelecting();
      return true;
    });
    return () => subscription.remove();
  }, [isSelecting, pickForEventId, stopSelecting]);

  /**
   * The delete is held, not sent — see `useUndoableDelete` for why a reversal
   * would not be one against a hard-deleting endpoint. This screen only supplies
   * what happens when the window closes.
   */
  const { pending: pendingDelete, removedIds, requestDelete } = useTransactionDelete();

  const isFilterActive = useMemo(() => hasFilterConstraints(filters), [filters]);

  const accountNameFor = useCallback(
    (id: number) => accounts.find((account) => account.id === id)?.name,
    [accounts]
  );

  const events = useEvents((state) => state.events);
  const loadEvents = useEvents((state) => state.load);
  const invalidateEvents = useEvents((state) => state.invalidate);
  useEffect(() => {
    if (token) void loadEvents(token);
  }, [loadEvents, token]);
  const eventNameFor = useCallback(
    (id: number) => {
      const event = events.find((candidate) => candidate.id === id);
      return event ? eventLabel(event) : undefined;
    },
    [events]
  );

  /**
   * Every applied filter, as a removable chip.
   *
   * This replaces the banner that only ever described what a chart handed over.
   * The old one was honest about its own scope but left a filter chosen by hand
   * invisible the moment the sheet closed — the state was real and nothing on
   * screen said so.
   */
  const appliedChips = useMemo(
    () =>
      reviewMode
        ? []
        : withoutQuickFilterChips(
            describeFilters(filters, accountNameFor, eventNameFor),
            filters,
            new Date()
          ),
    [accountNameFor, eventNameFor, filters, reviewMode]
  );

  const clearRouteParams = useCallback(() => {
    if (reviewMode || routeStartDate || routeEndDate || routeCategory || routeFilterType) {
      router.setParams({
        review: undefined,
        start_date: undefined,
        end_date: undefined,
        category: undefined,
        type: undefined,
      });
    }
  }, [reviewMode, routeCategory, routeEndDate, routeFilterType, routeStartDate]);

  const hasSearchQuery = searchQuery.trim().length > 0 || debouncedSearchQuery.length > 0;
  const hasActiveConstraints = isFilterActive || hasSearchQuery || reviewMode;

  const clearFilters = useCallback(() => {
    setSearchQuery('');
    setDebouncedSearchQuery('');
    setFilters((prev) => ({ ...emptyFilterState, sort: prev.sort }));
    clearRouteParams();
  }, [clearRouteParams]);

  /**
   * Sorting by amount ranks the whole filtered set, so the list goes flat and
   * each row carries its own date — see `buildTransactionListItems`.
   */
  const isRankedByAmount = isAmountSort(filters.sort);
  const listItems = useMemo(
    () =>
      buildTransactionListItems(transactions, {
        sort: filters.sort,
        hasMore,
        pendingDeleteId: pendingDelete?.id,
        removedIds,
        // A filtered or searched list (or review) answers a question about
        // transactions; a transfer is not one, so it shows only in the plain
        // list. Nor while the first page loads or a load failed: transfers
        // must not stand in for the skeleton or hide the error.
        transfers:
          hasActiveConstraints || error || (isLoading && transactions.length === 0) ? [] : transfers,
      }),
    [error, filters.sort, hasActiveConstraints, hasMore, isLoading, pendingDelete?.id, removedIds, transactions, transfers]
  );

  /**
   * Rows cascade in when a list arrives, and only then. `FlatList` unmounts
   * rows far off screen and mounts them again on the way back, and a row that
   * replayed its entrance there would fade in under the user's thumb as if it
   * had only just loaded.
   */
  const [entranceSpent, setEntranceSpent] = useState(false);
  useEffect(() => {
    if (isLoading) {
      setEntranceSpent(false);
      return undefined;
    }
    const timer = setTimeout(() => setEntranceSpent(true), ENTRANCE_WINDOW_MS);
    return () => clearTimeout(timer);
  }, [isLoading]);

  /** Category ideas for each entry to review. Best effort: the form works without. */
  const reviewSuggestions = useRef<Record<string, string[]>>({});
  useEffect(() => {
    if (!reviewMode || !token) return;
    let live = true;
    void fetchDashboard(token, routeStartDate, routeEndDate)
      .then((dashboard) => {
        if (!live) return;
        reviewSuggestions.current = Object.fromEntries(
          (dashboard.review_items ?? []).map((entry) => [
            String(entry.id),
            entry.category_suggestions ?? [],
          ])
        );
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [reviewMode, routeEndDate, routeStartDate, token]);

  const openDetail = useCallback(
    (item: Transaction, intent?: 'edit' | 'repeat', origin?: RowOrigin) => {
    router.push({
      pathname: '/entry/[id]',
      params: {
        id: item.id,
        name: item.name,
        category: item.category,
        amount: toAmountString(Math.abs(item.amount)),
        entryType: item.entryType ?? 'expense',
        section: item.section,
        mode: item.mode ?? '',
        notes: item.notes ?? '',
        merchant: item.merchant ?? '',
        dateLabel: item.dateLabel ?? '',
        rawDate: item.rawDate ?? '',
        tag: item.tag ?? '',
        // Edit is the detail screen's job — it owns the form, the receipt upload
        // and the split editor. Building a second one here to save a push would
        // be two edit screens to keep in step. Repeat is the same form, so the
        // same argument puts it there too.
        ...(intent ? { [intent]: '1' } : {}),
        // From "Needs review", fixing it is the errand: the form opens on what
        // is missing, with the categories its look-alikes were given.
        ...(reviewMode && !intent
          ? reviewEditParams(item, reviewSuggestions.current[String(item.id)])
          : {}),
        // C9: where the row's icon and amount were when it was tapped. Absent
        // when a swipe action was used — that push lands on a sheet, and an icon
        // flying to a place the sheet is about to cover is motion with nothing
        // to say.
        ...(origin?.icon && !intent && !reviewMode ? { originIcon: encodeFrame(origin.icon) } : {}),
        ...(origin?.amount && !intent && !reviewMode ? { originAmount: encodeFrame(origin.amount) } : {}),
      },
    });
    },
    [reviewMode]
  );

  const openFromSwipe = useCallback(
    (item: Transaction, intent: 'edit' | 'repeat') => {
      setOpenSwipeId(null);
      openDetail(item, intent);
    },
    [openDetail]
  );

  // Closing only clears the row that closed: the list may already have opened
  // another one on the same tick.
  const changeSwipeOpen = useCallback((id: string, open: boolean) => {
    setOpenSwipeId((current) => (open ? id : current === id ? null : current));
  }, []);

  // A new transaction, from the + in the header. The same save Home's add
  // button does, so it gets the same idempotency, EMI and budget handling.
  const dialog = useAppDialog();
  const listRef = useRef<FlatList<TransactionListItem>>(null);
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [addForm, setAddForm] = useState<EntryForm>(createDefaultEntryForm);
  const addIdempotencyKey = useRef<string | null>(null);
  const addSaveProgress = useRef<TransactionSaveProgress>({});
  const [splitFriends, setSplitFriends] = useState<SplitFriend[]>([]);
  const [splitGroups, setSplitGroups] = useState<SplitGroup[]>([]);
  const [newTransactionId, setNewTransactionId] = useState<string | null>(null);

  const openAdd = useCallback(() => {
    haptics.select();
    addIdempotencyKey.current = null;
    addSaveProgress.current = {};
    // Dated now, not when the screen opened.
    setAddForm(createDefaultEntryForm());
    setIsAddOpen(true);
    // Only the split editor needs these, so they wait for the form rather than
    // adding two requests to every visit to the list.
    if (token) {
      void Promise.all([fetchSplitFriends(token), fetchSplitGroups(token)])
        .then(([friends, groups]) => {
          setSplitFriends(friends);
          setSplitGroups(groups);
        })
        .catch(() => {
          setSplitFriends([]);
          setSplitGroups([]);
        });
    }
  }, [token]);

  /**
   * P61: arriving with `compose=1` opens the add form at once, already paid
   * from (or into) the account the user came from. Waits for the accounts so
   * the method follows the account's kind — a card's Credit Card, a wallet's
   * Wallets — and only ever runs once per arrival.
   */
  const composedFromRoute = useRef(false);
  useEffect(() => {
    if (composeParam !== '1' || composedFromRoute.current) return;
    const account = routeAccountId ? accounts.find((item) => item.id === routeAccountId) : null;
    // Wait for the accounts, but not for an account that is not there (it was
    // deleted, or they did not load): the form still opens, on no account.
    if (routeAccountId && !account && !accountsLoaded) return;
    composedFromRoute.current = true;
    openAdd();
    if (account) {
      setAddForm((form) => ({
        ...form,
        accountId: account.id,
        account: account.name,
        mode: paymentModeForAccountType(account.type) ?? form.mode,
      }));
    }
  }, [accounts, accountsLoaded, composeParam, openAdd, routeAccountId]);

  // Profile's "Export your data" lands here with every transaction in view,
  // so the sheet's count is the whole ledger. Opened once per visit.
  const exportFromRoute = useRef(false);
  useEffect(() => {
    if (exportParam !== '1' || exportFromRoute.current) return;
    exportFromRoute.current = true;
    setExportError(null);
    setIsExportOpen(true);
  }, [exportParam]);

  const offerBudgetAlert = useBudgetAlert(token);

  const saveNew = useCallback(
    async (formData: EntryForm) => {
      if (!token) throw new Error('Please sign in again before saving this transaction.');
      if (!addIdempotencyKey.current) {
        addIdempotencyKey.current = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      }
      const budgetNotificationIds =
        formData.type === 'Expense'
          ? await fetchUnreadBudgetNotificationIds(token).catch(() => new Set<number>())
          : new Set<number>();
      const { entry, convertedToEMI } = await saveNewTransaction({
        token,
        form: formData,
        account: resolveAccountForEntry(accounts, formData),
        idempotencyKey: addIdempotencyKey.current,
        progress: addSaveProgress.current,
        confirmDuplicate: (match) => dialog.confirm(describeLikelyDuplicate(match)),
      });
      addIdempotencyKey.current = null;
      addSaveProgress.current = {};
      setIsAddOpen(false);
      // The list is taken to the new row once it arrives — see below.
      if (!convertedToEMI) setNewTransactionId(String(entry.id));
      notifyTransactionsChanged();
      if (formData.type === 'Expense' && !convertedToEMI) {
        void offerBudgetAlert(budgetNotificationIds);
      }
    },
    [accounts, dialog, offerBudgetAlert, token]
  );

  /**
   * The new row's highlight plays once it is on screen, then lets go. The
   * clock starts when the row arrives rather than at the save, because the row
   * comes with the refresh after it. A row the filters hide is let go of too,
   * or it would light up whenever the filters next let it through.
   */
  const isNewRowShown =
    newTransactionId != null &&
    transactions.some((transaction) => transaction.id === newTransactionId);

  /**
   * Taken to the new row, wherever its date put it. Scrolling to the top only
   * found rows dated today; one back-dated to last week landed somewhere below
   * with the list parked above it.
   */
  const scrolledToNewId = useRef<string | null>(null);
  useEffect(() => {
    if (!isNewRowShown || scrolledToNewId.current === newTransactionId) return;
    scrolledToNewId.current = newTransactionId;
    const index = listItems.findIndex((item) => item.key === `row:${newTransactionId}`);
    if (index >= 0) listRef.current?.scrollToIndex({ index, viewPosition: 0.3, animated: true });
  }, [isNewRowShown, listItems, newTransactionId]);
  // Rows have no fixed height, so a row far below what has been laid out cannot
  // be scrolled to directly: get near it on the average, then try again.
  // Once per row, so a list that still cannot reach it does not keep trying.
  const retriedScrollIndex = useRef<number | null>(null);
  const scrollNearIndex = useCallback(
    (info: { index: number; averageItemLength: number }) => {
      listRef.current?.scrollToOffset({
        offset: info.averageItemLength * info.index,
        animated: false,
      });
      if (retriedScrollIndex.current === info.index) return;
      retriedScrollIndex.current = info.index;
      setTimeout(
        () =>
          listRef.current?.scrollToIndex({ index: info.index, viewPosition: 0.3, animated: true }),
        100
      );
    },
    []
  );

  useEffect(() => {
    if (!newTransactionId) return undefined;
    const timer = setTimeout(
      () => setNewTransactionId(null),
      isNewRowShown ? NEW_ROW_HIGHLIGHT_MS : NEW_ROW_WAIT_MS
    );
    return () => clearTimeout(timer);
  }, [isNewRowShown, newTransactionId]);

  const renderItem = useCallback<ListRenderItem<TransactionListItem>>(
    ({ item }) => {
      if (item.kind === 'day') {
        return <DayHeading title={item.title} total={item.total} first={item.first} />;
      }
      if (item.kind === 'transfer') {
        return (
          <TransferRow
            transfer={item.transfer}
            accounts={accounts}
            groupFirst={item.groupFirst}
            groupLast={item.groupLast}
            dividerAbove={item.dividerAbove}
          />
        );
      }
      const { transaction, position, groupFirst, groupLast } = item;
      return (
        <TransactionRow
          transaction={transaction}
          groupFirst={groupFirst}
          groupLast={groupLast}
          // A flat, amount-ranked list has no section heading to date it, so the
          // row has to carry its own.
          showDate={isRankedByAmount}
          entranceIndex={entranceSpent ? undefined : position}
          swipeOpen={openSwipeId === transaction.id}
          collapsed={pendingDelete?.id === transaction.id}
          isNew={newTransactionId === transaction.id}
          selecting={isSelecting}
          selected={selectedIds.has(transaction.id)}
          onOpen={openDetail}
          onSwipeAction={openFromSwipe}
          onSwipeOpenChange={changeSwipeOpen}
          onDelete={requestDelete}
          onStartSelecting={startSelecting}
          onToggleSelected={toggleSelected}
        />
      );
    },
    [
      accounts,
      changeSwipeOpen,
      entranceSpent,
      isRankedByAmount,
      isSelecting,
      newTransactionId,
      openDetail,
      openFromSwipe,
      openSwipeId,
      pendingDelete?.id,
      requestDelete,
      selectedIds,
      startSelecting,
      toggleSelected,
    ]
  );

  /**
   * Puts the selection in an event, a request per 200 rows. Each request is
   * all or nothing, but the requests are not: when one fails part-way, the
   * rows already sent stay done. The list and the event show them, they leave
   * the selection, and the rest stay selected for another try.
   */
  const groupSelection = useCallback(
    async (event: FinnriEvent, action: 'add' | 'remove') => {
      if (!token || isGrouping) return;
      const ids = Array.from(selectedIds, Number).filter((id) => Number.isFinite(id));
      if (ids.length === 0) return;
      setIsEventPickerOpen(false);
      setIsGrouping(true);
      let done = 0;
      const showChanges = () => {
        invalidateEvents();
        notifyTransactionsChanged();
        void refresh();
      };
      try {
        let moved = 0;
        for (let start = 0; start < ids.length; start += EVENT_ENTRIES_PER_CALL) {
          const chunk = ids.slice(start, start + EVENT_ENTRIES_PER_CALL);
          if (action === 'add') moved += (await addEntriesToEvent(token, event.id, chunk)).moved;
          else await removeEntriesFromEvent(token, event.id, chunk);
          done += chunk.length;
        }
        haptics.saved();
        stopSelecting();
        showChanges();
        if (pickForEventId !== null) {
          router.back();
          return;
        }
        await dialog.alert({
          ...describeEventGrouping(action, event, ids.length, moved),
          tone: 'success',
          iconName: 'party-popper',
        });
      } catch (err) {
        haptics.rejected();
        if (done > 0) {
          const applied = new Set(ids.slice(0, done).map(String));
          setSelectedIds((current) => new Set([...current].filter((id) => !applied.has(id))));
          showChanges();
        }
        await dialog.alert({
          title: 'Could not update the event',
          message:
            done > 0
              ? `${done} of ${ids.length} went through before it stopped. The other ${ids.length - done} are still selected, so you can try again.`
              : getFriendlyErrorMessage(err, 'Try again in a moment.'),
          tone: 'error',
        });
      } finally {
        setIsGrouping(false);
      }
    },
    [dialog, invalidateEvents, isGrouping, pickForEventId, refresh, selectedIds, stopSelecting, token]
  );
  const pickForEvent = pickForEventId
    ? (events.find((event) => event.id === pickForEventId) ?? null)
    : null;
  const filteredEvent =
    filters.eventId !== null ? (events.find((event) => event.id === filters.eventId) ?? null) : null;
  const selectionBarBottom = useBottomInset(20);

  const listHeader = (
    <>
      {error && transactions.length > 0 && (
        <ErrorBanner
          message={error}
          onRetry={() => void refresh()}
          style={{ marginHorizontal: SCREEN_GUTTER, marginTop: 12 }}
        />
      )}
      {isRankedByAmount && transactions.length > 0 && (
        <DayHeading title={filters.sort === 'highest' ? 'Highest first' : 'Lowest first'} total={null} first />
      )}
    </>
  );

  const listEmpty = isLoading ? (
    <TransactionListSkeleton />
  ) : error ? (
    <ListState
      icon="refresh"
      title="Transactions did not load"
      message={error}
      actionLabel="Try again"
      onAction={() => void reload()}
    />
  ) : (
    <ListState
      icon={hasActiveConstraints ? 'search' : 'bill'}
      title={hasActiveConstraints ? 'No matching transactions' : 'No transactions yet'}
      message={
        hasActiveConstraints
          ? reviewMode
            ? 'No transactions need category or account cleanup.'
            : 'Adjust your search or filters to see more activity.'
          : 'Capture your first spend or income to see it here.'
      }
      actionLabel={hasActiveConstraints ? 'Clear filters' : 'Add transaction'}
      onAction={hasActiveConstraints ? clearFilters : openAdd}
    />
  );

  // A failed load leaves the previous rows up under its banner, and a footer
  // calling them "everything" would contradict it.
  const listFooter =
    transactions.length === 0 || error ? null : loadMoreError ? (
      <View style={styles.footer}>
        <ThemedText tone="muted" style={[styles.caption, styles.centered]}>
          {loadMoreError}
        </ThemedText>
        <Button
          label="Try again"
          variant="outline"
          height={36}
          onPress={() => void retryLoadMore()}
        />
      </View>
    ) : hasMore || isLoadingMore ? (
      <View style={styles.footer}>
        <ActivityIndicator color={theme.muted} />
      </View>
    ) : (
      <View style={[styles.footer, styles.footerEnd]}>
        <LineIcon name="history" size={15} color={theme.muted} />
        <ThemedText tone="muted" style={styles.footerEndLabel}>
          That’s everything for now.
        </ThemedText>
      </View>
    );

  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: theme.background }}
      edges={['top', 'left', 'right', 'bottom']}>
      <Stack.Screen options={{ headerShown: false }} />
      {/* The tinted block behind the header and most of the search
          field (board R29-Txn-List). The header, the search row and the chips
          do not scroll, so the block stays put behind them. */}
      <TintedBlock height={INNER_BLOCK} />
      {/* Header: back, the title, and the screen's two actions, all straight
          on the block. While selecting, it says how many are chosen and how
          to stop. */}
      {isSelecting ? (
        <View style={styles.header}>
          <RoundButton
            testID="transactions-selection-cancel"
            icon="x"
            raised={false}
            accessibilityLabel="Stop selecting"
            onPress={() => (pickForEventId !== null ? router.back() : stopSelecting())}
          />
          <ThemedText
            accessibilityRole="header"
            accessibilityLiveRegion="polite"
            numberOfLines={1}
            variant="headerTitle"
            style={[styles.title, { color: theme.text }]}>
            {selectedIds.size === 0
              ? pickForEvent
                ? `Add to ${pickForEvent.name}`
                : 'Select expenses'
              : `${selectedIds.size} selected`}
          </ThemedText>
          <View style={styles.headerSpacer} />
        </View>
      ) : (
        <View style={styles.header}>
          <RoundButton
            icon="back"
            raised={false}
            accessibilityLabel="Back"
            onPress={() => router.back()}
          />
          {/* As wide as the second action, so the title sits in the middle. */}
          <View style={styles.headerSpacer} />
          <ThemedText
            accessibilityRole="header"
            numberOfLines={1}
            variant="headerTitle"
            style={[styles.title, { color: theme.text }]}>
            {reviewMode ? 'Needs review' : 'Transactions'}
          </ThemedText>
          <RoundButton
            testID="transactions-add"
            icon="plus"
            raised={false}
            accessibilityLabel="Add transaction"
            onPress={openAdd}
          />
          <RoundButton
            testID="transactions-more"
            icon="dots"
            raised={false}
            accessibilityLabel="More options"
            onPress={() => {
              haptics.select();
              setIsMoreOpen(true);
            }}
          />
        </View>
      )}

      <PickerSheet visible={isMoreOpen} title="Transactions" onClose={() => setIsMoreOpen(false)}>
        <PickerOptionList
          accessibilityLabel="More options"
          options={MORE_OPTIONS}
          selectedKey={null}
          onSelect={(key) => {
            setIsMoreOpen(false);
            if (key === 'events') {
              router.push('/events');
              return;
            }
            setExportError(null);
            setIsExportOpen(true);
          }}
        />
      </PickerSheet>

      <View style={styles.searchRow}>
        <View
          style={[
            styles.search,
            { backgroundColor: theme.card, borderColor: theme.edge },
            shadows.raised,
          ]}>
          <LineIcon name="search" size={19} color={theme.muted} />
          <TextInput
            accessibilityLabel="Search transactions"
            placeholder="Search transactions"
            placeholderTextColor={theme.muted}
            value={searchQuery}
            onChangeText={setSearchQuery}
            // What was typed is bolder than the hint it replaces.
            style={[styles.searchInput, { color: theme.text, fontWeight: searchQuery ? '700' : '500' }]}
          />
        </View>
        {/* Raised like the field beside it; with a filter on, the accent with a dot. */}
        <PressableView
          accessibilityRole="button"
          accessibilityLabel={isFilterActive ? 'Filters, some applied' : 'Filters'}
          onPress={() => setIsFilterOpen(true)}
          style={[
            styles.filterButton,
            isFilterActive
              ? { backgroundColor: theme.accent }
              : [{ backgroundColor: theme.card, borderColor: theme.edge }, shadows.raised],
          ]}
          pressedStyle={styles.pressed}>
          <LineIcon name="filter" size={20} color={isFilterActive ? theme.onAccent : theme.text} />
          {isFilterActive && <View style={[styles.filterDot, { backgroundColor: theme.text }]} />}
        </PressableView>
      </View>

      {/* Quick filters (P12): the four views people switch between most, one
          tap each, without opening the sheet. */}
      {!reviewMode ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          style={[styles.chipScroll, styles.quickChipScroll]}
          contentContainerStyle={styles.chips}>
          {QUICK_FILTERS.map((quick) => {
            const selected = isQuickFilterSelected(quick.key, filters, new Date());
            return (
              <PressableView
                key={quick.key}
                testID={`quick-filter-${quick.key}`}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => {
                  haptics.select();
                  setFilters((prev) => applyQuickFilter(quick.key, prev, new Date()));
                  clearRouteParams();
                }}
                // Chosen: the soft tint with a tick. Not chosen: raised.
                style={[
                  styles.chip,
                  selected
                    ? { backgroundColor: theme.soft }
                    : [{ backgroundColor: theme.card, borderColor: theme.edge }, shadows.raised],
                ]}
                pressedStyle={styles.pressed}>
                {selected ? (
                  <LineIcon name="check" size={15} color={theme.accentInk} strokeWidth={2.6} />
                ) : null}
                <ThemedText
                  style={[
                    styles.chipLabel,
                    { color: theme.text, fontWeight: selected ? '800' : '700' },
                  ]}>
                  {quick.label}
                </ThemedText>
              </PressableView>
            );
          })}
        </ScrollView>
      ) : null}

      {/* Every applied filter, however it was set — by the sheet, by a preset,
          or by a tap on an Insights chart — with its own ×. Filter state that
          is real but invisible reads as a broken list. */}
      {appliedChips.length > 0 && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          style={styles.chipScroll}
          contentContainerStyle={styles.chips}>
          {appliedChips.map((chip) => (
            <PressableView
              key={chip.key}
              testID={`applied-filter-${chip.key}`}
              accessibilityRole="button"
              accessibilityLabel={`Remove filter ${chip.label}`}
              onPress={() => {
                haptics.select();
                setFilters((prev) => clearFilterFields(prev, chip.clears));
                clearRouteParams();
              }}
              style={[styles.chip, { backgroundColor: theme.soft }]}
              pressedStyle={styles.pressed}>
              <ThemedText style={[styles.chipLabel, styles.chipLabelOn, { color: theme.text }]}>
                {chip.label}
              </ThemedText>
              <LineIcon name="x" size={14} color={theme.muted} strokeWidth={2.4} />
            </PressableView>
          ))}
          {appliedChips.length > 1 && (
            <PressableView
              testID="applied-filter-clear-all"
              accessibilityRole="button"
              onPress={() => {
                haptics.select();
                clearFilters();
              }}
              style={styles.clearAll}
              pressedStyle={styles.pressed}>
              <ThemedText style={[styles.clearAllLabel, { color: theme.text }]}>Clear all</ThemedText>
            </PressableView>
          )}
        </ScrollView>
      )}
      <FlatList
        ref={listRef}
        data={listItems}
        keyExtractor={(item) => item.key}
        renderItem={renderItem}
        ListHeaderComponent={listHeader}
        ListEmptyComponent={listEmpty}
        ListFooterComponent={listFooter}
        onEndReached={() => void loadMore()}
        // About a screen ahead, so the next page is usually in before the
        // spinner is ever seen.
        onEndReachedThreshold={1}
        onScrollToIndexFailed={scrollNearIndex}
        // Android's default detaches rows scrolled out of view, and a row
        // detached while a Reanimated animation held it could come back drawn
        // blank. The window below already bounds what is mounted.
        removeClippedSubviews={false}
        initialNumToRender={12}
        maxToRenderPerBatch={12}
        windowSize={11}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: isSelecting ? SELECTING_LIST_END : LIST_END }}
        // Applying a filter leaves the previous rows on screen until the new
        // ones arrive — the full-screen loader only covers the empty case.
        // Without this the list spends a beat showing results that contradict
        // the chip above it, which reads as the filter being broken.
        style={{ opacity: isLoading && transactions.length > 0 ? 0.4 : 1 }}
      />

      {isSelecting && (
        // Pinned over the end of the list, on the page's own colour (board
        // R29-Txn-List, "Choosing several"): the rule in one line, then the
        // action. The drawing fades its top edge; this one is a flat fill.
        <View
          testID="transactions-selection-bar"
          style={[
            styles.selectionBar,
            { backgroundColor: theme.background, paddingBottom: selectionBarBottom },
          ]}>
          <ThemedText tone="muted" style={styles.selectionHint}>
            {selectedIds.size === 0
              ? 'Tap the expenses that belong together. Income and card bill payments can’t go in an event.'
              : 'Income and card bill payments can’t go in an event.'}
          </ThemedText>
          {selectedIds.size === 0 ? null : (
            <View style={styles.selectionButtons}>
              {pickForEventId !== null ? (
                <Button
                  testID="transactions-selection-add-here"
                  label={pickForEvent ? `Add to ${pickForEvent.name}` : 'Add to event'}
                  icon="party-popper"
                  height={52}
                  loading={isGrouping}
                  style={styles.selectionButton}
                  onPress={() =>
                    void groupSelection(
                      pickForEvent ?? ({ id: pickForEventId, name: 'the event', emoji: '' } as FinnriEvent),
                      'add'
                    )
                  }
                />
              ) : (
                <>
                  {filteredEvent ? (
                    <Button
                      testID="transactions-selection-remove"
                      label="Remove from event"
                      variant="outline"
                      height={52}
                      disabled={isGrouping}
                      style={styles.selectionButton}
                      onPress={() => void groupSelection(filteredEvent, 'remove')}
                    />
                  ) : null}
                  <Button
                    testID="transactions-selection-add"
                    label="Add to event"
                    icon="party-popper"
                    height={52}
                    loading={isGrouping}
                    style={styles.selectionButton}
                    onPress={() => setIsEventPickerOpen(true)}
                  />
                </>
              )}
            </View>
          )}
        </View>
      )}

      <EventPickerSheet
        visible={isEventPickerOpen}
        title="Add to event"
        selectedId={null}
        allowNone={false}
        onClose={() => setIsEventPickerOpen(false)}
        onSelect={(event) => {
          if (event) void groupSelection(event, 'add');
        }}
      />

      {/* Advanced Filters Bottom Sheet */}
      <AnimatedBottomSheet
        visible={isFilterOpen}
        onClose={() => setIsFilterOpen(false)}
        sheetStyle={{ height: '92%', width: '100%' }}>
        <AdvancedFilter
          onClose={() => setIsFilterOpen(false)}
          onApply={(next) => {
            setFilters(next);
            clearRouteParams();
            setIsFilterOpen(false);
          }}
          currentFilters={filters}
          categoryCounts={categoryCounts}
          accounts={accounts}
        />
      </AnimatedBottomSheet>

      <PickerSheet visible={isExportOpen} title="Export" onClose={() => setIsExportOpen(false)}>
        <View style={styles.exportBody}>
          {/* The count is the scope, stated before the choice rather than
              discovered in the file. */}
          <ThemedText tone="muted" style={styles.exportScope}>
            {matchCount === 1
              ? '1 transaction matches what you are looking at.'
              : `${matchCount} transactions match what you are looking at.`}
            {isFilterActive || debouncedSearchQuery ? ' Your filters are included.' : ''}
          </ThemedText>

          <View style={[styles.exportCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <ExportOption
              icon="file-delimited-outline"
              title="Spreadsheet (CSV)"
              subtitle="Every column, for Excel or Sheets"
              busy={exportingFormat === 'csv'}
              disabled={exportingFormat !== null}
              onPress={() => void runExport('csv')}
              theme={theme}
            />
            <ExportOption
              icon="file-document-outline"
              title="Statement (PDF)"
              subtitle="Totals and the transaction table, ready to print"
              busy={exportingFormat === 'pdf'}
              disabled={exportingFormat !== null}
              onPress={() => void runExport('pdf')}
              theme={theme}
              divider
            />
          </View>

          {exportError && (
            <ThemedText tone="negative" style={styles.caption}>
              {exportError}
            </ThemedText>
          )}
        </View>
      </PickerSheet>

      <TransactionFormModal
        visible={isAddOpen}
        onClose={() => setIsAddOpen(false)}
        initialData={addForm}
        onSave={saveNew}
        mode="manual"
        // A form opened for one account (P61, compose=1) stays on it; only a
        // blank form starts on the last method used (P9).
        startOnLastPayment={addForm.accountId == null}
        accounts={accounts}
        splitFriends={splitFriends}
        splitGroups={splitGroups}
        // The quick-fill chips read "recent, newest first", which this list is
        // only while nothing narrows or reorders it. A search for "rent" would
        // otherwise offer rent as the only thing worth repeating.
        recentEntries={
          !hasActiveConstraints && filters.sort === 'newest' ? transactions : undefined
        }
        authToken={token}
        onManageAccounts={() => router.push('/money?segment=accounts')}
      />
      {/* Mounted here, not left to the provider: this screen is pushed over the
          navigator, and the provider's own toast draws underneath it. Without
          this the delete is silent and the five seconds the confirmation
          promises cannot be reached — on the screen where most deletes happen. */}
      <TransactionUndoToast />
    </SafeAreaView>
  );
}

/**
 * A day over its card (board R29-Txn-List): the label, and the day's total
 * when it is complete, both in the quiet tone. The total is what the day came
 * to: spent more than it took in, the figure with no sign; took in more, the
 * figure with a plus.
 */
function DayHeading({
  title,
  total,
}: {
  title: string;
  total: number | null;
  first: boolean;
}) {
  return (
    <View style={styles.dayHeading}>
      <ThemedText
        accessibilityRole="header"
        numberOfLines={1}
        tone="muted"
        style={[styles.dayHeadingText, styles.dayHeadingLabel]}>
        {title}
      </ThemedText>
      {total !== null ? (
        <ThemedText numberOfLines={1} tone="muted" style={styles.dayHeadingText}>
          {formatMoney(total, { sign: total > 0 ? 'always' : 'never' })}
        </ThemedText>
      ) : null}
    </View>
  );
}

/**
 * One row of the list, memoised.
 *
 * Every callback it takes is stable, so a row re-renders only when its own
 * state changes. Before, swiping one row open re-rendered every row on screen,
 * because each was handed fresh closures and the open row's id.
 */
/**
 * A transfer in the list: from → to, a swap icon and "Transfer · not
 * spending", with no sign on the amount, so it never reads as an expense.
 * Drawn as a slice of the day's card like the rows around it.
 */
const TransferRow = memo(function TransferRow({
  transfer,
  accounts,
  groupFirst,
  groupLast,
  dividerAbove,
}: {
  transfer: Transfer;
  accounts: Account[];
  groupFirst: boolean;
  groupLast: boolean;
  /** Only between two transfers: the transaction row above draws its own. */
  dividerAbove: boolean;
}) {
  const theme = useThemeTokens().colors;
  const title = transferListTitle(transfer, accounts);
  return (
    <View
      testID={`transfer-row-${transfer.id}`}
      style={[
        styles.rowSlice,
        { backgroundColor: theme.card, borderColor: theme.edge },
        groupFirst && styles.sliceFirst,
        groupLast && styles.sliceLast,
      ]}>
      {/* Its own line, so it stops 16 short of the edge like the rows above it. */}
      {dividerAbove ? <View style={[styles.sliceDivider, { backgroundColor: theme.border }]} /> : null}
      {/* Two in from the right: the shared row pads 14, a transaction row 16. */}
      <View style={styles.transferRow}>
        <ListRow
          icon="swap-horizontal"
          lineIcon="swap"
          hue={theme.muted}
          tint="tag"
          title={title}
          meta={['Transfer · not spending', transfer.note].filter(Boolean).join(' · ')}
          amount={formatMoney(transfer.amount)}
          amountTone="muted"
          accessibilityLabel={`Transfer, ${title}, ${formatMoney(transfer.amount)}. Not spending.`}
          onPress={() => router.push({ pathname: '/transfers/manage', params: { id: String(transfer.id) } })}
        />
      </View>
    </View>
  );
});

const TransactionRow = memo(function TransactionRow({
  transaction,
  groupFirst,
  groupLast,
  showDate,
  entranceIndex,
  swipeOpen,
  collapsed,
  isNew,
  selecting,
  selected,
  onOpen,
  onSwipeAction,
  onSwipeOpenChange,
  onDelete,
  onStartSelecting,
  onToggleSelected,
}: {
  transaction: Transaction;
  groupFirst: boolean;
  groupLast: boolean;
  showDate: boolean;
  entranceIndex?: number;
  swipeOpen: boolean;
  collapsed: boolean;
  isNew: boolean;
  selecting: boolean;
  selected: boolean;
  onOpen: (item: Transaction, intent?: 'edit' | 'repeat', origin?: RowOrigin) => void;
  onSwipeAction: (item: Transaction, intent: 'edit' | 'repeat') => void;
  onSwipeOpenChange: (id: string, open: boolean) => void;
  onDelete: (item: Transaction) => void;
  onStartSelecting: (item: Transaction) => void;
  onToggleSelected: (item: Transaction) => void;
}) {
  const isIncome = transaction.entryType === 'income' || transaction.amount >= 0;
  const joinsEvents = canJoinEvent(transaction);
  const theme = useThemeTokens().colors;

  // Each row draws its slice of the day's card, so the list stays one flat,
  // virtualised list while it reads as a card per day. No shadow: it would
  // have to be one per row.
  return (
    <View
      style={[
        styles.rowSlice,
        { backgroundColor: theme.card, borderColor: theme.edge },
        groupFirst && styles.sliceFirst,
        groupLast && styles.sliceLast,
      ]}>
      <TransactionItem
        icon={transaction.icon as any}
        title={transaction.name}
        category={transaction.category}
        subtitle={transaction.accountName ?? transaction.mode ?? ''}
        amount={Math.abs(transaction.amount)}
        date={
          showDate
            ? (transaction.section ?? transaction.dateLabel ?? '')
            : (transaction.timeLabel ?? '')
        }
        color={transaction.color}
        bgColor={transaction.bgColor}
        isIncome={isIncome}
        unlinked={transaction.accountId == null}
        variant="list"
        showDivider={!groupLast}
        isNew={isNew}
        entranceIndex={entranceIndex}
        // No swipe while selecting: a row's tap and drag both mean "choose".
        onEdit={selecting ? undefined : () => onSwipeAction(transaction, 'edit')}
        onDelete={selecting ? undefined : () => onDelete(transaction)}
        onRepeat={selecting ? undefined : () => onSwipeAction(transaction, 'repeat')}
        swipeOpen={selecting ? false : swipeOpen}
        onSwipeOpenChange={(open) => onSwipeOpenChange(transaction.id, open)}
        collapsed={collapsed}
        onPress={(origin) =>
          selecting ? onToggleSelected(transaction) : onOpen(transaction, undefined, origin)
        }
        onLongPress={!selecting && joinsEvents ? () => onStartSelecting(transaction) : undefined}
        selected={selecting ? selected : undefined}
        dimmed={selecting && !joinsEvents}
        reflow={false}
      />
    </View>
  );
});

function ExportOption({
  icon,
  title,
  subtitle,
  busy,
  disabled,
  onPress,
  theme,
  divider = false,
}: {
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
  title: string;
  subtitle: string;
  busy: boolean;
  disabled: boolean;
  onPress: () => void;
  theme: ReturnType<typeof useThemeTokens>['colors'];
  divider?: boolean;
}) {
  return (
    <PressableView
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled, busy }}
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.exportOption,
        divider && { borderTopWidth: 1, borderTopColor: theme.border },
        { opacity: disabled && !busy ? 0.5 : 1 },
      ]}
      pressedStyle={styles.pressed}>
      <View style={[styles.exportTile, { backgroundColor: theme.selectedFill }]}>
        {busy ? (
          <ActivityIndicator color={theme.text} />
        ) : (
          <MaterialCommunityIcons name={icon} size={20} color={theme.text} />
        )}
      </View>
      <View style={styles.exportText}>
        <ThemedText style={[styles.exportTitle, { color: theme.text }]}>{title}</ThemedText>
        <ThemedText tone="muted" style={styles.caption}>
          {subtitle}
        </ThemedText>
      </View>
      <MaterialCommunityIcons name="chevron-right" size={18} color={theme.muted} />
    </PressableView>
  );
}

const styles = StyleSheet.create({
  // 56 tall, the buttons 6 in: their 44 targets hold 40 circles, so the
  // arrow sits where the drawing has it.
  header: {
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
  },
  headerSpacer: {
    width: 44,
  },
  title: {
    flex: 1,
    minWidth: 0,
    textAlign: 'center',
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: SCREEN_GUTTER,
  },
  search: {
    flex: 1,
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderRadius: 18,
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    height: '100%',
    padding: 0,
    fontFamily: Fonts.body,
    fontSize: 15,
  },
  filterButton: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'transparent',
    borderRadius: 24,
  },
  filterDot: {
    position: 'absolute',
    top: 9,
    right: 9,
    width: 9,
    height: 9,
    borderRadius: 5,
  },
  chipScroll: {
    flexGrow: 0,
    // A ScrollView may shrink by default, and the list under it took the
    // chips' last few points: their bottom edge was cut off on Android.
    flexShrink: 0,
    marginTop: 8 - CHIP_ROOM_ABOVE,
    // The list starts where the chips end; the room below is only for their
    // shadow, which the scroller would otherwise clip.
    marginBottom: -CHIP_ROOM_BELOW,
  },
  // 12 under the search row; the applied filters sit 8 under these.
  quickChipScroll: {
    marginTop: 12 - CHIP_ROOM_ABOVE,
  },
  chips: {
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: SCREEN_GUTTER,
    // Android's horizontal scroller clips to its own box, which would cut the
    // raised chips' shadow off. See `chipScroll`.
    paddingTop: CHIP_ROOM_ABOVE,
    paddingBottom: CHIP_ROOM_BELOW,
  },
  chip: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: 'transparent',
    borderRadius: 22,
  },
  chipLabel: {
    fontSize: 13,
    lineHeight: 18,
  },
  chipLabelOn: {
    fontWeight: '800',
  },
  clearAll: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  clearAllLabel: {
    fontSize: 14,
    lineHeight: 18,
    fontWeight: '800',
  },
  dayHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 14,
    marginBottom: 6,
    marginHorizontal: 20,
  },
  dayHeadingText: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  dayHeadingLabel: {
    flex: 1,
    minWidth: 0,
  },
  rowSlice: {
    marginHorizontal: SCREEN_GUTTER,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    overflow: 'hidden',
  },
  sliceFirst: {
    borderTopWidth: 1,
    borderTopLeftRadius: DAY_CARD_RADIUS,
    borderTopRightRadius: DAY_CARD_RADIUS,
  },
  sliceLast: {
    borderBottomWidth: 1,
    borderBottomLeftRadius: DAY_CARD_RADIUS,
    borderBottomRightRadius: DAY_CARD_RADIUS,
  },
  sliceDivider: {
    height: 1,
    marginLeft: 66,
    marginRight: 16,
  },
  transferRow: {
    paddingRight: 2,
  },
  footer: {
    alignItems: 'center',
    gap: 10,
    marginTop: 18,
    marginHorizontal: SCREEN_GUTTER,
  },
  footerEnd: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 6,
  },
  footerEndLabel: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
  },
  caption: {
    fontSize: 12,
    lineHeight: 16,
  },
  centered: {
    textAlign: 'center',
    paddingHorizontal: SCREEN_GUTTER,
  },
  exportBody: {
    gap: 12,
  },
  exportScope: {
    fontSize: 13,
    lineHeight: 18,
  },
  exportCard: {
    borderWidth: 1,
    borderRadius: 16,
    overflow: 'hidden',
  },
  exportOption: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  exportTile: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  exportText: {
    flex: 1,
    minWidth: 0,
  },
  exportTitle: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
  },
  selectionBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    gap: 8,
    paddingTop: 12,
    paddingHorizontal: SCREEN_GUTTER,
  },
  selectionButtons: {
    flexDirection: 'row',
    gap: 10,
  },
  selectionButton: {
    flex: 1,
  },
  selectionHint: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
    textAlign: 'center',
  },
  pressed: {
    opacity: 0.7,
  },
});
