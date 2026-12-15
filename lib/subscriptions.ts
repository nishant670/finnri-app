import { track } from './analytics';
import { API_BASE_URL } from './transactions';

export type SubscriptionStatus = 'active' | 'paused' | 'cancelled';
export type BillingInterval =
  'daily' | 'business_daily' | 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'yearly';

export type Subscription = {
  id: number;
  user_id: number;
  account_id?: number | null;
  account?: {
    id: number;
    name: string;
    type: string;
  } | null;
  name: string;
  merchant: string;
  category: string;
  amount: number | string;
  currency: 'INR';
  billing_interval: BillingInterval;
  next_due_date: string;
  last_charged_date?: string;
  status: SubscriptionStatus;
  reminder_days: number;
  cancel_before_due: boolean;
  cancel_on_date?: string;
  autopay: boolean;
  payment_mode: string;
  transaction_tag: string;
  purpose_type: string;
  notes: string;
  /** 0 means open-ended. */
  total_instalments: number;
  instalments_paid: number;
  days_until_due: number;
  due_state: 'scheduled' | 'due_soon' | 'overdue' | 'paused' | 'cancelled' | 'unknown';
  /** What the payment is. Absent from an older API, which means subscription. */
  kind?: RecurringKind;
  loan_type?: LoanType | '';
  lender?: string;
  principal?: number | string;
  annual_rate_pct?: number;
  processing_fee?: number | string;
  foreclosure_charge_pct?: number;
  /** First payment of the schedule — first EMI or first SIP instalment. */
  start_date?: string;
  platform?: string;
  step_up_pct?: number;
  /** Investments only: the savings goal each instalment counts towards (B2). */
  goal_id?: number | null;
  /** Investments: already put in before Finnri tracked it, as of a date. */
  invested_before?: number;
  invested_before_on?: string;
  /** Investments: the yearly return the user expects; for an estimate only. */
  expected_return_pct?: number | null;
  /** Investments: the last payment the user means to make; '' = no end. */
  invest_until?: string;
  /** Loans: what the lender shows as left to repay, and when. */
  outstanding_amount?: number | null;
  outstanding_on?: string;
  /** Server-computed figures; absent from an older API. */
  schedule?: RecurringSchedule;
  created_at: string;
  updated_at: string;
};

export type SubscriptionPayload = {
  name: string;
  merchant?: string;
  category?: string;
  amount: number;
  billing_interval?: BillingInterval;
  next_due_date: string;
  last_charged_date?: string;
  status?: SubscriptionStatus;
  reminder_days?: number;
  cancel_before_due?: boolean;
  cancel_on_date?: string;
  autopay?: boolean;
  payment_mode?: string;
  transaction_tag?: string;
  purpose_type?: string;
  notes?: string;
  account_id?: number | null;
  total_instalments?: number;
  instalments_paid?: number;
  kind?: RecurringKind;
  loan_type?: LoanType | '';
  lender?: string;
  principal?: number;
  annual_rate_pct?: number;
  processing_fee?: number;
  foreclosure_charge_pct?: number;
  start_date?: string;
  platform?: string;
  step_up_pct?: number;
  /** Investments only: the savings goal each instalment counts towards (B2). */
  goal_id?: number | null;
  /** Investments: already put in before Finnri tracked it, as of a date. */
  invested_before?: number;
  invested_before_on?: string;
  /** Investments: the yearly return the user expects; for an estimate only. */
  expected_return_pct?: number | null;
  /** Investments: the last payment the user means to make; '' = no end. */
  invest_until?: string;
  /** Loans: what the lender shows as left to repay, and when. */
  outstanding_amount?: number | null;
  outstanding_on?: string;
  /**
   * Create only: a payment already made, written to the transactions as a
   * confirmed entry. When it is the one that was due, the server moves the
   * schedule on; an older one leaves it alone.
   */
  log_payment_on?: string;
  /**
   * Update only: the schedule as the form read it. When autopay or Mark paid
   * has moved the item since, the server saves nothing and answers 409
   * (`SubscriptionChangedError`), so a stale form cannot reopen a closed loan
   * at its old due date. An older API ignores them.
   */
  expected_next_due_date?: string;
  expected_status?: SubscriptionStatus;
};

