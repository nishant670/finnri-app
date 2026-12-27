import { ApiFieldErrors, readApiError } from './api-error';
import { formatDayMonth } from './datetime';
import type { EMIPlan, FriendDuesChoice } from './emi-plans';
import { formatMoney, toAmount } from './money';
import { settlementPaymentPhrase, type SettlementPaymentMode, type SplitSettlement } from './splits';
import { fromISODate, toISODate } from './statement-dates';
import { API_BASE_URL } from './transactions';

/**
 * Friend's EMI: a friend bought something on the user's card as an EMI and
 * pays it back month by month.
 *
 * The card plan's owner names the friend as the plan's **payer**. The friend
 * accepts once in their own Finnri; from then on each instalment the card
 * bills becomes money the friend owes, in a two-person split group opened for
 * that one plan, and Finnri reminds the friend itself. A WhatsApp nudge, sent
 * by the owner, is only the fallback for a reminder nobody saw.
 *
 * Payments are ordinary split settlements in that group, so Confirm / Deny is
 * the settle-up that already exists. See `internal/http/emi_payer*.go`.
 */

export type EMIPayerStatus = 'pending' | 'accepted' | 'declined' | 'stopped' | 'ended';

/** `ok` when Finnri's own reminders reach the friend; anything else is why not. */
export type EMIPayerReach =
  | 'ok'
  | 'not_on_finnri'
  | 'not_accepted'
  | 'declined'
  | 'reminders_off'
  | 'notifications_off'
  | 'stopped'
  | 'ended';

/** `claimed`: covered by a payment still waiting on Confirm / Deny. */
export type EMIDueState = 'upcoming' | 'due' | 'overdue' | 'claimed' | 'paid';

export type EMIPendingSettlement = {
  id: number;
  amount: number;
  payment_mode?: string;
  date?: string;
  /** The reader recorded it, so the other side answers. */
  recorded_by_viewer: boolean;
  viewer_can_respond: boolean;
};

/** One month of a friend's EMI, for either side. */
export type EMIPayerDue = {
  id: number;
  /** 0 for a month the card no longer bills (the plan was foreclosed). */
  installment_id: number;
  seq: number;
  /** Set when one amount covers several months, `seq` to `last_seq`. */
  last_seq?: number;
  /** "EMI 2 of 6", or "EMI 3 to 6 of 6" */
  label: string;
  pay_by: string;
  amount: number;
  /** The card has charged this month, so it is owed in the group. */
  billed: boolean;
  split_bill_id?: number | null;
  state: EMIDueState;
  paid_amount: number;
  pending_amount: number;
  paid_on?: string;
  days_overdue?: number;
  pending_settlement?: EMIPendingSettlement | null;
  /** Owner's view only. */
  last_reminder?: { stage: string; sent_at: string; seen: boolean } | null;
  reminders_sent?: number;
  nudge_suggested_at?: string | null;
  nudged_at?: string | null;
  /** What a friend's EMI the other way took off this month. No money moved. */
  adjustments?: EMIDueAdjustment[];
};

export type EMIDueAdjustment = {
  offset_id: number;
  amount: number;
  /** The other EMI: "Watch". */
  title: string;
  can_undo: boolean;
};

type EMIPayerTotals = {
  total_amount: number;
  paid_amount: number;
  pending_amount: number;
  /** Billed by the card and not yet covered: what is owed today. */
  owed_amount: number;
};

/** The friend paying a plan back, as the plan's owner sees it. */
export type EMIPlanPayer = EMIPayerTotals & {
  id: number;
  plan_id: number;
  /** The two-person split group that holds this plan's debt. */
  group_id: number;
  friend_id: number;
  friend_name: string;
  friend_phone?: string;
  counterparty_user_id?: number | null;
  status: EMIPayerStatus;
  monthly_amount: number;
  first_month_extra: number;
  /** They pay what the card bills each month, so months can differ. */
  follow_card?: boolean;
  pay_by_day: number;
  requested_at?: string;
  responded_at?: string;
  reminders_muted: boolean;
  last_viewed_at?: string;
  reach: EMIPayerReach;
  /** The group's invite link, for a friend who is not on Finnri yet. */
  invite_url?: string;
  invite_deep_link?: string;
  dues: EMIPayerDue[];
};

/** The same arrangement as the friend sees it: never the card, bank or limit. */
export type EMIRequest = EMIPayerTotals & {
  id: number;
  title: string;
  merchant?: string;
  owner_name: string;
  group_id: number;
  /** The reader's own friend row for the owner, once accepted. */
  owner_friend_id?: number;
  status: EMIPayerStatus;
  currency?: string;
  monthly_amount: number;
  first_month_extra: number;
  /** Months differ by a little, so the monthly amount is "about". */
  amount_varies?: boolean;
  pay_by_day: number;
  tenure_months: number;
  reminders_muted: boolean;
  requested_at?: string;
  responded_at?: string;
  dues: EMIPayerDue[];
};

