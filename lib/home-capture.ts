import { DEFAULT_CURRENCY } from '@/constants/Currency';
import {
  accountPaysThroughMode,
  getAccountTypeForPaymentMode,
  getPreferredAccountForPaymentMode,
  paymentModeForAccountType,
  type Account,
} from '@/lib/accounts';
import type { QuickPrompt } from '@/components/home/QuickPrompts';
import { DEFAULT_CATEGORY } from '@/lib/categories';
import { captureCreditsFor, creditShortfall, type CaptureKind } from '@/lib/credit-gate';
import { formatTime } from '@/lib/datetime';
import { toAmountInputValue } from '@/lib/money';
import { ParseApiError, type ParseResponse } from '@/lib/parse';
import type { BlockedAIReason } from '@/lib/plans-prompt';
import { quickPromptToForm } from '@/lib/quick-prompts';
import { resolveSplitDraft } from '@/lib/split-draft';
import { inferNextSubscriptionDate } from '@/lib/subscription-schedule';
import type { BillingInterval } from '@/lib/subscriptions';
import {
  formatApiDate,
  formatDateLabel,
  normalizeDateLabel,
  toTitleCase,
} from '@/lib/transactions';
import type { AiReviewMetadata, EntryForm } from '@/components/transactions/TransactionFormModal';

export const billingIntervals: BillingInterval[] = [
  'daily',
  'business_daily',
  'weekly',
  'biweekly',
  'monthly',
  'quarterly',
  'yearly',
];

export const isBillingInterval = (value?: string | null): value is BillingInterval =>
  billingIntervals.includes(value as BillingInterval);

export type CreditActionState = {
  title: string;
  message: string;
  actionLabel: string;
  action: 'upgrade' | 'login';
  /** Why AI was refused, when it was: picks the plans sheet's headline. */
  reason?: BlockedAIReason;
};

const DRAFT_NOTE_MAX = 200;

/** The user's own words, trimmed, for when the parser returned no note. */
export const fallbackDraftNote = (sourceText: string) => {
  const text = sourceText.replace(/\s+/g, ' ').trim();
  return text.length > DRAFT_NOTE_MAX ? `${text.slice(0, DRAFT_NOTE_MAX - 1).trimEnd()}…` : text;
};

/** The blank form Home's composer starts from. */
export const createDefaultEntryForm = (): EntryForm => ({
  title: '',
  amount: '',
  type: 'Expense',
  mode: 'Cash',
  // S2 left this behind: 'Food' is a legacy alias, and the amount-first
  // sheet shows the seeded category on a chip and saves it as the title.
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
});

/**
 * A new capture's form: the defaults, with no account, merchant or notes
 * carried over. Home's composer and the bills tray both start from it.
 */
export const createBlankEntryForm = (): EntryForm => ({
  ...createDefaultEntryForm(),
  accountId: null,
  account: '',
  merchant: '',
  notes: '',
});

/**
 * Lay a parsed capture draft over the form it will be reviewed in. Text, voice
 * and receipt scans all land here, so a draft reads the same whichever way it
 * arrived.
 */
