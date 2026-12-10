import type { EntryForm } from '@/components/transactions/TransactionFormModal';
import { DEFAULT_CURRENCY } from '@/constants/Currency';
import { normalizeAccountType, type Account } from './accounts';
import { toApiTime } from './datetime';
import { SAVE_STEP_DEADLINE_MS, UPLOAD_DEADLINE_MS, withDeadline } from './deadline';
import { createEntry, type EntryMutationPayload } from './entries';
import { createCardEMIPlan } from './emi-plans';
import { refundReminderAtNineAM } from './refundables';
import { createSubscription } from './subscriptions';
import { formatMoney } from './money';
import {
  formatApiDate,
  formatDateLabel,
  loadTransactionPage,
  parseDateLabel,
  type ApiEntry,
} from './transactions';
import type { Transaction } from '@/types/transaction';
import { resolveAttachmentForSave } from './uploads';

/**
 * The tag an entry is saved with. Income is always General: every other tag
 * describes money going out, the form offers none of them for income, and the
 * API refuses a refund on income. An income entry that still carries one —
 * switched from an expense, or drafted that way — must not save it.
 */
export const entryTag = (form: Pick<EntryForm, 'type' | 'tag'>): string | null =>
  form.type === 'Income' ? 'General' : form.tag.trim() || null;

const SAVINGS_TAG = 'Savings';

/**
 * A set-aside (an expense tagged Savings) or a take-out (income linked to a
 * goal, or an edit of one). Both save with purpose `savings`, which keeps them
 * out of spent and income; see lib/goals.ts.
 */
type SavingsFields = Pick<EntryForm, 'type' | 'tag' | 'goalId' | 'purposeType' | 'splitEnabled'>;

export const isSavingsForm = (form: SavingsFields) => {
  // A split is shared spending; it is never one person's savings.
  if (form.splitEnabled) return false;
  if (form.type !== 'Income') return form.tag === SAVINGS_TAG;
  // An income is a take-out while it is on a goal. Once the form knows the
  // goal, that decides: "No goal" makes it ordinary income again.
  return form.goalId !== undefined ? form.goalId != null : form.purposeType === 'savings';
};

/**
 * Whether the form offers a Goal: set-asides, take-outs and investments
 * (tagged Investment or saved as one, as the server reads it).
 */
export const goalsApplyTo = (form: SavingsFields) =>
  isSavingsForm(form) ||
  (form.type === 'Expense' &&
    !form.splitEnabled &&
    (form.tag === 'Investment' || form.purposeType === 'investment'));

/**
 * The purpose to send, or undefined to leave it alone. A savings entry edited
 * into something else goes back to an ordinary one; the server then takes it
 * off its goal.
 */
export const entryPurposeType = (form: SavingsFields): string | undefined => {
  if (isSavingsForm(form)) return 'savings';
  if (form.purposeType === 'savings') return 'normal_spend';
  return undefined;
};

