import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AppState,
  Dimensions,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import * as DocumentPicker from 'expo-document-picker';

import { ThemedText } from '@/components/themed-text';
import { PressableView } from '@/components/ui/PressableView';
import { Button, PrimaryButton } from '@/components/ui/Button';
import { FormDisclosure } from '@/components/ui/FormDisclosure';
import { CheckTag, LabelRow } from '@/components/ui/LabelRow';
import { Segments } from '@/components/ui/Segments';
import { SheetCloseButton } from '@/components/ui/SheetCloseButton';
import { useDatePicker } from '@/components/ui/DatePickerProvider';
import { Shimmer } from '@/components/ui/Shimmer';
import { useMotion } from '@/hooks/use-motion';
import { useKeyboardInset } from '@/hooks/use-keyboard-inset';
import { useBottomInset } from '@/hooks/use-bottom-inset';
import { ThemedDeleteDialog } from '@/components/ui/ThemedConfirmDialog';
import { useThemeTokens } from '@/hooks/use-theme-tokens';
import { CURRENCY_SYMBOL, DEFAULT_CURRENCY } from '@/constants/Currency';
import { getFriendlyErrorMessage } from '@/lib/api-error';
import { useEntitlementGate } from '@/hooks/use-entitlement-gate';
import { UpgradeSheet } from '@/components/billing/UpgradeSheet';
import type { Account, AccountSuggestion } from '@/lib/accounts';
import {
  accountSuggestionFitsPayment,
  getAccountsForPaymentMode,
  getAutoAccountPayloadForPaymentMode,
  getPreferredAccountForPaymentMode,
  normalizeAccountType,
  paymentModeForAccountType,
} from '@/lib/accounts';
import { HapticSwitch } from '@/components/ui/HapticSwitch';
import { calculateEMI, type EMICalculation } from '@/lib/emi';
import { formatTime, parseTimeOfDay } from '@/lib/datetime';
import { haptics } from '@/lib/haptics';
import {
  formatMoney,
  roundToPaise,
  toAmount,
  toAmountInputValue,
  toKeypadValue,
} from '@/lib/money';
import { isEqualSplit } from '@/lib/split-preferences';
import { ATTACHMENT_PICKER_TYPES } from '@/lib/uploads';
import type { SplitFriend, SplitGroup } from '@/lib/splits';
import type { EMIPlan } from '@/lib/emi-plans';
import type { BillingInterval, Subscription } from '@/lib/subscriptions';
import { formatDateLabel, parseDateLabel } from '@/lib/transactions';
import {
  DEFAULT_CATEGORY,
  categoryOptionsFor,
  categoryVisual,
  defaultCategoryForType,
  resolveCategory,
} from '@/lib/categories';
import { categoryTypeOf, useUserCategories } from '@/lib/user-categories';
import { useAuthStore } from '@/hooks/use-auth-store';
import { buildQuickFills, type QuickFill } from '@/lib/quick-fills';
import { inferTransactionCategory } from '@/lib/transaction-category';
import { lastPaymentFor, rememberLastPayment, type LastPayment } from '@/lib/last-payment';
import { SaveStopped, goalsApplyTo, isSavingsForm } from '@/lib/transaction-composer';
import { describePaymentPick, type PaymentSuggestion } from '@/lib/payment-rules';
import { notePaymentCorrection } from '@/lib/payment-rule-offer';
import { useOptionalAppDialog } from '@/components/ui/AppDialogProvider';
import { KeyboardAvoidingScreen } from '@/components/ui/KeyboardAvoidingScreen';
import { useScrollRevealController } from '@/components/ui/RevealScrollView';
import { usePaymentSuggestion } from './usePaymentSuggestion';
import {
  DEFAULT_PAYMENT_MODE,
  PAYMENT_MODES,
  paymentModeVisual,
  usualModeForCategory,
} from '@/lib/payment-modes';
import {
  buildDraftReviewPlan,
  type DraftFieldKey,
  type DraftReviewPlan,
} from '@/lib/ai-draft-review';
import type { Transaction } from '@/types/transaction';
import { AmountDisplay, AmountKeypad, hasEnteredAmount } from './AmountKeypad';
import { TransactionCategoryPicker } from './TransactionCategoryPicker';
import { TransactionDateSheet } from './TransactionDateSheets';
import { TransactionDraftSource, TransactionDraftStatus } from './TransactionDraftHeader';
import { TransactionEmiFields } from './TransactionEmiFields';
import { TransactionPaymentPicker } from './TransactionPaymentPicker';
import { TransactionReceiptField } from './TransactionReceiptField';
import { TransactionRefundFields } from './TransactionRefundFields';
import { TransactionSubscriptionFields } from './TransactionSubscriptionFields';
import { TransactionTagPicker, tagIcon } from './TransactionTagPicker';
import { EventPickerSheet } from '@/components/events/EventPickerSheet';
import { GoalPickerSheet } from '@/components/goals/GoalPickerSheet';
import { SAVINGS_CATEGORY, SAVINGS_TAG, goalLabel, useGoals } from '@/lib/goals';
import { eventLabel, useEvents } from '@/lib/events';
import {
  shareFromPercent,
  TransactionSplitFields,
  type TransactionSplitShareMode,
} from './TransactionSplitFields';

export type SplitParticipantForm = {
  friendId: number | null;
  friendName: string;
  shareAmount: string;
  /**
   * The percentage as typed, when the user is working in percentages.
   *
   * `shareAmount` is what gets saved — a split is money owed, not a ratio — but
   * it cannot be the only thing stored. A percentage is meaningless until the
   * total exists, and deriving the field from the amount on every keystroke
   * meant that with no amount yet entered, every digit typed round-tripped
   * through `share = 0` and came back as an empty field. The intent is kept
   * here, and turns into money as soon as there is a total to take it from.
   *
   * Undefined means the share was set as an amount, and the amount leads.
   */
  sharePercent?: string;
  direction: 'friend_owes_user' | 'user_owes_friend';
};

export type EMILink =
  | { kind: 'plan'; plan: EMIPlan; onOpen: () => void }
  | { kind: 'recurring'; subscription: Subscription };

export type EntryForm = {
  title: string;
  time: string;
  amount: string;
  type: string;
  mode: string;
  category: string;
  date: string;
  notes: string;
  tag: string;
  currency: string;
  accountId: number | null;
  account: string;
  merchant: string;
  /**
   * The event (occasion) this expense belongs to. `undefined` means the form
   * never knew it — a surface that does not show the field — and the save
   * leaves it alone; `null` takes the entry out of its event.
   */
  eventId?: number | null;
  /**
   * The savings goal this set-aside, take-out or investment counts towards.
   * `undefined` like `eventId`: the save leaves it alone.
   */
  goalId?: number | null;
  /**
   * The purpose the entry was saved with, when editing. Only read to tell a
   * set-aside or take-out (`savings`) from the rest; see `entryPurposeType`.
   */
  purposeType?: string | null;
  attachment: string | null;
  splitEnabled: boolean;
  splitGroupId: number | null;
  splitGroupName: string;
  splitParticipants: SplitParticipantForm[];
  /**
   * Split equally with everybody in `splitGroupId`, including people who join
   * later; the server works out the shares, so `splitParticipants` is unused.
   * Only the split screen sets it, for a group its owner is alone in.
   */
  splitWithGroup?: boolean;
  refundableAmount: string;
  refundExpectedOn: string;
  refundReminderEnabled: boolean;
  emiTenureMonths: string;
  emiRatePct: string;
  /** Loan EMIs only: how many payments the loan has, and how many are done. */
  emiTotalInstalments: string;
  emiPaidInstalments: string;
  subscriptionEnabled: boolean;
  subscriptionName: string;
  subscriptionMerchant: string;
  subscriptionCategory: string;
  subscriptionAmount: string;
  subscriptionBillingInterval: BillingInterval | '';
  subscriptionNextDueDate: string;
  subscriptionReminderDays: string;
  subscriptionCancelBeforeDue: boolean;
  subscriptionCancelOnDate: string;
  subscriptionAutopay: boolean;
  subscriptionNotes: string;
};

export type AiReviewMetadata = {
  confidence?: Record<string, number>;
  needsConfirmation?: Record<string, boolean>;
  missingFields?: string[];
  clarifications?: string[];
  smartSortingDisabled?: boolean;
  /**
   * The phrase the draft was built from. Shown at the top of the review sheet
   * so the user can see what the AI actually heard before judging what it made
   * of it — a wrong amount is usually a misheard word, not a bad guess.
   */
  sourceText?: string;
  inputSource?: 'voice' | 'text' | 'receipt';
  /** Whether the draft's mode was read or only defaulted; see ParseDraft.mode_source. */
  modeSource?: 'read' | 'default';
  /** The bill or sentence named the account ("HDFC card"); never replaced by a habit. */
  accountNamed?: boolean;
};

interface TransactionFormModalProps {
  visible: boolean;
  onClose: () => void;
  initialData?: Partial<EntryForm>;
  onSave: (data: EntryForm) => Promise<void>;
  onDelete?: () => Promise<void>;
  isEdit?: boolean;
  /**
   * Edit only: what this EMI-tagged entry is already tied to. A card EMI has a
   * plan with a schedule; a bank EMI may already repeat as an auto-debit.
   */
  emiLink?: EMILink | null;
  mode?: 'audio' | 'manual' | 'quick-prompt';
  /** Replaces the sheet's title, for a new entry that is not a blank one. */
  heading?: string;
  /**
   * Offers "Scan a bill" on a new manual entry. The parent asks camera or
   * gallery, reads the photo and drives this sheet into draft review.
   */
  onRequestReceiptScan?: () => void;
  /**
   * A blank new entry: start it on the payment method the last new entry was
   * saved with instead of the form's default (P9). Quick prompts, repeats and
   * drafts bring their own method and leave this off.
   */
  startOnLastPayment?: boolean;
  /**
   * The sheet is open but the parse has not landed yet. The draft area renders
   * placeholders shaped like the fields that are coming; everything else — the
   * header, the spoken phrase, the footer — is real, because all of it is known
   * before the request goes out.
   */
  isParsing?: boolean;
  aiReview?: AiReviewMetadata | null;
  accounts?: Account[];
  splitFriends?: SplitFriend[];
  splitGroups?: SplitGroup[];
  onManageAccounts?: (suggestion?: AccountSuggestion) => void;
  accountSuggestion?: AccountSuggestion | null;
  /** A refund the user said already came back, to record as its own income. */
  refundReceived?: { amount: number; date?: string | null } | null;
  recordRefund?: boolean;
  onRecordRefundChange?: (value: boolean) => void;
  /** Saved accounts the AI's account hint could mean, best first. */
  accountMatches?: Account[];
  /** What "it's a new one" sets up, ignoring the saved accounts. */
  newAccountSuggestion?: AccountSuggestion | null;
  onSetupSuggestedAccount?: (suggestion: AccountSuggestion) => void;
  onAutoCreateSuggestedAccount?: (suggestion: AccountSuggestion) => Promise<Account>;
  onDraftChange?: (data: EntryForm) => void;
  /**
   * The caller keeps every edit as it is made (through `onDraftChange`), as
   * the capture trays do with a row. Closing then loses nothing, so no way
   * out asks "Discard?", and this names a second button under Save that just
   * goes back with the changes kept, to save later with the rest.
   */
  keepDraftLabel?: string;
  initialFocus?: 'category' | 'account';
  categorySuggestions?: string[];
  /**
   * Recent entries, newest first. Only read to build the quick-fill chip row
   * above the keypad, so it is safe to leave out anywhere the amount-first
   * path does not run.
   */
  recentEntries?: Transaction[];
  /** Used only for the server-authoritative EMI schedule preview. */
  authToken?: string | null;
  /** Split owns allocation only; transaction fields and validation stay here. */
  splitContext?: {
    fields: React.ReactNode;
    overlay?: React.ReactNode;
    onBack?: () => void;
    personalPayment: boolean;
  };
}

const emptyAccounts: Account[] = [];
const emptySplitFriends: SplitFriend[] = [];
const emptySplitGroups: SplitGroup[] = [];
const emptyRecentEntries: Transaction[] = [];

const requiredFields = ['title', 'amount', 'type', 'mode', 'category', 'date'] as const;

/**
 * What to say when a required field is empty — one sentence that says what to
 * do, rather than "Please provide Transaction Title." The old line read the
 * field's label back in title case, which named the problem in the form's own
 * jargon and left the fix to the reader.
 */
const missingFieldMessages: Record<(typeof requiredFields)[number], string> = {
  title: 'Add a title so you can spot this later.',
  amount: 'Enter an amount.',
  type: 'Choose expense or income.',
  mode: 'Choose how you paid.',
  category: 'Choose a category.',
  date: 'Pick a date.',
};

/** One row says how and from where (P6): "Paid with" out, "Received in" in. */
const getPaymentLanguage = (entryType: string) =>
  entryType === 'Income' ? { label: 'Received in' } : { label: 'Paid with' };

/**
 * The value the "Paid with" row shows: the method, then the account it paid
 * from. Cash needs no "· Cash Account" after it.
 */
export const paymentRowValue = (mode: string, account: string, showAccount: boolean) =>
  showAccount && account && mode !== 'Cash' ? `${mode} · ${account}` : mode;

const nextMonthClamped = (value: string) => {
  const purchased = parseDateLabel(value);
  if (!purchased) return '';
  const targetYear =
    purchased.getMonth() === 11 ? purchased.getFullYear() + 1 : purchased.getFullYear();
  const targetMonth = (purchased.getMonth() + 1) % 12;
  const lastDay = new Date(targetYear, targetMonth + 1, 0).getDate();
  return formatDateLabel(new Date(targetYear, targetMonth, Math.min(purchased.getDate(), lastDay)));
};

/**
 * The next monthly debit for an EMI that was paid on `value`: the same day of
 * the month, and strictly after today.
 *
 * "A month after the entry" is wrong for an entry dated in the past — logging
 * last month's EMI would schedule a debit that is already overdue, and the
 * server would then create a catch-up entry for every month in between. The day
 * of the month is re-derived from the entry each step, so a 31st does not drift
 * to the 28th for good after one February.
 */
const nextMonthlyAfterToday = (value: string, now = new Date()) => {
  const base = parseDateLabel(value);
  if (!base) return null;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  for (let step = 1; step <= 600; step++) {
    const lastDay = new Date(base.getFullYear(), base.getMonth() + step + 1, 0).getDate();
    const candidate = new Date(
      base.getFullYear(),
      base.getMonth() + step,
      Math.min(base.getDate(), lastDay)
    );
    if (candidate > today) return candidate;
  }
  return null;
};

const splitParticipantDivisor = (participantCount: number) => participantCount + 1;

const equalShareAmount = (amount: number, participantCount: number) => {
  if (!Number.isFinite(amount) || amount <= 0 || participantCount <= 0) return '';
  return toAmountInputValue(amount / splitParticipantDivisor(participantCount));
};

/**
 * Whether the friends' shares and the payer's remainder are an equal split of
 * `amount`. An edit opens on "Equally" when they are, so a new total divides
 * again instead of landing whole on the payer's share.
 */
const isEvenSplit = (amount: string, participants: SplitParticipantForm[]) => {
  if (participants.length === 0) return false;
  const total = roundToPaise(amount);
  const shares = participants.map((participant) => roundToPaise(participant.shareAmount || 0));
  const yours = roundToPaise(total - shares.reduce((sum, share) => sum + share, 0));
  return isEqualSplit(total, [yours, ...shares]);
};

/** An edit of a split that was saved equally, with the payer among the people. */
const opensAsEqualSplit = (form: EntryForm) =>
  form.splitEnabled &&
  !form.splitWithGroup &&
  form.splitParticipants.every(
    (participant) => !participant.direction || participant.direction === 'friend_owes_user'
  ) &&
  isEvenSplit(form.amount, form.splitParticipants);

/**
 * The equal-split percentage, which — unlike the equal-split *amount* — can
 * always be worked out. That is the whole reason "Split equally" now has
 * something to do before an amount is typed.
 */