export const applyParsedDraftToForm = (
  prev: EntryForm,
  data: ParseResponse,
  {
    fallbackText,
    attachment,
    smartSorting,
    splitDraft,
    hintedAccount,
  }: {
    fallbackText: string;
    attachment?: string;
    smartSorting: boolean;
    splitDraft: ReturnType<typeof resolveSplitDraft>;
    hintedAccount: Account | null;
  }
): EntryForm => {
  const missing = new Set(data.missing_fields ?? []);
  const formattedDate =
    missing.has('date') || !data.date
      ? formatDateLabel(new Date())
      : normalizeDateLabel(data.date, formatDateLabel(new Date()));
  const tagValue = data.tag ?? data.tags?.[0] ?? '';
  const newType = missing.has('type') ? '' : (toTitleCase(data.type) ?? '');
  const subscriptionCandidate = data.subscription_candidate;
  const subscriptionInterval = isBillingInterval(subscriptionCandidate?.billing_interval)
    ? subscriptionCandidate.billing_interval
    : '';
  const subscriptionPaidDate =
    subscriptionCandidate?.last_charged_date ?? data.date ?? formatApiDate(new Date());
  const inferredNextDueDate =
    subscriptionCandidate?.next_due_date ??
    inferNextSubscriptionDate(subscriptionPaidDate, subscriptionInterval);
  return {
    ...prev,
    title: smartSorting && !missing.has('title') ? (data.title ?? '') : '',
    amount: missing.has('amount') || data.amount == null ? '' : toAmountInputValue(data.amount),
    currency: data.currency ?? prev.currency,
    // The parser emits `HH:MM`; the form shows and stores a display string.
    time: formatTime(data.time) ?? prev.time,
    type: newType,
    // A draft that named a saved account but not how the money moved takes
    // the account's own mode: a Pluxee top-up lands in Wallets, not Cash.
    mode: !smartSorting
      ? ''
      : !missing.has('mode') && data.mode
        ? data.mode
        : hintedAccount
          ? (paymentModeForAccountType(hintedAccount.type) ?? '')
          : '',
    category: smartSorting && !missing.has('category') ? (data.category ?? 'Misc') : 'Misc',
    merchant: data.merchant ?? '',
    // The account the user named, when they named one we know. Without
    // this the form fell back to the default card for the mode.
    ...(hintedAccount ? { accountId: hintedAccount.id, account: hintedAccount.name } : {}),
    // Never leave the note empty on an AI draft: the parser's own one-liner,
    // or failing that what the user actually said.
    notes: data.note?.trim() || fallbackDraftNote(data.source_text ?? fallbackText),
    date: formattedDate,
    tag: smartSorting && tagValue ? (toTitleCase(tagValue) ?? '') : '',
    // Only expenses belong to an event. A draft that named none keeps the one
    // the sheet was opened with (adding from an event's own screen).
    eventId: newType !== 'Expense' ? null : (data.event_id ?? prev.eventId),
    splitEnabled: splitDraft.splitEnabled,
    splitGroupId: splitDraft.splitGroupId,
    splitGroupName: splitDraft.splitGroupName,
    splitParticipants: splitDraft.splitParticipants,
    refundableAmount:
      data.refundable_amount != null ? toAmountInputValue(data.refundable_amount) : '',
    refundExpectedOn: data.refund_expected_on ?? '',
    refundReminderEnabled: true,
    emiTenureMonths: data.emi_tenure_months != null ? String(data.emi_tenure_months) : '',
    emiRatePct: data.emi_rate_pct != null ? String(data.emi_rate_pct) : '',
    subscriptionEnabled: Boolean(subscriptionCandidate),
    subscriptionName: subscriptionCandidate?.name ?? data.merchant ?? data.title ?? '',
    subscriptionMerchant: subscriptionCandidate?.merchant ?? data.merchant ?? '',
    subscriptionCategory: subscriptionCandidate?.category ?? data.category ?? 'Misc',
    subscriptionAmount:
      subscriptionCandidate?.amount != null
        ? toAmountInputValue(subscriptionCandidate.amount)
        : data.amount != null
          ? toAmountInputValue(data.amount)
          : '',
    subscriptionBillingInterval: subscriptionInterval,
    subscriptionNextDueDate: inferredNextDueDate,
    subscriptionReminderDays:
      subscriptionCandidate?.reminder_days != null
        ? String(subscriptionCandidate.reminder_days)
        : '3',
    subscriptionCancelBeforeDue: Boolean(subscriptionCandidate?.cancel_before_due),
    subscriptionCancelOnDate: subscriptionCandidate?.cancel_on_date ?? '',
    subscriptionAutopay: Boolean(subscriptionCandidate?.autopay),
    subscriptionNotes: subscriptionCandidate?.notes ?? '',
    // A scanned bill is kept as the entry's receipt; it uploads on save.
    attachment: attachment ?? prev.attachment,
  };
};

/** An event was asked for but none of the user's events matched it. */
const unmatchedEventNote = (data: ParseResponse) => {
  const name = data.event_name?.trim();
  if (!name || data.event_id != null || data.type?.toLowerCase() === 'income') return [];
  return [`No event called "${name}" yet. Pick one under Event, or create it there.`];
};

/** What the review sheet needs to say about how sure the parser was. */
export const buildAiReview = (
  data: ParseResponse,
  fallbackText: string,
  inputSource: 'voice' | 'text' | 'receipt',
  splitDraft: ReturnType<typeof resolveSplitDraft>,
  smartSorting: boolean
): AiReviewMetadata => ({
  confidence: data.confidence,
  needsConfirmation: data.needs_confirmation,
  // A bill that never said how it was paid comes back as Cash with nothing
  // flagged, and a card payment was saved as Cash that way (2026-11-06). Ask
  // for a look instead; a payment rule or habit that fills it in clears it.
  missingFields: !smartSorting
    ? Array.from(new Set([...(data.missing_fields ?? []), 'title', 'mode', 'category', 'tag']))
    : inputSource === 'receipt' && data.mode_source === 'default'
      ? Array.from(new Set([...(data.missing_fields ?? []), 'mode']))
      : data.missing_fields,
  clarifications: [
    ...(data.clarifications ?? []),
    ...(splitDraft.splitDefaultWarning ? [splitDraft.splitDefaultWarning] : []),
    ...unmatchedEventNote(data),
  ],
  smartSortingDisabled: !smartSorting,
  // What the AI worked from, so the review sheet can show it back. A
  // wrong field is usually a misheard word, and the phrase is the only
  // place that is visible.
  sourceText: data.source_text ?? fallbackText,
  inputSource,
  modeSource: data.mode_source,
  accountNamed: Boolean(data.account_hint?.trim()),
});