/**
 * The item moved on (autopay ran, or it was marked paid elsewhere) after the
 * form was opened, so the save was refused. `current` is the item as it now
 * stands, when the server sent it.
 */
export class SubscriptionChangedError extends Error {
  readonly current: Subscription | null;

  constructor(current: Subscription | null) {
    super('This changed after you opened it. Nothing was saved.');
    this.name = 'SubscriptionChangedError';
    this.current = current;
  }
}

/** `income` is money in on a schedule — a salary, rent received. */
export type RecurringKind = 'subscription' | 'loan' | 'investment' | 'bill' | 'income';

export type LoanType =
  | 'personal'
  | 'car'
  | 'two_wheeler'
  | 'home'
  | 'education'
  | 'gold'
  | 'consumer'
  | 'business'
  | 'other';

/** An item's schedule in plain figures, worked out by the server. */
export type RecurringSchedule = {
  monthly_equivalent: number;
  total_instalments?: number;
  instalments_paid?: number;
  remaining_instalments?: number;
  end_date?: string;
  completed?: boolean;
  amount_paid?: number;
  outstanding_principal?: number;
  total_interest?: number;
  invested_so_far?: number;
  /** Investments: payments confirmed, and (with a start date) payments due so far. */
  payments_confirmed?: number;
  payments_scheduled?: number;
  /** Loans: whether outstanding_principal is the lender's figure or worked out. */
  outstanding_source?: 'entered' | 'worked_out';
};

export type SubscriptionOccurrence = {
  id: number;
  subscription_id: number;
  entry_id: number;
  due_date: string;
  status: 'pending' | 'confirmed' | 'reverted';
  subscription?: Subscription;
  /** The transaction autopay wrote; the API preloads it with its account. */
  entry?: {
    id: number;
    title?: string;
    type?: 'income' | 'expense' | string;
    amount?: number | string;
    date?: string;
    account?: { id: number; name: string } | null;
  } | null;
};

export const syncSubscriptionAutomation = async (token?: string | null): Promise<number> => {
  if (!token) return 0;
  const response = await fetch(`${API_BASE_URL}/v1/subscriptions/sync`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) return 0;
  const payload = await response.json();
  return Number(payload?.created ?? 0);
};