const equalSharePercent = (participantCount: number) => {
  if (participantCount <= 0) return '';
  const percent = 100 / splitParticipantDivisor(participantCount);
  return String(Math.round(percent * 100) / 100);
};


/**
 * Blank falls back to Misc; a legacy name resolves to its canonical form.
 *
 * The second half matters because a caller can still seed `Food`, and the
 * amount-first path now *shows* the category on a chip and saves it as the
 * title when none was typed — so a legacy label stops being invisible.
 * An unrecognised value is a custom category and is passed through untouched.
 */
const normalizeCategoryValue = (category?: string | null, type?: string | null) => {
  const trimmed = category?.trim();
  if (!trimmed) {
    return defaultCategoryForType(type);
  }
  return resolveCategory(trimmed, type) ?? trimmed;
};

const normalizeDateValue = (date?: string | null) => {
  const trimmed = date?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : formatDateLabel(new Date());
};

const mergeCategoryOptions = (category: string, type: string, custom: readonly string[]) =>
  categoryOptionsFor(normalizeCategoryValue(category, type), type, custom);

const formatApiDate = (value: Date) => {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, '0');
  const day = String(value.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

/** How far the sheet nudges when Save refuses. Two out-and-backs, per the spec. */
const SHAKE_OFFSET = 6;

/**
 * What the draft is about to look like: the amount, the title and the card of
 * fields, drawn where they will land, so the parse result fills the space it
 * was already occupying instead of shoving the sheet around — and so a wait
 * of a few seconds reads as work in progress, not as a sheet that failed to
 * fill.
 */
const DRAFT_SKELETON_ROWS = ['Category', 'Paid with', 'Date'];
const DRAFT_SKELETON_WIDTHS = ['54%', '40%', '64%', '48%'] as const;

function DraftSkeleton() {
  const { colors } = useThemeTokens();
  return (
    <View testID="draft-skeleton" accessibilityLabel="Reading your entry" style={formStyles.skeleton}>
      <View style={formStyles.skeletonAmount}>
        <Shimmer width={140} height={44} radius={12} index={0} />
      </View>
      <View style={[formStyles.titleField, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Shimmer width="46%" height={16} radius={8} index={1} />
      </View>
      <View style={[formStyles.fieldsCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
        {DRAFT_SKELETON_ROWS.map((label, row) => (
          <View
            key={label}
            style={[
              formStyles.skeletonRow,
              row > 0 && { borderTopWidth: 1, borderTopColor: colors.border },
            ]}>
            <ThemedText tone="muted" style={formStyles.skeletonLabel}>
              {label}
            </ThemedText>
            <Shimmer width={DRAFT_SKELETON_WIDTHS[row]} height={14} radius={7} index={row + 2} />
          </View>
        ))}
      </View>
    </View>
  );
}

/** "5 Oct" for a date chip; the stored label when it does not parse. */
const shortDateLabel = (label: string) =>
  parseDateLabel(label)?.toLocaleString('en-GB', { day: 'numeric', month: 'short' }) ?? label;

/** The entry's date with its stored time of day, for the date sheet to start from. */
const entryDateTime = (date: string, time: string) => {
  const day = parseDateLabel(date) ?? new Date();
  const clock = parseTimeOfDay(time);
  return clock
    ? new Date(day.getFullYear(), day.getMonth(), day.getDate(), clock.hours, clock.minutes)
    : day;
};

/** Long enough for a themed dialog's window to give focus back to the sheet. */
const DIALOG_CLOSE_MS = 350;

const tagCards: Partial<Record<string, string>> = {
  Refundable: 'refund',
  EMI: 'emi',
  Subscription: 'subscription',
};

export function TransactionFormModal({
  visible,
  onClose,
  initialData,
  onSave,
  onDelete,
  isEdit,
  emiLink = null,
  mode = 'manual',
  heading,
  onRequestReceiptScan,
  startOnLastPayment = false,
  isParsing = false,
  aiReview,
  accounts = emptyAccounts,
  splitFriends = emptySplitFriends,
  splitGroups = emptySplitGroups,
  onManageAccounts,
  accountSuggestion = null,
  refundReceived = null,
  recordRefund = true,
  onRecordRefundChange,
  accountMatches = [],
  newAccountSuggestion = null,
  onSetupSuggestedAccount,
  onAutoCreateSuggestedAccount,
  onDraftChange,
  keepDraftLabel,
  initialFocus,
  categorySuggestions = [],
  recentEntries = emptyRecentEntries,
  authToken,
  splitContext,
}: TransactionFormModalProps) {
  const personalPayment = splitContext?.personalPayment ?? true;
  const themeTokens = useThemeTokens();
  const theme = themeTokens.colors;
  const accent = theme.accent;

  /**
   * Compact entry: title, amount and transaction type stay visible, with each
   * optional field offered as an "add" chip until it is wanted.
   *
   * Only new manual entries take this path. An AI draft is a review, not a
   * capture — the amount already exists and the job is checking it (W7 owns
   * that screen). Editing an existing entry is the same argument. Quick-prompt
   * creation is a form for a shortcut, not a transaction.
   */
  const fastEntry = mode === 'manual' && !isEdit;
  /**
   * Whether the category follows the title ("E rickshaw" is Transport) and the
   * mode follows the category. Wider than `fastEntry`: a new quick prompt has
   * the full layout but is still a blank form being filled in, and it used to
   * keep whatever category it opened on — every new prompt was Food & Drinks.
   * Editing anything saved keeps what was saved.
   */
  const followsTitle = !isEdit && (mode === 'manual' || mode === 'quick-prompt');

  /**
   * The AI draft review: the same sheet, but ranked by how sure the parser
   * was, with what it guessed at the top and what it is confident about folded
   * into a line. Only a fresh draft takes it — editing a saved entry has no
   * confidence to rank by, and a manual entry has no AI in it at all.
   */
  const draftReview = mode === 'audio' && !isEdit;

  const { height: SCREEN_HEIGHT } = Dimensions.get('window');
  const motion = useMotion();
  /**
   * The latest `initialData`, for the two places that deliberately re-seed.
   * Kept as a ref rather than a dependency for the reason spelled out on
   * `seedForm`: making it one would reset in-progress edits on every parent
   * render.
   */
  const initialDataRef = useRef(initialData);
  initialDataRef.current = initialData;
  const startOnLastPaymentRef = useRef(startOnLastPayment);
  startOnLastPaymentRef.current = startOnLastPayment && !isEdit;
  /**
   * The remembered method the sheet opened on, so its row can say "· last
   * used" until it is changed (P9).
   */
  const [paymentFromMemory, setPaymentFromMemory] = useState<LastPayment | null>(null);
  const panelAnim = useSharedValue(SCREEN_HEIGHT);
  const backdropAnim = useSharedValue(0);
  /** Horizontal nudge for the validation shake. */
  const shakeAnim = useSharedValue(0);
  const [showModal, setShowModal] = useState(visible);

  /**
   * Puts the panel back where an open sheet belongs.
   *
   * Reported from a device: after a bill photo was picked, the review sheet
   * came back stuck part-way up the screen and could be neither closed nor
   * dragged, so the draft (and its credits) had to be thrown away. The slide
   * is a Reanimated timing on the UI thread, and the camera or photo picker
   * pauses the app around it; the slide could stop where it was. So every
   * moment that can end such a pause re-settles the panel: the window being
   * shown, the app becoming active again, the slide's own expected end, and
   * the draft landing. Each is a no-op on a sheet that is already in place.
   */
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const settlePanel = useCallback(() => {
    if (!visibleRef.current) return;
    panelAnim.value = withTiming(0, motion.enter('sheet'));
    backdropAnim.value = withTiming(1, motion.enter('base'));
  }, [backdropAnim, motion, panelAnim]);

  /**
   * The close slide's end, taken back to JS. Hides the modal only if the sheet
   * is still meant to be closed: a close slide that finishes after the sheet
   * was opened again must not take it down.
   *
   * Reported from a device (9 Dec): a sheet mounts closed and runs its close
   * slide; Fix it opened it 0.2s later, yet that first slide still reported
   * `finished` 1.3s after it began, and its callback hid the sheet that was
   * by then on screen. The detail stayed with no edit form.
   */
  const hideIfStillClosed = useCallback(() => {
    if (!visibleRef.current) {
      setShowModal(false);
      return;
    }
    // Open after all: make sure the panel is where an open sheet belongs, so
    // a stale slide can never leave an invisible sheet holding the screen.
    settlePanel();
  }, [settlePanel]);

  useEffect(() => {
    if (!showModal) return;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') settlePanel();
    });
    return () => subscription.remove();
  }, [settlePanel, showModal]);

  /**
   * A sheet Android never put on screen gets built again.
   *
   * React Native's Android modal makes its dialog once and calls `show()` only
   * if there is a current activity at that moment. Between one MainActivity
   * going and the next resuming there is none — which is exactly when a voice
   * capture from the widget lands — and the dialog then exists but never
   * appears, for as long as the sheet stays open. Reported from a device: the
   * read finished into a sheet nobody could see. A new key makes a new native
   * modal, and by the time the app is active again there is an activity to
   * show it on. `onShow` marks the sheet as up; until it fires, coming back to
   * the foreground or a second's wait retries it, at most twice.
   */
  const [modalKey, setModalKey] = useState(0);
  const modalShownRef = useRef(false);
  const modalRetriesRef = useRef(0);
  const handleModalShow = useCallback(() => {
    modalShownRef.current = true;
    settlePanel();
  }, [settlePanel]);
  useEffect(() => {
    if (showModal) return;
    modalShownRef.current = false;
    modalRetriesRef.current = 0;
  }, [showModal]);
  useEffect(() => {
    if (Platform.OS !== 'android' || !showModal) return;
    const retry = () => {
      if (modalShownRef.current || !visibleRef.current || modalRetriesRef.current >= 2) return;
      modalRetriesRef.current += 1;
      setModalKey((key) => key + 1);
    };
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') retry();
    });
    const timer = setTimeout(() => {
      if (AppState.currentState === 'active') retry();
    }, 1000);
    return () => {
      subscription.remove();
      clearTimeout(timer);
    };
  }, [modalKey, showModal]);
  // iOS's KeyboardAvoidingView already reserves the keyboard. Android modal
  // windows are not reliably resized, so their inset belongs at the end of the
  // scroll content—not inside the mid-list split section.
  const keyboardInset = useKeyboardInset(showModal && Platform.OS === 'android');
  // Save is pinned to the bottom of a modal that draws under the nav bar.
  const footerBottom = useBottomInset(16);
  const resolveEntryFormAccount = useCallback(
    (nextForm: EntryForm): EntryForm => {
      if (!personalPayment) return { ...nextForm, accountId: null, account: '' };
      const preferredAccount = getPreferredAccountForPaymentMode(accounts, nextForm.mode);
      if (nextForm.accountId !== null) {
        const selectedAccount = accounts.find((account) => account.id === nextForm.accountId);
        const isCompatible = getAccountsForPaymentMode(accounts, nextForm.mode).some(
          (account) => account.id === nextForm.accountId
        );
        if (selectedAccount && isCompatible) {
          if ((nextForm.account ?? '').trim().length === 0) {
            return { ...nextForm, account: selectedAccount.name };
          }
          return nextForm;
        }
      }
      if (preferredAccount) {
        return { ...nextForm, accountId: preferredAccount.id, account: preferredAccount.name };
      }
      return { ...nextForm, accountId: null, account: '' };
    },
    [accounts, personalPayment]
  );

  const [form, setForm] = useState<EntryForm>(() =>
    resolveEntryFormAccount({
      title: '',
      amount: '',
      type: 'Expense',
      mode: 'Cash',
      category: DEFAULT_CATEGORY,
      date: formatDateLabel(new Date()),
      time: formatTime(new Date()) ?? '',
      notes: '',
      tag: 'General',
      currency: DEFAULT_CURRENCY,
      accountId: null,
      account: '',
      merchant: '',
      attachment: null,
      splitEnabled: false,
      splitGroupId: null,
      splitGroupName: '',
      splitParticipants: [],
      refundableAmount: '',
      refundExpectedOn: '',
      refundReminderEnabled: true,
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
      ...initialData,
    })
  );

  /**
   * More details, opened or closed by hand since the sheet opened; `null`
   * until then, when it follows whether anything under it holds a value — a
   * value hidden behind a fold would read as a value lost.
   */
  const [moreDetailsToggled, setMoreDetailsToggled] = useState<boolean | null>(null);
  const [isTagPickerVisible, setIsTagPickerVisible] = useState(false);
  const [isEventPickerVisible, setIsEventPickerVisible] = useState(false);
  const [isGoalPickerVisible, setIsGoalPickerVisible] = useState(false);
  const [isSubscriptionOptionsOpen, setIsSubscriptionOptionsOpen] = useState(false);
  const [isTitleFocused, setIsTitleFocused] = useState(false);
  /**
   * Any system keyboard, not only the title's. The optional fields can now sit
   * on the capture screen itself, and each of them — a note, a merchant, a
   * friend's share — brings the system keyboard up over the keypad. The title
   * flag alone could only stand the pad down for the title.
   */
  const [isSystemKeyboardUp, setIsSystemKeyboardUp] = useState(false);
  const titleInputRef = useRef<TextInput>(null);
  const reveal = useScrollRevealController({ bottomInset: keyboardInset });
  const refundAmountInputRef = useRef<TextInput>(null);
  /** Set while the refund is the whole payment, so it follows amount corrections. */
  const refundIsFullRef = useRef(false);
  /** Save waits on the full-refund question; a second tap must not ask, or save, again. */
  const askingFullRefundRef = useRef(false);
  /** Set when the split switch is turned on; the card's next layout scrolls to it. */
  // Explicit picker/quick-fill choices take precedence over title hints.
  const categoryChosenRef = useRef(false);
  /** The same for the mode and account: once the user picks either, it stays. */
  const modeChosenRef = useRef(false);
  /** What the form opened on, for when a category stops implying a mode. */
  const seededModeRef = useRef<string>(DEFAULT_PAYMENT_MODE);
  /**
   * Payment rules and habits ("fuel" → the SBI BPCL card) fill in how a new
   * expense was paid while nobody has said: not the user in this sheet
   * (`paymentTouchedRef`), not the caller or the bill (`paymentLockedRef`).
   * `paymentSeedRef` is what the form opened on, to go back to when the title
   * stops matching; `autoPick` is the account picked and why, for the line
   * under "Paid from".
   */
  const paymentTouchedRef = useRef(false);
  const paymentLockedRef = useRef(false);
  const paymentSeedRef = useRef<Pick<EntryForm, 'mode' | 'accountId' | 'account'> | null>(null);
  /** The same seed as state, for render: the account suggestion is judged against it. */
  const [suggestionPaymentSeed, setSuggestionPaymentSeed] = useState<Pick<
    EntryForm,
    'mode' | 'accountId'
  > | null>(null);
  const [autoPick, setAutoPick] = useState<{
    suggestion: PaymentSuggestion;
    accountId: number;
    accountName: string;
  } | null>(null);
  const autoPickRef = useRef(autoPick);
  autoPickRef.current = autoPick;
  const aiReviewRef = useRef(aiReview);
  aiReviewRef.current = aiReview;
  const dialog = useOptionalAppDialog();
  /** The user picked how it was paid; nothing fills it in for them after this. */
  const notePaymentChosen = useCallback(() => {
    modeChosenRef.current = true;
    paymentTouchedRef.current = true;
  }, []);

  /**
   * A new transaction's mode follows its category until the user picks one:
   * "Vedanta dividend" moves Received in from Cash to the bank account, and
   * back again if the title stops saying dividend. Only when there is a bank
   * account to put it in — Bank Account with no account behind it is worse
   * than the Cash the form started on.
   */
  const followCategoryMode = useCallback(
    (next: EntryForm): EntryForm => {
      if (!followsTitle || modeChosenRef.current || autoPickRef.current) return next;
      const usual = usualModeForCategory(next.category, next.type);
      const mode =
        usual && getAccountsForPaymentMode(accounts, usual).length > 0
          ? usual
          : seededModeRef.current;
      if (mode === next.mode) return next;
      return resolveEntryFormAccount({ ...next, mode, accountId: null, account: '' });
    },
    [accounts, followsTitle, resolveEntryFormAccount]
  );
  const [draftPlan, setDraftPlan] = useState<DraftReviewPlan | null>(null);
  /** Flagged fields the user has since opened or edited. */
  const [checkedDraftFields, setCheckedDraftFields] = useState<DraftFieldKey[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    entitlement,
    sheetVisible: upgradeSheetVisible,
    capture: captureEntitlement,
    dismiss: dismissUpgrade,
  } = useEntitlementGate();
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [splitShareMode, setSplitShareMode] = useState<TransactionSplitShareMode>('amount');
  const [isDiscardDialogVisible, setIsDiscardDialogVisible] = useState(false);
  /**
   * Deleting a prompt asks first and reports a failure here. It used to fire
   * on the tap — one stray touch under Save removed the prompt — and a failed
   * request was an unhandled rejection with nothing on screen.
   */
  const [isDeleteDialogVisible, setIsDeleteDialogVisible] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const confirmDelete = async () => {
    setIsDeleteDialogVisible(false);
    if (!onDelete || isDeleting) return;
    setIsDeleting(true);
    setFormError(null);
    try {
      await onDelete();
      haptics.removed();
    } catch (error) {
      haptics.rejected();
      setFormError(getFriendlyErrorMessage(error, 'Unable to delete this prompt right now.'));
    } finally {
      setIsDeleting(false);
    }
  };
  const [customCategory, setCustomCategory] = useState('');
  const autoFocusedFieldRef = useRef<string | null>(null);
  const amountInputRef = useRef<TextInput>(null);

  useEffect(() => {
    const shown = () => setIsSystemKeyboardUp(true);
    const subscriptions = [
      // iOS announces the keyboard before it moves; Android only once it has.
      Keyboard.addListener('keyboardWillShow', shown),
      Keyboard.addListener('keyboardDidShow', shown),
      Keyboard.addListener('keyboardDidHide', () => {
        setIsSystemKeyboardUp(false);
        setIsTitleFocused(false);
        // Android's back gesture hides the keyboard but leaves the field
        // focused, caret and all, while the keypad comes back under it: two
        // inputs that both look live. Blur it so the amount is the only one.
        if (visibleRef.current) Keyboard.dismiss();
      }),
    ];
    return () => subscriptions.forEach((subscription) => subscription.remove());
  }, []);

  useEffect(() => {
    if (visible) onDraftChange?.(form);
  }, [form, onDraftChange, visible]);

  const [isDatePickerVisible, setIsDatePickerVisible] = useState(false);
  const [pendingDate, setPendingDate] = useState<Date>(parseDateLabel(form.date) ?? new Date());
  const { pickDate } = useDatePicker();
  const [isModePickerVisible, setIsModePickerVisible] = useState(false);
  const [isCategoryPickerVisible, setIsCategoryPickerVisible] = useState(false);
  const [emiCalculation, setEmiCalculation] = useState<EMICalculation | null>(null);
  const [emiCalculationError, setEmiCalculationError] = useState<string | null>(null);
  const [isCalculatingEMI, setIsCalculatingEMI] = useState(false);

  useEffect(() => {
    if (!visible) {
      autoFocusedFieldRef.current = null;
      return;
    }
    if (!initialFocus || autoFocusedFieldRef.current === initialFocus) {
      return;
    }
    autoFocusedFieldRef.current = initialFocus;
    const timer = setTimeout(() => {
      if (initialFocus === 'category') {
        setIsCategoryPickerVisible(true);
      } else if (initialFocus === 'account') {
        setIsModePickerVisible(true);
      }
    }, 360);
    return () => clearTimeout(timer);
  }, [initialFocus, visible]);
  const compatibleAccounts = useMemo(
    () => getAccountsForPaymentMode(accounts, form.mode),
    [accounts, form.mode]
  );
  const selectedAccount = useMemo(
    () => accounts.find((account) => account.id === form.accountId) ?? null,
    [accounts, form.accountId]
  );
  /**
   * Tags only mean something for money going out. Every one but General is an
   * expense idea — money invested, lent, paid in instalments, paid for a
   * subscription, or partly coming back — and EMI, Refundable and Subscription
   * each open fields only an expense can fill (the API refuses a refund on
   * income outright). So income has no tag picker and saves as General.
   */
  const tagsApply = form.type === 'Expense';
  const isEMICreditCard =
    personalPayment &&
    !isEdit &&
    tagsApply &&
    form.tag === 'EMI' &&
    normalizeAccountType(selectedAccount?.type) === 'credit_card';
  const emiFirstInstallment = useMemo(() => nextMonthClamped(form.date), [form.date]);

  // Loan and other non-card EMIs are plain monthly debits, so instead of an
  // instalment schedule they get the app's existing recurring-payment record,
  // set to auto-debit. Cash can't auto-debit, so it is not offered there.
  const [emiRepeats, setEmiRepeats] = useState(false);
  const canRepeatEmi =
    personalPayment &&
    // On an existing entry only when nothing is tied to it yet — otherwise the
    // toggle would create a second recurring payment for the same loan.
    (!isEdit || emiLink === null) &&
    form.tag === 'EMI' &&
    form.type === 'Expense' &&
    !isEMICreditCard &&
    form.mode !== 'Cash' &&
    form.mode !== 'Credit Card' &&
    // Auto-debit is tied to the account the money leaves; the API rejects it
    // without one.
    form.accountId != null;
  const emiRepeatActive = emiRepeats && canRepeatEmi;
  const emiNextDebit = useMemo(() => {
    const next = nextMonthlyAfterToday(form.date);
    return next ? formatApiDate(next) : '';
  }, [form.date]);

  useEffect(() => {
    if (emiRepeatActive) {
      setForm((prev) => {
        const next = {
          ...prev,
          subscriptionEnabled: true,
          subscriptionName: prev.title.trim() || prev.merchant.trim() || 'EMI',
          subscriptionMerchant: prev.merchant,
          subscriptionCategory: prev.category,
          subscriptionAmount: prev.amount,
          subscriptionBillingInterval: 'monthly' as const,
          subscriptionNextDueDate: emiNextDebit,
          subscriptionAutopay: true,
        };
        const unchanged = (Object.keys(next) as (keyof typeof next)[]).every(
          (key) => next[key] === prev[key]
        );
        return unchanged ? prev : next;
      });
    } else if (emiRepeats) {
      // The EMI stopped being repeatable (tag, account or type changed).
      setEmiRepeats(false);
      setForm((prev) => ({ ...prev, subscriptionEnabled: false, subscriptionAutopay: false }));
    }
  }, [
    emiRepeatActive,
    emiRepeats,
    emiNextDebit,
    form.title,
    form.merchant,
    form.category,
    form.amount,
  ]);

  useEffect(() => {
    const amount = Number(form.amount.replace(/,/g, ''));
    const tenure = Number(form.emiTenureMonths);
    const rate = Number(form.emiRatePct || 0);
    if (
      !visible ||
      !authToken ||
      !isEMICreditCard ||
      !Number.isFinite(amount) ||
      amount <= 0 ||
      !Number.isInteger(tenure) ||
      tenure <= 0 ||
      !Number.isFinite(rate) ||
      rate < 0
    ) {
      setEmiCalculation(null);
      setEmiCalculationError(null);
      setIsCalculatingEMI(false);
      return;
    }
    let cancelled = false;
    setIsCalculatingEMI(true);
    setEmiCalculationError(null);
    const timer = setTimeout(() => {
      void calculateEMI(authToken, {
        principal_amount: amount,
        annual_interest_rate_percent: rate,
        tenure_months: tenure,
      })
        .then((result) => {
          if (!cancelled) setEmiCalculation(result);
        })
        .catch(() => {
          if (!cancelled) {
            setEmiCalculation(null);
            setEmiCalculationError('Could not calculate the EMI schedule.');
          }
        })
        .finally(() => {
          if (!cancelled) setIsCalculatingEMI(false);
        });
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [authToken, form.amount, form.emiRatePct, form.emiTenureMonths, isEMICreditCard, visible]);
  // Somebody else's payment is theirs to describe, not one of the user's
  // accounts: the row asks only how they paid.
  const paymentLanguage =
    splitContext && !personalPayment ? { label: 'They paid' } : getPaymentLanguage(form.type);
  const modeOptions = useMemo(
    () =>
      form.type === 'Income'
        ? PAYMENT_MODES.filter((option) => option !== 'Credit Card')
        : PAYMENT_MODES,
    [form.type]
  );

  useEffect(() => {
    if (form.type !== 'Income' || form.mode !== 'Credit Card') return;
    setForm((previous) =>
      resolveEntryFormAccount({ ...previous, mode: 'Bank Account', accountId: null, account: '' })
    );
  }, [form.mode, form.type, resolveEntryFormAccount]);
  const [dismissedSuggestionKey, setDismissedSuggestionKey] = useState('');
  const suggestionKey = accountSuggestion
    ? `${accountSuggestion.type}:${accountSuggestion.provider}:${accountSuggestion.identifier}`
    : '';
  /**
   * The suggestion only stands while Paid with is still the payment it was made
   * for. Reported from a device: a receipt that named Kotak (no Kotak account
   * saved) was switched to the user's own One Card, and "Add KOTAK Bank
   * Account?" kept asking. Once Paid with is an existing account other than
   * the one the draft opened on, the question is answered; going back to the
   * draft's own payment — or to the suggestion's kind of account with none
   * picked — brings it back.
   */
  const suggestionFitsPayment = accountSuggestionFitsPayment({
    suggestionType: accountSuggestion?.type ?? null,
    seed: suggestionPaymentSeed,
    mode: form.mode,
    accountId: form.accountId,
  });
  const openAccountSuggestion =
    accountSuggestion && suggestionKey !== dismissedSuggestionKey ? accountSuggestion : null;
  const visibleAccountSuggestion = suggestionFitsPayment ? openAccountSuggestion : null;
  const genericAutoAccount = getAutoAccountPayloadForPaymentMode(form.mode);
  // The payment picker still offers it: that is where someone goes back to it.
  const actionableAccountSuggestion: AccountSuggestion | null =
    openAccountSuggestion ??
    (genericAutoAccount
      ? {
          type: genericAutoAccount.type,
          name: genericAutoAccount.name,
          color: genericAutoAccount.color,
          provider: '',
          identifier: '',
          reason: `This matches ${form.mode}`,
        }
      : null);
  const [autoCreatingAccount, setAutoCreatingAccount] = useState(false);
  const [autoCreateAccountError, setAutoCreateAccountError] = useState<string | null>(null);
  /**
   * The account "Create one for me" just made, for its confirmation line.
   *
   * Held with its id, and the line shows only while that account is still the
   * one selected. Reported from a device: the sheet stays mounted between bill
   * scans, and "Axis Bank Account created and selected" from one scan sat on
   * the next one's review — over a credit card draft it had nothing to do with.
   */
  const [autoCreatedAccount, setAutoCreatedAccount] = useState<{ id: number; name: string } | null>(
    null
  );
  const autoCreatedAccountName =
    autoCreatedAccount && autoCreatedAccount.id === form.accountId ? autoCreatedAccount.name : '';

  /** A new sheet, or a new draft in it, starts with no account-creation news. */
  const resetAutoCreateFeedback = useCallback(() => {
    setAutoCreatedAccount(null);
    setAutoCreateAccountError(null);
    setDismissedSuggestionKey('');
  }, []);

  const handleAutoCreateSuggestedAccount = useCallback(
    async (suggestion: AccountSuggestion) => {
      if (!onAutoCreateSuggestedAccount || autoCreatingAccount) return;
      setAutoCreatingAccount(true);
      setAutoCreateAccountError(null);
      try {
        const saved = await onAutoCreateSuggestedAccount(suggestion);
        setForm((previous) => ({ ...previous, accountId: saved.id, account: saved.name }));
        setAutoCreatedAccount({ id: saved.id, name: saved.name });
        setDismissedSuggestionKey(suggestionKey);
        setIsModePickerVisible(false);
        haptics.saved();
      } catch (error) {
        haptics.rejected();
        setAutoCreateAccountError(
          getFriendlyErrorMessage(
            error,
            'Could not create the account. You can still save without it.'
          )
        );
      } finally {
        setAutoCreatingAccount(false);
      }
    },
    [autoCreatingAccount, onAutoCreateSuggestedAccount, suggestionKey]
  );

  /**
   * Result of "Create one for me", rendered wherever that button is offered.
   *
   * It used to live only inside the `showFullForm` branch, and
   * `showFullForm = !draftReview && …` — so on the AI draft sheet, the one place
   * the button is most used, a failure produced no error and a success produced
   * no confirmation. The button looked dead. Both call sites render this now.
   */
  const renderAutoCreateFeedback = () => {
    if (!autoCreatedAccountName && !autoCreateAccountError) return null;
    return (
      <>
        {autoCreatedAccountName ? (
          <View
            className="mt-3 flex-row items-center gap-2 rounded-2xl px-3 py-2"
            style={{ backgroundColor: theme.secondary }}>
            <MaterialCommunityIcons name="check-circle-outline" size={16} color={theme.accentTextOnSecondary} />
            <ThemedText className="text-xs font-bold" style={{ color: theme.accentTextOnSecondary }}>
              {autoCreatedAccountName} created and selected
            </ThemedText>
          </View>
        ) : null}
        {autoCreateAccountError ? (
          <ThemedText tone="negative" className="mt-2 text-xs">
            {autoCreateAccountError}
          </ThemedText>
        ) : null}
      </>
    );
  };

  const reviewFields = useMemo(() => {
    const fields = new Set(aiReview?.missingFields ?? []);
    Object.entries(aiReview?.needsConfirmation ?? {}).forEach(([field, needsConfirmation]) => {
      if (needsConfirmation) fields.add(field);
    });
    Object.entries(aiReview?.confidence ?? {}).forEach(([field, confidence]) => {
      if (confidence < 0.7) fields.add(field);
    });
    return Array.from(fields);
  }, [aiReview]);
  const hasReviewMetadata = Boolean(
    aiReview?.confidence ||
    aiReview?.needsConfirmation ||
    aiReview?.missingFields ||
    aiReview?.clarifications
  );
  const accountNeedsReview = reviewFields.includes('account') || reviewFields.includes('accountId');
  const displayedCategory = normalizeCategoryValue(form.category, form.type);
  const customCategoryType = categoryTypeOf(form.type);
  const customCategories = useUserCategories((state) => state.categories[customCategoryType]);
  const loadCustomCategories = useUserCategories((state) => state.load);
  const keepCustomCategory = useUserCategories((state) => state.add);
  const removeCustomCategory = useUserCategories((state) => state.remove);
  const sessionToken = useAuthStore((state) => state.token);
  // Read each time the sheet opens: a category added on another device, or
  // carried by an entry saved since, belongs in this list too.
  useEffect(() => {
    if (visible && sessionToken) void loadCustomCategories(sessionToken);
  }, [loadCustomCategories, sessionToken, visible]);
  const events = useEvents((state) => state.events);
  const loadEvents = useEvents((state) => state.load);
  // Loaded with the sheet so an edit's event has a name to show at once.
  useEffect(() => {
    if (visible && sessionToken && form.eventId != null) void loadEvents(sessionToken);
  }, [form.eventId, loadEvents, sessionToken, visible]);
  const selectedEvent = useMemo(
    () => (form.eventId != null ? (events.find((event) => event.id === form.eventId) ?? null) : null),
    [events, form.eventId]
  );
  const goals = useGoals((state) => state.goals);
  const loadGoals = useGoals((state) => state.load);
  useEffect(() => {
    if (visible && sessionToken && form.goalId != null) void loadGoals(sessionToken);
  }, [form.goalId, loadGoals, sessionToken, visible]);
  const selectedGoal = useMemo(
    () => (form.goalId != null ? (goals.find((goal) => goal.id === form.goalId) ?? null) : null),
    [goals, form.goalId]
  );
  const selectableCategoryOptions = useMemo(
    () => mergeCategoryOptions(form.category, form.type, customCategories),
    [customCategories, form.category, form.type]
  );
  const visibleCategorySuggestions = useMemo(() => {
    const unique = new Set<string>();
    categorySuggestions.forEach((suggestion) => {
      const normalized = normalizeCategoryValue(suggestion, form.type);
      if (
        normalized &&
        normalized.toLowerCase() !== displayedCategory.toLowerCase() &&
        normalized.toLowerCase() !== 'uncategorized'
      ) {
        unique.add(normalized);
      }
    });
    return Array.from(unique).slice(0, 3);
  }, [categorySuggestions, displayedCategory, form.type]);

  /**
   * The keypad is up whenever the sheet is in its capture state and no text
   * field has the system keyboard. A note or a merchant typed on the capture
   * screen stands the pad down while it is being typed — two keyboards fighting
   * for the same 250dp is worse than either — and tapping the amount brings it
   * back.
   *
   * This used to be a mode: More details swapped the whole capture screen for
   * the full form, so wanting a note meant being shown amount, payment mode,
   * date, account and category a second time, plus a split card, before
   * finding the note at the bottom. Optional details are chips now, and each
   * one adds only itself.
   */
  const isCompactEntry = fastEntry;
  const isKeypadVisible =
    isCompactEntry && !isTitleFocused && !isSystemKeyboardUp && keyboardInset === 0;
  const amountEntered = hasEnteredAmount(form.amount);
  const quickFills = useMemo(
    () => (fastEntry ? buildQuickFills(recentEntries, form.type) : []),
    [fastEntry, form.type, recentEntries]
  );
  const displayedCategoryVisual = categoryVisual(displayedCategory, form.type);

  // Worked out on every render, not memoised: the sheet stays mounted for the
  // life of the screen, and a memo pinned "Today" to the day it first drew.
  // After midnight, Today and Yesterday each meant a day earlier than they
  // said, so an entry picked as Yesterday saved two days back.
  const dateChoices = buildDateChoices(new Date());
  const isCustomDate = !dateChoices.some((choice) => choice.value === form.date);

  /**
   * The ranking is pinned to the draft as it arrived, not recomputed as the
   * user works. Two reasons: a card that stops being uncertain the moment a
   * character is typed would slide out from under the finger typing it, and
   * "what the AI was unsure about" is a fact about the parse, not about the
   * form's current contents.
   */
  useEffect(() => {
    if (!visible || !draftReview || isParsing) {
      // Building a plan out of an empty draft would rank nothing and then be
      // thrown away the moment the parse lands.
      setDraftPlan(null);
      setCheckedDraftFields([]);
      return;
    }
    setCheckedDraftFields([]);
    setDraftPlan(
      buildDraftReviewPlan({
        confidence: aiReview?.confidence,
        needsConfirmation: aiReview?.needsConfirmation,
        missingFields: aiReview?.missingFields,
        values: {
          amount: initialData?.amount,
          type: initialData?.type,
          title: initialData?.title,
          category: initialData?.category,
          mode: initialData?.mode,
          // The sheet fills a compatible account in on open, so reading the
          // raw draft here would report every UPI entry as missing one.
          account:
            initialData?.account ||
            getPreferredAccountForPaymentMode(accounts, initialData?.mode ?? '')?.name ||
            '',
          date: initialData?.date,
          merchant: initialData?.merchant,
          tag: initialData?.tag,
          notes: initialData?.notes,
        },
      })
    );
    // `initialData` is a fresh object on every keystroke the parent hears
    // about, and `accounts` refetches while the sheet is open — either in the
    // dependency list would rebuild the plan mid-review and drop the chips the
    // user has already answered.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, draftReview, isParsing, aiReview]);

  const markDraftFieldChecked = useCallback((field: DraftFieldKey) => {
    setCheckedDraftFields((previous) =>
      previous.includes(field) ? previous : [...previous, field]
    );
  }, []);

  const paymentToken = authToken ?? sessionToken;
  const paymentLookup = usePaymentSuggestion({
    enabled:
      visible &&
      !isParsing &&
      !isEdit &&
      personalPayment &&
      (followsTitle || draftReview) &&
      form.type === 'Expense',
    token: paymentToken,
    type: form.type,
    title: form.title,
    merchant: form.merchant,
    tag: form.tag,
  });
  // Fill in, or take back, the account a rule or habit points at — only while
  // nobody has said how this was paid. A bill that said "Credit Card" without
  // naming the card still bounds the pick to cards.
  useEffect(() => {
    if (!paymentLookup || paymentTouchedRef.current || paymentLockedRef.current) return;
    const suggestion = paymentLookup.suggestion;
    const account = suggestion ? accounts.find((item) => item.id === suggestion.account_id) : null;
    const seed = paymentSeedRef.current;
    // An API older than mode_source cannot say the mode was only a default,
    // so a draft from one keeps to its mode too.
    const review = aiReviewRef.current;
    const boundMode = review && review.modeSource !== 'default' ? seed?.mode : null;
    const fits =
      account != null &&
      (!boundMode ||
        getAccountsForPaymentMode(accounts, boundMode).some((item) => item.id === account.id));
    if (suggestion && account && fits) {
      if (autoPickRef.current?.accountId === account.id) return;
      const mode = paymentModeForAccountType(account.type) ?? seed?.mode ?? DEFAULT_PAYMENT_MODE;
      setForm((previous) => ({ ...previous, mode, accountId: account.id, account: account.name }));
      setAutoPick({ suggestion, accountId: account.id, accountName: account.name });
      // Filled from the user's own rule or history, with the reason on show:
      // not a guess to flag. A bill that never said how it was paid is
      // flagged until this, or the user, settles it.
      markDraftFieldChecked('mode');
      markDraftFieldChecked('account');
      return;
    }
    if (autoPickRef.current && seed) {
      setForm((previous) =>
        resolveEntryFormAccount({
          ...previous,
          mode: seed.mode,
          accountId: seed.accountId,
          account: seed.account,
        })
      );
      setAutoPick(null);
    }
    // `accounts` refetching while the sheet is open is not a reason to pick
    // again; the next title change is.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paymentLookup]);

  // The amount is its own headline above the list, so it never appears twice.
  // An income draft has no tag to review — see `tagsApply`.
  const isDraftFieldShown = useCallback(
    (field: DraftFieldKey) => field !== 'amount' && (field !== 'tag' || tagsApply),
    [tagsApply]
  );
  const draftPendingCount = (draftPlan?.flagged ?? []).filter(
    (field) =>
      (field === 'amount' || isDraftFieldShown(field)) && !checkedDraftFields.includes(field)
  ).length;

  const handleAmountChange = useCallback((amount: string) => {
    setFormError(null);
    setForm((prev) => ({
      ...prev,
      amount,
      // "Full amount" stays the full amount when the amount is then corrected.
      refundableAmount: refundIsFullRef.current ? amount : prev.refundableAmount,
    }));
  }, []);

  /** The title is the stronger clue; the merchant fills in when it has none. */
  const inferCategory = (title: string, merchant: string, type: string) =>
    inferTransactionCategory(title, type) ??
    inferTransactionCategory(merchant, type) ??
    defaultCategoryForType(type);

  const handleTitleChange = (title: string) => {
    const shouldInfer = followsTitle && !categoryChosenRef.current;
    setFormError(null);
    setForm((previous) =>
      followCategoryMode({
        ...previous,
        title,
        category: shouldInfer
          ? inferCategory(title, previous.merchant, previous.type)
          : previous.category,
      })
    );
  };

  const handleMerchantChange = (merchant: string) => {
    const shouldInfer = followsTitle && !categoryChosenRef.current;
    setForm((previous) =>
      followCategoryMode({
        ...previous,
        merchant,
        category: shouldInfer
          ? inferCategory(previous.title, merchant, previous.type)
          : previous.category,
      })
    );
  };

  const selectCategory = (category: string) => {
    categoryChosenRef.current = true;
    setForm((previous) => followCategoryMode({ ...previous, category }));
  };

  const selectTransactionType = (type: 'Expense' | 'Income') => {
    if (form.type === type) return;
    categoryChosenRef.current = false;
    setForm((previous) =>
      followCategoryMode({
        ...previous,
        type,
        category:
          (followsTitle ? inferTransactionCategory(previous.title, type) : null) ??
          defaultCategoryForType(type),
        // See `tagsApply`: an expense's tag has nothing to mean on income.
        tag: type === 'Income' ? 'General' : previous.tag,
        // A set-aside switched to income is ordinary income, not a take-out:
        // its goal goes with the Savings tag.
        ...(previous.goalId != null ? { goalId: null } : {}),
      })
    );
  };

  const focusAmountKeypad = () => {
    titleInputRef.current?.blur();
    Keyboard.dismiss();
    setIsTitleFocused(false);
  };

  /**
   * A share held as a percentage follows the total.
   *
   * This is what makes a percentage typed before the amount — or an equal split
   * chosen before it — mean anything: the shares are recomputed the moment the
   * total exists, and again whenever it is corrected. Shares entered as amounts
   * carry no percentage and are left exactly as the user typed them.
   *
   * The identity check matters: returning `prev` unchanged when nothing moved
   * is what keeps this from re-entering itself on every render.
   */
  useEffect(() => {
    setForm((prev) => {
      if (!prev.splitEnabled) return prev;
      let changed = false;
      const splitParticipants = prev.splitParticipants.map((participant) => {
        if (participant.sharePercent == null) return participant;
        const shareAmount = shareFromPercent(participant.sharePercent, prev.amount);
        if (shareAmount === participant.shareAmount) return participant;
        changed = true;
        return { ...participant, shareAmount };
      });
      return changed ? { ...prev, splitParticipants } : prev;
    });
  }, [form.amount, form.splitEnabled]);

  /**
   * One tap for a whole transaction shape. Category-only chips leave the
   * payment mode and account alone — see the note on `QuickFill`.
   */
  const applyQuickFill = useCallback(
    (fill: QuickFill) => {
      categoryChosenRef.current = true;
      setFormError(null);
      setForm((prev) => {
        const next: EntryForm = { ...prev, category: fill.category };
        if (fill.kind === 'merchant') {
          if (fill.mode || fill.accountId != null) {
            modeChosenRef.current = true;
            paymentTouchedRef.current = true;
          }
          next.title = fill.title ?? fill.label;
          next.merchant = fill.merchant ?? '';
          if (fill.mode) {
            next.mode = fill.mode;
          }
          if (fill.accountId != null) {
            next.accountId = fill.accountId;
            next.account = fill.accountName ?? '';
          }
        }
        return resolveEntryFormAccount(next);
      });
    },
    [resolveEntryFormAccount]
  );

  /**
   * Seeding is separate from the panel animation because the sheet can now open
   * *before* it has anything to show: the draft path opens on the parse call
   * and the fields arrive two to four seconds later. The seed effect therefore
   * fires on `visible` and again when `isParsing` falls, and it deliberately
   * still ignores `initialData` itself — see the note at the bottom, which is
   * the original reason this is not a plain dependency.
   */
  const seededFormRef = useRef<EntryForm | null>(null);
  const seedForm = useCallback(() => {
    // Read through the ref, never the closure. `seedForm` is memoized on
    // things that rarely change, so a captured `initialData` would be
    // whatever it was when those last moved — which for the draft path is the
    // empty form the sheet opened on, two seconds before the parse landed.
    const initialData = initialDataRef.current;
    let seeded = resolveEntryFormAccount({
      title: '',
      amount: '',
      type: 'Expense',
      mode: 'Cash',
      category: defaultCategoryForType(initialData?.type),
      date: formatDateLabel(new Date()),
      time: formatTime(new Date()) ?? '',
      notes: '',
      tag: 'General',
      currency: DEFAULT_CURRENCY,
      accountId: null,
      account: '',
      merchant: '',
      attachment: null,
      splitEnabled: false,
      splitGroupId: null,
      splitGroupName: '',
      splitParticipants: [],
      refundableAmount: '',
      refundExpectedOn: '',
      refundReminderEnabled: true,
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
      ...initialData,
    });
    const remembered = startOnLastPaymentRef.current ? lastPaymentFor(seeded.type) : null;
    const rememberedAllowed =
      remembered &&
      (PAYMENT_MODES as readonly string[]).includes(remembered.mode) &&
      !(seeded.type === 'Income' && remembered.mode === 'Credit Card');
    if (remembered && rememberedAllowed) {
      seeded = resolveEntryFormAccount({
        ...seeded,
        mode: remembered.mode,
        accountId: remembered.accountId,
        account: '',
      });
    }
    setPaymentFromMemory(remembered && rememberedAllowed ? remembered : null);
    categoryChosenRef.current =
      normalizeCategoryValue(seeded.category, seeded.type) !== defaultCategoryForType(seeded.type);
    if (followsTitle && !categoryChosenRef.current) {
      seeded.category =
        inferTransactionCategory(seeded.title, seeded.type) ?? defaultCategoryForType(seeded.type);
    }
    // A mode or account the caller brought (a quick prompt, a draft) was chosen
    // by someone; the blank form's Cash was not. A caller that settled the
    // category settled the mode with it — a Cash salary prompt stays Cash.
    modeChosenRef.current =
      categoryChosenRef.current ||
      initialData?.accountId != null ||
      (initialData?.mode != null && initialData.mode !== DEFAULT_PAYMENT_MODE);
    seededModeRef.current = seeded.mode;
    const followed = followCategoryMode(seeded);
    // A quick prompt seeds "120.00"; the keypad would then refuse every
    // further digit because both decimal places are already spent.
    const nextForm = fastEntry ? { ...followed, amount: toKeypadValue(followed.amount) } : followed;
    seededFormRef.current = nextForm;
    setForm(nextForm);
    // A draft keeps an account the bill or sentence named, and a draft with
    // smart sorting off fills nothing in. A new form keeps one its caller chose.
    const review = aiReviewRef.current;
    paymentTouchedRef.current = false;
    paymentLockedRef.current = review
      ? Boolean(review.accountNamed || review.smartSortingDisabled)
      : modeChosenRef.current;
    paymentSeedRef.current = {
      mode: nextForm.mode,
      accountId: nextForm.accountId,
      account: nextForm.account,
    };
    setSuggestionPaymentSeed({ mode: nextForm.mode, accountId: nextForm.accountId });
    setAutoPick(null);
    // No `initialData` dependency, and no suppression needed for its absence:
    // the local read above shadows the prop, so the linter sees a callback that
    // genuinely does not close over it. That is the point — reseeding on every
    // parent re-render would wipe in-progress edits, and the two moments that
    // *should* reseed call this deliberately.
  }, [fastEntry, followCategoryMode, followsTitle, resolveEntryFormAccount]);

  useEffect(() => {
    if (visible) {
      setShowModal(true);
      setMoreDetailsToggled(null);
      setIsSubscriptionOptionsOpen(false);
      refundIsFullRef.current = false;
      setIsTitleFocused(false);
      setFormError(null);
      resetAutoCreateFeedback();
      seedForm();
      // An equal split reopens as one, so changing the total divides it again.
      const seeded = seededFormRef.current;
      setSplitShareMode(isEdit && seeded && opensAsEqualSplit(seeded) ? 'equal' : 'amount');

      // A timed slide, not a spring: the spring overshot and rang two or three
      // times, and the form can't be typed into until it stops moving.
      panelAnim.value = withTiming(0, motion.enter('sheet'));
      backdropAnim.value = withTiming(1, motion.enter('base'));
      const settleAfterSlide = setTimeout(settlePanel, motion.duration('sheet') + 250);
      return () => clearTimeout(settleAfterSlide);
    }

    panelAnim.value = withTiming(SCREEN_HEIGHT, motion.exit('sheet'), (finished) => {
      'worklet';
      if (finished) runOnJS(hideIfStillClosed)();
    });
    backdropAnim.value = withTiming(0, motion.exit('base'));
    // `seedForm` is stable across the transition and listing it would re-run the
    // panel animation on an unrelated identity change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, SCREEN_HEIGHT, backdropAnim, hideIfStillClosed, motion, panelAnim, settlePanel]);

  /**
   * The draft landed. Re-seed from the parse result, which arrived after the
   * sheet was already on screen.
   */
  const wasParsing = useRef(isParsing);
  useEffect(() => {
    if (wasParsing.current && !isParsing && visible) {
      resetAutoCreateFeedback();
      seedForm();
      settlePanel();
    }
    wasParsing.current = isParsing;
  }, [isParsing, resetAutoCreateFeedback, seedForm, settlePanel, visible]);

  useEffect(() => {
    if (!visible) {
      return;
    }
    setForm((prev) => {
      const next = resolveEntryFormAccount(prev);
      return next.accountId === prev.accountId && next.account === prev.account ? prev : next;
    });
  }, [visible, form.mode, resolveEntryFormAccount]);


  /** The themed calendar (board R2-Date) on both platforms, starting from the entry's own time. */
  const handleOpenDatePicker = () => {
    setPendingDate(entryDateTime(form.date, form.time));
    setIsDatePickerVisible(true);
  };

  const handleConfirmDatePicker = () => {
    setForm((prev) => ({
      ...prev,
      date: formatDateLabel(pendingDate),
      time: formatTime(pendingDate) ?? '',
    }));
    setIsDatePickerVisible(false);
  };

  const handleOpenSubscriptionDatePicker = async () => {
    const date = await pickDate({
      title: 'Next payment date',
      value: parseDateLabel(form.subscriptionNextDueDate) ?? new Date(),
      minimumDate: new Date(),
    });
    if (date) setForm((prev) => ({ ...prev, subscriptionNextDueDate: formatApiDate(date) }));
  };

  const handlePickAttachment = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ATTACHMENT_PICKER_TYPES,
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (result.canceled) {
        return;
      }
      const asset = result.assets[0];
      if (!asset?.uri) {
        // The receipt row is where this message renders, so it has to be on
        // screen even though nothing was attached.
        setMoreDetailsToggled(true);
        setAttachmentError("That file couldn't be read. Try another one.");
        return;
      }
      setAttachmentError(null);
      // Stored as a local URI here; it is uploaded when the entry is saved.
      setForm((prev) => ({ ...prev, attachment: asset.uri }));
    } catch {
      setMoreDetailsToggled(true);
      setAttachmentError("That file couldn't be read. Try another one.");
    }
  };

  /**
   * Events hold expenses only, like tags. A quick prompt is a template rather
   * than one occasion's spending, so it has none either.
   */
  const eventsApply = tagsApply && mode !== 'quick-prompt' && form.tag !== SAVINGS_TAG;
  /**
   * The Goal row: on a set-aside (tag Savings) or an investment, and on a
   * take-out (income already linked to a goal). Not on a quick prompt or a
   * split, which are not one person's savings.
   */
  const goalApplies = mode !== 'quick-prompt' && !splitContext && goalsApplyTo(form);
  /** A set-aside or take-out has no category to choose: it is Savings. */
  const savingsForm = !splitContext && isSavingsForm(form);
  const eventDay = (() => {
    const parsed = parseDateLabel(form.date);
    return parsed ? formatApiDate(parsed) : null;
  })();

  /** Whether anything folded under More details holds a value. */
  const detailsHaveValues =
    form.merchant.trim().length > 0 ||
    form.notes.trim().length > 0 ||
    (tagsApply && form.tag.trim().length > 0 && form.tag !== 'General') ||
    (eventsApply && form.eventId != null) ||
    (goalApplies && form.goalId != null) ||
    Boolean(form.attachment) ||
    (form.splitEnabled && !splitContext);
  const isMoreDetailsOpen = moreDetailsToggled ?? detailsHaveValues;

  /** Bill scanning is for a fresh personal entry; a split has its own composer. */
  const canScanReceipt = fastEntry && !splitContext && !!onRequestReceiptScan;

  const handleRemoveAttachment = () => {
    setAttachmentError(null);
    setForm((prev) => ({ ...prev, attachment: null }));
  };

  /**
   * Every way Save can refuse goes through here.
   *
   * There were fifteen of them and they were fifteen bare `setFormError` calls,
   * which is how a message ends up rendered several hundred pixels below a
   * keyboard with nothing to say it arrived. The haptic and the shake are the
   * part the user actually notices, and routing every refusal through one
   * function is the only reason all fifteen have them.
   *
   * A rejection from the server counts. The spec says "validation failure", but
   * from the finger's point of view a 422 and a missing field are the same
   * event — Save was pressed and nothing saved.
   */
  const rejectSave = useCallback(
    (message: string) => {
      setFormError(message);
      haptics.rejected();
      if (motion.reduced) return;
      // Two nudges out and back, per the spec. The last step lands exactly on 0
      // so the panel cannot be left a few pixels off-centre if the sequence is
      // interrupted by the sheet closing.
      const step = motion.duration('instant') / 2;
      shakeAnim.value = withSequence(
        withTiming(-SHAKE_OFFSET, { duration: step }),
        withTiming(SHAKE_OFFSET, { duration: step }),
        withTiming(-SHAKE_OFFSET, { duration: step }),
        withTiming(0, { duration: step })
      );
    },
    [motion, shakeAnim]
  );

  /**
   * A save that moved how a new expense was paid off what the form filled in,
   * towards one account: the step that, twice over, asks "Always use …?".
   */
  const paymentCorrection = () => {
    if (!paymentTouchedRef.current || paymentLockedRef.current || isEdit || !personalPayment) {
      return null;
    }
    const kind = paymentLookup?.kind;
    if (form.type !== 'Expense' || form.accountId == null || !kind) return null;
    const filled = autoPick?.accountId ?? paymentSeedRef.current?.accountId ?? null;
    if (filled === form.accountId) return null;
    const account = accounts.find((item) => item.id === form.accountId);
    return account ? { kind, accountId: account.id, accountName: account.name } : null;
  };

  const handleConfirmEntry = async () => {
    // Mid-parse the form holds none of the AI's answers yet, so a save here
    // submits an empty draft and fails.
    if (isSaving || askingFullRefundRef.current || (draftReview && isParsing)) return;
    const normalizedForm = {
      ...form,
      // Amount-first means the amount is the only thing the user owes us. The
      // merchant, or failing that the category, is exactly what the feed would
      // have shown for a blank title anyway — and the backend requires one.
      // Every other mode still asks, because there the title is under review.
      title:
        fastEntry && form.title.trim().length === 0
          ? form.merchant.trim() || normalizeCategoryValue(form.category, form.type)
          : form.title,
      category: normalizeCategoryValue(form.category, form.type),
      date: normalizeDateValue(form.date),
      subscriptionCategory: form.subscriptionEnabled
        ? normalizeCategoryValue(form.subscriptionCategory || form.category, 'Expense')
        : form.subscriptionCategory,
    };
    // The subscription's name falls back the way the entry's title does.
    normalizedForm.subscriptionName = form.subscriptionEnabled
      ? form.subscriptionName.trim() || form.merchant.trim() || normalizedForm.title
      : form.subscriptionName;
    const missingField = requiredFields.find((field) => {
      const value = normalizedForm[field];
      return typeof value === 'string' ? value.trim().length === 0 : !value;
    });

    if (missingField) {
      rejectSave(missingFieldMessages[missingField]);
      return;
    }
    const amountValue = Number(form.amount.replace(/,/g, ''));
    if (!Number.isFinite(amountValue) || amountValue <= 0) {
      rejectSave('Enter an amount above zero.');
      return;
    }
    // A quick prompt is a template with no refund card, so there is nothing to ask.
    if (mode !== 'quick-prompt' && personalPayment && tagsApply && form.tag === 'Refundable') {
      const rejectRefund = (message: string) => {
        rejectSave(message);
        reveal.now('refund');
      };
      if (!parseDateLabel(form.refundExpectedOn)) {
        rejectRefund('Pick the date you expect it back.');
        return;
      }
      if (form.refundableAmount.trim().length === 0) {
        if (!dialog) {
          rejectRefund('Enter how much you expect back.');
          return;
        }
        setFormError(null);
        askingFullRefundRef.current = true;
        const isFull = await dialog
          .confirm({
            title: 'Is the full amount refundable?',
            message: `Finnri will track ${formatMoney(amountValue)} as coming back. If it's only part of that, enter the amount instead.`,
            confirmLabel: 'Yes, full amount',
            cancelLabel: 'Enter amount',
          })
          .finally(() => {
            askingFullRefundRef.current = false;
          });
        if (!isFull) {
          reveal.now('refund');
          // Focusing while the dialog's window is closing places the cursor but
          // Android drops the keyboard, leaving the keypad typing into the amount.
          // Blurring first, because focus() is ignored on a field that has it.
          refundAmountInputRef.current?.blur();
          setTimeout(() => refundAmountInputRef.current?.focus(), DIALOG_CLOSE_MS);
          return;
        }
        normalizedForm.refundableAmount = form.amount;
        refundIsFullRef.current = true;
        setForm((previous) => ({ ...previous, refundableAmount: previous.amount }));
      } else {
        const refundableAmount = Number(form.refundableAmount.replace(/,/g, ''));
        if (!Number.isFinite(refundableAmount) || refundableAmount <= 0) {
          rejectRefund('Enter how much you expect back.');
          return;
        }
        if (refundableAmount > amountValue) {
          rejectRefund("The refund can't be more than what you paid.");
          return;
        }
      }
    }
    if (isEMICreditCard) {
      const tenure = Number(form.emiTenureMonths);
      const rate = Number(form.emiRatePct || 0);
      if (!Number.isInteger(tenure) || tenure < 1 || tenure > 360) {
        reveal.now('emi');
        rejectSave('Pick how many months the EMI runs.');
        return;
      }
      if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
        reveal.now('emi');
        rejectSave('Enter an interest rate between 0 and 100%.');
        return;
      }
      if (!emiCalculation || isCalculatingEMI) {
        rejectSave('One moment — the EMI schedule is still being worked out.');
        return;
      }
    }
    if (form.splitEnabled && !splitContext) {
      if (form.type !== 'Expense') {
        rejectSave('Only expenses can be split.');
        return;
      }
      // The split card lives inside More details, which may have been closed.
      const rejectSplit = (message: string) => {
        if (isMoreDetailsOpen) {
          reveal.now('split');
        } else {
          reveal.expect('split');
          setMoreDetailsToggled(true);
        }
        rejectSave(message);
      };
      // A friend's EMI group takes nothing else (the API answers 409
      // split_group_holds_emi). The picker no longer offers one; this catches
      // an older draft that still has it chosen.
      const chosenGroup = splitGroups.find((group) => group.id === form.splitGroupId);
      if (chosenGroup?.holds_emi) {
        rejectSplit(`${chosenGroup.name} is for one EMI and holds nothing else. Pick another group, or New.`);
        return;
      }
      if (form.splitParticipants.length === 0) {
        rejectSplit('Add at least one friend to split with.');
        return;
      }
      const totalSplit = form.splitParticipants.reduce(
        (sum, participant) => sum + Number(participant.shareAmount || 0),
        0
      );
      const invalidParticipant = form.splitParticipants.find(
        (participant) =>
          Number(participant.shareAmount || 0) <= 0 ||
          (!participant.friendId && participant.friendName.trim().length === 0)
      );
      if (invalidParticipant) {
        rejectSplit('Everyone in the split needs a name and an amount.');
        return;
      }
      if (totalSplit > amountValue) {
        rejectSplit('The shares add up to more than the total.');
        return;
      }
      // An edit that changes the total of an exact-amount split, leaving every
      // share as it was, would put the whole difference on the payer's share
      // without a word. Ask for the shares instead, as the Split screen does.
      const seeded = seededFormRef.current;
      const seededTotal = roundToPaise(seeded?.amount ?? 0);
      if (
        isEdit &&
        seeded?.splitEnabled &&
        splitShareMode !== 'equal' &&
        seeded.splitParticipants.length > 0 &&
        seededTotal > 0 &&
        seededTotal !== roundToPaise(amountValue) &&
        seeded.splitParticipants.length === form.splitParticipants.length &&
        seeded.splitParticipants.every(
          (participant, index) =>
            participant.friendId === form.splitParticipants[index].friendId &&
            roundToPaise(participant.shareAmount || 0) ===
              roundToPaise(form.splitParticipants[index].shareAmount || 0)
        )
      ) {
        rejectSplit(
          `Shares add up to ${formatMoney(seededTotal, { sign: 'never' })} of ${formatMoney(
            amountValue,
            { sign: 'never' }
          )}. Change the shares, or choose Equally to divide the new total.`
        );
        return;
      }
    }
    if (emiRepeatActive && form.emiTotalInstalments) {
      const total = Number(form.emiTotalInstalments);
      const paid = Number(form.emiPaidInstalments || 1);
      if (!Number.isInteger(total) || total < 1 || total > 600) {
        reveal.now('emi');
        rejectSave('Total EMIs should be between 1 and 600.');
        return;
      }
      if (!Number.isInteger(paid) || paid < 1 || paid > total) {
        reveal.now('emi');
        rejectSave("EMIs paid so far (counting this one) can't be more than the total.");
        return;
      }
    }
    if (personalPayment && form.subscriptionEnabled) {
      // Opens the card's More options, where the field being asked about is.
      const rejectSubscriptionOption = (message: string) => {
        if (isSubscriptionOptionsOpen) {
          reveal.now('subscription-options');
        } else {
          reveal.expect('subscription-options');
          setIsSubscriptionOptionsOpen(true);
        }
        rejectSave(message);
      };
      const subscriptionAmount = Number(form.subscriptionAmount || form.amount);
      const reminderDays = Number(form.subscriptionReminderDays || 0);
      // Name and amount live under the card's More options and start from the
      // payment, so a blank one is a default nobody overrode, not a mistake.
      if (normalizedForm.subscriptionName.trim().length === 0) {
        rejectSubscriptionOption('Give the subscription a name.');
        return;
      }
      if (!Number.isFinite(subscriptionAmount) || subscriptionAmount <= 0) {
        rejectSubscriptionOption('Enter the amount it renews for.');
        return;
      }
      if (!form.subscriptionBillingInterval) {
        reveal.now('subscription');
        rejectSave('Choose how often it repeats.');
        return;
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(form.subscriptionNextDueDate.trim())) {
        reveal.now('subscription');
        rejectSave('Pick the next payment date.');
        return;
      }
      if (!Number.isInteger(reminderDays) || reminderDays < 0 || reminderDays > 30) {
        rejectSubscriptionOption('Reminders can be 0 to 30 days before.');
        return;
      }
      if (
        form.subscriptionCancelBeforeDue &&
        !/^\d{4}-\d{2}-\d{2}$/.test(form.subscriptionCancelOnDate.trim())
      ) {
        rejectSubscriptionOption('Pick when to remind you to cancel.');
        return;
      }
      if (
        (form.subscriptionBillingInterval === 'daily' ||
          form.subscriptionBillingInterval === 'business_daily') &&
        !form.subscriptionAutopay
      ) {
        reveal.now('subscription');
        rejectSave('Daily payments need Autopay turned on.');
        return;
      }
    }

    setFormError(null);
    setIsSaving(true);
    try {
      await onSave({
        ...normalizedForm,
        ...(!personalPayment
          ? {
              accountId: null,
              account: '',
              subscriptionEnabled: false,
            }
          : {}),
      });
      // A rule or habit's pick ("fuel" → the BPCL card) belongs to that kind
      // of spend; it should not become the next unrelated expense's default.
      const autoPicked =
        autoPick != null && autoPick.accountId === form.accountId && !paymentTouchedRef.current;
      if (!isEdit && mode !== 'quick-prompt' && personalPayment && !autoPicked) {
        rememberLastPayment(normalizedForm.type, {
          mode: normalizedForm.mode,
          accountId: normalizedForm.accountId,
        });
      }
      haptics.saved();
      const correction = paymentCorrection();
      onClose();
      if (correction && paymentToken && dialog) {
        void notePaymentCorrection({ token: paymentToken, ...correction, confirm: dialog.confirm });
      }
    } catch (error) {
      // Saving an entry with a split hits an entitlement-gated path. A 402
      // there is an offer, not a validation failure.
      if (captureEntitlement(error)) {
        return;
      }
      // Backed out at the duplicate warning, or a dialog already said why:
      // a stop, not a failure.
      if (error instanceof SaveStopped) {
        return;
      }
      rejectSave(
        getFriendlyErrorMessage(error, "Couldn't save this. Check your connection and try again.")
      );
    } finally {
      setIsSaving(false);
    }
  };

  const addSplitParticipant = () => {
    reveal.expect('split', { align: 'end' });
    const amountValue = toAmount(form.amount);
    const nextCount = form.splitParticipants.length + 1;
    const defaultShare = equalShareAmount(amountValue, nextCount);
    setForm((prev) => ({
      ...prev,
      splitParticipants: rebalanceSplitParticipants(
        [
          ...prev.splitParticipants,
          {
            // The next friend not already in the split: two rows for the
            // same person is never what a second "Add a friend" means.
            friendId:
              splitFriends.find(
                (friend) => !prev.splitParticipants.some((row) => row.friendId === friend.id)
              )?.id ??
              splitFriends[0]?.id ??
              null,
            friendName: '',
            shareAmount: defaultShare,
            direction: 'friend_owes_user',
          },
        ],
        amountValue
      ),
    }));
  };

  /**
   * Everything split evenly. Adding or removing a share redistributes, and so
   * does the "Split equally" button.
   *
   * It writes the percentage as well as the amount, so the result is visible in
   * whichever unit the user is looking at — and so an even split entered before
   * the amount still lands once the amount arrives.
   */
  const rebalanceSplitParticipants = (
    participants: SplitParticipantForm[],
    amountValue = toAmount(form.amount)
  ) => {
    if (participants.length === 0) return participants;
    const sharePercent = equalSharePercent(participants.length);
    const shareAmount = equalShareAmount(amountValue, participants.length);
    return participants.map((participant) => ({ ...participant, sharePercent, shareAmount }));
  };

  const applyEqualSplit = (participants?: SplitParticipantForm[]) => {
    setForm((prev) => {
      const base = participants ?? prev.splitParticipants;
      if (base.length === 0) return prev;
      return {
        ...prev,
        splitParticipants: rebalanceSplitParticipants(base, toAmount(prev.amount)),
      };
    });
    // With no amount there is nothing to write into the amount fields, and a
    // button that leaves the screen exactly as it found it reads as broken.
    // The percentages are the half of the answer that exists either way, so
    // the view moves to where the result is.
    if (!(toAmount(form.amount) > 0)) {
      setSplitShareMode('percentage');
    }
  };

  /**
   * "Equally" holds the split even (P8): the shares follow the total and the
   * number of people, with nothing to type.
   */
  useEffect(() => {
    if (splitShareMode !== 'equal' || !form.splitEnabled) return;
    setForm((prev) => {
      const count = prev.splitParticipants.length;
      if (count === 0) return prev;
      // Already even, perhaps with the spare paisa on a friend rather than the
      // payer: an edit that changes nothing must save the shares it opened on.
      if (isEvenSplit(prev.amount, prev.splitParticipants)) return prev;
      const shareAmount = equalShareAmount(toAmount(prev.amount), count);
      const sharePercent = equalSharePercent(count);
      if (
        prev.splitParticipants.every(
          (participant) =>
            participant.shareAmount === shareAmount && participant.sharePercent === sharePercent
        )
      ) {
        return prev;
      }
      return {
        ...prev,
        splitParticipants: prev.splitParticipants.map((participant) => ({
          ...participant,
          shareAmount,
          sharePercent,
        })),
      };
    });
  }, [form.amount, form.splitEnabled, form.splitParticipants.length, splitShareMode]);

  const updateSplitParticipant = (index: number, updates: Partial<SplitParticipantForm>) => {
    setForm((prev) => ({
      ...prev,
      splitParticipants: prev.splitParticipants.map((participant, participantIndex) =>
        participantIndex === index ? { ...participant, ...updates } : participant
      ),
    }));
  };

  const removeSplitParticipant = (index: number) => {
    setForm((prev) => ({
      ...prev,
      splitParticipants: rebalanceSplitParticipants(
        prev.splitParticipants.filter((_, participantIndex) => participantIndex !== index),
        toAmount(prev.amount)
      ),
    }));
  };

  /**
   * Two or more fields typed since the sheet opened — the point the user
   * chose, where enough work is at stake to be worth a question. The seeded
   * form is the baseline, so an edit or a draft only counts what has been
   * changed in it. Picking a category or a date alone is quick to redo and
   * does not count.
   */
  const isFormDirty = () => {
    const seeded = seededFormRef.current;
    if (!seeded) return false;
    const changed = [
      form.amount !== seeded.amount,
      form.title.trim() !== seeded.title.trim(),
      form.merchant.trim() !== seeded.merchant.trim(),
      form.notes.trim() !== seeded.notes.trim(),
      form.attachment !== seeded.attachment,
      form.splitEnabled !== seeded.splitEnabled,
    ].filter(Boolean).length;
    return changed >= 2;
  };

  /**
   * Every way out — the ×, dragging the sheet down, Android's back gesture —
   * comes through here. Back is the one that bit: the first swipe closes the
   * keyboard and the second closed the sheet, taking everything typed with it.
   * So once two fields have been entered, closing asks first.
   */
  const requestClose = () => {
    if (isSaving) return;
    // Still reading: nothing is on the form to lose, and closing is the Cancel
    // (the caller stops the read and the server returns its credits).
    if (draftReview && isParsing) {
      onClose();
      return;
    }
    if (keepDraftLabel || (mode !== 'audio' && !isFormDirty())) {
      onClose();
      return;
    }
    setIsDiscardDialogVisible(true);
  };

  const backdropStyle = useAnimatedStyle(() => ({ opacity: backdropAnim.value }));

  const panelStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: panelAnim.value }, { translateX: shakeAnim.value }],
  }));

  /**
   * The handle at the top is a real handle now: drag down to close, let go
   * early to spring back. Dragging up, or letting go, also puts a panel that
   * is somehow out of place back where it belongs. A draft review asks before
   * discarding, so it springs back and leaves the choice to that dialog.
   */
  const closeFromDragRef = useRef(() => {});
  closeFromDragRef.current = () => {
    if (splitContext?.onBack) {
      settlePanel();
      splitContext.onBack();
      return;
    }
    if (isSaving || (!keepDraftLabel && (mode === 'audio' || isFormDirty()))) settlePanel();
    requestClose();
  };
  // The gesture is built once; it reaches the current form through the ref.
  const closeFromDrag = useCallback(() => closeFromDragRef.current(), []);

  const dragToClose = useMemo(() => {
    const springBack = motion.enter('base');
    return Gesture.Pan()
      .activeOffsetY([-6, 6])
      .onUpdate((event) => {
        panelAnim.value = Math.max(0, event.translationY);
      })
      .onEnd((event) => {
        if (event.translationY > 120 || event.velocityY > 900) {
          runOnJS(closeFromDrag)();
        } else {
          panelAnim.value = withTiming(0, springBack);
        }
      });
  }, [closeFromDrag, motion, panelAnim]);

  if (!showModal) return null;

  /** The rows and inputs a parse was unsure of, until the user has looked. */
  const isFlagged = (field: DraftFieldKey) => {
    if (draftReview) {
      return (draftPlan?.flagged.includes(field) ?? false) && !checkedDraftFields.includes(field);
    }
    if (field === 'account') return accountNeedsReview;
    return reviewFields.includes(field);
  };
  const fieldsToCheck = draftReview ? draftPendingCount : reviewFields.length;
  const showDraftStatus = draftReview || (isEdit && reviewFields.length > 0);
  const sheetTitle =
    heading ??
    (mode === 'quick-prompt'
      ? isEdit
        ? 'Edit quick prompt'
        : 'New quick prompt'
      : splitContext
        ? isEdit
          ? 'Edit split expense'
          : 'New split expense'
        : // Follows the picker, so choosing "No event" drops the title too.
          !isEdit && eventsApply && selectedEvent
          ? `Add to ${selectedEvent.name}`
          : null);
  // Money set aside for a goal is one person's; it is never split.
  const canSplit =
    !splitContext && mode !== 'quick-prompt' && form.type === 'Expense' && form.tag !== SAVINGS_TAG;
  const canAttach = mode !== 'quick-prompt';
  const modeVisual = paymentModeVisual(form.mode);
  const paymentValue = paymentRowValue(form.mode, form.account, personalPayment);
  const autoPickShown = personalPayment && autoPick != null && autoPick.accountId === form.accountId;
  const paymentDetail =
    !autoPickShown &&
    paymentFromMemory &&
    paymentFromMemory.mode === form.mode &&
    (paymentFromMemory.accountId == null || paymentFromMemory.accountId === form.accountId)
      ? '· last used'
      : personalPayment && !form.account && compatibleAccounts.length === 0
        ? '· no account linked'
        : undefined;
  const moreDetailsSummary = [
    form.merchant.trim(),
    form.notes.trim() ? 'Note' : '',
    tagsApply && form.tag && form.tag !== 'General' ? form.tag : '',
    eventsApply && selectedEvent ? eventLabel(selectedEvent) : eventsApply && form.eventId != null ? 'Event' : '',
    goalApplies && selectedGoal ? goalLabel(selectedGoal) : goalApplies && form.goalId != null ? 'Goal' : '',
    form.attachment ? 'Receipt' : '',
    canSplit && form.splitEnabled ? 'Split' : '',
  ].filter(Boolean);
  const moreDetailsOffer = [
    'Merchant',
    'note',
    tagsApply ? 'tag' : '',
    eventsApply ? 'event' : '',
    canAttach ? 'receipt' : '',
    canSplit ? 'split' : '',
  ]
    .filter(Boolean)
    .join(', ');
  const saveLabel = isEdit
    ? mode === 'quick-prompt'
      ? 'Save prompt'
      : 'Save changes'
    : mode === 'quick-prompt'
      ? 'Create prompt'
      : 'Save';

  const setDateChoice = (date: string) => {
    markDraftFieldChecked('date');
    setForm((prev) => ({ ...prev, date, time: formatTime(new Date()) ?? prev.time }));
  };

  return (
    <Modal
      key={modalKey}
      transparent
      visible={showModal}
      animationType="none" // we handle animations manually for better control
      onShow={handleModalShow}
      onRequestClose={splitContext?.onBack ?? requestClose}>
      {/* A modal is its own window on Android, outside the app's gesture root. */}
      <GestureHandlerRootView style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Animated.View className="absolute inset-0 bg-black/40" style={backdropStyle}>
          <View style={{ flex: 1 }} />
        </Animated.View>
        <Animated.View style={[{ height: '92%', width: '100%' }, panelStyle]}>
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            className="flex-1">
            <View style={[formStyles.panel, { backgroundColor: theme.background }]}>
              {/* The handle and the header both drag the sheet down; a tap on
                  the type control or the × still lands, since the pan only
                  starts after 6dp of vertical travel. */}
              <GestureDetector gesture={dragToClose}>
                <View testID="sheet-drag-handle">
                  <View style={[formStyles.handle, { backgroundColor: theme.borderStrong }]} />
                  <View style={formStyles.header}>
                    <View style={formStyles.headerSide}>
                      {!splitContext && isFlagged('type') ? <CheckTag /> : null}
                    </View>
                    <View style={formStyles.headerCenter}>
                      {splitContext ? (
                        <ThemedText
                          accessibilityRole="header"
                          numberOfLines={1}
                          style={[formStyles.headerTitle, { color: theme.text }]}>
                          {sheetTitle}
                        </ThemedText>
                      ) : (
                        <Segments
                          active={form.type === 'Income' ? 'Income' : 'Expense'}
                          options={[
                            { key: 'Expense', label: 'Expense', testID: 'entry-type-expense' },
                            { key: 'Income', label: 'Income', testID: 'entry-type-income' },
                          ]}
                          onChange={(type) => {
                            markDraftFieldChecked('type');
                            selectTransactionType(type);
                          }}
                          labelSize={14}
                          style={formStyles.typeToggle}
                        />
                      )}
                    </View>
                    <View style={[formStyles.headerSide, formStyles.headerSideEnd]}>
                      <SheetCloseButton onPress={requestClose} />
                    </View>
                  </View>
                </View>
              </GestureDetector>

              <KeyboardAvoidingScreen
                reveal={reveal}
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                style={{ flex: 1 }}
                contentContainerStyle={{ paddingBottom: 16 }}>
                {!splitContext && sheetTitle ? (
                  <View style={formStyles.titleBlock}>
                    <ThemedText style={[formStyles.sheetTitle, { color: theme.text }]}>
                      {sheetTitle}
                    </ThemedText>
                    {mode === 'quick-prompt' ? (
                      <ThemedText tone="muted" style={formStyles.caption}>
                        One tap on this prompt fills all of this in for you.
                      </ThemedText>
                    ) : null}
                  </View>
                ) : null}

                {draftReview && aiReview?.sourceText ? (
                  <View style={formStyles.sourceBlock}>
                    <TransactionDraftSource
                      inputSource={aiReview.inputSource}
                      sourceText={aiReview.sourceText}
                    />
                  </View>
                ) : null}

                {draftReview && isParsing ? (
                  <>
                    <View style={formStyles.amountBlock}>
                      <TransactionDraftStatus
                        isParsing
                        fieldsToCheck={0}
                        hasReviewMetadata={false}
                      />
                    </View>
                    <DraftSkeleton />
                  </>
                ) : (
                  <>
                    <View style={formStyles.amountBlock}>
                      {fastEntry ? (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="Edit amount"
                          onPress={focusAmountKeypad}
                          style={formStyles.amountTouch}>
                          <AmountDisplay value={form.amount} active={isKeypadVisible} />
                        </Pressable>
                      ) : (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="Edit amount"
                          onPress={() => amountInputRef.current?.focus()}
                          style={formStyles.amountRow}>
                          <ThemedText tone="muted" style={formStyles.amountSymbol}>
                            {CURRENCY_SYMBOL}
                          </ThemedText>
                          <TextInput
                            ref={amountInputRef}
                            testID="entry-amount-input"
                            accessibilityLabel="Amount"
                            value={form.amount}
                            onChangeText={(text) => {
                              handleAmountChange(text);
                              markDraftFieldChecked('amount');
                            }}
                            keyboardType="decimal-pad"
                            placeholder="0"
                            placeholderTextColor={theme.muted}
                            selectionColor={accent}
                            style={[
                              formStyles.amountInput,
                              { color: isFlagged('amount') ? theme.warning : theme.text },
                            ]}
                          />
                        </Pressable>
                      )}

                      {canScanReceipt ? (
                        <PressableView
                          testID="scan-receipt"
                          onPress={onRequestReceiptScan}
                          accessibilityRole="button"
                          accessibilityLabel="Scan a bill"
                          accessibilityHint="Photograph a bill or pick a photo, and Finnri fills in this entry."
                          hitSlop={6}
                          style={formStyles.scanLink}
                          pressedStyle={formStyles.pressed}>
                          <MaterialCommunityIcons name="camera-outline" size={18} color={theme.text} />
                          <ThemedText style={[formStyles.scanLabel, { color: theme.text }]}>
                            Scan a bill
                          </ThemedText>
                        </PressableView>
                      ) : null}

                      {showDraftStatus ? (
                        <TransactionDraftStatus
                          isParsing={false}
                          fieldsToCheck={fieldsToCheck}
                          hasReviewMetadata={draftReview ? hasReviewMetadata : true}
                          // Once every flagged field has been answered the line
                          // reads "No issues flagged", and a question left under
                          // it would contradict it.
                          clarifications={fieldsToCheck > 0 ? aiReview?.clarifications : undefined}
                        />
                      ) : null}
                      {draftReview && aiReview?.smartSortingDisabled ? (
                        <ThemedText tone="muted" style={[formStyles.caption, formStyles.centered]}>
                          Smart Sorting is off, so pick the category and payment details yourself.
                        </ThemedText>
                      ) : null}
                    </View>

                    {/* Optional on the capture path, where a blank title saves
                        as the merchant or category; asked for everywhere else. */}
                    <View
                      style={[
                        formStyles.titleField,
                        isFlagged('title')
                          ? { backgroundColor: theme.warningSurface, borderColor: theme.warningBorder }
                          : { backgroundColor: theme.card, borderColor: theme.border },
                      ]}>
                      <TextInput
                        ref={titleInputRef}
                        testID="entry-title-input"
                        accessibilityLabel="What was it for?"
                        value={form.title}
                        onChangeText={(title) => {
                          handleTitleChange(title);
                          markDraftFieldChecked('title');
                        }}
                        onFocus={() => setIsTitleFocused(true)}
                        onBlur={() => setIsTitleFocused(false)}
                        onSubmitEditing={fastEntry ? focusAmountKeypad : undefined}
                        returnKeyType={fastEntry ? 'next' : 'done'}
                        placeholder={fastEntry ? 'What was it for? (optional)' : 'What was this for?'}
                        placeholderTextColor={theme.muted}
                        selectionColor={accent}
                        style={[formStyles.titleInput, { color: theme.text }]}
                      />
                      {isFlagged('title') ? <CheckTag /> : null}
                    </View>

                    {/* Who paid comes before what they paid with. Below it, the
                        user met "Paid with" and their own accounts first, with
                        no way yet to say that a friend had paid. */}
                    {splitContext?.fields ? <View style={formStyles.splitFields}>{splitContext.fields}</View> : null}

                    <View
                      style={[
                        formStyles.fieldsCard,
                        { backgroundColor: theme.card, borderColor: theme.border },
                      ]}>
                      {/* A set-aside is always Savings: nothing to choose. */}
                      {savingsForm ? null : (
                        <LabelRow
                          testID="entry-category-picker"
                          accessibilityLabel={`Category ${displayedCategory}`}
                          label="Category"
                          value={displayedCategory}
                          icon={displayedCategoryVisual.icon}
                          iconColor={displayedCategoryVisual.color}
                          flagged={isFlagged('category')}
                          onPress={() => {
                            markDraftFieldChecked('category');
                            setIsCategoryPickerVisible(true);
                          }}
                        />
                      )}
                      <LabelRow
                        testID={personalPayment ? 'entry-account-picker' : 'entry-mode-picker'}
                        accessibilityLabel={`${paymentLanguage.label} ${paymentValue}`}
                        label={paymentLanguage.label}
                        value={paymentValue}
                        detail={paymentDetail}
                        icon={modeVisual.icon}
                        iconColor={theme.muted}
                        flagged={isFlagged('mode') || (personalPayment && isFlagged('account'))}
                        divider={!savingsForm}
                        onPress={() => {
                          markDraftFieldChecked('mode');
                          markDraftFieldChecked('account');
                          setIsModePickerVisible(true);
                        }}
                      />
                      {autoPickShown && autoPick ? (
                        <View testID="entry-payment-pick-reason" style={formStyles.pickReason}>
                          <MaterialCommunityIcons
                            name={autoPick.suggestion.source === 'rule' ? 'pin-outline' : 'history'}
                            size={14}
                            color={theme.muted}
                          />
                          <ThemedText tone="muted" style={formStyles.pickReasonText}>
                            {describePaymentPick(autoPick.suggestion, autoPick.accountName)}
                          </ThemedText>
                        </View>
                      ) : null}
                      {/* A quick prompt is a template: the date is whenever it is
                          used, so it has none. */}
                      {mode !== 'quick-prompt' ? (
                        <LabelRow label="Date" divider flagged={isFlagged('date')}>
                          <View style={formStyles.dateChips}>
                            {dateChoices.map((choice) => (
                              <DateChip
                                key={choice.key}
                                testID={`entry-date-${choice.key}`}
                                label={choice.label}
                                selected={form.date === choice.value}
                                onPress={() => setDateChoice(choice.value)}
                              />
                            ))}
                            <DateChip
                              testID="entry-date-pick"
                              accessibilityLabel={isCustomDate ? `Date ${form.date}` : 'Pick a date'}
                              icon="calendar-blank-outline"
                              label={isCustomDate ? shortDateLabel(form.date) : undefined}
                              selected={isCustomDate}
                              onPress={() => {
                                markDraftFieldChecked('date');
                                handleOpenDatePicker();
                              }}
                            />
                          </View>
                        </LabelRow>
                      ) : null}
                    </View>

                    {!fastEntry && visibleCategorySuggestions.length > 0 ? (
                      <View style={formStyles.block}>
                        <ThemedText tone="muted" style={formStyles.caption}>
                          Suggested from history
                        </ThemedText>
                        <View style={formStyles.chipWrap}>
                          {visibleCategorySuggestions.map((suggestion) => (
                            <PressableView
                              key={suggestion}
                              accessibilityRole="button"
                              onPress={() => selectCategory(suggestion)}
                              style={[
                                formStyles.chip,
                                { backgroundColor: theme.card, borderColor: theme.border },
                              ]}
                              pressedStyle={formStyles.pressed}>
                              <MaterialCommunityIcons
                                name="creation-outline"
                                size={16}
                                color={theme.text}
                              />
                              <ThemedText style={[formStyles.chipLabel, { color: theme.text }]}>
                                {suggestion}
                              </ThemedText>
                            </PressableView>
                          ))}
                        </View>
                      </View>
                    ) : null}

                    {draftReview && accountMatches.length > 1 ? (
                      <View
                        testID="account-match-choice"
                        style={[formStyles.notice, { backgroundColor: theme.card, borderColor: theme.border }]}>
                        <ThemedText style={[formStyles.noticeTitle, { color: theme.text }]}>
                          Which one did you mean?
                        </ThemedText>
                        <ThemedText tone="muted" style={formStyles.caption}>
                          More than one saved account fits what you said.
                        </ThemedText>
                        <View style={formStyles.chipWrap}>
                          {accountMatches.slice(0, 4).map((match) => {
                            const selected = form.accountId === match.id;
                            return (
                              <PressableView
                                key={match.id}
                                accessibilityRole="button"
                                accessibilityState={{ selected }}
                                onPress={() => {
                                  markDraftFieldChecked('account');
                                  notePaymentChosen();
                                  setForm((p) => ({ ...p, accountId: match.id, account: match.name }));
                                }}
                                style={[
                                  formStyles.chip,
                                  {
                                    backgroundColor: selected ? theme.selectedFill : theme.card,
                                    borderColor: selected ? theme.selectedBorder : theme.border,
                                  },
                                ]}
                                pressedStyle={formStyles.pressed}>
                                <ThemedText
                                  style={[
                                    formStyles.chipLabel,
                                    { color: theme.text, fontWeight: selected ? '700' : '500' },
                                  ]}>
                                  {match.name}
                                </ThemedText>
                              </PressableView>
                            );
                          })}
                        </View>
                        {newAccountSuggestion && onSetupSuggestedAccount ? (
                          <Button
                            testID="account-match-new"
                            label="None of these — add a new account"
                            variant="outline"
                            icon="plus"
                            height={40}
                            onPress={() => onSetupSuggestedAccount(newAccountSuggestion)}
                          />
                        ) : null}
                      </View>
                    ) : null}

                    {!fastEntry && personalPayment && visibleAccountSuggestion && onSetupSuggestedAccount ? (
                      <View
                        testID="account-suggestion"
                        style={[formStyles.notice, { backgroundColor: theme.card, borderColor: theme.border }]}>
                        <ThemedText style={[formStyles.noticeTitle, { color: theme.text }]}>
                          Add {visibleAccountSuggestion.name}?
                        </ThemedText>
                        <ThemedText tone="muted" style={formStyles.caption}>
                          {form.type === 'Income'
                            ? 'Use it to record where this money was received. Review the details or create it now.'
                            : 'Use it to keep this payment linked. Review the details or create it now.'}
                        </ThemedText>
                        <View style={formStyles.buttonRow}>
                          <Button
                            label="Set up account"
                            variant="outline"
                            height={36}
                            onPress={() => onSetupSuggestedAccount(visibleAccountSuggestion)}
                          />
                          <Button
                            label={autoCreatingAccount ? 'Creating…' : 'Create one for me'}
                            variant="outline"
                            height={36}
                            disabled={autoCreatingAccount}
                            onPress={() => void handleAutoCreateSuggestedAccount(visibleAccountSuggestion)}
                          />
                        </View>
                      </View>
                    ) : null}

                    {draftReview && refundReceived ? (
                      <View
                        testID="refund-received-card"
                        style={[
                          formStyles.notice,
                          formStyles.noticeRow,
                          { backgroundColor: theme.card, borderColor: theme.border },
                        ]}>
                        <View style={{ flex: 1 }}>
                          <ThemedText style={[formStyles.noticeTitle, { color: theme.text }]}>
                            Also record the {formatMoney(refundReceived.amount)} refund?
                          </ThemedText>
                          <ThemedText tone="muted" style={formStyles.caption}>
                            {recordRefund
                              ? 'Saved as a separate income on the same account, so the purchase keeps its full amount.'
                              : 'Only the purchase will be saved.'}
                          </ThemedText>
                        </View>
                        <HapticSwitch
                          testID="refund-received-switch"
                          value={recordRefund}
                          onValueChange={onRecordRefundChange}
                          trackColor={{ false: theme.border, true: accent }}
                        />
                      </View>
                    ) : null}

                    <View style={formStyles.feedback}>{renderAutoCreateFeedback()}</View>

                    <View style={formStyles.block}>
                      <FormDisclosure
                        testID="entry-more-details"
                        label="More details"
                        summary={
                          moreDetailsSummary.length > 0 ? moreDetailsSummary.join(' · ') : moreDetailsOffer
                        }
                        expanded={isMoreDetailsOpen}
                        onToggle={() => setMoreDetailsToggled(!isMoreDetailsOpen)}>
                        <View
                          style={[
                            formStyles.fieldsCard,
                            formStyles.flush,
                            { backgroundColor: theme.card, borderColor: theme.border },
                          ]}>
                          <LabelRow label="Merchant" flagged={isFlagged('merchant')}>
                            <TextInput
                              testID="entry-merchant-input"
                              accessibilityLabel="Merchant"
                              value={form.merchant}
                              onChangeText={(merchant) => {
                                markDraftFieldChecked('merchant');
                                handleMerchantChange(merchant);
                              }}
                              placeholder="Shop or service"
                              placeholderTextColor={theme.muted}
                              selectionColor={accent}
                              style={[formStyles.rowInput, { color: theme.text }]}
                            />
                          </LabelRow>
                          <LabelRow label="Note" divider flagged={isFlagged('notes')}>
                            <TextInput
                              testID="entry-notes-input"
                              accessibilityLabel="Note"
                              multiline
                              value={form.notes}
                              onChangeText={(notes) => {
                                markDraftFieldChecked('notes');
                                setForm((p) => ({ ...p, notes }));
                              }}
                              placeholder="Add a note"
                              placeholderTextColor={theme.muted}
                              selectionColor={accent}
                              style={[formStyles.rowInput, formStyles.noteInput, { color: theme.text }]}
                            />
                          </LabelRow>
                          {tagsApply ? (
                            <LabelRow
                              testID="entry-tag-picker"
                              label="Tag"
                              value={form.tag || 'General'}
                              icon={tagIcon(form.tag || 'General')}
                              iconColor={theme.text}
                              flagged={isFlagged('tag')}
                              divider
                              onPress={() => {
                                markDraftFieldChecked('tag');
                                setIsTagPickerVisible(true);
                              }}
                            />
                          ) : null}
                          {eventsApply ? (
                            <LabelRow
                              testID="entry-event-picker"
                              label="Event"
                              value={
                                selectedEvent
                                  ? eventLabel(selectedEvent)
                                  : form.eventId != null
                                    ? 'Event'
                                    : 'None'
                              }
                              // The event's own emoji leads its name, so the
                              // generic icon is only for "None".
                              icon={selectedEvent?.emoji ? undefined : 'party-popper'}
                              iconColor={theme.text}
                              divider
                              onPress={() => setIsEventPickerVisible(true)}
                            />
                          ) : null}
                          {goalApplies ? (
                            <LabelRow
                              testID="entry-goal-picker"
                              label="Goal"
                              value={
                                selectedGoal
                                  ? goalLabel(selectedGoal)
                                  : form.goalId != null
                                    ? 'Goal'
                                    : 'None'
                              }
                              icon={selectedGoal?.emoji ? undefined : 'piggy-bank-outline'}
                              iconColor={theme.text}
                              divider
                              onPress={() => setIsGoalPickerVisible(true)}
                            />
                          ) : null}
                          {canAttach ? (
                            <TransactionReceiptField
                              attachment={form.attachment}
                              error={attachmentError}
                              divider
                              onPick={handlePickAttachment}
                              onRemove={handleRemoveAttachment}
                            />
                          ) : null}
                        </View>
                        {canSplit ? (
                          <View {...reveal.target('split')} style={formStyles.splitCard}>
                            <TransactionSplitFields
                              form={form}
                              setForm={setForm}
                              onTurnedOn={() => reveal.expect('split')}
                              friends={splitFriends}
                              groups={splitGroups}
                              shareMode={splitShareMode}
                              onChangeShareMode={setSplitShareMode}
                              onApplyEqualSplit={applyEqualSplit}
                              onAddParticipant={addSplitParticipant}
                              onUpdateParticipant={updateSplitParticipant}
                              onRemoveParticipant={removeSplitParticipant}
                            />
                          </View>
                        ) : null}
                      </FormDisclosure>
                    </View>

                    {personalPayment && mode !== 'quick-prompt' && tagsApply && form.tag === 'EMI' && (
                      <View {...reveal.target('emi')}>
                        <TransactionEmiFields
                          isEdit={isEdit}
                          emiLink={emiLink}
                          paymentMode={form.mode}
                          isCardConversion={isEMICreditCard}
                          cardName={selectedAccount?.name}
                          canRepeat={canRepeatEmi}
                          repeatActive={emiRepeatActive}
                          nextDebit={emiNextDebit}
                          totalInstalments={form.emiTotalInstalments}
                          paidInstalments={form.emiPaidInstalments}
                          tenureMonths={form.emiTenureMonths}
                          ratePct={form.emiRatePct}
                          firstInstallment={emiFirstInstallment}
                          calculation={emiCalculation}
                          calculationError={emiCalculationError}
                          isCalculating={isCalculatingEMI}
                          onChangeRepeat={(repeats) => {
                            if (repeats) reveal.expect('emi', { align: 'end' });
                            setEmiRepeats(repeats);
                          }}
                          onChangeTotalInstalments={(emiTotalInstalments) =>
                            setForm((previous) => ({ ...previous, emiTotalInstalments }))
                          }
                          onChangePaidInstalments={(emiPaidInstalments) =>
                            setForm((previous) => ({ ...previous, emiPaidInstalments }))
                          }
                          onChangeTenure={(emiTenureMonths) =>
                            setForm((previous) => ({ ...previous, emiTenureMonths }))
                          }
                          onChangeRate={(emiRatePct) =>
                            setForm((previous) => ({ ...previous, emiRatePct }))
                          }
                        />
                      </View>
                    )}

                    {mode !== 'quick-prompt' && personalPayment && tagsApply && form.tag === 'Refundable' && (
                      <View {...reveal.target('refund')}>
                        <TransactionRefundFields
                          refundableAmount={form.refundableAmount}
                          fullAmount={form.amount}
                          amountInputRef={refundAmountInputRef}
                          expectedOn={form.refundExpectedOn}
                          reminderEnabled={form.refundReminderEnabled}
                          onChangeAmount={(refundableAmount) => {
                            refundIsFullRef.current =
                              toAmount(refundableAmount) > 0 &&
                              toAmount(refundableAmount) === toAmount(form.amount);
                            setFormError(null);
                            setForm((previous) => ({ ...previous, refundableAmount }));
                          }}
                          onChangeExpectedOn={(refundExpectedOn) => {
                            setFormError(null);
                            setForm((previous) => ({ ...previous, refundExpectedOn }));
                          }}
                          onToggleReminder={() =>
                            setForm((previous) => ({
                              ...previous,
                              refundReminderEnabled: !previous.refundReminderEnabled,
                            }))
                          }
                        />
                      </View>
                    )}

                    {mode !== 'quick-prompt' &&
                      !isEdit &&
                      personalPayment &&
                      !emiRepeatActive &&
                      // Income always offers it (device feedback 2026-11-17): a
                      // salary is the commonest thing anyone receives monthly,
                      // and income has no tags to reach it through.
                      (form.subscriptionEnabled ||
                        form.type === 'Income' ||
                        (tagsApply && form.tag === 'Subscription')) && (
                        <View {...reveal.target('subscription')}>
                          <TransactionSubscriptionFields
                            form={form}
                            setForm={setForm}
                            onOpenNextPaymentDatePicker={handleOpenSubscriptionDatePicker}
                            optionsOpen={isSubscriptionOptionsOpen}
                            onToggleOptions={() => setIsSubscriptionOptionsOpen((open) => !open)}
                            onOpenCancellationDatePicker={async () => {
                              const date = await pickDate({
                                title: 'Cancellation reminder date',
                                value: form.subscriptionCancelOnDate
                                  ? new Date(`${form.subscriptionCancelOnDate}T12:00:00`)
                                  : new Date(),
                                minimumDate: new Date(),
                              });
                              if (date) {
                                setForm((p) => ({ ...p, subscriptionCancelOnDate: formatApiDate(date) }));
                              }
                            }}
                          />
                        </View>
                      )}
                  </>
                )}
              </KeyboardAvoidingScreen>

              {/* Pinned under the scroll: the keypad on the capture path, and
                  Save everywhere, so saving never needs a scroll. */}
              <View
                style={[formStyles.footer, { backgroundColor: theme.background, paddingBottom: footerBottom }]}>
                {isKeypadVisible && (
                  <>
                    {quickFills.length > 0 && (
                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        keyboardShouldPersistTaps="handled"
                        contentContainerStyle={formStyles.quickFills}>
                        {quickFills.map((fill) => {
                          const visual = categoryVisual(fill.category, form.type);
                          return (
                            <PressableView
                              key={fill.key}
                              testID={`quick-fill-${fill.key}`}
                              accessibilityRole="button"
                              accessibilityLabel={
                                fill.kind === 'merchant'
                                  ? `${fill.label}, ${fill.category}`
                                  : `Category ${fill.label}`
                              }
                              onPress={() => applyQuickFill(fill)}
                              style={[formStyles.chip, { backgroundColor: theme.card, borderColor: theme.border }]}
                              pressedStyle={formStyles.pressed}>
                              <MaterialCommunityIcons name={visual.icon} size={16} color={visual.color} />
                              <ThemedText numberOfLines={1} style={[formStyles.chipLabel, { color: theme.text }]}>
                                {fill.label}
                              </ThemedText>
                            </PressableView>
                          );
                        })}
                      </ScrollView>
                    )}
                    <AmountKeypad value={form.amount} onChange={handleAmountChange} />
                  </>
                )}
                <PrimaryButton
                  testID="entry-save-button"
                  label={draftReview && isParsing ? 'Reading your entry…' : saveLabel}
                  loading={isSaving || (draftReview && isParsing)}
                  disabled={fastEntry && !amountEntered}
                  onPress={handleConfirmEntry}
                />
                {keepDraftLabel && !(draftReview && isParsing) ? (
                  <Button
                    testID="entry-keep-draft"
                    label={keepDraftLabel}
                    variant="outline"
                    height={50}
                    disabled={isSaving}
                    accessibilityHint="Keeps your changes on this row. Save them later with the rest."
                    onPress={requestClose}
                  />
                ) : null}
                {draftReview && isParsing ? (
                  <Pressable
                    hitSlop={4}
                    testID="entry-cancel-reading"
                    accessibilityRole="button"
                    accessibilityHint="Stops reading this entry. No credits are used."
                    onPress={requestClose}
                    style={formStyles.deleteLink}>
                    <ThemedText tone="muted" style={formStyles.deleteLabel}>
                      Cancel
                    </ThemedText>
                  </Pressable>
                ) : null}
                {onDelete && (
                  <Pressable
                    hitSlop={4}
                    accessibilityRole="button"
                    accessibilityState={{ disabled: isDeleting || isSaving, busy: isDeleting }}
                    disabled={isDeleting || isSaving}
                    onPress={() => setIsDeleteDialogVisible(true)}
                    style={formStyles.deleteLink}>
                    <ThemedText tone="negative" style={formStyles.deleteLabel}>
                      Delete prompt
                    </ThemedText>
                  </Pressable>
                )}
                {formError && (
                  <ThemedText tone="negative" style={[formStyles.caption, formStyles.centered]}>
                    {formError}
                  </ThemedText>
                )}
              </View>
              {splitContext?.overlay ? (
                <View style={{ position: 'absolute', inset: 0, backgroundColor: theme.background }}>
                  {splitContext.overlay}
                </View>
              ) : null}
            </View>
          </KeyboardAvoidingView>
        </Animated.View>

        <TransactionDateSheet
          visible={isDatePickerVisible}
          value={pendingDate}
          onChange={setPendingDate}
          onClose={() => setIsDatePickerVisible(false)}
          onConfirm={handleConfirmDatePicker}
        />

        <TransactionPaymentPicker
          visible={isModePickerVisible}
          title={paymentLanguage.label}
          modes={modeOptions}
          accounts={accounts}
          selectedMode={form.mode}
          selectedAccountId={form.accountId}
          showAccounts={personalPayment}
          onClose={() => setIsModePickerVisible(false)}
          onSelect={(nextMode, account) => {
            haptics.select();
            notePaymentChosen();
            setPaymentFromMemory(null);
            setForm((p) =>
              account
                ? { ...p, mode: nextMode, accountId: account.id, account: account.name }
                : resolveEntryFormAccount({ ...p, mode: nextMode, accountId: null, account: '' })
            );
            setIsModePickerVisible(false);
          }}
          suggestion={actionableAccountSuggestion}
          isAutoCreating={autoCreatingAccount}
          autoCreateError={autoCreateAccountError}
          onSetupSuggestedAccount={onSetupSuggestedAccount}
          onAutoCreateSuggestedAccount={
            onAutoCreateSuggestedAccount
              ? (suggestion) => void handleAutoCreateSuggestedAccount(suggestion)
              : undefined
          }
          onManageAccounts={onManageAccounts}
        />

        <TransactionCategoryPicker
          visible={isCategoryPickerVisible}
          selected={form.category}
          type={form.type}
          options={selectableCategoryOptions}
          suggestions={visibleCategorySuggestions}
          customCategory={customCategory}
          onChangeCustomCategory={setCustomCategory}
          onClose={() => setIsCategoryPickerVisible(false)}
          onSelect={(category) => {
            selectCategory(category);
            setIsCategoryPickerVisible(false);
          }}
          onAddCustom={() => {
            if (!customCategory.trim()) return;
            // Kept for this user, not just this entry: the next form offers it
            // too. A built-in typed by another name comes back as the built-in.
            const nextCategory = keepCustomCategory(
              sessionToken,
              // Inner runs of spaces collapsed, as the server keeps the name.
              normalizeCategoryValue(customCategory.replace(/\s+/g, ' '), form.type),
              customCategoryType
            );
            selectCategory(nextCategory);
            setCustomCategory('');
            setIsCategoryPickerVisible(false);
          }}
          removable={customCategories}
          onRemoveCustom={
            sessionToken
              ? (category) => removeCustomCategory(sessionToken, category, customCategoryType)
              : undefined
          }
        />

        <TransactionTagPicker
          visible={isTagPickerVisible}
          selected={form.tag}
          // A quick prompt would make goal-less set-asides on every use.
          hideSavings={Boolean(splitContext) || mode === 'quick-prompt'}
          onClose={() => setIsTagPickerVisible(false)}
          onSelect={(tag) => {
            haptics.select();
            // These tags open a card of their own below the fold.
            const openedCard = tagCards[tag];
            if (openedCard && tag !== form.tag) reveal.expect(openedCard);
            setForm((p) => {
              // A set-aside is filed under Savings; leaving Savings gives the
              // category back to the title.
              if (tag === SAVINGS_TAG && p.tag !== SAVINGS_TAG) {
                categoryChosenRef.current = true;
                // Savings is one person's money; a split cannot be one.
                return { ...p, tag, category: SAVINGS_CATEGORY, splitEnabled: false };
              }
              if (tag !== SAVINGS_TAG && p.tag === SAVINGS_TAG && p.category === SAVINGS_CATEGORY) {
                categoryChosenRef.current = false;
                return followCategoryMode({
                  ...p,
                  tag,
                  category: inferCategory(p.title, p.merchant, p.type),
                });
              }
              return { ...p, tag };
            });
            setIsTagPickerVisible(false);
          }}
        />

        <EventPickerSheet
          visible={isEventPickerVisible}
          selectedId={form.eventId}
          day={eventDay}
          onClose={() => setIsEventPickerVisible(false)}
          onSelect={(event) => {
            haptics.select();
            setForm((p) => ({ ...p, eventId: event?.id ?? null }));
            setIsEventPickerVisible(false);
          }}
        />

        <GoalPickerSheet
          visible={isGoalPickerVisible}
          selectedId={form.goalId}
          onClose={() => setIsGoalPickerVisible(false)}
          onSelect={(goalId) => {
            haptics.select();
            setForm((p) => ({ ...p, goalId }));
            setIsGoalPickerVisible(false);
          }}
        />

        <ThemedDeleteDialog
          visible={isDiscardDialogVisible}
          title={
            mode === 'audio'
              ? 'Discard this draft?'
              : isEdit
                ? 'Discard your changes?'
                : mode === 'quick-prompt'
                  ? 'Discard this prompt?'
                  : `Discard this ${form.type === 'Income' ? 'income' : 'expense'}?`
          }
          message={
            mode === 'audio'
              ? "What Finnri picked up, and any changes you made, won't be saved."
              : isEdit
                ? "Your changes won't be saved."
                : "What you've entered won't be saved."
          }
          cancelLabel="Keep editing"
          confirmLabel="Discard"
          onCancel={() => setIsDiscardDialogVisible(false)}
          onConfirm={() => {
            setIsDiscardDialogVisible(false);
            onClose();
          }}
        />

        <ThemedDeleteDialog
          visible={isDeleteDialogVisible}
          title="Delete this prompt?"
          message="It goes from Home. Transactions you already added with it stay."
          cancelLabel="Keep it"
          confirmLabel="Delete"
          onCancel={() => setIsDeleteDialogVisible(false)}
          onConfirm={() => void confirmDelete()}
        />

        <UpgradeSheet
          visible={upgradeSheetVisible}
          entitlement={entitlement}
          onClose={dismissUpgrade}
        />
      </GestureHandlerRootView>
    </Modal>
  );
}

/** A 32dp chip in the Date row: Today, Yesterday, or the calendar (board R2-Entry). */
function DateChip({
  label,
  icon,
  selected,
  onPress,
  testID,
  accessibilityLabel,
}: {
  label?: string;
  icon?: keyof typeof MaterialCommunityIcons.glyphMap;
  selected: boolean;
  onPress: () => void;
  testID?: string;
  accessibilityLabel?: string;
}) {
  const { colors } = useThemeTokens();
  return (
    <PressableView
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[
        formStyles.dateChip,
        !label && formStyles.dateChipIcon,
        {
          backgroundColor: selected ? colors.selectedFill : colors.card,
          borderColor: selected ? colors.selectedBorder : colors.border,
        },
      ]}
      pressedStyle={formStyles.pressed}>
      {icon ? <MaterialCommunityIcons name={icon} size={18} color={colors.text} /> : null}
      {label ? (
        <ThemedText
          numberOfLines={1}
          style={[formStyles.dateChipLabel, { color: colors.text, fontWeight: selected ? '700' : '500' }]}>
          {label}
        </ThemedText>
      ) : null}
    </PressableView>
  );
}

/** Boards R2-Entry, R2-Draft, R2-Split and R4-Edit; 1px on a board is 1dp. */
/** The Today · Yesterday chips, as of `now`. */
export const buildDateChoices = (now: Date) => {
  const yesterday = new Date(now);
  // setDate rather than subtracting 24h, so the DST day that is 23 hours
  // long still resolves to yesterday's date.
  yesterday.setDate(yesterday.getDate() - 1);
  return [
    { key: 'today', label: 'Today', value: formatDateLabel(now) },
    { key: 'yesterday', label: 'Yesterday', value: formatDateLabel(yesterday) },
  ];
};

const formStyles = StyleSheet.create({
  pickReason: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    paddingBottom: 12,
  },
  pickReasonText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 16,
  },
  panel: {
    flex: 1,
    overflow: 'hidden',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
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
    paddingHorizontal: 8,
  },
  headerSide: {
    width: 56,
    alignItems: 'flex-start',
  },
  headerSideEnd: {
    alignItems: 'flex-end',
  },
  headerCenter: {
    flex: 1,
    alignItems: 'center',
  },
  headerTitle: {
    fontSize: 17,
    lineHeight: 22,
    fontWeight: '700',
  },
  typeToggle: {
    width: 220,
  },
  titleBlock: {
    alignItems: 'center',
    gap: 2,
    paddingTop: 6,
    paddingHorizontal: 16,
  },
  sheetTitle: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '700',
  },
  sourceBlock: {
    marginTop: 4,
    marginHorizontal: 16,
  },
  amountBlock: {
    alignItems: 'center',
    paddingTop: 10,
    paddingHorizontal: 16,
  },
  amountTouch: {
    alignSelf: 'stretch',
  },
  amountRow: {
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: 8,
  },
  amountSymbol: {
    fontSize: 30,
    lineHeight: 36,
    fontWeight: '500',
  },
  amountInput: {
    minWidth: 48,
    padding: 0,
    fontSize: 46,
    lineHeight: 56,
    fontWeight: '700',
    letterSpacing: -0.5,
    fontVariant: ['tabular-nums'],
  },
  scanLink: {
    height: 36,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
  },
  scanLabel: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
  },
  titleField: {
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 10,
    marginHorizontal: 16,
    paddingLeft: 14,
    paddingRight: 10,
    borderWidth: 1,
    borderRadius: 14,
  },
  titleInput: {
    flex: 1,
    minWidth: 0,
    height: 46,
    padding: 0,
    fontSize: 15,
  },
  fieldsCard: {
    marginTop: 12,
    marginHorizontal: 16,
    borderWidth: 1,
    borderRadius: 16,
    overflow: 'hidden',
  },
  flush: {
    marginTop: 0,
    marginHorizontal: 0,
  },
  dateChips: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dateChip: {
    height: 32,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderRadius: 16,
  },
  dateChipIcon: {
    width: 40,
    paddingHorizontal: 0,
    justifyContent: 'center',
  },
  dateChipLabel: {
    fontSize: 13,
    lineHeight: 18,
  },
  rowInput: {
    flex: 1,
    minWidth: 0,
    minHeight: 40,
    padding: 0,
    fontSize: 14,
  },
  // A one-line note sits on the label's line; a longer one grows the row.
  noteInput: {
    paddingVertical: 14,
    textAlignVertical: 'top',
  },
  block: {
    gap: 8,
    marginTop: 8,
    marginHorizontal: 16,
  },
  splitFields: {
    marginTop: 12,
  },
  splitCard: {
    marginTop: 8,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    height: 36,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderRadius: 18,
  },
  chipLabel: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
  },
  notice: {
    gap: 6,
    marginTop: 8,
    marginHorizontal: 16,
    padding: 14,
    borderWidth: 1,
    borderRadius: 16,
  },
  noticeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  noticeTitle: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '700',
  },
  buttonRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 4,
  },
  feedback: {
    marginHorizontal: 16,
  },
  caption: {
    fontSize: 12,
    lineHeight: 16,
  },
  centered: {
    textAlign: 'center',
  },
  footer: {
    gap: 10,
    paddingTop: 10,
    paddingHorizontal: 16,
  },
  quickFills: {
    gap: 8,
    paddingRight: 4,
  },
  deleteLink: {
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteLabel: {
    fontSize: 14,
    lineHeight: 18,
    fontWeight: '600',
  },
  skeleton: {
    gap: 0,
  },
  skeletonAmount: {
    height: 56,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  skeletonRow: {
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
  },
  skeletonLabel: {
    width: 84,
    fontSize: 13,
    lineHeight: 18,
  },
  pressed: {
    opacity: 0.7,
  },
});
