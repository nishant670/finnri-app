import {
  getRecordingPermissionsAsync,
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
} from 'expo-audio';
import Constants from 'expo-constants';
import { File } from 'expo-file-system';
import { useRouter, useFocusEffect, useLocalSearchParams, useScrollToTop } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Animated as RNAnimated, Easing, Linking, Platform, View } from 'react-native';
import Animated, { interpolate, useAnimatedRef, useDerivedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GiftPassModal } from '@/components/billing/GiftPassModal';
import { describeAutopayCharge } from '@/components/home/AutopayReviewCard';
import { HomeRecentActivity } from '@/components/home/HomeRecentActivity';
import { OfflineQueueCard } from '@/components/home/OfflineQueueCard';
import { useOfflineQueue } from '@/hooks/use-offline-queue';
import { canQueueOffline, saveOrKeepOnPhone } from '@/lib/offline-queue';
import { clearAppToast, showAppToast } from '@/lib/app-toast';
import { SaveConfirmationToast } from '@/components/home/SaveConfirmationToast';
import { CAPTURE_COLLAPSED_HEIGHT, CollapsibleCapture } from '@/components/home/CollapsibleCapture';
import {
  GetStartedCard,
  getStartedSteps,
  type GetStartedStep,
} from '@/components/home/GetStartedCard';
import { HomeHeader } from '@/components/home/HomeHeader';
import { MonthStrip } from '@/components/home/MonthStrip';
import { NeedsYouLine } from '@/components/home/NeedsYouLine';
import { useSmsWaitingCount } from '@/components/home/SmsInboxCard';
import { QuickPrompts } from '@/components/home/QuickPrompts';
import { ParseErrorCard } from '@/components/home/ParseErrorCard';
import {
  VoiceInputCard,
  type CaptureCreditBlock,
  type CaptureCreditNote,
} from '@/components/home/VoiceInputCard';
import { WhatsNewSheet } from '@/components/whats-new/WhatsNewSheet';
import { useAppDialog, type AppConfirmOptions } from '@/components/ui/AppDialogProvider';
import { usePushPermission } from '@/components/notifications/PushPermissionCard';
import { PlansOfferSheet } from '@/components/billing/PlansOfferSheet';
import { useGiftPassAnnouncement } from '@/hooks/use-gift-pass-announcement';
import { useWhatsNewAnnouncement } from '@/hooks/use-whats-new-announcement';
import { useOnAppUnlocked } from '@/hooks/use-relock-gate';
import { useAppUpdateStore } from '@/lib/app-update';
import { useWidgetHandoff } from '@/hooks/use-widget-handoff';
import { useBudgetAlert } from '@/hooks/use-budget-alert';
import { usePlansPrompt } from '@/hooks/use-plans-prompt';
import { noteSessionQuestion } from '@/lib/session-popups';
import type { PlansSheetReason } from '@/lib/plans-prompt';
import { useTabBarSpace } from '@/components/FloatingTabBar';
import { ErrorBanner } from '@/components/ui/ErrorBanner';
import { TintedBlock, useBlockScroll } from '@/components/ui/TintedBlock';
import { Screen } from '@/components/ui/theme-primitives';
import { useAppSettingsStore } from '@/hooks/use-app-settings-store';
import { useMotion } from '@/hooks/use-motion';
import {
  isBillingActionURL,
  fetchNotifications,
  fetchUnreadBudgetNotificationIds,
  fetchUnreadNotificationCount,
  markNotificationRead,
  type AppNotification,
} from '@/lib/notifications';
import { isAccountSetupNudgeSnoozed, snoozeAccountSetupNudge } from '@/lib/account-setup-nudge';
import { firstWeekInboxOfferDone, markFirstWeekInboxOfferDone } from '@/lib/sms-inbox';
import { putAskHandoff } from '@/lib/ask-handoff';
import { GET_STARTED_MAX_ENTRIES, isGetStartedDismissed } from '@/lib/get-started';
import { emisDueNow, fetchEMIRequests, type EMIRequest } from '@/lib/emi-payer';
import { buildNeedsYouItems, type NeedsYouItem } from '@/lib/needs-you';
import { API_BASE_URL, formatApiDate, formatDateLabel, groupTransactionsBySection, loadTransactionPage, mapEntryToTransaction, parseDateLabel } from '@/lib/transactions';
import { Transaction } from '@/types/transaction';
import { useAuthStore } from '@/hooks/use-auth-store';
import { useKeyboardInset } from '@/hooks/use-keyboard-inset';
import { Motion } from '@/constants/theme';
import { isGuestUpgradePromptSnoozed, shouldShowGuestUpgradePrompt } from '@/lib/guest-upgrade';
import { fetchAccounts as loadAccounts, getAutoAccountPayloadForPaymentMode, normalizeAccountType, matchAccountsToHint, accountForParsedDraft, suggestAccountFromTransaction, saveAccount, setAccountBalance, type Account, type AccountSuggestionHint, type AccountType } from '@/lib/accounts';
import {
  describeLikelyDuplicate,
  saveNewTransaction,
  type ReceivedRefund,
  type TransactionSaveProgress,
} from '@/lib/transaction-composer';
import { haptics } from '@/lib/haptics';
import { formToQuickPromptPayload } from '@/lib/quick-prompts';
import { isParseAnswer, isParseBatch, describeParseFailure, describeReceiptScanFailure, ParseApiError, type ParseFailure, parseEntryDraft, parseReceiptDraft, type ParseResponse } from '@/lib/parse';
import { pickReceiptPhoto, pickReceiptPhotos, takePendingReceiptPhoto, type ReceiptPhotoSource } from '@/lib/receipt-photo';
import { ReceiptSourceSheet } from '@/components/transactions/ReceiptSourceSheet';
import { MAX_BILLS_PER_BATCH } from '@/lib/bill-batch';
import {
  loadBillBatch,
  putBillPhotos,
  takeBillsSavedToast,
  takeSingleBill,
} from '@/lib/bill-batch-store';
import { loadDayBatch, putDayBatch, takeDaySavedToast } from '@/lib/batch-store';
import { deleteEntry } from '@/lib/entries';
import {
  fetchSplitBalances,
  fetchSplitFriends,
  fetchSplitGroups,
  type SplitFriend,
  type SplitGroup,
} from '@/lib/splits';
import { resolveSplitDraft } from '@/lib/split-draft';
import { fetchDashboard, type DashboardResponse } from '@/lib/insights';
import { owedToYou } from '@/lib/split-share';
import { fetchFirstWeek, firstWeekCard, type FirstWeek } from '@/lib/first-week';
import { track } from '@/lib/analytics';
import { confirmSubscriptionOccurrence, fetchSubscriptionOccurrences, syncSubscriptionAutomation, type SubscriptionOccurrence } from '@/lib/subscriptions';
import { notifyTransactionsChanged, subscribeTransactionsChanged } from '@/lib/transaction-events';
import { fetchBillingStatus, type BillingStatus } from '@/lib/billing';
import { fetchBudgets } from '@/lib/budgets';
import {
  captureCreditsFor,
  creditBlockFor,
  creditBlockLifted,
  creditGateFor,
  type CaptureKind,
  type CreditBlock,
} from '@/lib/credit-gate';
import { getFriendlyErrorMessage, readApiError } from '@/lib/api-error';
import { describeReceiptBalanceUpdate } from '@/lib/receipt-balance';
import { clampDateToStatementCycle } from '@/lib/statement-composer';
import { requestMicAccess } from '@/lib/microphone-access';
import { formatTime } from '@/lib/datetime';
import { formatMoney, MASKED_AMOUNT, MASKED_AMOUNT_SPOKEN, maskAmountsInText } from '@/lib/money';
import {
  applyParsedDraftToForm,
  buildAiReview,
  createBlankEntryForm,
  createDefaultEntryForm,
  creditActionForParseError,
  quickPromptEditorData,
  quickPromptForm,
  resolveAccountForEntry,
  saveConfirmationLabel,
  type CreditActionState,
} from '@/lib/home-capture';
import {
  TransactionFormModal,
  type AiReviewMetadata,
  type EntryForm,
} from '@/components/transactions/TransactionFormModal';

/**
 * The gap between the capture card and the first thing in the feed, and
 * between the feed's cards (board R25-A-Home).
 */
const FEED_GAP = 14;

/**
 * The tinted block behind the top of Home (board R25-A-Home). It is drawn
 * ending 68 into the capture card, which starts 14 under the month, and no
 * shorter than a new Home's (R38-Home-States, "Home, day one"). When the card
 * folds into its bar the block comes up 38 with it, to end half-way down the
 * bar (R25-A-Home-Scrolled: 306 tall at rest, 268 scrolled).
 */
const BLOCK_BELOW_MONTH = 82;
const BLOCK_MIN_HEIGHT = 210;
const BLOCK_FOLD_SHIFT = 38;
/** The header and the month with both chips, until they are measured. */
const PINNED_TOP_GUESS = 184;

/**
 * How many entries the feed needs before the capture card is allowed to
 * collapse into its pill.
 *
 * The collapse trades the card for space to read the feed in, and on an empty
 * or nearly-empty Home there is no feed to make room for — the trade is all
 * cost. Worse, it half-happened: the content was long enough to scroll a
 * little and nowhere near long enough to scroll the ~230px the collapse spans,
 * so the card stopped mid-crossfade and left a ghost pill at 50% opacity under
 * a band of dead space, with the scroll already at its end and no way to
 * finish. `minHeight` below keeps that from happening at any length; this
 * keeps the animation from running at all when it has nothing to buy.
 */
const MIN_ENTRIES_FOR_COLLAPSE = 3;

/** Roughly how long ScrollView's animated scrollTo takes to settle. */
const CAPTURE_EXPAND_MS = 260;

/**
 * How long a freshly saved row stays marked as new. Covers its entrance plus
 * the accent tint fading out, with enough slack that a slow frame cannot cut
 * the highlight off mid-fade.
 */
const NEW_ROW_HIGHLIGHT_MS = 1200;
/**
 * Shorter than this is a mis-tap on the mic, not a sentence: it is dropped
 * instead of being sent (and charged) to come back empty.
 */
const MIN_RECORDING_SECONDS = 0.8;

/**
 * `RecordingPresets.HIGH_QUALITY` does not enable metering, so `getStatus()`
 * returned no `metering` at all and the recording rings had nothing to react
 * to — they were decorative because the level was never asked for. Spread into
 * a module-level constant rather than built inline: a fresh options object on
 * every render would rebuild the recorder underneath an in-progress recording.
 */
const RECORDING_OPTIONS = {
  ...RecordingPresets.HIGH_QUALITY,
  // Speech quality (P105): mono AAC at ~32 kbps. A whole spoken day of 90 s
  // is then ~360 KB, inside the free 512 KB voice limit that HIGH_QUALITY's
  // 128 kbps stereo used up in ~32 s, and a quarter of the upload.
  sampleRate: 22050,
  numberOfChannels: 1,
  bitRate: 32000,
  web: { ...RecordingPresets.HIGH_QUALITY.web, bitsPerSecond: 32000 },
  isMeteringEnabled: true,
};

/**
 * How long the save toast holds once it has arrived. A reading time, not a
 * motion duration — there is no `Motion` token for it because it is not a
 * curve, and shortening it under reduced motion would make the confirmation
 * harder to read rather than calmer.
 */
const SAVE_TOAST_DWELL_MS = 2200;
/** Long enough to reach Undo after saving a spoken day (P115). */
const SAVE_TOAST_UNDO_DWELL_MS = 5000;
/** How often a return to the foreground refreshes credits, notifications and gifts. */
const FOREGROUND_REFRESH_INTERVAL_MS = 60_000;

/** Legacy `Animated` needs the curve as a plain function; see AnimatedBottomSheet. */
const TOAST_IN_EASING = Easing.bezier(...Motion.ease.standard);
const TOAST_OUT_EASING = Easing.bezier(...Motion.ease.exit);