export const fetchSubscriptionOccurrences = async (
  token: string
): Promise<SubscriptionOccurrence[]> => {
  const response = await fetch(`${API_BASE_URL}/v1/subscription-occurrences?status=pending`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error('Unable to load Autopay reviews.');
  const payload = await response.json();
  return Array.isArray(payload) ? payload : [];
};

export const confirmSubscriptionOccurrence = async (token: string, id: number) => {
  const response = await fetch(`${API_BASE_URL}/v1/subscription-occurrences/${id}/confirm`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error('Unable to confirm this transaction.');
};

export const revertSubscriptionOccurrence = async (
  token: string,
  id: number
): Promise<SubscriptionOccurrence> => {
  const response = await fetch(`${API_BASE_URL}/v1/subscription-occurrences/${id}/revert`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error('Unable to open this transaction for correction.');
  return response.json();
};

const authHeaders = (token: string) => ({
  Authorization: `Bearer ${token}`,
  'Content-Type': 'application/json',
});

const readSubscriptionError = async (response: Response, fallback: string) => {
  try {
    const payload = await response.json();
    if (payload?.fields && typeof payload.fields === 'object') {
      return Object.values(payload.fields).join('\n');
    }
    if (typeof payload?.error === 'string') {
      return payload.error;
    }
  } catch {
    // Ignore invalid error bodies and use the fallback.
  }
  return fallback;
};

export const syncSubscriptionReminders = async (token?: string | null): Promise<number> => {
  if (!token) return 0;
  const response = await fetch(`${API_BASE_URL}/v1/subscriptions/reminders`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) return 0;
  const payload = await response.json();
  return Number(payload?.created ?? 0);
};

export const fetchSubscriptions = async (
  token?: string | null,
  status: 'all' | SubscriptionStatus = 'all'
): Promise<Subscription[]> => {
  if (!token) return [];
  const response = await fetch(`${API_BASE_URL}/v1/subscriptions?status=${status}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    throw new Error('Unable to load subscriptions right now.');
  }
  const payload = await response.json();
  return Array.isArray(payload) ? (payload as Subscription[]) : [];
};

export const createSubscription = async (
  token: string,
  payload: SubscriptionPayload,
  /** Sent again with the same key, the server answers with the first item. */
  idempotencyKey?: string
): Promise<Subscription> => {
  const response = await fetch(`${API_BASE_URL}/v1/subscriptions`, {
    method: 'POST',
    headers: {
      ...authHeaders(token),
      ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
    },
    body: JSON.stringify({
      currency: 'INR',
      billing_interval: 'monthly',
      status: 'active',
      reminder_days: 3,
      ...payload,
    }),
  });
  if (!response.ok) {
    throw new Error(await readSubscriptionError(response, 'Unable to save this subscription.'));
  }
  const created = (await response.json()) as Subscription;
  // A resend with the same key gets the first item back; it was counted then.
  const replayed = response.headers?.get?.('Idempotency-Replayed') === 'true';
  if (payload.kind === 'income' && !replayed) track('recurring_income_created');
  return created;
};

export const updateSubscription = async (
  token: string,
  id: number,
  payload: SubscriptionPayload
): Promise<Subscription> => {
  const response = await fetch(`${API_BASE_URL}/v1/subscriptions/${id}`, {
    method: 'PUT',
    headers: authHeaders(token),
    body: JSON.stringify({
      currency: 'INR',
      billing_interval: 'monthly',
      status: 'active',
      reminder_days: 3,
      ...payload,
    }),
  });
  if (response.status === 409) {
    let current: Subscription | null = null;
    try {
      const body = await response.json();
      if (body?.subscription && typeof body.subscription === 'object') current = body.subscription;
    } catch {
      // The refusal stands without the item; the caller reloads.
    }
    throw new SubscriptionChangedError(current);
  }
  if (!response.ok) {
    throw new Error(await readSubscriptionError(response, 'Unable to update this subscription.'));
  }
  return (await response.json()) as Subscription;
};

/**
 * Moves an item's schedule on, and — with `logTransaction` — writes the
 * payment to the transactions too, from `accountId`/`paymentMode` when this
 * payment came from somewhere other than the item's own account.
 */
export const markSubscriptionPaid = async (
  token: string,
  id: number,
  paidDate: string,
  options: { logTransaction?: boolean; accountId?: number | null; paymentMode?: string } = {}
): Promise<Subscription & { logged_entry_id?: number }> => {
  const response = await fetch(`${API_BASE_URL}/v1/subscriptions/${id}/mark-paid`, {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify({
      paid_date: paidDate,
      ...(options.logTransaction
        ? {
            log_transaction: true,
            ...(options.accountId != null ? { account_id: options.accountId } : {}),
            ...(options.paymentMode ? { payment_mode: options.paymentMode } : {}),
          }
        : {}),
    }),
  });
  if (!response.ok) {
    throw new Error(
      await readSubscriptionError(response, 'Unable to mark this subscription paid.')
    );
  }
  return (await response.json()) as Subscription;
};

export const deleteSubscription = async (token: string, id: number): Promise<void> => {
  const response = await fetch(`${API_BASE_URL}/v1/subscriptions/${id}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    throw new Error(await readSubscriptionError(response, 'Unable to delete this subscription.'));
  }
};