export type EMIPlanPayerInput = {
  friend_id: number;
  /** Omit to follow what the card bills. */
  monthly_amount?: number;
  /** Each month is whatever the card bills, GST and all. */
  follow_card?: boolean;
  first_month_extra?: number;
  /** Omit to follow the instalment's own day. */
  pay_by_day?: number;
  /** Also charge the friend the instalments the card has already billed. */
  include_billed?: boolean;
};

export type EMIDuePaymentInput = {
  amount?: number;
  payment_mode?: SettlementPaymentMode;
  date?: string;
  notes?: string;
};

/** A plan with its payer filled in. */
export type EMIPlanWithPayer = EMIPlan & { payer: EMIPlanPayer };

export class EMIPayerApiError extends Error {
  status: number;
  code?: string;
  fields?: ApiFieldErrors;

  constructor(message: string, status: number, code?: string, fields?: ApiFieldErrors) {
    super(message);
    this.name = 'EMIPayerApiError';
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

const payerFieldLabels: Record<string, string> = {
  friend_id: 'Friend',
  monthly_amount: 'Monthly amount',
  first_month_extra: 'First-month extra',
  pay_by_day: 'Pay-by day',
  amount: 'Amount',
  payment_mode: 'Payment method',
  date: 'Date',
};

/** What a refusal means, in the app's words rather than the server's code. */
const payerCodeMessages: Record<string, string> = {
  emi_due_already_paid: 'This month is already paid, or a payment for it is waiting on an answer.',
  emi_request_already_answered: 'This request was already answered.',
  emi_request_not_accepted: 'Accept this EMI first.',
  emi_request_not_found: 'This EMI request is no longer here.',
  emi_payer_due_not_found: 'This month is no longer on the EMI.',
  emi_payer_not_found: 'Nobody is paying this EMI back.',
  idempotency_key_reused: 'That payment was already recorded on another EMI. Try again.',
};

const readPayerError = async (response: Response, fallback: string): Promise<EMIPayerApiError> => {
  const apiError = await readApiError(response, fallback, payerFieldLabels);
  const known = apiError.code ? payerCodeMessages[apiError.code] : undefined;
  return new EMIPayerApiError(known ?? apiError.message, apiError.status, apiError.code, apiError.fields);
};

const authHeaders = (token: string, extra: Record<string, string> = {}) => ({
  Authorization: `Bearer ${token}`,
  ...extra,
});

/* ------------------------------------------------------------------ *
 * Reading the server's shapes
 * ------------------------------------------------------------------ */

const normalizeDue = (due: EMIPayerDue): EMIPayerDue => ({
  ...due,
  amount: toAmount(due.amount),
  paid_amount: toAmount(due.paid_amount),
  pending_amount: toAmount(due.pending_amount),
  billed: Boolean(due.billed),
  adjustments: (due.adjustments ?? []).map((each) => ({ ...each, amount: toAmount(each.amount) })),
  pending_settlement: due.pending_settlement
    ? { ...due.pending_settlement, amount: toAmount(due.pending_settlement.amount) }
    : null,
});

const normalizeTotals = <T extends EMIPayerTotals & { dues: EMIPayerDue[] }>(value: T): T => ({
  ...value,
  total_amount: toAmount(value.total_amount),
  paid_amount: toAmount(value.paid_amount),
  pending_amount: toAmount(value.pending_amount),
  owed_amount: toAmount(value.owed_amount),
  dues: (value.dues ?? []).map(normalizeDue),
});

export const normalizeEMIPayer = (payer: EMIPlanPayer): EMIPlanPayer => ({
  ...normalizeTotals(payer),
  monthly_amount: toAmount(payer.monthly_amount),
  first_month_extra: toAmount(payer.first_month_extra),
});

export const normalizeEMIRequest = (request: EMIRequest): EMIRequest => ({
  ...normalizeTotals(request),
  monthly_amount: toAmount(request.monthly_amount),
  first_month_extra: toAmount(request.first_month_extra),
});

/** A plan as served, with its payer's money read as numbers. */
export const withNormalizedPayer = (plan: EMIPlan): EMIPlan =>
  plan.payer ? { ...plan, payer: normalizeEMIPayer(plan.payer) } : plan;

/* ------------------------------------------------------------------ *
 * Owner: the plan's side
 * ------------------------------------------------------------------ */

/** Adds the friend paying this plan back, or changes their terms. */
export const saveEMIPlanPayer = async (
  token: string,
  planId: number,
  input: EMIPlanPayerInput,
): Promise<EMIPlan> => {
  const response = await fetch(`${API_BASE_URL}/v1/emi-plans/${planId}/payer`, {
    method: 'PUT',
    headers: authHeaders(token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    throw await readPayerError(response, 'Unable to save who pays this EMI right now.');
  }
  return withNormalizedPayer((await response.json()) as EMIPlan);
};

/** Ends the arrangement. Months not yet billed go back to being the owner's own. */
export const removeEMIPlanPayer = async (token: string, planId: number): Promise<EMIPlan> => {
  const response = await fetch(`${API_BASE_URL}/v1/emi-plans/${planId}/payer`, {
    method: 'DELETE',
    headers: authHeaders(token),
  });
  if (!response.ok) {
    throw await readPayerError(response, 'Unable to remove them from this EMI right now.');
  }
  return withNormalizedPayer((await response.json()) as EMIPlan);
};

const paymentRequest = (token: string, input: EMIDuePaymentInput, idempotencyKey: string) => ({
  method: 'POST',
  // The key is what tells a retry from a second payment: a part payment leaves
  // the month open, so the server cannot tell them apart without it.
  headers: authHeaders(token, {
    'Content-Type': 'application/json',
    'Idempotency-Key': idempotencyKey,
  }),
  body: JSON.stringify(input),
});

/** Owner: this month's money arrived. An accepted friend is asked to confirm. */
export const markEMIDueReceived = async (
  token: string,
  dueId: number,
  input: EMIDuePaymentInput,
  idempotencyKey: string,
): Promise<{ settlement: SplitSettlement; plan: EMIPlan }> => {
  const response = await fetch(
    `${API_BASE_URL}/v1/emi-payer-dues/${dueId}/received`,
    paymentRequest(token, input, idempotencyKey),
  );
  if (!response.ok) {
    throw await readPayerError(response, 'Unable to mark this month received right now.');
  }
  const payload = (await response.json()) as { settlement: SplitSettlement; plan: EMIPlan };
  return { settlement: payload.settlement, plan: withNormalizedPayer(payload.plan) };
};

/** Owner: records a nudge sent by hand, so Finnri stops suggesting one for this month. */
export const markEMIDueNudged = async (token: string, dueId: number): Promise<EMIPlan> => {
  const response = await fetch(`${API_BASE_URL}/v1/emi-payer-dues/${dueId}/nudged`, {
    method: 'POST',
    headers: authHeaders(token),
  });
  if (!response.ok) {
    throw await readPayerError(response, 'Unable to record that nudge right now.');
  }
  return withNormalizedPayer((await response.json()) as EMIPlan);
};

/** Every plan of the user's that a friend is paying back, across all their cards. */
export const fetchEMIPlansWithPayer = async (token: string): Promise<EMIPlanWithPayer[]> => {
  const response = await fetch(`${API_BASE_URL}/v1/emi-plans/with-payer`, {
    headers: authHeaders(token),
  });
  if (!response.ok) {
    throw await readPayerError(response, 'Unable to load the EMIs your friends pay right now.');
  }
  const plans = (await response.json()) as EMIPlan[] | null;
  return (plans ?? [])
    .map(withNormalizedPayer)
    .filter((plan): plan is EMIPlanWithPayer => Boolean(plan.payer));
};

/* ------------------------------------------------------------------ *
 * Payer: the friend's side
 * ------------------------------------------------------------------ */

/**
 * Requests waiting on the reader's answer, the ones they accepted, and any
 * that stopped or ended with money still owed.
 */
export const fetchEMIRequests = async (token: string): Promise<EMIRequest[]> => {
  const response = await fetch(`${API_BASE_URL}/v1/split/emi-requests?include=owed`, {
    headers: authHeaders(token),
  });
  if (!response.ok) {
    throw await readPayerError(response, 'Unable to load your EMIs right now.');
  }
  const payload = (await response.json()) as { requests?: EMIRequest[] };
  return Array.isArray(payload?.requests) ? payload.requests.map(normalizeEMIRequest) : [];
};

/**
 * One request. Reading it is not free of side effects, on purpose: the server
 * stamps the visit, which is half of how the owner's "Seen" is decided.
 */
export const fetchEMIRequest = async (token: string, requestId: number): Promise<EMIRequest> => {
  const response = await fetch(`${API_BASE_URL}/v1/split/emi-requests/${requestId}`, {
    headers: authHeaders(token),
  });
  if (!response.ok) {
    throw await readPayerError(response, 'Unable to load this EMI right now.');
  }
  return normalizeEMIRequest((await response.json()) as EMIRequest);
};

const answerEMIRequest = async (
  token: string,
  requestId: number,
  answer: 'accept' | 'decline',
): Promise<EMIRequest> => {
  const response = await fetch(`${API_BASE_URL}/v1/split/emi-requests/${requestId}/${answer}`, {
    method: 'POST',
    headers: authHeaders(token),
  });
  if (!response.ok) {
    throw await readPayerError(response, 'Unable to send your answer right now.');
  }
  return normalizeEMIRequest((await response.json()) as EMIRequest);
};

export const acceptEMIRequest = (token: string, requestId: number) =>
  answerEMIRequest(token, requestId, 'accept');

/** "Not mine": nothing about this plan is sent to the reader again. */
export const declineEMIRequest = (token: string, requestId: number) =>
  answerEMIRequest(token, requestId, 'decline');

/** The friend's own switch for this plan's reminders. The owner is told. */
export const muteEMIRequest = async (
  token: string,
  requestId: number,
  muted: boolean,
): Promise<EMIRequest> => {
  const response = await fetch(`${API_BASE_URL}/v1/split/emi-requests/${requestId}/mute`, {
    method: 'POST',
    headers: authHeaders(token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ muted }),
  });
  if (!response.ok) {
    throw await readPayerError(response, 'Unable to change reminders right now.');
  }
  return normalizeEMIRequest((await response.json()) as EMIRequest);
};

/** Friend: "I've paid". The owner is asked to confirm. */
export const markEMIDuePaid = async (
  token: string,
  dueId: number,
  input: EMIDuePaymentInput,
  idempotencyKey: string,
): Promise<{ settlement: SplitSettlement; request: EMIRequest }> => {
  const response = await fetch(
    `${API_BASE_URL}/v1/emi-payer-dues/${dueId}/paid`,
    paymentRequest(token, input, idempotencyKey),
  );
  if (!response.ok) {
    throw await readPayerError(response, 'Unable to record this payment right now.');
  }
  const payload = (await response.json()) as { settlement: SplitSettlement; request: EMIRequest };
  return { settlement: payload.settlement, request: normalizeEMIRequest(payload.request) };
};

/**
 * A key for one payment attempt. Made when the pay sheet opens and reused on
 * every retry of that attempt, so a send repeated after a lost answer lands
 * once; a new attempt gets a new key.
 */
export const newEMIPaymentKey = (dueId: number): string => {
  const random =
    globalThis.crypto?.randomUUID?.() ??
    `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  return `emi-due-${dueId}-${random}`;
};

/** A payment attempt's key, held until a send for that month gets an answer. */
export type HeldEMIPaymentKey = { dueId: number; key: string };

/**
 * The key for a payment on `dueId`. A key still held for the same month is
 * reused: its last send failed without an answer, so the server may have
 * written it, and closing and reopening the sheet must not turn that retry
 * into a second payment. Only a send that was answered lets the key go.
 */
export const emiPaymentKeyFor = (held: HeldEMIPaymentKey | null, dueId: number): HeldEMIPaymentKey =>
  held && held.dueId === dueId ? held : { dueId, key: newEMIPaymentKey(dueId) };

/* ------------------------------------------------------------------ *
 * Display helpers
 * ------------------------------------------------------------------ */

/** "Rahul" from "Rahul Sharma": what a row calls the other person. */
export const firstName = (name?: string | null) => {
  const trimmed = name?.trim() ?? '';
  return trimmed.split(/\s+/)[0] || 'Your friend';
};

/**
 * "5 Feb" from an API date. A plain date is a calendar day and is read as one;
 * a timestamp (when a reminder went out) is read in the phone's own time zone,
 * so a 1 am reminder is not dated the day before.
 */
export const emiDayLabel = (value?: string | null) => {
  if (!value) return '';
  if (value.length > 10) {
    const moment = new Date(value);
    return Number.isNaN(moment.getTime()) ? '' : formatDayMonth(moment);
  }
  // `fromISODate` answers today for anything it cannot read, and a wrong date
  // on a month is worse than none.
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? formatDayMonth(fromISODate(value)) : '';
};

/** "5th", "22nd": a day of the month as people say it. */
export const ordinalDay = (day: number) => {
  const tens = day % 100;
  if (tens >= 11 && tens <= 13) return `${day}th`;
  const suffix = ['th', 'st', 'nd', 'rd'][day % 10] ?? 'th';
  return `${day}${suffix}`;
};

/** What is still to cover on a month: neither paid nor waiting on an answer. */
export const dueOpenAmount = (due: EMIPayerDue) =>
  Math.max(0, Math.round((due.amount - due.paid_amount - due.pending_amount) * 100) / 100);

const isOpen = (due: EMIPayerDue) => due.state !== 'paid' && due.state !== 'claimed';

/**
 * The month a payment recorded now would go to. Payments close the oldest
 * unpaid month first whichever month's button was tapped, so the button is
 * shown on that one month and nowhere else.
 */
export const payableDue = (dues: EMIPayerDue[]): EMIPayerDue | null =>
  [...dues].sort((a, b) => a.seq - b.seq).find((due) => isOpen(due) && dueOpenAmount(due) > 0) ?? null;

/**
 * The month a summary row talks about: a payment waiting on the reader first,
 * then the oldest month still open, then the last one once all are paid.
 */
export const headlineDue = (dues: EMIPayerDue[]): EMIPayerDue | null => {
  const ordered = [...dues].sort((a, b) => a.seq - b.seq);
  return (
    ordered.find((due) => due.pending_settlement?.viewer_can_respond) ??
    ordered.find(isOpen) ??
    ordered.find((due) => due.state === 'claimed') ??
    ordered[ordered.length - 1] ??
    null
  );
};

/** The rest of the plan asked for at once: one amount covering several months. */
export const restDue = (dues: EMIPayerDue[]): EMIPayerDue | null =>
  dues.find((due) => (due.last_seq ?? 0) > due.seq) ?? null;

/** How long a friend has once asked for the rest. The server sets the date. */
const REST_PAY_BY_DAYS = 7;

export type ForecloseFriendChoices = {
  question: string;
  choices: { value: FriendDuesChoice; title: string; detail: string }[];
};

type ForeclosingPayer = Pick<EMIPlanPayer, 'friend_name' | 'status' | 'dues' | 'counterparty_user_id'>;

/** Months the card has not billed yet, for a friend who is paying or being asked. */
const monthsToCome = (payer: ForeclosingPayer) =>
  payer.status === 'pending' || payer.status === 'accepted'
    ? payer.dues.filter((due) => !due.billed).sort((a, b) => a.seq - b.seq)
    : [];

/**
 * What to do with a friend's months when the owner was not asked: keep them.
 * They are all paid ahead, and dropping them would leave that money covering
 * nothing. Undefined when there are none.
 */
export const forecloseFriendDefault = (payer: ForeclosingPayer): 'keep' | undefined =>
  monthsToCome(payer).length > 0 ? 'keep' : undefined;

/**
 * What the owner is asked about a friend's months when they foreclose the card
 * plan. Null when the friend has nothing still to pay for the months to come,
 * or is not paying. Amounts leave out what they already paid ahead.
 */
export const forecloseFriendChoices = (
  payer: ForeclosingPayer,
  now = new Date(),
): ForecloseFriendChoices | null => {
  const toCome = monthsToCome(payer).filter((due) => dueOpenAmount(due) > 0);
  if (toCome.length === 0) return null;

  const name = firstName(payer.friend_name);
  const total = toCome.reduce((sum, due) => sum + dueOpenAmount(due), 0);
  const lastDay = emiDayLabel(toCome[toCome.length - 1].pay_by);
  const payBy = emiDayLabel(
    toISODate(new Date(now.getFullYear(), now.getMonth(), now.getDate() + REST_PAY_BY_DAYS)),
  );
  return {
    question: `What about ${name}’s ${
      toCome.length === 1 ? 'month' : `${toCome.length} months`
    } still to come (${formatMoney(total)})?`,
    choices: [
      {
        value: 'keep',
        title: 'Keep the monthly schedule',
        detail:
          toCome.length === 1
            ? `${name} pays by ${lastDay}, as now.`
            : `${name} pays month by month, as now, until ${lastDay}.`,
      },
      {
        value: 'ask_now',
        title: 'Ask for the rest now',
        detail:
          `${formatMoney(total)} by ${payBy}. ` +
          (payer.counterparty_user_id
            ? `Finnri tells ${name}.`
            : `${name} is not on Finnri yet, so let them know yourself.`),
      },
    ],
  };
};

/** What an EMI the other way took off this month. */
const adjustedOff = (due: EMIPayerDue) =>
  (due.adjustments ?? []).reduce((sum, each) => sum + each.amount, 0);

/** What was really paid on a month, leaving out what was adjusted. */
const paidInMoney = (due: EMIPayerDue) =>
  Math.max(0, Math.round((due.paid_amount - adjustedOff(due)) * 100) / 100);

export type EMIDueTone = 'muted' | 'positive' | 'warning' | 'negative';

const overdueLine = (due: EMIPayerDue) => {
  const days = due.days_overdue ?? 0;
  if (days <= 0) return 'Overdue';
  return `Overdue by ${days} ${days === 1 ? 'day' : 'days'}`;
};

/** Where a month stands, in the words both sides see: factual, no pressure. */
export const emiDueStateLine = (due: EMIPayerDue): { text: string; tone: EMIDueTone } => {
  switch (due.state) {
    case 'paid':
      // Covered by the EMI the other way: nobody paid anything.
      if (paidInMoney(due) <= 0 && adjustedOff(due) > 0) return { text: 'Adjusted, nothing to pay', tone: 'positive' };
      return { text: due.paid_on ? `Paid ${emiDayLabel(due.paid_on)}` : 'Paid', tone: 'positive' };
    case 'overdue':
      return { text: overdueLine(due), tone: 'negative' };
    case 'due':
      return { text: `Due ${emiDayLabel(due.pay_by)}`, tone: 'warning' };
    case 'claimed':
      return { text: 'Waiting on confirmation', tone: 'warning' };
    default:
      return {
        // The rest asked for at once is owed already; a month to come is not.
        text: restDue([due]) ? `Due by ${emiDayLabel(due.pay_by)}` : emiDayLabel(due.pay_by),
        tone: 'muted',
      };
  }
};

const paymentHow = (mode?: string | null) => {
  const phrase = settlementPaymentPhrase(mode);
  return phrase ? ` ${phrase}` : '';
};

/** Why Finnri's own reminders do not reach the friend, or null when they do. */
export const emiReachLine = (reach: EMIPayerReach, friendName: string): string | null => {
  const name = firstName(friendName);
  switch (reach) {
    case 'not_on_finnri':
      return `${name} is not on Finnri yet`;
    case 'not_accepted':
      return `${name} has not accepted yet`;
    case 'declined':
      return `${name} said this is not theirs`;
    case 'reminders_off':
      return `${name} turned reminders off`;
    case 'notifications_off':
      return `${name}’s notifications are off`;
    case 'stopped':
      return `${name} left this EMI`;
    case 'ended':
      return `You removed ${name} from this EMI`;
    default:
      return null;
  }
};

/** The payer card's one-line status. */
export const emiPayerStatusLine = (payer: Pick<EMIPlanPayer, 'status' | 'friend_name' | 'reach'>) => {
  const name = firstName(payer.friend_name);
  switch (payer.status) {
    case 'accepted':
      return `${name} accepted`;
    case 'declined':
      return `${name} said this is not theirs`;
    case 'stopped':
      return `${name} left this EMI`;
    case 'ended':
      return `${name} no longer pays this EMI`;
    default:
      return payer.reach === 'not_on_finnri'
        ? `${name} is not on Finnri yet`
        : `Waiting for ${name} to accept`;
  }
};

export type OwnerDueRow = {
  /** Where the month stands: "Overdue by 6 days", "Paid 4 Feb". */
  line: string;
  tone: EMIDueTone;
  /** What happened around it: the reminder, the nudge, or why none got through. */
  detail: string | null;
  /** The friend says they paid: the owner answers. */
  canRespond: boolean;
  canMarkReceived: boolean;
  canNudge: boolean;
  /** The Nudge button is the main thing on the row, not a quiet extra. */
  nudgeProminent: boolean;
};

/**
 * One month on the owner's plan screen (plan section 2.5).
 *
 * `payable` is the month a payment would go to (see {@link payableDue}).
 */
export const ownerDueRow = (
  due: EMIPayerDue,
  payer: Pick<EMIPlanPayer, 'friend_name' | 'reach' | 'status'>,
  payable: EMIPayerDue | null,
): OwnerDueRow => {
  const name = firstName(payer.friend_name);
  const state = emiDueStateLine(due);
  const pending = due.pending_settlement;
  const live = payer.status !== 'ended';
  const needsPaying = due.state === 'due' || due.state === 'overdue';
  const reachLine = payer.reach === 'ok' ? null : emiReachLine(payer.reach, payer.friend_name);

  let line = state.text;
  let tone = state.tone;
  if (due.state === 'claimed' && pending) {
    const amount = formatMoney(pending.amount);
    line = pending.viewer_can_respond
      ? `${name} says they paid ${amount}${paymentHow(pending.payment_mode)}`
      : `Waiting for ${name} to confirm ${amount}`;
    tone = 'warning';
  }

  const details: string[] = [];
  if (isOpen(due)) {
    if (due.last_reminder) {
      details.push(
        `Reminded ${emiDayLabel(due.last_reminder.sent_at)} · ${due.last_reminder.seen ? 'Seen' : 'Not seen yet'}`,
      );
    } else if (needsPaying && reachLine) {
      details.push(reachLine);
    }
    if (due.nudged_at) details.push(`You nudged on ${emiDayLabel(due.nudged_at)}`);
  }
  if (due.state !== 'paid' && paidInMoney(due) > 0) {
    details.push(`${formatMoney(paidInMoney(due))} paid so far`);
  }

  const unseen = Boolean(due.last_reminder && !due.last_reminder.seen);
  return {
    line,
    tone,
    detail: details.length > 0 ? details.join(' · ') : null,
    canRespond: Boolean(pending?.viewer_can_respond),
    // Money for a billed month can still come in after they were removed.
    canMarkReceived: (live || due.billed) && payable?.id === due.id,
    canNudge: live && needsPaying,
    nudgeProminent: live && (due.state === 'overdue' || (needsPaying && (payer.reach !== 'ok' || unseen))),
  };
};

/**
 * Whether the friend can say "I've paid" here. Somebody the owner removed can,
 * for months already billed, if they had accepted; somebody who left the group
 * cannot, so only the owner can mark those received.
 */
const canPayOnEMI = (request: Pick<EMIRequest, 'status' | 'responded_at'>) =>
  request.status === 'accepted' || (request.status === 'ended' && Boolean(request.responded_at));

export type PayerDueRow = {
  line: string;
  tone: EMIDueTone;
  detail: string | null;
  /** The owner says they received it: the friend answers. */
  canRespond: boolean;
  canPay: boolean;
};

/** One month on the friend's own screen. */
export const payerDueRow = (
  due: EMIPayerDue,
  request: Pick<EMIRequest, 'owner_name' | 'status' | 'responded_at'>,
  payable: EMIPayerDue | null,
): PayerDueRow => {
  const owner = firstName(request.owner_name);
  const state = emiDueStateLine(due);
  const pending = due.pending_settlement;

  let line = state.text;
  if (due.state === 'claimed' && pending) {
    const amount = formatMoney(pending.amount);
    line = pending.viewer_can_respond
      ? `${owner} says they received ${amount}${paymentHow(pending.payment_mode)}`
      : `Waiting for ${owner} to confirm ${amount}`;
  }
  return {
    line,
    tone: state.tone,
    detail:
      due.state !== 'paid' && paidInMoney(due) > 0 ? `${formatMoney(paidInMoney(due))} paid so far` : null,
    canRespond: Boolean(pending?.viewer_can_respond),
    canPay: canPayOnEMI(request) && payable?.id === due.id,
  };
};

/**
 * "₹5,000 a month · by the 5th", with the first-month extra when there is one.
 * Once the rest was asked for at once there is no month left to describe:
 * "₹20,000 for EMI 3 to 6 of 6 · by 30 Dec".
 */
export const emiTermsLine = (terms: {
  monthly_amount: number;
  pay_by_day: number;
  first_month_extra?: number;
  follow_card?: boolean;
  amount_varies?: boolean;
  dues?: EMIPayerDue[];
}) => {
  const rest = restDue(terms.dues ?? []);
  if (rest) return `${formatMoney(rest.amount)} for ${rest.label} · by ${emiDayLabel(rest.pay_by)}`;
  const about = terms.follow_card || terms.amount_varies ? 'about ' : '';
  const parts = [`${about}${formatMoney(terms.monthly_amount)} a month`];
  if (terms.pay_by_day >= 1 && terms.pay_by_day <= 31) parts.push(`by the ${ordinalDay(terms.pay_by_day)}`);
  if ((terms.first_month_extra ?? 0) > 0) {
    parts.push(`${formatMoney(terms.first_month_extra)} extra on the first month`);
  }
  return parts.join(' · ');
};

/* ------------------------------------------------------------------ *
 * The Splits tab's "EMIs" strip
 * ------------------------------------------------------------------ */

export type EMIStripItem = {
  key: string;
  side: 'owner' | 'payer';
  /** "Rahul pays you" / "You pay Nishant" */
  heading: string;
  title: string;
  /** "EMI 2 of 6 · ₹5,000 · Due 5 Feb", or what the request is waiting for. */
  line: string;
  tone: EMIDueTone;
  /** The reader has something to answer: a request, or a payment to confirm. */
  needsYou: boolean;
  groupId: number;
  /** The reader's own friend row for the other person, when there is one. */
  friendId: number | null;
  owedAmount: number;
  /** A payment can be recorded on the EMI itself (not once the reader left it). */
  payableHere: boolean;
  planId?: number;
  requestId?: number;
};

const dueSummary = (dues: EMIPayerDue[]) => {
  const due = headlineDue(dues);
  if (!due) return { line: 'No months yet', tone: 'muted' as EMIDueTone, needsYou: false };
  if (dues.every((each) => each.state === 'paid')) {
    return { line: 'All paid', tone: 'positive' as EMIDueTone, needsYou: false };
  }
  const state = emiDueStateLine(due);
  const needsYou = Boolean(due.pending_settlement?.viewer_can_respond);
  return {
    // What is left of a part-paid month, not all of it.
    line: [
      due.label,
      formatMoney(isOpen(due) ? dueOpenAmount(due) : due.amount),
      needsYou ? 'Confirm the payment' : state.text,
    ].join(' · '),
    tone: needsYou ? ('warning' as EMIDueTone) : state.tone,
    needsYou,
  };
};

/**
 * Both sides of the strip: EMIs the reader pays somebody back for, and EMIs a
 * friend pays the reader back for. An arrangement that ended with nothing owed
 * is history, and is left to the plan's own screen.
 */
export const buildEMIStrip = (requests: EMIRequest[], plans: EMIPlanWithPayer[]): EMIStripItem[] => {
  const mine: EMIStripItem[] = requests.map((request) => {
    const owner = firstName(request.owner_name);
    const base = {
      key: `request-${request.id}`,
      side: 'payer' as const,
      title: request.title,
      groupId: request.group_id,
      friendId: request.owner_friend_id ?? null,
      owedAmount: request.owed_amount,
      payableHere: canPayOnEMI(request),
      requestId: request.id,
    };
    if (request.status === 'pending') {
      const rest = restDue(request.dues);
      return {
        ...base,
        heading: `${owner} added you to an EMI`,
        line: `${
          rest
            ? `${rest.label} · ${formatMoney(rest.amount)}`
            : `${request.amount_varies ? 'about ' : ''}${formatMoney(request.monthly_amount)} a month for ${request.tenure_months} months`
        } · Accept if this is right`,
        tone: 'warning' as EMIDueTone,
        needsYou: true,
      };
    }
    const summary = dueSummary(request.dues);
    const over =
      request.status === 'stopped'
        ? 'You left this EMI'
        : request.status === 'ended'
          ? `${owner} removed you`
          : null;
    return {
      ...base,
      heading: `You pay ${owner}`,
      ...summary,
      line: over ? `${summary.line} · ${over}` : summary.line,
    };
  });

  const theirs: EMIStripItem[] = plans
    .filter(({ payer }) => payer.status !== 'ended' || payer.owed_amount > 0 || payer.pending_amount > 0)
    .map(({ id, title, payer }) => {
      const name = firstName(payer.friend_name);
      const summary = dueSummary(payer.dues);
      const waiting = payer.status === 'pending' || payer.status === 'declined';
      return {
        key: `plan-${id}`,
        side: 'owner' as const,
        heading: `${name} pays you`,
        title,
        line: waiting && !summary.needsYou ? `${summary.line} · ${emiPayerStatusLine(payer)}` : summary.line,
        tone: summary.tone,
        needsYou: summary.needsYou,
        groupId: payer.group_id,
        friendId: payer.friend_id,
        owedAmount: payer.owed_amount,
        payableHere: true,
        planId: id,
      };
    });

  // Whatever is waiting on the reader comes first, then the order served.
  return [...mine, ...theirs].sort((a, b) => Number(b.needsYou) - Number(a.needsYou));
};

/** The split groups that hold an EMI: they take no ordinary bills. */
export const emiGroupIds = (items: EMIStripItem[]) => new Set(items.map((item) => item.groupId));

/**
 * The EMIs a settle-up with this friend should go to: the ones with money
 * owed on them now.
 *
 * A settle-up started from a friend's page names no group, and the server
 * reads only the EMI group's own payments as paying its months. So a payment
 * meant for the EMI has to be recorded on the EMI, or the month stays open
 * while the friend's balance says it was paid.
 */
export const emisOwedWithFriend = (items: EMIStripItem[], friendId: number): EMIStripItem[] =>
  items.filter((item) => item.friendId === friendId && item.owedAmount > 0 && item.payableHere);

/* ------------------------------------------------------------------ *
 * Home's "Needs you" line
 * ------------------------------------------------------------------ */

export type EMIDueNow = { requestId: number; dueId: number; label: string; owner: string; amount: number; detail: string };

/**
 * The months the reader has to pay today or is late on, most overdue first:
 * one per EMI, the one a payment would go to. An EMI whose reminders they
 * turned off is left out, and so is one that is over.
 */
export const emisDueNow = (requests: EMIRequest[]): EMIDueNow[] =>
  requests
    .filter((request) => request.status === 'accepted' && !request.reminders_muted)
    .flatMap((request) => {
      const due = payableDue(request.dues);
      return due && (due.state === 'due' || due.state === 'overdue') ? [{ request, due }] : [];
    })
    .sort((a, b) => (b.due.days_overdue ?? 0) - (a.due.days_overdue ?? 0))
    .map(({ request, due }) => ({
      requestId: request.id,
      dueId: due.id,
      label: due.label,
      owner: firstName(request.owner_name),
      amount: dueOpenAmount(due),
      detail: due.state === 'overdue' ? overdueLine(due) : 'Due today',
    }));

/**
 * What those EMIs come to in the friend's balance, signed the way a balance
 * is: positive when the friend owes the reader.
 */
export const emiSignedOwed = (items: EMIStripItem[]) =>
  Math.round(
    items.reduce((sum, item) => sum + (item.side === 'owner' ? item.owedAmount : -item.owedAmount), 0) * 100
  ) / 100;

/** The EMI a settle-up opens: the biggest one on the side that owes more. */
export const emiToSettle = (items: EMIStripItem[]): EMIStripItem => {
  const side = emiSignedOwed(items) >= 0 ? 'owner' : 'payer';
  return [...items].sort(
    (a, b) => Number(b.side === side) - Number(a.side === side) || b.owedAmount - a.owedAmount
  )[0];
};

/**
 * The dialog that sends a settle-up to the EMI it belongs to. `otherBalance`
 * is what the two owe each other outside the EMIs; with none, there is
 * nothing else for a settle-up to record.
 */
export const emiSettleUpPrompt = (items: EMIStripItem[], friendName: string, otherBalance: number) => {
  const name = firstName(friendName);
  const cancelLabel = Math.abs(otherBalance) >= 0.005 ? 'Settle the rest' : 'Not now';
  const signed = emiSignedOwed(items);
  const theirs = emiSignedOwed(items.filter((item) => item.side === 'owner'));
  const yours = -emiSignedOwed(items.filter((item) => item.side === 'payer'));
  if (theirs > 0 && yours > 0) {
    // EMIs both ways, not adjusted: what matters to them is the difference.
    const difference =
      signed === 0
        ? 'The two cancel out.'
        : `The difference is ${formatMoney(Math.abs(signed))}, for ${signed > 0 ? name : 'you'} to pay.`;
    return {
      title: 'This money is for your EMIs',
      message: `${name} owes you ${formatMoney(theirs)} and you owe ${name} ${formatMoney(yours)}. ${difference} Payments are recorded on each EMI, and you can ask ${name} to adjust them every month there.`,
      confirmLabel: 'Open the EMI',
      cancelLabel,
    };
  }
  const first = items[0];
  const owed = formatMoney(Math.abs(signed) || first.owedAmount);
  const what = items.length === 1 ? `the EMI “${first.title}”` : `${items.length} EMIs`;
  const whose =
    first.side === 'owner'
      ? `${owed} of what ${name} owes you is for ${what}.`
      : `${owed} of what you owe ${name} is for ${what}.`;
  return {
    title: 'This money is for an EMI',
    message: `${whose} Record it on the EMI so the month is marked paid.`,
    confirmLabel: 'Open the EMI',
    cancelLabel,
  };
};