/** One mapping for Home, transaction edits and group expenses. */
export async function buildTransactionPayload(
  token: string,
  form: EntryForm,
  options: {
    accountId?: number | null;
    source?: 'manual' | 'text' | 'voice' | 'receipt';
    sourceText?: string;
    /** The AI read this draft came from, so AI usage can open the entry (P57). */
    aiRequestId?: string | null;
    refundStatus?: EntryMutationPayload['refund_status'];
  } = {}
): Promise<EntryMutationPayload> {
  const date = parseDateLabel(form.date);
  const attachment = await resolveAttachmentForSave(token, form.attachment);
  const tag = entryTag(form);
  const purposeType = entryPurposeType(form);
  return {
    title: form.title.trim() || 'Untitled Transaction',
    amount: form.amount.trim(),
    currency: form.currency || DEFAULT_CURRENCY,
    account_id: options.accountId === undefined ? form.accountId : options.accountId,
    type: form.type.toLowerCase(),
    mode: form.mode,
    category: form.category,
    notes: form.notes.trim(),
    merchant: form.merchant.trim(),
    tag,
    date: date ? formatApiDate(date) : form.date,
    time: toApiTime(form.time) ?? '',
    attachment,
    // Events hold expenses only; the server drops an income edit's event too.
    ...(form.eventId !== undefined
      ? { event_id: form.type === 'Expense' && !isSavingsForm(form) ? form.eventId : null }
      : {}),
    ...(purposeType ? { purpose_type: purposeType } : {}),
    // Only where a goal can apply; the server takes it off anything else.
    ...(form.goalId !== undefined ? { goal_id: goalsApplyTo(form) ? form.goalId : null } : {}),
    ...(options.source ? { source: options.source, source_text: options.sourceText ?? '' } : {}),
    ...(options.aiRequestId ? { ai_request_id: options.aiRequestId } : {}),
    ...(tag === 'Refundable'
      ? {
          refundable_amount: form.refundableAmount.trim(),
          refund_expected_on: formatApiDate(parseDateLabel(form.refundExpectedOn) as Date),
          refund_reminder_at: form.refundReminderEnabled
            ? refundReminderAtNineAM(form.refundExpectedOn)
            : null,
          refund_status: options.refundStatus ?? 'pending',
        }
      : {}),
    // A group its owner is alone in: the server divides the expense over
    // whoever joins, so there are no shares to send.
    ...(form.splitEnabled && form.type === 'Expense' && form.splitWithGroup && form.splitGroupId
      ? {
          split: {
            group_id: form.splitGroupId,
            notes: form.notes.trim(),
            split_with_group: true,
            participants: [],
          },
        }
      : {}),
    ...(form.splitEnabled && form.type === 'Expense' && !(form.splitWithGroup && form.splitGroupId)
      ? {
          split: {
            group_id: form.splitGroupId,
            group_name: form.splitGroupId ? '' : form.splitGroupName.trim(),
            notes: form.notes.trim(),
            participants: form.splitParticipants.map((participant) => ({
              ...(participant.friendId
                ? { friend_id: participant.friendId }
                : { friend: { name: participant.friendName.trim() } }),
              share_amount: participant.shareAmount.trim(),
              direction: participant.direction,
            })),
          },
        }
      : {}),
  };
}

/** Kept for the lifetime of a create attempt so successful steps are not repeated. */
export type TransactionSaveProgress = {
  entry?: ApiEntry;
  fingerprint?: string;
  emiCreated?: boolean;
  subscriptionCreated?: boolean;
  refundCreated?: boolean;
  /** The user saw the likely-duplicate warning and chose to save anyway. */
  duplicateConfirmed?: boolean;
  /**
   * The create request went out. Its answer may have been lost after the
   * server saved the entry, so a retry's duplicate check would find that very
   * entry; the check ran before the first send and is not repeated.
   */
  createSent?: boolean;
};

/**
 * A save stopped on purpose and already explained (the user backed out, or a
 * dialog said why). Nothing more to say, so the form stays open with no error
 * on it.
 */
export class SaveStopped extends Error {
  constructor(message = 'Not saved.') {
    super(message);
    this.name = 'SaveStopped';
  }
}

/** Thrown when the user backs out at the likely-duplicate warning. */
export class DuplicateSaveCancelled extends SaveStopped {
  constructor() {
    super('Not saved: it looks like a duplicate.');
    this.name = 'DuplicateSaveCancelled';
  }
}

