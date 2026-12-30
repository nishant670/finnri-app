import { readApiError } from './api-error';
import { EMIPayerApiError, firstName, type EMIPayerDue } from './emi-payer';
import { formatMoney, toAmount } from './money';
import { fromISODate } from './statement-dates';
import { API_BASE_URL } from './transactions';

/**
 * Two friends' EMIs, each on the other's card, set against each other: only
 * the difference is due each month. One person asks, the other agrees, and
 * from then on Finnri adjusts by itself. See `internal/http/emi_offset*.go`.
 */

/**
 * `available`: both have an EMI on the other's card and nobody has asked.
 * `asked`: the reader asked. `waiting`: the friend asked, the reader answers.
 */
export type EMIAdjustmentStatus = 'available' | 'asked' | 'waiting' | 'on';

/** One EMI between the two people. */
export type EMIAdjustmentEMI = {
  /** The EMI request screen's id, for whoever pays it. */
  request_id: number;
  /** Only on EMIs on the reader's own card. */
  plan_id?: number;
  title: string;
  monthly_amount: number;
  months_left: number;
};

/** The next month both have something open in, before adjusting it. */
export type EMIAdjustmentMonth = {
  /** YYYY-MM */
  month: string;
  they_pay: number;
  you_pay: number;
  adjusted: number;
  net: number;
  /** Empty when the two are equal. */
  net_paid_by: 'friend' | 'you' | '';
};

export type EMIAdjustment = {
  /** 0 until somebody asks. */
  id: number;
  status: EMIAdjustmentStatus;
  friend_id: number;
  friend_name: string;
  /** Set for 30 days after the friend said no. */
  ask_again_on?: string;
  they_pay: EMIAdjustmentEMI[];
  you_pay: EMIAdjustmentEMI[];
  next?: EMIAdjustmentMonth | null;
};

const codeMessages: Record<string, string> = {
  emi_adjustment_off: 'Adjusting EMIs is not available yet.',
  emi_adjustment_not_available: 'You both need an accepted EMI with months left on the other’s card.',
  emi_adjustment_asked_recently: 'They said no recently. You can ask again after 30 days.',
  emi_adjustment_already_answered: 'This was already answered.',
  emi_adjustment_not_found: 'This is no longer here.',
  emi_adjustment_already_undone: 'This month was already undone.',
};

const request = async (token: string, path: string, fallback: string, body?: object) => {
  const post = path !== '/v1/emi-adjustments' || body !== undefined;
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: post ? 'POST' : 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { 'Content-Type': 'application/json' } : null),
    },
    ...(body ? { body: JSON.stringify(body) } : null),
  });
  if (!response.ok) {
    const error = await readApiError(response, fallback);
    const known = error.code ? codeMessages[error.code] : undefined;
    throw new EMIPayerApiError(known ?? error.message, error.status, error.code, error.fields);
  }
  return response.json();
};

const normalizeEMIs = (emis?: EMIAdjustmentEMI[] | null) =>
  (emis ?? []).map((emi) => ({ ...emi, monthly_amount: toAmount(emi.monthly_amount) }));

const readList = (payload: { adjustments?: EMIAdjustment[] | null }): EMIAdjustment[] =>
  (payload?.adjustments ?? []).map((item) => ({
    ...item,
    they_pay: normalizeEMIs(item.they_pay),
    you_pay: normalizeEMIs(item.you_pay),
    next: item.next
      ? {
          ...item.next,
          they_pay: toAmount(item.next.they_pay),
          you_pay: toAmount(item.next.you_pay),
          adjusted: toAmount(item.next.adjusted),
          net: toAmount(item.next.net),
        }
      : null,
  }));

export const fetchEMIAdjustments = async (token: string) =>
  readList(await request(token, '/v1/emi-adjustments', 'Unable to load this right now.'));

/** Asks the friend. If they had already asked, this is the yes. */
export const askEMIAdjustment = async (token: string, friendId: number) =>
  readList(
    await request(token, '/v1/emi-adjustments', 'Unable to ask right now.', { friend_id: friendId })
  );

/** `end` turns it off, or takes back a request nobody has answered. */
export const answerEMIAdjustment = async (
  token: string,
  id: number,
  answer: 'accept' | 'decline' | 'end'
) =>
  readList(
    await request(token, `/v1/emi-adjustments/${id}/${answer}`, 'Unable to save that right now.')
  );

/** Undoes one month, on both EMIs. Finnri does not adjust that month again. */
export const undoEMIAdjustmentMonth = async (token: string, offsetId: number): Promise<void> => {
  await request(token, `/v1/emi-adjustment-months/${offsetId}/undo`, 'Unable to undo that right now.');
};

/* ------------------------------------------------------------------ *
 * Words
 * ------------------------------------------------------------------ */

const monthName = (month: string) =>
  /^\d{4}-\d{2}$/.test(month)
    ? fromISODate(`${month}-01`).toLocaleDateString('en-IN', { month: 'long' })
    : 'The next month';

/** What adjusting would mean, or means, for the next month, in a sentence. */
export const adjustmentLine = (adjustment: EMIAdjustment): string => {
  const { next, status } = adjustment;
  const name = firstName(adjustment.friend_name);
  const on = status === 'on';
  if (!next) {
    return on
      ? 'Nothing left to adjust for now. It carries on when you both have an EMI due in the same month.'
      : 'It starts with the first month you both have an EMI due in.';
  }
  const month = monthName(next.month);
  if (next.net_paid_by === '') {
    return on
      ? `${month}: both EMIs come to ${formatMoney(next.adjusted)}, so neither of you pays.`
      : `Both come to ${formatMoney(next.adjusted)} a month, so neither of you would pay the other.`;
  }
  const friendPays = next.net_paid_by === 'friend';
  const bigger = friendPays ? next.they_pay : next.you_pay;
  if (on) {
    const who = friendPays ? `${name} pays you` : `you pay ${name}`;
    return `${month}: ${who} ${formatMoney(next.net)} (${formatMoney(bigger)} − ${formatMoney(next.adjusted)}).`;
  }
  return friendPays
    ? `${name} would pay you ${formatMoney(next.net)} instead of ${formatMoney(bigger)}, and you would pay nothing.`
    : `You would pay ${name} ${formatMoney(next.net)} instead of ${formatMoney(bigger)}, and they would pay nothing.`;
};

export const adjustmentTitle = (adjustment: EMIAdjustment): string => {
  const name = firstName(adjustment.friend_name);
  switch (adjustment.status) {
    case 'waiting':
      return `${name} asks: adjust your EMIs each month?`;
    case 'asked':
      return `Waiting for ${name} to agree`;
    case 'on':
      return `Your EMIs with ${name} are adjusted`;
    default:
      return `You and ${name} both have EMIs with each other`;
  }
};

/** What an adjustment took off a month. */
export const dueAdjustedAmount = (due: Pick<EMIPayerDue, 'adjustments'>) =>
  (due.adjustments ?? []).reduce((sum, each) => sum + each.amount, 0);

/** "₹10,000 − ₹1,500 Watch = ₹8,500", or null for a month nothing adjusted. */
export const dueAdjustmentSum = (
  due: Pick<EMIPayerDue, 'amount' | 'adjustments'>
): string | null => {
  const adjustments = due.adjustments ?? [];
  if (adjustments.length === 0) return null;
  const left = Math.max(0, Math.round((due.amount - dueAdjustedAmount(due)) * 100) / 100);
  return `${formatMoney(due.amount)}${adjustments
    .map((each) => ` − ${formatMoney(each.amount)} ${each.title}`)
    .join('')} = ${formatMoney(left)}`;
};