/**
 * Out of credits, or over today's limit: the credit card on Home owns that
 * message. Returns it, with which wall it is for the plans sheet, or null when
 * the error is not about credits.
 */
export const creditActionForParseError = (
  error: unknown,
  {
    isGuestUser,
    kind,
    dailyCreditsUsed,
    dailyLimit: billedDailyLimit,
  }: {
    isGuestUser: boolean;
    /** Which capture was refused, so the message can name it and its price. */
    kind?: CaptureKind;
    dailyCreditsUsed?: number;
    dailyLimit?: number;
  }
): (CreditActionState & { reason: BlockedAIReason }) | null => {
  if (!(error instanceof ParseApiError)) return null;
  const required = error.requiredCredits ?? captureCreditsFor(null, kind ?? 'text');
  /*
   * A guest running out of credits is the one moment they have a reason to
   * make an account, so the prompt says what signing in buys rather than just
   * reporting the balance — and it points at sign-in, not at a plans screen a
   * guest cannot buy from anyway.
   */
  if (error.code === 'insufficient_ai_credits') {
    return creditShortfall({
      kind,
      required,
      available: error.availableCredits ?? 0,
      scope: 'balance',
      isGuest: isGuestUser,
    });
  }
  if (error.code === 'daily_ai_limit_reached') {
    // The refusal does not mean the day was spent: a 25-credit scan is refused
    // with 15 left. What is left is the limit less what was used.
    const dailyLimit = error.dailyLimit ?? billedDailyLimit ?? 0;
    const usedToday = error.usedToday ?? dailyCreditsUsed ?? dailyLimit;
    return creditShortfall({
      kind,
      required,
      available: Math.max(0, dailyLimit - usedToday),
      scope: 'today',
      dailyLimit,
      isGuest: isGuestUser,
    });
  }
  return null;
};

/**
 * The account an entry will be saved against: the one picked, if it suits the
 * payment mode, otherwise the preferred account for that mode, otherwise none.
 */
export const resolveAccountForEntry = (accounts: Account[], formData: EntryForm) => {
  const requiredType = getAccountTypeForPaymentMode(formData.mode);
  const selectedAccount =
    formData.accountId === null
      ? null
      : (accounts.find((account) => account.id === formData.accountId) ?? null);
  if (selectedAccount && (!requiredType || accountPaysThroughMode(selectedAccount, formData.mode))) {
    return selectedAccount;
  }

  const preferredAccount = getPreferredAccountForPaymentMode(accounts, formData.mode);
  if (preferredAccount) {
    return preferredAccount;
  }

  return null;
};

const REPEAT_PHRASES: Record<string, string> = {
  daily: 'repeats daily',
  business_daily: 'repeats on market days',
  weekly: 'repeats weekly',
  biweekly: 'repeats every 2 weeks',
  monthly: 'repeats monthly',
  quarterly: 'repeats quarterly',
  yearly: 'repeats yearly',
};

/**
 * What the toast says after a transaction is saved.
 *
 * Income switched to "Make it recurring" is a salary that repeats, not a
 * subscription, and used to be told "Saved with subscription" (2026-11-23).
 */
export const saveConfirmationLabel = ({
  subscriptionEnabled,
  recordsRefund,
  type,
  billingInterval,
}: {
  subscriptionEnabled: boolean;
  recordsRefund: boolean;
  type?: EntryForm['type'];
  billingInterval?: string;
}) => {
  if (subscriptionEnabled && type === 'Income') {
    const phrase = REPEAT_PHRASES[billingInterval ?? ''];
    return phrase ? `Saved · ${phrase}` : 'Saved as recurring income';
  }
  return subscriptionEnabled
    ? 'Saved with subscription'
    : recordsRefund
      ? 'Saved with refund'
      : 'Saved';
};

/** A quick prompt, laid over a blank form, ready to review and save. */
export const quickPromptForm = (
  blank: EntryForm,
  prompt: QuickPrompt,
  accounts: Account[],
  now: Date
): EntryForm => ({
  ...blank,
  ...quickPromptToForm(prompt, accounts),
  date: formatDateLabel(now),
  time: formatTime(now) ?? '',
});

/** The starting values of the quick-prompt editor, for a new or an existing prompt. */
export const quickPromptEditorData = (
  editingPrompt: QuickPrompt | null,
  accounts: Account[],
  now: Date
): Partial<EntryForm> => {
  // No category: a new prompt is filed by its title, the way a new entry is.
  // Seeding Food & Drinks read as a choice, so the title was never consulted.
  if (!editingPrompt)
    return {
      mode: 'Cash',
      type: 'Expense',
      date: formatDateLabel(now),
    };
  return {
    ...quickPromptToForm(editingPrompt, accounts),
    date: formatDateLabel(now),
  };
};