const sameText = (a?: string | null, b?: string | null) => {
  const left = (a ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  return left !== '' && left === (b ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
};

/**
 * Below this many rupees, the same amount on the same day is often two real
 * purchases (two ₹10 water bottles), so a match also needs a shared detail.
 */
export const DUPLICATE_SMALL_AMOUNT = 100;

/**
 * An already-logged transaction the form is most likely repeating: the same
 * day, the same direction and the same amount to the rupee (a bill typed as
 * ₹3,928 and scanned as ₹3,927.54 is one bill).
 *
 * That alone is enough from ₹100 up: a bill logged by hand and then again from
 * its receipt can differ in title, merchant and account — the AI names the pump
 * differently, and the scan leaves "Paid with" on its default. Under ₹100 the
 * row must also share the title, the merchant or the account. A row that
 * shares one of those is preferred, so the warning names the closest match.
 *
 * Returns null when the check itself fails — a lookup that did not load is no
 * reason to stop a save.
 *
 * `untick` is for the lists that untick a match (Speak your day, the bill
 * tray) rather than ask about it: there, under ₹100 only a shared title or
 * merchant counts. Most small spends share Cash or UPI, so on 24 Nov "glue 20"
 * and "tape 30" were unticked as a chai and a pen logged the same day.
 */
export async function findLikelyDuplicate(
  token: string,
  form: EntryForm,
  accountId: number | null,
  /** An edited entry, which must not be reported as a duplicate of itself. */
  excludeId?: string,
  options: { untick?: boolean } = {}
): Promise<Transaction | null> {
  const parsedDate = parseDateLabel(form.date);
  const amount = Number(form.amount.replace(/,/g, '').trim());
  if (!parsedDate || !Number.isFinite(amount) || amount <= 0) return null;
  const date = formatApiDate(parsedDate);
  const rupees = Math.round(amount);
  try {
    const { transactions } = await loadTransactionPage(token, {
      type: form.type.toLowerCase(),
      start_date: date,
      end_date: date,
      min_amount: Math.max(0, rupees - 0.5),
      max_amount: rupees + 0.5,
      page_size: 20,
    });
    const sameAmount = transactions.filter(
      (candidate) =>
        candidate.id !== excludeId && Math.round(Math.abs(candidate.amount)) === rupees
    );
    const sharesText = (candidate: Transaction) =>
      sameText(candidate.title, form.title) || sameText(candidate.merchant, form.merchant);
    const sharesDetail = (candidate: Transaction) =>
      sharesText(candidate) || (accountId != null && candidate.accountId === accountId);
    const small = amount < DUPLICATE_SMALL_AMOUNT;
    const closest = sameAmount.find(small && options.untick ? sharesText : sharesDetail);
    if (closest) return closest;
    if (small) return null;
    return sameAmount[0] ?? null;
  } catch {
    return null;
  }
}

const rupeesOf = (amount: string) => Math.round(Number(amount.replace(/,/g, '').trim()));

const dayOf = (label: string) => {
  const parsed = parseDateLabel(label);
  return parsed ? formatApiDate(parsed) : label;
};

/**
 * Whether an edit could have made this entry a repeat of another, so a save is
 * only questioned when the edit is what caused it. Changing a note on a
 * duplicate someone kept on purpose must not warn again.
 */
export function editCouldDuplicate(
  before: Pick<EntryForm, 'amount' | 'date' | 'type' | 'title' | 'merchant' | 'accountId'>,
  after: EntryForm
) {
  if (
    rupeesOf(before.amount) !== rupeesOf(after.amount) ||
    dayOf(before.date) !== dayOf(after.date) ||
    before.type !== after.type
  ) {
    return true;
  }
  // Under the floor a match also needs a shared detail, so changing one can
  // be what makes it.
  return (
    Number(after.amount.replace(/,/g, '').trim()) < DUPLICATE_SMALL_AMOUNT &&
    (before.title.trim() !== after.title.trim() ||
      before.merchant.trim() !== after.merchant.trim() ||
      (before.accountId ?? null) !== (after.accountId ?? null))
  );
}

/** The warning's wording, shared so every save path asks the same question. */
export function describeLikelyDuplicate(match: Transaction) {
  const where = match.accountName ? ` from ${match.accountName}` : '';
  const when = match.dateLabel ? ` on ${match.dateLabel}` : '';
  return {
    title: 'Similar transaction found',
    message: `"${match.name}" for ${formatMoney(Math.abs(match.amount), { sign: 'never' })}${where}${when} is already logged. Is this a duplicate, or do you still want to save it?`,
    confirmLabel: 'Save anyway',
    cancelLabel: 'Go back',
    iconName: 'content-duplicate' as const,
    tone: 'warning' as const,
  };
}

/** A refund already received for the purchase being saved. */
export type ReceivedRefund = { amount: number; date?: string | null };

/**
 * The recurring-payment record a form describes — a subscription, or a loan EMI
 * that repeats as an auto-debit. Shared by a new transaction and by an edit of
 * an existing one, so both write exactly the same thing.
 */
export async function createRecurringFromForm(
  token: string,
  form: EntryForm,
  account: Account | null,
  idempotencyKey?: string
) {
  if (!form.subscriptionBillingInterval) return;
  const parsedDate = parseDateLabel(form.date);
  await createSubscription(token, {
    name: form.subscriptionName.trim(),
    merchant: form.subscriptionMerchant.trim() || form.merchant.trim(),
    category: form.subscriptionCategory.trim() || form.category,
    amount: Number(form.subscriptionAmount || form.amount),
    billing_interval: form.subscriptionBillingInterval,
    next_due_date: form.subscriptionNextDueDate.trim(),
    last_charged_date: parsedDate ? formatApiDate(parsedDate) : undefined,
    status: 'active',
    reminder_days: Number(form.subscriptionReminderDays || 0),
    cancel_before_due: form.subscriptionCancelBeforeDue,
    cancel_on_date: form.subscriptionCancelOnDate.trim(),
    autopay: form.subscriptionAutopay,
    payment_mode: form.mode,
    // Income repeats as its own kind: the server writes its payments as
    // income and keeps it out of what is committed each month.
    ...(form.type === 'Income'
      ? { kind: 'income' as const, transaction_tag: 'General', purpose_type: 'normal_spend' }
      : {
          transaction_tag: form.tag || 'Subscription',
          purpose_type: form.tag.toLowerCase() === 'investment' ? 'investment' : 'normal_spend',
        }),
    notes: form.subscriptionNotes.trim(),
    account_id: account?.id ?? null,
    ...loanInstalments(form),
  }, idempotencyKey);
}

/** The API's longest Idempotency-Key. */
const MAX_IDEMPOTENCY_KEY = 128;

/**
 * The key for one later step of a save, from the save's own key: the step,
 * sent again after a lost answer, then lands once. None when it would not fit.
 */
export const stepIdempotencyKey = (idempotencyKey: string | undefined, step: 'recurring') => {
  if (!idempotencyKey) return undefined;
  const key = `${idempotencyKey}:${step}`;
  return key.length <= MAX_IDEMPOTENCY_KEY ? key : undefined;
};

/** What `progress.entry` was saved from, so a later step can't run on changed details. */
export const saveFingerprint = (attempt: {
  form: EntryForm;
  account: Account | null;
  source: 'manual' | 'text' | 'voice' | 'receipt';
  sourceText: string;
  refund: ReceivedRefund | null;
}) =>
  JSON.stringify({
    form: attempt.form,
    accountId: attempt.account?.id ?? null,
    source: attempt.source,
    sourceText: attempt.sourceText,
    refund: attempt.refund,
  });

export async function saveNewTransaction({
  token,
  form,
  account,
  idempotencyKey,
  source = 'manual',
  sourceText = '',
  aiRequestId = null,
  progress = {},
  refund = null,
  confirmDuplicate,
  uploadedAttachment,
  beforeCreate,
  afterStep,
  deadlines = false,
}: {
  token: string;
  form: EntryForm;
  account: Account | null;
  idempotencyKey: string;
  source?: 'manual' | 'text' | 'voice' | 'receipt';
  sourceText?: string;
  /** The AI read the draft came from (P57). */
  aiRequestId?: string | null;
  progress?: TransactionSaveProgress;
  refund?: ReceivedRefund | null;
  /**
   * Asked when the form looks like a transaction already logged. Resolve true
   * to save it anyway; false stops the save with {@link DuplicateSaveCancelled}.
   */
  confirmDuplicate?: (match: Transaction) => Promise<boolean>;
  /** The receipt's server path, when an earlier send already uploaded it. */
  uploadedAttachment?: string | null;
  /** Runs just before the transaction is sent (the trays record it first). */
  beforeCreate?: (payload: EntryMutationPayload) => Promise<void>;
  /** Runs each time `progress` records a finished step. */
  afterStep?: () => Promise<void>;
  /** Give up on a request that isn't answered (`lib/deadline.ts`). */
  deadlines?: boolean;
}) {
  const answered = <T>(work: Promise<T>, ms = SAVE_STEP_DEADLINE_MS) =>
    deadlines ? withDeadline(work, ms) : work;
  const parsedDate = parseDateLabel(form.date);
  if (confirmDuplicate && !progress.entry && !progress.duplicateConfirmed && !progress.createSent) {
    const match = await answered(findLikelyDuplicate(token, form, account?.id ?? null)).catch(() => null);
    if (match) {
      if (!(await confirmDuplicate(match))) throw new DuplicateSaveCancelled();
      progress.duplicateConfirmed = true;
    }
  }
  const fingerprint = saveFingerprint({ form, account, source, sourceText, refund });
  if (progress.entry && progress.fingerprint !== fingerprint) {
    throw new Error(
      'The transaction has already been saved. Restore the previous details to retry the payment plan, or edit the saved transaction from Home.'
    );
  }
  if (!progress.entry) progress.createSent = true;
  let entry = progress.entry;
  if (!entry) {
    const payload = await answered(
      buildTransactionPayload(
        token,
        uploadedAttachment ? { ...form, attachment: uploadedAttachment } : form,
        { accountId: account?.id ?? null, source, sourceText, aiRequestId }
      ),
      UPLOAD_DEADLINE_MS
    );
    await beforeCreate?.(payload);
    entry = await answered(createEntry(token, payload, idempotencyKey));
    progress.entry = entry;
    progress.fingerprint = fingerprint;
    await afterStep?.();
  }
  const convertedToEMI =
    entryTag(form) === 'EMI' &&
    account != null &&
    normalizeAccountType(account.type) === 'credit_card';
  if (convertedToEMI && !progress.emiCreated) {
    const sourceEntryID = Number(entry.id);
    if (!Number.isInteger(sourceEntryID) || sourceEntryID <= 0)
      throw new Error('The saved purchase could not be linked to its EMI plan.');
    await answered(createCardEMIPlan(token, account.id, {
      title: form.title.trim() || 'EMI purchase',
      merchant: form.merchant.trim(),
      category: form.category,
      principal: Number(form.amount.replace(/,/g, '')),
      annual_rate_pct: Number(form.emiRatePct || 0),
      tenure_months: Number(form.emiTenureMonths),
      purchased_on: parsedDate ? formatApiDate(parsedDate) : form.date,
      source_entry_id: sourceEntryID,
      notes: form.notes.trim(),
    }));
    progress.emiCreated = true;
    await afterStep?.();
  }
  if (
    form.subscriptionEnabled &&
    form.subscriptionBillingInterval &&
    !progress.subscriptionCreated
  ) {
    // Keyed, so a resend after the deadline finds the first one (finnri-api#124).
    await answered(
      createRecurringFromForm(token, form, account, stepIdempotencyKey(idempotencyKey, 'recurring'))
    );
    progress.subscriptionCreated = true;
    await afterStep?.();
  }
  if (refund && refund.amount > 0 && !progress.refundCreated) {
    // The money came back to the same place it left — the same account, and for
    // a card that is a credit against what is owed. The purchase stays at its
    // full amount; the refund is its own income, so history shows both.
    const refundDate = refund.date ? parseDateLabel(refund.date) : null;
    const what = form.merchant.trim() || form.title.trim() || 'purchase';
    await answered(createEntry(
      token,
      await buildTransactionPayload(
        token,
        {
          ...form,
          title: `Refund: ${what}`.slice(0, 120),
          amount: String(refund.amount),
          type: 'Income',
          category: 'Refund',
          date: formatDateLabel(refundDate ?? new Date()),
          time: '',
          notes: `Refund for ${form.title.trim() || what} (₹${form.amount.trim()}).`,
          tag: 'General',
          attachment: null,
          splitEnabled: false,
          splitParticipants: [],
          refundableAmount: '',
          refundExpectedOn: '',
        },
        { accountId: account?.id ?? null, source }
      ),
      `${idempotencyKey}:refund`
    ));
    progress.refundCreated = true;
    await afterStep?.();
  }
  return { entry, convertedToEMI };
}

/**
 * A loan EMI has an end. Sent only for an EMI-tagged repeat, and "paid" counts
 * the entry being saved now, so a loan with 12 payments entered at the 5th
 * says 5 of 12 and has 7 left to generate.
 */
function loanInstalments(form: EntryForm) {
  if (entryTag(form) !== 'EMI') return {};
  const total = Number(form.emiTotalInstalments);
  if (!Number.isInteger(total) || total <= 0) return {};
  const paid = Number(form.emiPaidInstalments);
  return {
    total_instalments: total,
    instalments_paid: Number.isInteger(paid) && paid >= 1 && paid <= total ? paid : 1,
  };
}

export function entryToComposerForm(entry: ApiEntry): Partial<EntryForm> {
  return {
    title: entry.title ?? '',
    amount: String(entry.amount ?? ''),
    type: entry.type === 'income' ? 'Income' : 'Expense',
    mode: entry.mode || 'Cash',
    category: entry.category || 'Misc',
    date: entry.date,
    time: entry.time ?? '',
    notes: entry.notes ?? '',
    merchant: entry.merchant ?? '',
    tag: entry.tag || 'General',
    accountId: entry.account_id ?? null,
    account: entry.account?.name ?? '',
    eventId: entry.event_id ?? null,
    // A take-out whose goal was deleted is still a take-out: the form must
    // not read the missing goal as "cleared" and turn it into income.
    goalId:
      entry.goal_id == null && entry.type === 'income' && entry.purpose_type === 'savings'
        ? undefined
        : (entry.goal_id ?? null),
    purposeType: entry.purpose_type ?? null,
    attachment: entry.attachment ?? null,
    currency: entry.currency || DEFAULT_CURRENCY,
    refundableAmount: String(entry.refundable_amount ?? ''),
    refundExpectedOn: entry.refund_expected_on ?? '',
    refundReminderEnabled: Boolean(entry.refund_reminder_at),
  };
}