export default function HomeScreen() {
  const dialog = useAppDialog();
  const router = useRouter();
  const {
    captureFile,
    compose,
    composeKey,
    accountId: composeAccountId,
    start_date: composeStartDate,
    end_date: composeEndDate,
    statementId: composeStatementId,
  } = useLocalSearchParams<{
    captureFile?: string | string[];
    compose?: string;
    composeKey?: string;
    accountId?: string;
    start_date?: string;
    end_date?: string;
    statementId?: string;
  }>();
  const consumedStatementComposer = useRef<string | null>(null);
  const statementComposerReturnId = useRef<string | null>(null);
  /**
   * A recording handed over by the quick-capture tile or the widget, waiting to
   * be sent. It cannot be submitted in the same effect that receives it, because
   * `submitPrompt` reads the recording out of state and would still see the
   * previous value; the flag lets the send happen on the render after the URI
   * has actually landed.
   */
  const captureAwaitingSubmit = useRef(false);
  const { token, user } = useAuthStore();
  const {
    items: offlineQueue,
    isSending: isSendingOfflineQueue,
    noteKept: noteOfflineSaveKept,
    flush: flushOfflineQueue,
    discard: discardOfflineSave,
    retryFailed: retryFailedOfflineSave,
  } = useOfflineQueue(token, user?.uuid);
  const smartSorting = useAppSettingsStore((state) => state.smartSorting);
  const isStealthMode = !!user?.stealth_mode;

  const [accounts, setAccounts] = useState<Account[]>([]);
  // A refund the user said already came back, and whether to record it with the
  // purchase. It travels beside the form because it becomes a second entry.
  const [refundReceived, setRefundReceived] = useState<ReceivedRefund | null>(null);
  const [recordRefund, setRecordRefund] = useState(true);
  // The parser's hints are kept instead of the suggestion they produce, so the
  // prompt is re-derived against the current accounts. Once the hinted account
  // exists — including one just created from the prompt itself — it stops asking.
  const [accountSuggestionHint, setAccountSuggestionHint] = useState<AccountSuggestionHint | null>(
    null
  );
  /**
   * The suggestion the user carried to the setup screen, with how many accounts
   * of that type existed when they left. It is the fallback for a setup saved
   * under a name the hint cannot recognise — "Salary" for an SBI hint — where
   * matching alone would keep asking for the account they just made.
   */
  const pendingSuggestionSetup = useRef<{ type: AccountType; count: number } | null>(null);
  /** The balance the scanned receipt printed, offered to its account after saving. */
  const receiptBalance = useRef<number | null>(null);
  const accountSuggestion = useMemo(
    () =>
      accountSuggestionHint ? suggestAccountFromTransaction(accountSuggestionHint, accounts) : null,
    [accountSuggestionHint, accounts]
  );
  // Saved cards the parser's hint could mean, best first. "ICICI Amazon" finds
  // the card saved as "Amazon ICICI"; "HDFC" finds every HDFC card.
  const accountMatches = useMemo(
    () =>
      accountSuggestionHint
        ? matchAccountsToHint(accountSuggestionHint, accounts).map((match) => match.account)
        : [],
    [accountSuggestionHint, accounts]
  );
  // What "none of these, it's a new one" sets up: the suggestion as if no
  // account existed.
  const newAccountSuggestion = useMemo(
    () => (accountSuggestionHint ? suggestAccountFromTransaction(accountSuggestionHint, []) : null),
    [accountSuggestionHint]
  );
  useEffect(() => {
    const pending = pendingSuggestionSetup.current;
    if (!pending) return;
    const matching = accounts.filter(
      (account) => normalizeAccountType(account.type) === pending.type
    ).length;
    // Only a setup that actually added an account answers the prompt; backing
    // out of the screen leaves it standing.
    if (matching > pending.count) {
      pendingSuggestionSetup.current = null;
      setAccountSuggestionHint(null);
      setRefundReceived(null);
    }
  }, [accounts]);
  const [splitFriends, setSplitFriends] = useState<SplitFriend[]>([]);
  const [splitGroups, setSplitGroups] = useState<SplitGroup[]>([]);
  /**
   * Dated the moment it is called. This used to spread a form built once when
   * Home mounted, so after midnight every new entry was still dated — and
   * timed — the day before: "Today" at 00:14 saved as yesterday at 23:53,
   * until the app was restarted.
   */
  const createBlankForm = useCallback((): EntryForm => createBlankEntryForm(), []);

  const [isEditOpen, setIsEditOpen] = useState(false);
  const [form, setForm] = useState<EntryForm>(createDefaultEntryForm);
  const [inputText, setInputText] = useState('');
  const audioRecorder = useAudioRecorder(RECORDING_OPTIONS);
  const [recordedUri, setRecordedUri] = useState<string | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  /**
   * A failed capture, as something the user can act on rather than a red line.
   * It is separate from `errorMessage` because the two are different objects:
   * that one is a sentence about the screen (no microphone, entries would not
   * load), this one is a dead end in the middle of a task, and it comes with
   * the way out.
   */
  const [parseFailure, setParseFailure] = useState<ParseFailure | null>(null);
  const [isTextInputVisible, setIsTextInputVisible] = useState(false);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  /**
   * How many entries the account actually holds, which is not the same as how
   * many this screen drew. The feed is one page — 50 by the backend's default —
   * so the guest prompt was offering to save "50 transactions" to anyone with
   * more than that, and the count is the whole point of that sentence.
   */
  const [entryTotal, setEntryTotal] = useState(0);
  const [isEntriesLoading, setIsEntriesLoading] = useState(false);
  /** Entries have been read at least once, so "none" means none (P70). */
  const [hasLoadedEntries, setHasLoadedEntries] = useState(false);
  const [entriesError, setEntriesError] = useState<string | null>(null);
  const [monthDashboard, setMonthDashboard] = useState<DashboardResponse | null>(null);
  const [isMonthLoading, setIsMonthLoading] = useState(true);
  /** The first-week ritual's state (B3): Get started's "Log 3" and the day 3/7 card. */
  const [firstWeek, setFirstWeek] = useState<FirstWeek | null>(null);
  /** The first week's one bank-texts offer (B7, R9) was taken or put away. */
  const [inboxOfferDone, setInboxOfferDone] = useState(true);
  /** Each first-week step is counted as shown once per app session (B3). */
  const firstWeekShown = useRef(new Set<string>());
  useEffect(() => {
    const step = firstWeek?.active ? firstWeek.step : '';
    if (step && !firstWeekShown.current.has(step)) {
      firstWeekShown.current.add(step);
      track('first_week_step_shown', step);
    }
  }, [firstWeek]);
  /** Gross money friends owe this user, for the Home row (B5). */
  const [owedTotal, setOwedTotal] = useState(0);
  // Measured, not assumed: the pinned block's two halves tell the feed how far
  // to pad itself, and the capture card's height changes with its state.
  const [pinnedTopHeight, setPinnedTopHeight] = useState(0);
  const [captureExpandedHeight, setCaptureExpandedHeight] = useState(0);
  // The scroll view's own height, so the content can be padded to guarantee
  // the collapse has somewhere to run. See `contentContainerStyle` below.
  const [viewportHeight, setViewportHeight] = useState(0);
  const keyboardInset = useKeyboardInset();
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  // Re-tapping the Home tab returns the feed to the top. The reanimated ref
  // holds the same ScrollView instance react-navigation's helper looks for.
  useScrollToTop(scrollRef as unknown as React.RefObject<Animated.ScrollView>);
  const { scrollY, onScroll } = useBlockScroll();
  const insets = useSafeAreaInsets();
  const tabBarSpace = useTabBarSpace();
  const [saveConfirmation, setSaveConfirmation] = useState<string | null>(null);
  /** Entries the save toast's Undo deletes (P115); empty when it has no Undo. */
  const [saveUndoIds, setSaveUndoIds] = useState<number[]>([]);
  /** The Saved toast's words while they carry a budget line: that toast gets View. */
  const [budgetToast, setBudgetToast] = useState<string | null>(null);
  /** Home's bill scan, for the focus effect above it to call. */
  const scanReceiptRef = useRef<((uri: string) => Promise<void>) | null>(null);
  const [aiReview, setAiReview] = useState<AiReviewMetadata | null>(null);
  /**
   * The sheet is open on an empty draft while the parse is in flight. Two to
   * four seconds against the screen the user was already looking at is a wait;
   * the same seconds inside the sheet the answer will appear in is progress.
   */
  const [isParsing, setIsParsing] = useState(false);
  /**
   * The row that was just written, so the feed can say which one is new. Cleared
   * on a timer rather than left set, or the highlight would come back every time
   * the list re-rendered for an unrelated reason.
   */
  const [newTransactionId, setNewTransactionId] = useState<string | null>(null);
  const [billingStatus, setBillingStatus] = useState<BillingStatus | null>(null);
  // `block` is what lets the card step aside once credits come back.
  const [creditAction, setCreditAction] = useState<(CreditActionState & { block?: CreditBlock }) | null>(
    null
  );
  const [aiSourceText, setAiSourceText] = useState('');
  /** The AI read behind the draft in the sheet, linked to the saved entry (P57). */
  const [aiRequestId, setAiRequestId] = useState<string | null>(null);
  const [aiInputSource, setAiInputSource] = useState<'text' | 'voice' | 'receipt'>('text');
  const [emiRequests, setEmiRequests] = useState<EMIRequest[]>([]);
  const [autopayReviews, setAutopayReviews] = useState<SubscriptionOccurrence[]>([]);
  const [isGuestUpgradeSnoozed, setIsGuestUpgradeSnoozed] = useState(true);
  const createSaveProgress = useRef<TransactionSaveProgress>({});
  const createIdempotencyKey = useRef<string | null>(null);
  /**
   * The text of the last capture attempt, so "Try again" can re-send it.
   * Null means the attempt was a recording — that one is re-sent from
   * `recordedUri` instead, and both are cleared only on success.
   */
  const lastPromptText = useRef<string | null>(null);
  /** The read in flight, so the draft sheet's Cancel can stop it. */
  const parseAbort = useRef<AbortController | null>(null);
  const resumeDraftAfterAccounts = useRef(false);
  const saveConfirmationAnim = useRef(new RNAnimated.Value(0)).current;
  const motion = useMotion();

  const [isPromptModalOpen, setIsPromptModalOpen] = useState(false);
  // The plans pop-up waits its turn: it never opens over a sheet, a credit
  // prompt or the quick-prompt editor. Read through a ref because the check
  // runs after a delay, against whatever is on screen by then.
  const screenBusyRef = useRef(false);
  screenBusyRef.current = isEditOpen || isPromptModalOpen || creditAction !== null;
  const plansPrompt = usePlansPrompt({
    token,
    isGuest: !!user?.is_guest,
    isBusy: useCallback(() => screenBusyRef.current, []),
  });
  const considerPlansPrompt = plansPrompt.considerAfterSave;
  const offerPlansForBlockedAI = plansPrompt.offerForBlockedAI;
  const [editingPrompt, setEditingPrompt] = useState<
    import('@/components/home/QuickPrompts').QuickPrompt | null
  >(null);
  const [modalMode, setModalMode] = useState<'audio' | 'manual' | 'quick-prompt'>('manual');
  /** The sheet holds a blank entry, which starts on the last method used (P9). */
  const [isBlankEntry, setIsBlankEntry] = useState(false);
  const dailyCreditLimit = billingStatus?.credits.daily_limit ?? 0;
  const dailyCreditsRemaining = billingStatus?.credits.daily_credits_remaining ?? 0;
  const shouldShowLowCreditNotice =
    dailyCreditLimit > 0 && dailyCreditsRemaining / dailyCreditLimit < 0.2;
  /**
   * What the capture card says about credits (P1). A balance that can't pay
   * for any capture greys the card out before anyone taps it; a capture the
   * server refused shows the same way until it is dismissed or retried.
   */
  const creditGate = useMemo(
    // Typed notes are the cheapest capture: when they can't be paid for,
    // nothing the card offers can.
    () => creditGateFor(billingStatus, { isGuest: !!user?.is_guest, kind: 'text' }),
    [billingStatus, user?.is_guest]
  );
  const shownCreditAction = creditGate ?? creditAction;
  /**
   * "View plans" on the capture card opens the plans sheet, where a pass is
   * two taps away, rather than the long Plans & credits page, whose plans sit
   * below the fold behind a "No active plan" the card has already said. The
   * page stays the fallback for when the sheet has nothing to offer (a pass
   * already running, a build that can't sell, plans that won't load).
   */
  const openPlans = useCallback(
    async (reason: PlansSheetReason) => {
      if (!(await offerPlansForBlockedAI(reason))) router.push('/billing');
    },
    [offerPlansForBlockedAI, router]
  );
  const totalCreditsLeft = billingStatus?.credits.total_credits_remaining ?? 0;
  const captureCreditBlock: CaptureCreditBlock | null = shownCreditAction
    ? {
        title: shownCreditAction.title,
        message: shownCreditAction.message,
        footnote: totalCreditsLeft > 0 ? `${totalCreditsLeft} total credits left` : null,
        actionLabel: shownCreditAction.actionLabel,
        onAction: () => {
          if (shownCreditAction.action === 'login') {
            router.push('/auth?mode=link');
            return;
          }
          void openPlans(shownCreditAction.reason ?? 'out_of_credits');
        },
        // Only a refusal can be put away: a gate holds until credits return.
        onDismiss: creditGate ? undefined : () => setCreditAction(null),
      }
    : null;
  const captureCreditNote: CaptureCreditNote | null =
    !captureCreditBlock && shouldShowLowCreditNotice
      ? {
          text: `${dailyCreditsRemaining} of ${dailyCreditLimit} AI credits left today`,
          actionLabel: user?.is_guest ? 'Sign in for more' : 'View plans',
          onAction: () => {
            if (user?.is_guest) router.push('/auth?mode=link');
            else void openPlans(dailyCreditsRemaining <= 0 ? 'daily_limit' : 'low_credits');
          },
        }
      : null;

  /**
   * Stops a capture that cannot be paid for, at the moment it is asked for
   * rather than after the clip exists. Returns true when it has taken over,
   * so callers can bail. The decision itself lives in `creditGateFor`.
   */
  const blockCaptureWithoutCredits = useCallback(
    (kind: CaptureKind) => {
      const gate = creditGateFor(billingStatus, { isGuest: !!user?.is_guest, kind });
      if (!gate) return false;
      setCreditAction({ ...gate, block: creditBlockFor(billingStatus, captureCreditsFor(billingStatus, kind)) });
      // The card says what happened; the sheet is the way past it, offered at
      // the moment it is needed. A guest's card already points at sign-in.
      if (gate.action === 'upgrade') void offerPlansForBlockedAI(gate.reason);
      return true;
    },
    [billingStatus, offerPlansForBlockedAI, user?.is_guest]
  );

  const handleQuickPromptSelect = useCallback(
    (prompt: import('@/components/home/QuickPrompts').QuickPrompt) => {
      setAiReview(null);
      setForm(quickPromptForm(createBlankForm(), prompt, accounts, new Date()));
      setModalMode('manual');
      setIsEditOpen(true);
    },
    [accounts, createBlankForm]
  );

  const handleAddPrompt = useCallback(() => {
    setEditingPrompt(null);
    setIsPromptModalOpen(true);
  }, []);

  const handleLongPressPrompt = useCallback(
    (prompt: import('@/components/home/QuickPrompts').QuickPrompt) => {
      setEditingPrompt(prompt);
      setIsPromptModalOpen(true);
    },
    []
  );

  const handleSavePrompt = async (
    formData: import('@/components/transactions/TransactionFormModal').EntryForm
  ) => {
    const id = editingPrompt?.id;
    const url = id ? `${API_BASE_URL}/v1/quick-prompts/${id}` : `${API_BASE_URL}/v1/quick-prompts`;
    const method = id ? 'PUT' : 'POST';
    const payload = formToQuickPromptPayload(formData);

    const resp = await fetch(url, {
      method,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    });

    if (!resp.ok) {
      // What the server said, field by field, rather than one line that
      // leaves the user guessing which field to fix.
      throw await readApiError(resp, 'Unable to save this prompt right now.', {
        account_id: 'Account',
      });
    }
    setIsPromptModalOpen(false);
    // Remounts QuickPrompts, which re-reads the list.
    setQuickPromptKey((prev) => prev + 1);
  };

  const handleDeletePrompt = async () => {
    if (!editingPrompt) return;
    const id = editingPrompt.id;
    const resp = await fetch(`${API_BASE_URL}/v1/quick-prompts/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });

    if (!resp.ok) throw await readApiError(resp, 'Unable to delete this prompt right now.');
    setIsPromptModalOpen(false);
    setQuickPromptKey((prev) => prev + 1);
  };

  const [quickPromptKey, setQuickPromptKey] = useState(0);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [accountSetupNudge, setAccountSetupNudge] = useState<AppNotification | null>(null);

  const getInitialPromptData = () => quickPromptEditorData(editingPrompt, accounts, new Date());

  // Whose rows are on screen: the sign-in the last good load was for.
  const entriesLoadedFor = useRef<string | null>(null);
  const fetchEntries = useCallback(
    async (silent = false) => {
      if (!token) return;
      if (!silent) setIsEntriesLoading(true);
      setEntriesError(null);
      try {
        const { transactions: page, total } = await loadTransactionPage(token);
        const mapped = [...page].sort((a, b) => (b.occurredAt ?? 0) - (a.occurredAt ?? 0));
        setTransactions(mapped);
        setEntryTotal(total);
        setHasLoadedEntries(true);
        entriesLoadedFor.current = token;
      } catch (error) {
        setEntriesError(getFriendlyErrorMessage(error, "Couldn't load your activity."));
      } finally {
        if (!silent) setIsEntriesLoading(false);
      }
    },
    [token]
  );

  /**
   * The month strip's figures. No dates: the dashboard's own default range is
   * the 1st to today, which is also what the Insights tab opens on, so the
   * strip and the screen it taps through to describe the same period without
   * either having to agree on a date locally.
   *
   * Failures are swallowed. This is a secondary widget on the primary screen —
   * it renders nothing rather than putting an error where money should be.
   */
  /** Only the latest month-strip load may set its state (two can overlap). */
  const monthLoadSeq = useRef(0);
  const fetchMonthSummary = useCallback(
    async (silent = false) => {
      const seq = ++monthLoadSeq.current;
      const isLatest = () => seq === monthLoadSeq.current;
      if (!token) {
        setMonthDashboard(null);
        setIsMonthLoading(false);
        return;
      }
      if (!silent) setIsMonthLoading(true);
      try {
        const dashboard = await fetchDashboard(token);
        if (!isLatest()) return;
        setMonthDashboard(dashboard);
      } catch {
        if (!isLatest()) return;
        setMonthDashboard(null);
      } finally {
        if (isLatest()) setIsMonthLoading(false);
      }
    },
    [token]
  );

  const fetchAccountOptions = useCallback(async () => {
    if (!token) {
      setAccounts([]);
      return;
    }
    try {
      setAccounts(await loadAccounts(token));
    } catch {
      setAccounts([]);
    }
  }, [token]);

  /** The first week (B3): a failure only hides its card and step. */
  const refreshFirstWeek = useCallback(async () => {
    if (!token) {
      setFirstWeek(null);
      return;
    }
    try {
      setFirstWeek(await fetchFirstWeek(token));
    } catch {
      setFirstWeek(null);
    }
  }, [token]);

  const fetchSplitOptions = useCallback(async () => {
    if (!token) {
      setSplitFriends([]);
      setSplitGroups([]);
      setOwedTotal(0);
      setFirstWeek(null);
      return;
    }
    try {
      const [friends, groups] = await Promise.all([
        fetchSplitFriends(token),
        fetchSplitGroups(token),
      ]);
      setSplitFriends(friends);
      setSplitGroups(groups);
    } catch {
      setSplitFriends([]);
      setSplitGroups([]);
    }
    // "Friends owe you" (B5): its own request, so a failure only hides the row.
    try {
      setOwedTotal(owedToYou(await fetchSplitBalances(token)));
    } catch {
      setOwedTotal(0);
    }
    await refreshFirstWeek();
  }, [refreshFirstWeek, token]);

  const fetchCredits = useCallback(
    async () => {
      if (!token) {
        setBillingStatus(null);
        return;
      }
      try {
        setBillingStatus(await fetchBillingStatus(token));
      } catch {
        setBillingStatus(null);
      }
    },
    [token]
  );

  const fetchNotificationCount = useCallback(async () => {
    const count = await fetchUnreadNotificationCount(token);
    setUnreadNotifications(count);
  }, [token]);

  /**
   * The account set-up nudge for the Needs-you line, read on every visit so a
   * nudge set up elsewhere (Notifications, the account page) leaves Home when
   * it comes back. "Later" on the line quiets it here for a few days; the
   * notification itself stays in Notifications.
   */
  const accountNudgeRequest = useRef(0);
  const fetchAccountSetupNudge = useCallback(async () => {
    const request = ++accountNudgeRequest.current;
    if (!token) {
      setAccountSetupNudge(null);
      return;
    }
    if (await isAccountSetupNudgeSnoozed()) {
      if (request === accountNudgeRequest.current) setAccountSetupNudge(null);
      return;
    }
    const payload = await fetchNotifications(token, 'unread').catch(() => null);
    // A failed read leaves the line as it was.
    if (request !== accountNudgeRequest.current || !payload) return;
    setAccountSetupNudge(
      payload.notifications.find((notification) => notification.type === 'account.needs_setup') ??
        null
    );
  }, [token]);

  /** Friend's EMI: what the reader pays somebody back, for the Needs-you line. */
  const fetchEMIsToPay = useCallback(async () => {
    if (!token || user?.is_guest) {
      setEmiRequests([]);
      return;
    }
    // A failed read leaves the line as it was.
    const requests = await fetchEMIRequests(token).catch(() => null);
    if (requests) setEmiRequests(requests);
  }, [token, user?.is_guest]);

  // A refusal's card steps aside once fresh billing data shows the credits are
  // back — a gifted pass, a purchase, tomorrow's allowance — rather than
  // waiting for the next capture or a restart.
  useEffect(() => {
    if (creditAction?.block && creditBlockLifted(creditAction.block, billingStatus)) {
      setCreditAction(null);
    }
  }, [billingStatus, creditAction]);

  // The gift pop-up waits for the entry sheet, the prompt editor and the plans
  // sheet. Unlike the plans prompt it does not wait for the credit card: that
  // card is often exactly what the gift answers.
  const giftBlockedRef = useRef(false);
  const whatsNewShowingRef = useRef(false);
  giftBlockedRef.current = isEditOpen || isPromptModalOpen || plansPrompt.sheet.visible;
  const giftAnnouncement = useGiftPassAnnouncement({
    token,
    enabled: !user?.is_guest,
    canInterrupt: useCallback(() => !giftBlockedRef.current && !whatsNewShowingRef.current, []),
    onAnnounce: useCallback(() => {
      void fetchCredits();
    }, [fetchCredits]),
  });
  const checkForGift = giftAnnouncement.check;

  // The after-update sheet waits for the same things as the gift, and for the
  // gift itself: two pop-ups at once is one too many.
  const giftShowingRef = useRef(false);
  giftShowingRef.current = giftAnnouncement.gift !== null;
  const whatsNew = useWhatsNewAnnouncement({
    canInterrupt: useCallback(() => !giftBlockedRef.current && !giftShowingRef.current, []),
  });
  const checkForWhatsNew = whatsNew.check;
  whatsNewShowingRef.current = whatsNew.release !== null;

  // Both stand aside while the re-lock is up (SEC-9): passing it is when they
  // get their turn, as a return to the app would have given them.
  useOnAppUnlocked(
    useCallback(() => {
      void checkForGift();
      void checkForWhatsNew();
    }, [checkForGift, checkForWhatsNew])
  );

  // The focus effect below has already run by the time the splash goes, and a
  // launch that stays on Home doesn't focus it again.
  const hasEnteredApp = useAppUpdateStore((state) => state.entered);
  useEffect(() => {
    if (hasEnteredApp) void checkForWhatsNew();
  }, [checkForWhatsNew, hasEnteredApp]);

  // Coming back to the app is when news arrives: a gift given while it was in
  // the background, or credits bought on the web. Focus alone misses it,
  // because Home never lost focus. At most once a minute: the camera, the
  // gallery and permission prompts all leave and re-enter the app too, and a
  // bill scan should not share the connection with three refreshes each time.
  const lastForegroundRefreshRef = useRef(0);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      const now = Date.now();
      if (now - lastForegroundRefreshRef.current < FOREGROUND_REFRESH_INTERVAL_MS) return;
      lastForegroundRefreshRef.current = now;
      void fetchCredits();
      void fetchNotificationCount();
      void checkForGift();
    });
    return () => subscription.remove();
  }, [checkForGift, fetchCredits, fetchNotificationCount]);

  // A gift's push, arriving while the app is open, opens the pop-up straight
  // away. Expo Go has no push, which is why this is imported, not required.
  useEffect(() => {
    if (!token || Constants.appOwnership === 'expo') return;
    let subscription: { remove: () => void } | undefined;
    let cancelled = false;
    void import('expo-notifications')
      .then((Notifications) => {
        if (cancelled) return;
        subscription = Notifications.addNotificationReceivedListener((event) => {
          if (isBillingActionURL(event?.request?.content?.data?.action_url as string | undefined)) {
            void checkForGift();
          }
        });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      subscription?.remove();
    };
  }, [checkForGift, token]);

  const homeInFront = useRef(true);
  useFocusEffect(
    useCallback(() => {
      homeInFront.current = true;
      return () => {
        homeInFront.current = false;
      };
    }, [])
  );

  // Close to a budget: the Saved toast says so, with View. Past it, the red stop.
  const offerBudgetAlert = useBudgetAlert(
    token,
    useCallback((line: string) => {
      const message = `Saved · ${line}`;
      // Gone back to a statement, or to another tab, before the check answered:
      // Home's own toast would play where nobody sees it.
      if (!homeInFront.current) {
        showAppToast({ message, actionLabel: 'View', onAction: () => router.push('/budgets') });
        return;
      }
      setSaveUndoIds([]);
      setBudgetToast(message);
      setSaveConfirmation(message);
    }, [router])
  );
  const openBudgetsFromToast = useCallback(() => {
    setSaveConfirmation(null);
    router.push('/budgets');
  }, [router]);

  /**
   * Whether any budget exists, for "Get started" (P5). Null until known; a
   * failed read counts as none set.
   */
  const [hasBudget, setHasBudget] = useState<boolean | null>(null);
  /**
   * Once a budget exists, or Home has outgrown "Get started", the answer can
   * no longer change what is drawn — so stop asking on every focus.
   */
  const budgetPresenceSettled = useRef(false);
  const fetchBudgetPresence = useCallback(async () => {
    if (!token || budgetPresenceSettled.current) return;
    try {
      const found = (await fetchBudgets(token)).length > 0;
      if (found) budgetPresenceSettled.current = true;
      setHasBudget(found);
    } catch {
      setHasBudget(false);
    }
  }, [token]);
  useEffect(() => {
    budgetPresenceSettled.current = false;
  }, [token]);

  useFocusEffect(
    useCallback(() => {
      if (resumeDraftAfterAccounts.current) {
        resumeDraftAfterAccounts.current = false;
        setIsEditOpen(true);
      }
      // Back from the bills screen (P95–P102): one bill is read by the scan
      // below, as before; several were saved there and only need the toast.
      const billsToast = takeBillsSavedToast();
      if (billsToast) {
        setSaveUndoIds([]);
        setSaveConfirmation(billsToast);
      }
      // Back from a spoken day (P115): its toast can take the save back.
      const dayToast = takeDaySavedToast();
      if (dayToast) {
        setSaveUndoIds(dayToast.undoIds);
        setSaveConfirmation(dayToast.message);
      }
      const singleBill = takeSingleBill();
      if (singleBill) void scanReceiptRef.current?.(singleBill);
      // Coming back to Home refreshes the rows where they are. Swapping them
      // for the loading rows and back built every row again on each return,
      // which cost one long frame; the loading rows are for the first load of
      // a sign-in, when there is nothing to keep on screen.
      void fetchEntries(entriesLoadedFor.current === token);
      void fetchMonthSummary();
      void fetchAccountOptions();
      void fetchSplitOptions();
      void fetchCredits();
      void fetchNotificationCount();
      void fetchBudgetPresence();
      void checkForGift();
      void checkForWhatsNew();
      void isGuestUpgradePromptSnoozed().then(setIsGuestUpgradeSnoozed);
      // These change in Notifications too, behind Home's Needs-you line.
      void isGetStartedDismissed().then(setGetStartedDismissed);
      void fetchAccountSetupNudge();
      void fetchEMIsToPay();
      void firstWeekInboxOfferDone().then(setInboxOfferDone);
      if (token) {
        void syncSubscriptionAutomation(token)
          .then(() => fetchSubscriptionOccurrences(token))
          .then(setAutopayReviews)
          .catch(() => undefined);
      }
    }, [
      checkForGift,
      checkForWhatsNew,
      fetchAccountOptions,
      fetchAccountSetupNudge,
      fetchBudgetPresence,
      fetchCredits,
      fetchEMIsToPay,
      fetchEntries,
      fetchMonthSummary,
      fetchNotificationCount,
      fetchSplitOptions,
      token,
    ])
  );

  useEffect(
    () =>
      subscribeTransactionsChanged(() => {
        void fetchEntries(true);
        // Saving an expense has to move the number at the top of the screen.
        // A strip that still reads yesterday's total after a save is worse
        // than no strip at all.
        void fetchMonthSummary(true);
        // Saves from the trays and the widget move "Log 3 (n/3)" too (B3).
        void refreshFirstWeek();
      }),
    [fetchEntries, fetchMonthSummary, refreshFirstWeek]
  );

  const sections = useMemo(() => groupTransactionsBySection(transactions), [transactions]);
  const hasTransactions = sections.length > 0;
  const startSteps = useMemo(
    () =>
      getStartedSteps({
        hasAccount: accounts.some((account) => account.type !== 'cash'),
        hasBudget: !!hasBudget,
        hasLock: !!user?.has_pin,
        firstWeekLog:
          firstWeek?.step === 'day1' ? { logged: firstWeek.entries, target: firstWeek.target } : null,
      }),
    [accounts, firstWeek, hasBudget, user?.has_pin]
  );
  /**
   * "Get started" belongs to a new Home (P5): it shows until every step is
   * done or a handful of entries say the app is already in use.
   */
  const loggedEntries = Math.max(entryTotal, transactions.length);
  const outgrewGetStarted = loggedEntries >= GET_STARTED_MAX_ENTRIES;
  /**
   * Closed from its card in Notifications, on this device. Null until read, so
   * a closed card never flashes up on launch. Read on every visit to Home (see
   * the focus effect), so closing it there takes Home's line away too.
   */
  const [getStartedDismissed, setGetStartedDismissed] = useState<boolean | null>(null);
  useEffect(() => {
    if (outgrewGetStarted) budgetPresenceSettled.current = true;
  }, [outgrewGetStarted]);
  const showGetStarted =
    !isEntriesLoading &&
    !entriesError &&
    hasBudget !== null &&
    !outgrewGetStarted &&
    getStartedDismissed === false &&
    startSteps.some((step) => !step.done);

  /** A Home with nothing on it yet: the header says welcome. */
  const isBrandNewHome =
    hasLoadedEntries &&
    !isEntriesLoading &&
    !entriesError &&
    entryTotal === 0 &&
    transactions.length === 0;

  /**
   * The guest upgrade ask. It waits for entries because an account is only worth
   * creating once there is something in it to lose — the whole point of letting
   * people in without one.
   */
  const showGuestUpgradePrompt = shouldShowGuestUpgradePrompt({
    isGuest: !!user?.is_guest,
    entryCount: Math.max(entryTotal, transactions.length),
    isSnoozed: isGuestUpgradeSnoozed,
  });

  const startRecording = useCallback(async () => {
    const access = await requestMicAccess({
      get: getRecordingPermissionsAsync,
      request: requestRecordingPermissionsAsync,
    });
    if (access === 'denied') {
      // The system prompt was just answered no; another tap asks again.
      setErrorMessage("Finnri can't hear you without the microphone. Tap the mic to allow it, or type instead.");
      return;
    }
    if (access === 'blocked') {
      // The system will not ask again, so the way back is Settings — the same
      // offer the camera makes for a bill photo.
      setErrorMessage(null);
      const openSettings = await dialog.confirm({
        title: 'Microphone is off for Finnri',
        tone: 'warning',
        iconName: 'microphone-off',
        message:
          Platform.OS === 'ios'
            ? 'Turn on Microphone for Finnri in Settings to log by voice. You can still type or scan a bill.'
            : 'In Settings, open Permissions › Microphone and choose "Allow only while using the app" to log by voice. You can still type or scan a bill.',
        confirmLabel: 'Open Settings',
        cancelLabel: 'Not now',
      });
      if (openSettings) void Linking.openSettings();
      return;
    }
    try {
      setErrorMessage(null);
      setParseFailure(null);
      setRecordedUri(null);
      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
      });
      await audioRecorder.prepareToRecordAsync();
      audioRecorder.record();
      setIsRecording(true);
      haptics.captureStart();
    } catch {
      setErrorMessage("Couldn't start recording. Try again.");
      setIsRecording(false);
    }
  }, [audioRecorder, dialog]);

  /**
   * Stopping sends. There used to be a "Recording ready → Use this" step here,
   * kept for the person who realises they said the wrong thing; but with no
   * playback that step could not show them what they said, and the realisation
   * comes while speaking, not after. That person now has Discard while it
   * records and Cancel on the draft sheet while it reads, and neither costs a
   * credit.
   *
   * A clip too short to hold a sentence is a mis-tap: it is dropped here
   * rather than sent to be charged for nothing.
   */
  const stopRecording = useCallback(async () => {
    if (!isRecording) return;
    try {
      const seconds = audioRecorder.currentTime;
      await audioRecorder.stop();
      if (seconds > 0 && seconds < MIN_RECORDING_SECONDS) {
        setRecordedUri(null);
        setErrorMessage('That was too short to hear. Tap the mic and say what you spent.');
        haptics.captureStop();
        return;
      }
      captureAwaitingSubmit.current = true;
      setRecordedUri(audioRecorder.uri);
      haptics.captureStop();
    } catch {
      setErrorMessage("Couldn't stop recording. Try again.");
    } finally {
      setIsRecording(false);
      try {
        await setAudioModeAsync({ allowsRecording: false });
      } catch {
        // Ignore
      }
    }
  }, [audioRecorder, isRecording]);

  /** Stop listening and keep nothing: nothing is sent, so nothing is charged. */
  const discardRecording = useCallback(async () => {
    if (!isRecording) return;
    try {
      await audioRecorder.stop();
    } catch {
      // The clip is being thrown away; a recorder that will not stop cleanly
      // has nothing worth reporting.
    } finally {
      setIsRecording(false);
      setRecordedUri(null);
      haptics.captureStop();
      try {
        await setAudioModeAsync({ allowsRecording: false });
      } catch {
        // Ignore
      }
    }
  }, [audioRecorder, isRecording]);

  const handleToggleRecording = useCallback(async () => {
    if (isRecording) {
      await stopRecording();
      return;
    }
    // Checked before the microphone opens, not after the clip exists.
    if (blockCaptureWithoutCredits('voice')) return;
    await startRecording();
  }, [blockCaptureWithoutCredits, isRecording, startRecording, stopRecording]);

  /**
   * A widget recording, once the launch has settled (`hooks/use-widget-handoff`,
   * `lib/launch-handoff`). On a launch through the PIN screen the Home under the
   * splash is replaced, along with any read it started, so the recording waits
   * for the Home after the PIN screen.
   */
  const receiveWidgetCapture = useCallback(
    (uri: string) => {
      setErrorMessage(null);
      setParseFailure(null);
      setRecordedUri(uri);
      captureAwaitingSubmit.current = true;
      scrollRef.current?.scrollTo({ y: 0, animated: false });
    },
    [scrollRef]
  );

  /**
   * Tapping the collapsed pill puts the card back and the cursor in it.
   *
   * The card's size is a pure function of scroll offset, so "expand" means
   * scrolling back to the top — there is no second source of truth to keep in
   * step, and a user who then scrolls down again simply collapses it as usual.
   */
  const handleExpandCapture = useCallback(() => {
    scrollRef.current?.scrollTo({ y: 0, animated: true });
    // Focus after the scroll has run, not with it. Opening the text field flips
    // `isCaptureLocked`, which takes the card out of the scroll interpolation
    // and pins it open — do that immediately and the card snaps to full height
    // while the feed is still gliding. Letting the scroll finish first means
    // the expansion is the animation, and the lock only takes over once the
    // card is already where it belongs.
    setTimeout(() => setIsTextInputVisible(true), CAPTURE_EXPAND_MS);
  }, [scrollRef]);

  /**
   * The widget's mic (`captureFile`) and its "Type" button (board R14-Widget,
   * `compose=type`: the capture card, open, with the cursor in it).
   */
  useWidgetHandoff({
    captureFile,
    compose,
    onCapture: receiveWidgetCapture,
    onTyping: handleExpandCapture,
  });

  /** Recording from the pill brings the card back with it, same as expanding. */
  const handlePillMicPress = useCallback(() => {
    scrollRef.current?.scrollTo({ y: 0, animated: true });
    void handleToggleRecording();
  }, [handleToggleRecording, scrollRef]);

  /**
   * Capture stays open while there is something to lose by closing it — mid
   * recording, mid parse, with a finished clip, or with typed text in the
   * field. Collapsing then would scroll away the Process and Clear buttons the
   * user is reaching for.
   *
   * An *empty* text field deliberately does not lock. It did at first, and that
   * made the pill a one-way door: tapping it opened the field, and the card
   * could never collapse again for the rest of the session unless the user
   * found the "I Prefer To Write" toggle. Nothing is lost by collapsing an
   * empty field — it is still open when the card comes back.
   */
  const isCaptureLocked =
    isRecording || isSubmitting || !!recordedUri || inputText.trim().length > 0;

  /** Whether the collapse is worth running at all — see the constant. */
  const isCaptureCollapsible = transactions.length >= MIN_ENTRIES_FOR_COLLAPSE;

  // The block behind the header moves only as far as the card folds, and only
  // when it folds: on the UI thread, off the same scroll offset.
  const captureFolds = isCaptureCollapsible && !isCaptureLocked && !motion.reduced;
  const captureFoldDistance = Math.max(0, captureExpandedHeight - CAPTURE_COLLAPSED_HEIGHT);
  const blockShift = useDerivedValue(() =>
    captureFolds && captureFoldDistance > 0
      ? interpolate(scrollY.value, [0, captureFoldDistance], [0, BLOCK_FOLD_SHIFT], 'clamp')
      : 0
  );
  const blockHeight = Math.max(
    (pinnedTopHeight || PINNED_TOP_GUESS) + BLOCK_BELOW_MONTH,
    BLOCK_MIN_HEIGHT
  );

  useEffect(() => {
    if (!saveConfirmation) return undefined;
    // Both sit at the bottom: this one is newer, so the other steps aside.
    clearAppToast();
    saveConfirmationAnim.stopAnimation();
    saveConfirmationAnim.setValue(0);
    const animation = RNAnimated.sequence([
      RNAnimated.timing(saveConfirmationAnim, {
        toValue: 1,
        duration: motion.duration('base'),
        easing: TOAST_IN_EASING,
        useNativeDriver: true,
      }),
      RNAnimated.delay(
        saveUndoIds.length > 0 || saveConfirmation === budgetToast
          ? SAVE_TOAST_UNDO_DWELL_MS
          : SAVE_TOAST_DWELL_MS
      ),
      RNAnimated.timing(saveConfirmationAnim, {
        toValue: 0,
        duration: motion.exitDuration('base'),
        easing: TOAST_OUT_EASING,
        useNativeDriver: true,
      }),
    ]);
    animation.start(({ finished }) => {
      if (finished) {
        setSaveConfirmation(null);
        setSaveUndoIds([]);
      }
    });
    return () => animation.stop();
    // The Undo ids are set together with the message, never on their own:
    // every setSaveConfirmation(message) sets them too, to [] when the toast
    // has no Undo, so an earlier spoken day's ids never reach a later toast.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [motion, saveConfirmation, saveConfirmationAnim]);

  /** Undo on a spoken day's toast: delete what was just saved (P115). */
  const undoDaySave = useCallback(async () => {
    const ids = saveUndoIds;
    if (!token || ids.length === 0) return;
    setSaveUndoIds([]);
    setSaveConfirmation(null);
    const results = await Promise.allSettled(ids.map((id) => deleteEntry(token, id)));
    const failed = results.filter((result) => result.status === 'rejected').length;
    notifyTransactionsChanged();
    void fetchEntries();
    void fetchMonthSummary();
    if (failed > 0) {
      void dialog.alert({
        title: "Couldn't undo all of it",
        message: `${failed} of ${ids.length} stayed saved. Delete ${failed === 1 ? 'it' : 'them'} from Transactions.`,
        tone: 'error',
      });
      return;
    }
    haptics.removed();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saveUndoIds, token]);

  /**
   * Confirms one autopay charge for Home's card, and says which one it was so
   * the next card coming forward can't look like the same one back (device
   * feedback 8–9 Dec). It throws on failure, so the card can put itself back;
   * the error is said here, once.
   */
  const confirmAutopay = async (item: SubscriptionOccurrence) => {
    if (!token) throw new Error('Please sign in again.');
    try {
      await confirmSubscriptionOccurrence(token, item.id);
    } catch (error) {
      haptics.rejected();
      void dialog.alert({
        title: "Couldn't confirm it",
        message: getFriendlyErrorMessage(error, 'Check your connection and try again.'),
        tone: 'error',
      });
      throw error;
    }
    setAutopayReviews((items) => items.filter((entry) => entry.id !== item.id));
    haptics.saved();
    setSaveUndoIds([]);
    setSaveConfirmation(`${describeAutopayCharge(item).name} confirmed`);
  };

  /**
   * The new-row highlight is a one-shot. Holding the id would re-run the
   * entrance every time the feed re-rendered — on a refetch, a theme change, a
   * tab return — and a row that keeps announcing itself stops meaning anything.
   */
  useEffect(() => {
    if (!newTransactionId) return undefined;
    const timeout = setTimeout(() => setNewTransactionId(null), NEW_ROW_HIGHLIGHT_MS);
    return () => clearTimeout(timeout);
  }, [newTransactionId]);

  const handleClearRecording = useCallback(() => {
    setRecordedUri(null);
    setInputText('');
    setErrorMessage(null);
    setParseFailure(null);
    setCreditAction(null);
    lastPromptText.current = null;
  }, []);

  const handleOpenManualEntry = useCallback(() => {
    setAiReview(null);
    setAiSourceText('');
    setAiInputSource('text');
    pendingSuggestionSetup.current = null;
    setAccountSuggestionHint(null);
    setRefundReceived(null);
    createIdempotencyKey.current = null;
    createSaveProgress.current = {};
    setForm(createBlankForm());
    setModalMode('manual');
    setIsBlankEntry(true);
    setIsEditOpen(true);
  }, [createBlankForm]);

  useEffect(() => {
    if (
      compose !== '1' ||
      !composeKey ||
      consumedStatementComposer.current === composeKey ||
      !token ||
      !composeAccountId ||
      !composeStartDate ||
      !composeEndDate ||
      !composeStatementId
    ) {
      return;
    }

    consumedStatementComposer.current = composeKey;
    let active = true;
    void loadAccounts(token)
      .then((loadedAccounts) => {
        if (!active) return;
        const accountID = Number(composeAccountId);
        const selected = loadedAccounts.find((account) => account.id === accountID);
        if (!selected) {
          throw new Error('The statement card is no longer available.');
        }
        const today = formatApiDate(new Date());
        const clamped = clampDateToStatementCycle(today, composeStartDate, composeEndDate);
        const parsedDate = parseDateLabel(clamped);

        setAccounts(loadedAccounts);
        setAiReview(null);
        setAiSourceText('');
        setAiInputSource('text');
        pendingSuggestionSetup.current = null;
        setAccountSuggestionHint(null);
        setRefundReceived(null);
        createIdempotencyKey.current = null;
        createSaveProgress.current = {};
        setForm({
          ...createBlankForm(),
          mode: 'Credit Card',
          accountId: selected.id,
          account: selected.name,
          date: parsedDate ? formatDateLabel(parsedDate) : clamped,
        });
        setModalMode('manual');
        statementComposerReturnId.current = composeStatementId;
        setIsEditOpen(true);
      })
      .catch((error) => {
        if (!active) return;
        void dialog.alert({
          title: 'Statement not available',
          message: getFriendlyErrorMessage(error, 'Unable to open the transaction form.'),
          tone: 'error',
        });
      });

    return () => {
      active = false;
    };
  }, [
    compose,
    composeAccountId,
    composeEndDate,
    composeKey,
    composeStartDate,
    composeStatementId,
    createBlankForm,
    dialog,
    token,
  ]);

  /**
   * `compose=manual` (with a fresh `composeKey`) opens the plain add form, once
   * per arrival: Get started's "Log 3" step in Notifications lands here, as the
   * same step on Home's own card does. `compose=1` is the statement composer
   * above, which needs its account and cycle.
   */
  useEffect(() => {
    if (compose !== 'manual' || !composeKey || consumedStatementComposer.current === composeKey) {
      return;
    }
    consumedStatementComposer.current = composeKey;
    handleOpenManualEntry();
  }, [compose, composeKey, handleOpenManualEntry]);

  const ensureAccountForEntry = useCallback(
    async (formData: EntryForm) => resolveAccountForEntry(accounts, formData),
    [accounts]
  );

  /**
   * Asks to bring an account's balance in line with the one its receipt
   * printed, and does it on a yes. Runs after the save, so a refusal or a
   * failure here never touches the transaction.
   */
  const offerReceiptBalance = useCallback(
    async (accountId: number, balance: number, question: AppConfirmOptions) => {
      if (!token) return;
      noteSessionQuestion();
      if (!(await dialog.confirm(question))) return;
      try {
        const updated = await setAccountBalance(token, accountId, balance);
        setAccounts((current) =>
          current.map((account) => (account.id === accountId ? updated : account))
        );
      } catch (error) {
        void dialog.alert({
          title: "Couldn't update the balance",
          message: getFriendlyErrorMessage(error, 'Try again from the account screen.'),
          tone: 'error',
        });
      }
    },
    [dialog, token]
  );

  const handleConfirmEntry = useCallback(
    async (formData: EntryForm) => {
      try {
        const resolvedAccount = await ensureAccountForEntry(formData);
        if (!createIdempotencyKey.current) {
          createIdempotencyKey.current = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
        }
        if (!token) {
          throw new Error('Please sign in again before saving this transaction.');
        }
        const budgetNotificationIds =
          formData.type === 'Expense' && token
            ? await fetchUnreadBudgetNotificationIds(token).catch(() => new Set<number>())
            : new Set<number>();

        const refundForSave = modalMode === 'audio' && recordRefund ? refundReceived : null;
        // A plain entry that gets no answer waits on the phone (BL-17), so it
        // is written down before it goes out.
        const queueOwner = canQueueOffline(formData, { refund: refundForSave })
          ? (user?.uuid ?? null)
          : null;
        const idempotencyKey = createIdempotencyKey.current;
        const outcome = await saveOrKeepOnPhone(queueOwner, idempotencyKey, (beforeCreate) =>
          saveNewTransaction({
            token,
            form: formData,
            account: resolvedAccount,
            idempotencyKey,
            source: modalMode === 'audio' ? aiInputSource : 'manual',
            sourceText: modalMode === 'audio' ? aiSourceText : '',
            aiRequestId: modalMode === 'audio' ? aiRequestId : null,
            progress: createSaveProgress.current,
            refund: refundForSave,
            confirmDuplicate: (match) => dialog.confirm(describeLikelyDuplicate(match)),
            beforeCreate,
          })
        );
        if (outcome.kept) {
          // No answer: it may be saved already, so it is only ever sent again
          // unchanged. The form closes as after a save.
          createIdempotencyKey.current = null;
          createSaveProgress.current = {};
          setForm(createBlankForm());
          setAiSourceText('');
          pendingSuggestionSetup.current = null;
          setAccountSuggestionHint(null);
          setRefundReceived(null);
          setIsEditOpen(false);
          receiptBalance.current = null;
          setSaveUndoIds([]);
          setSaveConfirmation('Saved on this phone · will send when online');
          setNewTransactionId(null);
          void noteOfflineSaveKept();
          return;
        }
        const { entry: createdEntry, convertedToEMI } = outcome.result;
        if (convertedToEMI) {
          setTransactions((current) =>
            current.filter((transaction) => transaction.id !== String(createdEntry.id))
          );
          // A spoken day's Undo must not ride on this toast (it would delete
          // that day's entries, not this one).
          setSaveUndoIds([]);
          setSaveConfirmation('EMI plan created');
          setNewTransactionId(null);
        } else {
          const createdTransaction = mapEntryToTransaction(createdEntry);
          setTransactions((current) => [
            createdTransaction,
            ...current.filter((transaction) => transaction.id !== createdTransaction.id),
          ]);
          setSaveUndoIds([]);
          setSaveConfirmation(
            saveConfirmationLabel({
              subscriptionEnabled: formData.subscriptionEnabled,
              recordsRefund: modalMode === 'audio' && recordRefund && Boolean(refundReceived),
              type: formData.type,
              billingInterval: formData.subscriptionBillingInterval,
            })
          );
          setNewTransactionId(createdTransaction.id);
        }

        createIdempotencyKey.current = null;
        createSaveProgress.current = {};
        setForm(createBlankForm());
        setAiSourceText('');
        pendingSuggestionSetup.current = null;
        setAccountSuggestionHint(null);
        setRefundReceived(null);
        setIsEditOpen(false);
        notifyTransactionsChanged();
        const printedBalance = modalMode === 'audio' ? receiptBalance.current : null;
        receiptBalance.current = null;
        const balanceQuestion = describeReceiptBalanceUpdate(resolvedAccount, printedBalance, {
          type: createdEntry.type ?? formData.type,
          amount: Number(createdEntry.amount),
        });
        if (balanceQuestion && resolvedAccount && printedBalance != null) {
          void offerReceiptBalance(resolvedAccount.id, printedBalance, balanceQuestion);
        }
        void (async () => {
          if (formData.type === 'Expense' && !convertedToEMI) {
            await offerBudgetAlert(budgetNotificationIds);
            void fetchNotificationCount();
          }
          // The moment Finnri AI just did something useful is the one moment a
          // plans prompt reads as help rather than a toll — see usePlansPrompt.
          // After the budget check, so a stop there is known about.
          if (modalMode === 'audio') considerPlansPrompt();
        })();
        void fetchSplitOptions();
        // The connection is good: send anything still waiting.
        void flushOfflineQueue();
        if (statementComposerReturnId.current) {
          statementComposerReturnId.current = null;
          router.back();
        }
      } catch (error) {
        const saveError =
          error instanceof Error
            ? error
            : new Error('Unable to save your entry. Please try again.');
        throw saveError;
      }
    },
    [
      aiInputSource,
      aiRequestId,
      aiSourceText,
      considerPlansPrompt,
      createBlankForm,
      dialog,
      ensureAccountForEntry,
      fetchSplitOptions,
      flushOfflineQueue,
      modalMode,
      offerReceiptBalance,
      noteOfflineSaveKept,
      recordRefund,
      refundReceived,
      router,
      offerBudgetAlert,
      fetchNotificationCount,
      token,
      user?.uuid,
    ]
  );

  const handleDiscardOfflineSave = useCallback(
    async (idempotencyKey: string) => {
      const confirmed = await dialog.confirm({
        title: 'Discard this save?',
        message: "It won't be saved. If it already reached Finnri, that transaction stays.",
        confirmLabel: 'Discard',
        cancelLabel: 'Keep',
        tone: 'danger',
      });
      if (!confirmed) return;
      const result = await discardOfflineSave(idempotencyKey);
      if (result === 'offline') {
        void dialog.alert({
          title: "Couldn't reach Finnri",
          message: 'A waiting save can only be discarded online, so it is never saved by accident later. Try again when you are connected.',
          tone: 'error',
        });
      } else if (result === 'already_saved') {
        void dialog.alert({
          title: 'It was already saved',
          message: 'Finnri had this one after all. You can find it in your transactions and delete it there.',
          tone: 'info',
        });
      }
    },
    [dialog, discardOfflineSave]
  );

  /**
   * Out of credits, or over today's limit: the credit card on Home owns that
   * message. True when it took the error, so the caller shows nothing else.
   */
  const showCreditParseError = useCallback(
    (error: unknown, kind: CaptureKind): boolean => {
      const creditAction = creditActionForParseError(error, {
        isGuestUser: !!user?.is_guest,
        kind,
        dailyCreditsUsed: billingStatus?.credits.daily_credits_used,
        dailyLimit: billingStatus?.credits.daily_limit,
      });
      if (creditAction) {
        const required =
          (error instanceof ParseApiError ? error.requiredCredits : undefined) ??
          captureCreditsFor(billingStatus, kind);
        setCreditAction({ ...creditAction, block: creditBlockFor(billingStatus, required) });
        if (!user?.is_guest) void offerPlansForBlockedAI(creditAction.reason);
        void fetchCredits();
        return true;
      }
      return false;
    },
    [
      billingStatus,
      fetchCredits,
      offerPlansForBlockedAI,
      user?.is_guest,
    ]
  );

  /**
   * Fill the review sheet from a capture draft. Text, voice and receipt scans
   * all land here, so a draft reads the same whichever way it arrived.
   */
  const applyParsedDraft = useCallback(
    (
      data: ParseResponse,
      fallbackText: string,
      inputSource: 'voice' | 'text' | 'receipt',
      attachment?: string
    ) => {
      setAiRequestId(data.ai_request_id ?? null);
      setAiSourceText(data.source_text ?? fallbackText);
      receiptBalance.current = inputSource === 'receipt' ? (data.balance_after ?? null) : null;
      setAiInputSource(inputSource);
      pendingSuggestionSetup.current = null;
      setRefundReceived(
        data.refund_received && data.refund_received.amount > 0 ? data.refund_received : null
      );
      setRecordRefund(true);
      setAccountSuggestionHint({
        mode: data.mode,
        accountHint: data.account_hint,
        cardNetwork: data.card_network,
      });
      const splitDraft = resolveSplitDraft(data, splitFriends, splitGroups);
      const hintedAccount = accountForParsedDraft(data, accounts);
      setAiReview(buildAiReview(data, fallbackText, inputSource, splitDraft, smartSorting));
      // The form was filled when the capture box opened; a draft with no time
      // of its own is from now, when it was sent and read, not from then
      // ("Cake" saved at 12:38 was stamped 12:31, 24 Nov retest).
      const readAt = formatTime(new Date());
      setForm((prev) =>
        applyParsedDraftToForm(readAt ? { ...prev, time: readAt } : prev, data, {
          fallbackText,
          attachment,
          smartSorting,
          splitDraft,
          hintedAccount,
        })
      );
    },
    [accounts, smartSorting, splitFriends, splitGroups]
  );

  /**
   * Bumped whenever the capture sheet closes, so a receipt read that lands
   * after the user walked away is dropped instead of reopening nothing or
   * throwing an error dialog over Home.
   */
  const receiptScanId = useRef(0);
  const isEditOpenRef = useRef(isEditOpen);
  isEditOpenRef.current = isEditOpen;

  /**
   * The bill-scan path: a photo, from Home or from the add sheet, becomes the
   * same AI draft a typed or spoken capture does. The sheet shows "Reading"
   * while the photo is read, then the draft, or manual entry with the photo
   * still attached as the receipt if no total could be read.
   */
  const scanReceipt = useCallback(
    async (uri: string) => {
      if (isSubmitting) return;
      if (blockCaptureWithoutCredits('receipt')) {
        // The credit card lives on Home, behind the sheet.
        setIsEditOpen(false);
        return;
      }
      if (!isEditOpenRef.current) {
        // Started from Home: nothing is on screen to carry over, so the draft
        // lands on a blank entry rather than on whatever was last open.
        pendingSuggestionSetup.current = null;
        setAccountSuggestionHint(null);
        setRefundReceived(null);
        setForm(createBlankForm());
      }
      setIsSubmitting(true);
      setErrorMessage(null);
      setParseFailure(null);
      setCreditAction(null);
      setAiSourceText('');
      setAiInputSource('text');
      setAiReview({ inputSource: 'receipt' });
      setIsBlankEntry(false);
      setModalMode('audio');
      setIsParsing(true);
      setIsEditOpen(true);
      const scanId = ++receiptScanId.current;
      const abandoned = () => scanId !== receiptScanId.current;
      try {
        const data = await parseReceiptDraft({ token, uri });
        void fetchCredits();
        if (abandoned()) return;
        createIdempotencyKey.current = null;
        createSaveProgress.current = {};
        applyParsedDraft(data, 'Receipt photo', 'receipt', uri);
      } catch (error) {
        void fetchCredits();
        if (abandoned()) return;
        if (showCreditParseError(error, 'receipt')) {
          setIsEditOpen(false);
          return;
        }
        setModalMode('manual');
        setAiReview(null);
        setForm((prev) => ({ ...prev, attachment: uri }));
        const failure = describeReceiptScanFailure(error);
        void dialog.alert({ title: failure.title, message: failure.message, tone: 'error' });
      } finally {
        setIsParsing(false);
        setIsSubmitting(false);
      }
    },
    [
      applyParsedDraft,
      blockCaptureWithoutCredits,
      createBlankForm,
      dialog,
      fetchCredits,
      isSubmitting,
      showCreditParseError,
      token,
    ]
  );

  scanReceiptRef.current = scanReceipt;

  /** "Scan a bill" asks camera or gallery first; the chooser lives here, on Home. */
  const [isReceiptSourceOpen, setIsReceiptSourceOpen] = useState(false);

  const openReceiptScan = useCallback(() => {
    // No point taking a photo that cannot be paid for: say so before the
    // camera opens, and before the photo is chosen.
    if (blockCaptureWithoutCredits('receipt')) {
      setIsEditOpen(false);
      return;
    }
    setIsReceiptSourceOpen(true);
  }, [blockCaptureWithoutCredits]);

  const chooseReceiptSource = useCallback(
    async (source: ReceiptPhotoSource) => {
      setIsReceiptSourceOpen(false);
      // iOS will not present the picker while the chooser is still fading out.
      if (Platform.OS === 'ios') await new Promise((resolve) => setTimeout(resolve, 350));
      // From Home, a scan can take several bills (P95). From inside the entry
      // sheet it fills the one entry that is open, so it stays a single photo.
      const several = !isEditOpenRef.current;
      const pick = several
        ? await pickReceiptPhotos(source, MAX_BILLS_PER_BATCH)
        : await pickReceiptPhoto(source).then((single) =>
            single.status === 'picked' ? { status: 'picked' as const, uris: [single.uri] } : single
          );
      if (pick.status === 'picked') {
        if (!several || (source === 'library' && pick.uris.length === 1)) {
          void scanReceipt(pick.uris[0]);
          return;
        }
        putBillPhotos({ uris: pick.uris, origin: source });
        router.push('/bills');
        return;
      }
      if (pick.status === 'camera-denied') {
        if (pick.canAskAgain) return;
        const openSettings = await dialog.confirm({
          title: 'Camera is off for Finnri',
          tone: 'warning',
          iconName: 'camera-off',
          message:
            'Turn on camera access in Settings to photograph a bill, or choose a photo instead.',
          confirmLabel: 'Open Settings',
          cancelLabel: 'Not now',
        });
        if (openSettings) void Linking.openSettings();
        return;
      }
      if (pick.status === 'failed') {
        void dialog.alert({
          title: 'That photo did not open',
          message: 'Try again, or pick a different photo of the bill.',
          tone: 'error',
        });
      }
    },
    [dialog, router, scanReceipt]
  );

  // Android may stop Finnri while the camera is open on a phone short of
  // memory. The photo survives in the picker; read it once on the way back.
  const checkedPendingReceipt = useRef(false);
  useEffect(() => {
    if (Platform.OS !== 'android' || !token || checkedPendingReceipt.current) return;
    checkedPendingReceipt.current = true;
    const owner = useAuthStore.getState().user?.uuid;
    void Promise.all([
      takePendingReceiptPhoto(),
      loadBillBatch(Date.now(), owner),
      loadDayBatch(Date.now(), owner),
    ]).then(([uri, batch, day]) => {
      // A multi-bill scan was open (P95): the photo, if any, is its next bill,
      // and the screen reopens where it was.
      if (batch) {
        if (uri && batch.phase === 'pick') putBillPhotos({ uris: [uri], origin: 'camera' });
        router.push('/bills');
        return;
      }
      if (uri) {
        void scanReceipt(uri);
        return;
      }
      // A spoken day was being checked when Android stopped Finnri — often
      // while the person looked up an amount in another app. Its read is
      // paid for, so it reopens rather than vanishing.
      if (day) router.push('/batch');
    });
  }, [router, scanReceipt, token]);

  const submitPrompt = useCallback(
    async (overrideText?: string) => {
      if (isSubmitting) return;
      const trimmed = (overrideText ?? inputText).trim();
      // A re-asked suggestion is text, so any pending recording is not part of it.
      const audioUri = overrideText ? null : recordedUri;
      if (!trimmed && !audioUri) {
        setErrorMessage('Type or say what you spent first.');
        return;
      }
      // The same gate as the microphone, for the typed and quick-prompt paths
      // that never touch it. Typed text wins over a recording, as below.
      const kind: CaptureKind = trimmed ? 'text' : 'voice';
      if (blockCaptureWithoutCredits(kind)) return;
      setIsSubmitting(true);
      setErrorMessage(null);
      setParseFailure(null);
      setCreditAction(null);
      lastPromptText.current = overrideText ? trimmed : null;
      // The phrase is known before the request goes out, so the sheet can show it
      // from the first frame — during the wait it is the only thing on screen
      // saying *which* capture is being read. The rest of the review metadata
      // arrives with the parse.
      setAiSourceText(trimmed);
      setAiInputSource(audioUri ? 'voice' : 'text');
      setAiReview({
        sourceText: trimmed,
        inputSource: audioUri ? 'voice' : 'text',
      });
      setIsParsing(true);
      setModalMode('audio');
      setIsEditOpen(true);
      const controller = new AbortController();
      parseAbort.current = controller;
      try {
        let audio:
          | {
              file: File;
              name: string;
            }
          | undefined;
        if (trimmed) {
          audio = undefined;
        } else if (audioUri) {
          const extension = audioUri.split('.').pop();
          const fileName = `recording.${extension ?? 'm4a'}`;
          audio = {
            file: new File(audioUri),
            name: fileName,
          };
        }
        const result = await parseEntryDraft({
          token,
          hintText: trimmed,
          audio,
          signal: controller.signal,
          // This app can show a whole spoken day (P103).
          multi: true,
        });
        void fetchCredits();
        // Cancelled as the answer landed: the person has already moved on, so
        // it is tidied up exactly like a Cancel that beat the answer.
        if (controller.signal.aborted) throw new Error('Read cancelled');
        createIdempotencyKey.current = null;
        createSaveProgress.current = {};

        // The question direction. Typed or spoken, the server decides whether
        // it was a question — a guess here once kept "Paid 200 to Ramesh?"
        // from ever being saved. An answer is not a transaction and must never
        // reach the form: the sheet goes back down and Ask Finnri opens with
        // the answer already in it (cleaner screens, C5), so it is not asked
        // (and paid for) twice.
        if (isParseAnswer(result)) {
          setIsEditOpen(false);
          setAiReview(null);
          pendingSuggestionSetup.current = null;
          setAccountSuggestionHint(null);
          setRefundReceived(null);
          setInputText('');
          setRecordedUri(null);
          haptics.saved();
          putAskHandoff({ question: result.source_text ?? trimmed, answer: result.answer });
          router.push('/ask');
          return;
        }

        // Several transactions in one prompt (P103): the day tray takes them.
        // A batch the reader trimmed to one is just that draft, in the sheet.
        if (isParseBatch(result) && result.items.length > 1) {
          setIsEditOpen(false);
          setAiReview(null);
          setInputText('');
          setRecordedUri(null);
          putDayBatch({ batch: result, inputSource: audioUri ? 'voice' : 'text' });
          haptics.select();
          router.push('/batch');
          return;
        }

        const data: ParseResponse = isParseBatch(result)
          ? { ...result.items[0], credits_charged: result.credits_charged, ai_request_id: result.ai_request_id }
          : result;
        applyParsedDraft(data, trimmed, audioUri ? 'voice' : 'text');
        setInputText('');
        setRecordedUri(null);
      } catch (error) {
        // The sheet came up before the request went out, so a failure has to take
        // it back down — the credit card and the error banner both live on Home,
        // behind it.
        setIsEditOpen(false);
        // Cancelled on purpose. Not a failure: no card, and the server gave the
        // credits back. A recording goes (they cancelled to say it again); a
        // typed sentence stays in the field to be fixed.
        if (controller.signal.aborted) {
          void fetchCredits();
          setAiReview(null);
          setRecordedUri(null);
          lastPromptText.current = null;
          return;
        }
        if (showCreditParseError(error, kind)) return;
        const failure = describeParseFailure(error);
        // Nothing was heard, so the clip isn't worth keeping for a retry.
        if (failure.code === 'empty_transcript') setRecordedUri(null);
        setParseFailure(failure);
      } finally {
        if (parseAbort.current === controller) parseAbort.current = null;
        setIsParsing(false);
        setIsSubmitting(false);
      }
    },
    [
      applyParsedDraft,
      blockCaptureWithoutCredits,
      fetchCredits,
      inputText,
      isSubmitting,
      recordedUri,
      router,
      showCreditParseError,
      token,
    ]
  );

  /**
   * Send a handed-over recording without waiting to be asked.
   *
   * The button that produces it says **Stop and review**, and until this existed
   * it stopped and showed nothing: the audio arrived, attached itself to the
   * capture card, and sat there. Someone who spoke a transaction into the widget
   * got dropped on Home with no sign anything had happened, which reads as the
   * feature being broken rather than waiting.
   *
   * In-app recording takes the same path since stopping the mic now sends:
   * `stopRecording` raises the same flag.
   *
   * It waits for the app to be in front. The widget's recorder can start a
   * fresh MainActivity in a process that is still alive, and React renders
   * Home before Android resumes that activity. Sent then, the review sheet
   * opened while React Native had no current activity, so Android never showed
   * it: the card said "Reading your recording…", the draft landed in a sheet
   * nobody could see, and Home looked as if nothing had happened.
   */
  useEffect(() => {
    if (!captureAwaitingSubmit.current || !recordedUri) return;
    const send = () => {
      // Once only: if the read fails the recording stays, and this listener
      // with it, so a later return to the app must not send it again.
      if (!captureAwaitingSubmit.current) return;
      captureAwaitingSubmit.current = false;
      void submitPrompt();
    };
    if (AppState.currentState === 'active') {
      send();
      return;
    }
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') send();
    });
    return () => subscription.remove();
  }, [recordedUri, submitPrompt]);

  const handleSubmitPrompt = useCallback(() => submitPrompt(), [submitPrompt]);

  /**
   * Re-send exactly what failed. A quick prompt never reached the input field,
   * so it is replayed from the ref; a typed sentence and a recording are both
   * still where they were left, and `submitPrompt` picks whichever is there.
   */
  const handleRetryPrompt = useCallback(() => {
    void submitPrompt(lastPromptText.current ?? undefined);
  }, [submitPrompt]);

  /**
   * An example lands in the field rather than being sent. Someone whose
   * sentence was just rejected should get to read the replacement — and edit
   * the amount to their own — before it costs another credit.
   */
  const handleUseExample = useCallback((example: string) => {
    setParseFailure(null);
    setRecordedUri(null);
    setInputText(example);
    setIsTextInputVisible(true);
  }, []);

  const handleAddManuallyAfterFailure = useCallback(() => {
    setParseFailure(null);
    // Typing it in replaces the recording; leaving it would bring back a
    // "not sent" clip on Home once the sheet closes.
    setRecordedUri(null);
    handleOpenManualEntry();
  }, [handleOpenManualEntry]);

  /** Stops the read under way; the catch in `submitPrompt` tidies up. */
  const cancelParse = useCallback(() => {
    parseAbort.current?.abort();
  }, []);

  /**
   * Home's one "Needs you" line (cleaner screens, C4): what each prompt card
   * used to say, as items, most pressing first. See `lib/needs-you`.
   */
  const smsWaiting = useSmsWaitingCount();
  const pushPermission = usePushPermission();
  const updateOffer = useAppUpdateStore((state) => state.offer);
  const updateDownload = useAppUpdateStore((state) => state.download);
  const startAppUpdate = useAppUpdateStore((state) => state.startUpdate);
  const restartForUpdate = useAppUpdateStore((state) => state.restart);
  const dismissAppUpdate = useAppUpdateStore((state) => state.dismiss);
  const firstWeekPrompt = firstWeekCard(firstWeek, isStealthMode);
  const emisToPay = useMemo(() => emisDueNow(emiRequests), [emiRequests]);
  const needsYouItems = useMemo(() => {
    const updateName =
      updateOffer.kind === 'card' && updateOffer.release?.versionName
        ? `Finnri ${updateOffer.release.versionName}`
        : null;
    const updatePhase =
      updateDownload.phase === 'downloaded'
        ? ('downloaded' as const)
        : updateDownload.phase === 'downloading'
          ? ('downloading' as const)
          : ('ready' as const);
    return buildNeedsYouItems({
      emiDue: emisToPay.map((due) => ({
        dueId: due.dueId,
        label: due.label,
        owner: due.owner,
        detail: due.detail,
        amount: isStealthMode ? MASKED_AMOUNT : formatMoney(due.amount),
        ...(isStealthMode ? { amountSpoken: MASKED_AMOUNT_SPOKEN } : null),
      })),
      autopay: autopayReviews.map((item) => {
        const charge = describeAutopayCharge(item, isStealthMode);
        return {
          id: item.id,
          name: charge.name,
          amount: charge.plainAmountLabel,
          // Never the mask's characters to a screen reader.
          ...(isStealthMode ? { amountSpoken: charge.amountSpoken } : null),
        };
      }),
      smsCount: smsWaiting,
      firstWeekTitle: firstWeekPrompt?.title ?? null,
      smsOffer: !inboxOfferDone,
      guestEntryCount: showGuestUpgradePrompt ? loggedEntries : null,
      update:
        updateOffer.kind === 'card'
          ? {
              phase: updatePhase,
              title:
                updatePhase === 'downloaded'
                  ? `${updateName ?? 'A new Finnri'} is downloaded`
                  : updatePhase === 'downloading'
                    ? `Downloading ${updateName ?? 'a new Finnri'}`
                    : `${updateName ?? 'A new Finnri'} is ready`,
            }
          : null,
      accountTitle: accountSetupNudge?.title ?? null,
      // As the card was: after the first save, while Home is still new, and
      // only while the phone can still ask.
      pushOff:
        hasLoadedEntries &&
        !entriesError &&
        loggedEntries >= 1 &&
        !outgrewGetStarted &&
        pushPermission.permission === 'can_ask',
      getStarted:
        showGetStarted && loggedEntries > 0
          ? { done: startSteps.filter((step) => step.done).length, total: startSteps.length }
          : null,
    });
  }, [
    accountSetupNudge,
    autopayReviews,
    emisToPay,
    entriesError,
    firstWeekPrompt?.title,
    hasLoadedEntries,
    inboxOfferDone,
    isStealthMode,
    loggedEntries,
    outgrewGetStarted,
    pushPermission.permission,
    showGetStarted,
    showGuestUpgradePrompt,
    smsWaiting,
    startSteps,
    updateDownload.phase,
    updateOffer,
  ]);

  const openGetStartedStep = (step: GetStartedStep) => {
    if (step.key === 'log') {
      track('first_week_step_tapped', 'day1');
      handleOpenManualEntry();
    } else if (step.key === 'accounts') router.push('/accounts/manage');
    else if (step.key === 'budget') router.push('/budgets');
    else router.push('/security');
  };

  const [isNeedsYouBusy, setIsNeedsYouBusy] = useState(false);
  /** The top item's one step, done from Home. Everything else is behind the bell. */
  const handleNeedsYouAction = async (item: NeedsYouItem) => {
    switch (item.kind) {
      case 'emi_due': {
        const due = emisToPay.find((entry) => `emi_due:${entry.dueId}` === item.key);
        if (!due) return;
        router.push({
          pathname: '/split/emi-requests/[id]',
          params: { id: String(due.requestId), due: String(due.dueId) },
        });
        return;
      }
      case 'autopay': {
        const charge = autopayReviews.find((entry) => `autopay:${entry.id}` === item.key);
        if (!charge || isNeedsYouBusy) return;
        setIsNeedsYouBusy(true);
        // A failure is said by `confirmAutopay`; the line stays as it was.
        await confirmAutopay(charge).catch(() => undefined);
        setIsNeedsYouBusy(false);
        return;
      }
      case 'sms':
        router.push({ pathname: '/sms-inbox', params: { from: 'home' } });
        return;
      case 'first_week':
        track('first_week_step_tapped', firstWeek?.step);
        router.push('/first-week');
        return;
      case 'sms_offer':
        // Offered once: taken here, it is done for good, as on its card.
        setInboxOfferDone(true);
        void markFirstWeekInboxOfferDone();
        router.push({ pathname: '/sms-inbox', params: { from: 'first_week' } });
        return;
      case 'guest':
        router.push('/auth?mode=link');
        return;
      case 'update':
        if (updateDownload.phase === 'downloaded') restartForUpdate();
        else void startAppUpdate();
        return;
      case 'account': {
        const accountID = accountSetupNudge?.action_url?.match(/^\/accounts\/(\d+)$/)?.[1];
        if (!accountSetupNudge || !accountID || !token) {
          router.push('/notifications');
          return;
        }
        void markNotificationRead(token, accountSetupNudge.id).catch(() => undefined);
        setAccountSetupNudge(null);
        router.push({ pathname: '/accounts/[id]', params: { id: accountID } });
        return;
      }
      case 'push':
        void pushPermission.turnOn();
        return;
      case 'get_started': {
        const next = startSteps.find((step) => !step.done);
        if (next) openGetStartedStep(next);
        return;
      }
    }
  };

  /** "Later" on the line: the update and the account set-up nudge offer it, as their cards do. */
  const handleNeedsYouLater = (item: NeedsYouItem) => {
    if (item.kind === 'update') {
      // Three days, for this version only: the card's "Hide for now".
      void dismissAppUpdate();
      return;
    }
    if (item.kind !== 'account') return;
    // A focus read still in flight would bring the line back this visit.
    accountNudgeRequest.current += 1;
    void snoozeAccountSetupNudge();
    setAccountSetupNudge(null);
  };

  const renderRecentActivity = () => (
    <HomeRecentActivity
      isEntriesLoading={isEntriesLoading}
      entriesError={entriesError}
      hasTransactions={hasTransactions}
      transactions={transactions}
      newTransactionId={newTransactionId}
      isStealthMode={isStealthMode}
      onAddFirstEntry={hasLoadedEntries && loggedEntries === 0 ? handleOpenManualEntry : undefined}
      onRetry={() => {
        void fetchEntries();
        void fetchMonthSummary();
      }}
    />
  );
  return (
    <Screen>
      <View className="flex-1">
        {/* The scroll view's frame never changes, so the feed always moves 1:1
          with the finger while the block pinned over it collapses. Its top
          padding is the pinned block's expanded height, which is measured
          rather than guessed — the capture card is a different height while
          recording, while a draft is in hand, and with the text field open. */}
        <Animated.ScrollView
          ref={scrollRef}
          onScroll={onScroll}
          scrollEventThrottle={16}
          showsVerticalScrollIndicator={false}
          onLayout={(event) => setViewportHeight(Math.round(event.nativeEvent.layout.height))}
          contentContainerStyle={{
            // Every card below can be the first feed item. Keep the breathing
            // room on the container instead of relying on a previous sibling's
            // bottom margin (the low-credit card exposed that assumption).
            paddingTop: pinnedTopHeight + captureExpandedHeight + FEED_GAP,
            // The bottom bar floats over the page: the last row scrolls clear of it.
            paddingBottom: keyboardInset > 0 ? keyboardInset + 24 : tabBarSpace,
            // The card shrinks one pixel per pixel scrolled, so it needs a
            // scroll range of exactly its collapse distance to finish. A feed
            // that runs out before then leaves the card stranded halfway with
            // nowhere left to scroll. Asking for a content height of one
            // viewport plus that distance is the smallest guarantee that the
            // pill can always fully form — and costs nothing on a long feed,
            // which already exceeds it.
            ...(isCaptureCollapsible && viewportHeight > 0
              ? {
                  minHeight: viewportHeight + captureExpandedHeight - CAPTURE_COLLAPSED_HEIGHT,
                }
              : null),
          }}>
          {/* Kept on the phone and not sent yet: about the save just made, so
              it stays a card of its own (rule 4's exception). */}
          <OfflineQueueCard
            items={offlineQueue}
            isSending={isSendingOfflineQueue}
            onSendNow={() => void flushOfflineQueue()}
            onDiscard={(item) => void handleDiscardOfflineSave(item.idempotencyKey)}
            onRetry={(item) => void retryFailedOfflineSave(item.idempotencyKey)}
            hideAmounts={isStealthMode}
          />

          <QuickPrompts
            key={`quick-prompts-${quickPromptKey}`}
            onSelect={handleQuickPromptSelect}
            onAdd={handleAddPrompt}
            onLongPress={handleLongPressPrompt}
            hideAmounts={isStealthMode}
            accounts={accounts}
          />

          {/* One line for everything that asks for something (cleaner
              screens, C4). The cards themselves are in Notifications. */}
          <NeedsYouLine
            items={needsYouItems}
            busy={isNeedsYouBusy}
            onOpen={() => router.push('/notifications')}
            onAction={(item) => void handleNeedsYouAction(item)}
            onLater={handleNeedsYouLater}
          />

          {/* Full only on an empty Home, where it is the only thing to do.
              Once anything is logged it is an item on the line above. */}
          {showGetStarted && loggedEntries === 0 ? (
            <GetStartedCard steps={startSteps} onOpen={openGetStartedStep} />
          ) : null}

          {parseFailure && (
            <ParseErrorCard
              failure={parseFailure}
              onRetry={handleRetryPrompt}
              onDismiss={recordedUri ? handleClearRecording : () => setParseFailure(null)}
              onUseExample={handleUseExample}
              onAddManually={handleAddManuallyAfterFailure}
              isRetrying={isSubmitting}
              keptRecording={Boolean(recordedUri)}
              style={{ marginHorizontal: 16, marginBottom: 12 }}
            />
          )}

          {errorMessage && (
            <ErrorBanner
              message={errorMessage}
              style={{ marginHorizontal: 16, marginBottom: 12 }}
            />
          )}

          {renderRecentActivity()}
        </Animated.ScrollView>
      </View>

      {/* The tinted block, over the feed and under what is pinned: rows that
          scroll up go behind it, and the header, the month and the top of the
          capture card sit on it. Straight inside the screen so it reaches up
          under the status bar. */}
      <TintedBlock line height={blockHeight} scrollY={blockShift} />

      {/* Pinned above the feed: identity, the month, and capture. The month
          staying put is the point of W2 — a figure you have to hunt for is not
          a reason to open the app. Friends-owe and the goal are chips under it
          now, so nothing else is pinned (cleaner screens, C2). Nothing here
          has a background: the block shows through, and below it the capture
          card floats over the feed. */}
      <View pointerEvents="box-none" style={{ position: 'absolute', top: insets.top, left: 0, right: 0 }}>
        {/* Kept as a real view, so a touch on the block's empty part stops
            here instead of reaching a row the block is hiding. */}
        <View
          collapsable={false}
          onLayout={(event) => setPinnedTopHeight(Math.round(event.nativeEvent.layout.height))}>
          <HomeHeader
            welcome={isBrandNewHome}
            unreadCount={unreadNotifications}
            hasNews={whatsNew.notesWaiting}
            onNotificationsPress={() => router.push('/notifications')}
            onAskPress={() => router.push('/ask' as never)}
          />

          <MonthStrip
            dashboard={monthDashboard}
            loading={isMonthLoading}
            hideAmounts={isStealthMode}
            onPress={() =>
              router.push({ pathname: '/(tabs)/insight', params: { period: 'this_month' } })
            }
            owedAmount={owedTotal}
            onOwedPress={() => router.push('/(tabs)/split')}
          />
        </View>

        <CollapsibleCapture
          scrollY={scrollY}
          onExpand={handleExpandCapture}
          onMicPress={handlePillMicPress}
          onAddPress={handleOpenManualEntry}
          onScanPress={openReceiptScan}
          isRecording={isRecording}
          locked={isCaptureLocked || !isCaptureCollapsible}
          onExpandedHeightChange={setCaptureExpandedHeight}>
          <VoiceInputCard
            recorder={audioRecorder}
            onMicPress={handleToggleRecording}
            onMicLongPress={() => router.push('/ask' as never)}
            isRecording={isRecording}
            hasRecording={!!recordedUri}
            inputText={inputText}
            onChangeText={setInputText}
            onProcess={handleSubmitPrompt}
            onClear={handleClearRecording}
            onDiscardRecording={() => void discardRecording()}
            onCancelProcessing={cancelParse}
            hasFailed={Boolean(parseFailure)}
            isProcessing={isSubmitting}
            isTextInputVisible={isTextInputVisible}
            onToggleTextInput={() => setIsTextInputVisible((current) => !current)}
            onScanBill={openReceiptScan}
            onAddManually={handleOpenManualEntry}
            creditBlock={captureCreditBlock}
            creditNote={captureCreditNote}
          />
        </CollapsibleCapture>
      </View>

      {saveConfirmation && (
        <SaveConfirmationToast
          // Bill and Speak-your-day toasts carry totals ("3 bills saved ·
          // ₹1,240"); stealth mode hides them like every other figure here.
          message={maskAmountsInText(saveConfirmation, isStealthMode)}
          anim={saveConfirmationAnim}
          // Above the floating tab bar, where the app's other toasts sit.
          bottom={tabBarSpace}
          {...(saveUndoIds.length > 0
            ? { actionLabel: 'Undo', onAction: () => void undoDaySave() }
            : saveConfirmation === budgetToast
              ? { actionLabel: 'View', onAction: openBudgetsFromToast }
              : null)}
        />
      )}

      <TransactionFormModal
        visible={isEditOpen}
        onClose={() => {
          // Closed while it was still reading: that is the Cancel. The read is
          // stopped and its credits come back.
          parseAbort.current?.abort();
          setIsEditOpen(false);
          setIsBlankEntry(false);
          receiptScanId.current += 1;
          pendingSuggestionSetup.current = null;
          setAccountSuggestionHint(null);
          setRefundReceived(null);
          if (statementComposerReturnId.current) {
            statementComposerReturnId.current = null;
            router.back();
          }
        }}
        initialData={form}
        onSave={handleConfirmEntry}
        mode={modalMode}
        startOnLastPayment={isBlankEntry && modalMode === 'manual'}
        onRequestReceiptScan={openReceiptScan}
        isParsing={isParsing}
        aiReview={aiReview}
        accounts={accounts}
        splitFriends={splitFriends}
        splitGroups={splitGroups}
        recentEntries={transactions}
        authToken={token}
        accountSuggestion={accountSuggestion}
        refundReceived={refundReceived}
        recordRefund={recordRefund}
        onRecordRefundChange={setRecordRefund}
        accountMatches={accountMatches}
        newAccountSuggestion={newAccountSuggestion}
        onSetupSuggestedAccount={(suggestion) => {
          pendingSuggestionSetup.current = {
            type: suggestion.type,
            count: accounts.filter(
              (account) => normalizeAccountType(account.type) === suggestion.type
            ).length,
          };
          resumeDraftAfterAccounts.current = true;
          setIsEditOpen(false);
          router.push({
            pathname: '/accounts/manage',
            params: {
              type: suggestion.type,
              name: suggestion.name,
              provider: suggestion.provider ?? '',
              identifier: suggestion.identifier ?? '',
              color: suggestion.color,
            },
          });
        }}
        onAutoCreateSuggestedAccount={async (suggestion) => {
          if (!token) throw new Error('Please sign in again before creating an account.');
          const base = getAutoAccountPayloadForPaymentMode(form.mode);
          if (!base) throw new Error(`Could not create an account for ${form.mode}.`);
          const saved = await saveAccount(token, {
            ...base,
            name: suggestion.name || base.name,
            color: suggestion.color || base.color,
            provider: suggestion.provider ?? base.provider,
            identifier: suggestion.identifier ?? base.identifier,
            auto_created: true,
          });
          setAccounts((current) => [
            saved,
            ...current.filter((account) => account.id !== saved.id),
          ]);
          setAccountSuggestionHint(null);
          setRefundReceived(null);
          return saved;
        }}
        onDraftChange={setForm}
        onManageAccounts={(suggestion) => {
          resumeDraftAfterAccounts.current = true;
          setIsEditOpen(false);
          router.push({
            pathname: '/money',
            params: {
              segment: 'accounts',
              ...(suggestion
                ? {
                    type: suggestion.type,
                    name: suggestion.name,
                    provider: suggestion.provider ?? '',
                    identifier: suggestion.identifier ?? '',
                    color: suggestion.color,
                  }
                : {}),
            },
          });
        }}
      />
      <ReceiptSourceSheet
        visible={isReceiptSourceOpen}
        multiple={!isEditOpen}
        onChoose={(source) => void chooseReceiptSource(source)}
        onClose={() => setIsReceiptSourceOpen(false)}
      />
      <PlansOfferSheet {...plansPrompt.sheet} />
      <WhatsNewSheet
        release={whatsNew.release}
        onSeeAll={() => {
          const version = whatsNew.release?.versionCode;
          whatsNew.close();
          router.push({ pathname: '/whats-new', params: version ? { version: String(version) } : {} });
        }}
        onClose={() => {
          whatsNew.close();
          void checkForGift();
        }}
      />
      <GiftPassModal
        visible={giftAnnouncement.gift !== null}
        title={giftAnnouncement.gift?.title ?? ''}
        body={giftAnnouncement.gift?.body ?? ''}
        onSeePass={() => {
          void giftAnnouncement.close().then(fetchNotificationCount);
          router.push('/billing');
        }}
        onClose={() => {
          void giftAnnouncement.close().then(fetchNotificationCount);
        }}
      />
      <TransactionFormModal
        visible={isPromptModalOpen}
        onClose={() => setIsPromptModalOpen(false)}
        initialData={getInitialPromptData()}
        onSave={handleSavePrompt}
        onDelete={editingPrompt ? handleDeletePrompt : undefined}
        isEdit={!!editingPrompt}
        mode="quick-prompt"
        accounts={accounts}
        onManageAccounts={() => {
          setIsPromptModalOpen(false);
          router.push({ pathname: '/money', params: { segment: 'accounts' } });
        }}
      />
    </Screen>
  );
}
