import { readApiError } from './api-error';
import { formatCreditDate } from './billing';
import { API_BASE_URL } from './transactions';

/**
 * Asking the Finnri team for free AI credits (Plans & credits → Ask for free
 * credits, below the passes). The person says how many and why; the team gifts
 * them or declines with a fixed reply. One request waits at a time, and a
 * decided one starts a week's wait before the next. Guests get the free trial
 * only: asking needs an account.
 */

export type CreditRequestStatus = 'pending' | 'approved' | 'declined' | 'cancelled';

export type CreditRequest = {
  id: number;
  credits: number;
  reason: string;
  status: CreditRequestStatus;
  credits_granted: number;
  reply: string;
  grant_expires_at?: string | null;
  decided_at?: string | null;
  created_at: string;
};

export type CreditRequestsState = {
  requests: CreditRequest[];
  can_request: boolean;
  /** A guest: free credits beyond the trial need an account. */
  requires_account?: boolean;
  next_request_at?: string | null;
  min_credits: number;
  max_credits: number;
  min_reason: number;
  max_reason: number;
};

/** Quick picks for how many credits to ask for. */
export const CREDIT_REQUEST_AMOUNTS = [50, 100, 200, 500];

export const fetchCreditRequests = async (token: string): Promise<CreditRequestsState> => {
  const response = await fetch(`${API_BASE_URL}/v1/billing/credit-requests`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    throw await readApiError(response, 'Unable to load your credit requests right now.');
  }
  return response.json();
};

export const createCreditRequest = async (
  token: string,
  input: { credits: number; reason: string }
): Promise<CreditRequest> => {
  const response = await fetch(`${API_BASE_URL}/v1/billing/credit-requests`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ credits: input.credits, reason: input.reason.trim() }),
  });
  if (!response.ok) {
    throw await readApiError(response, 'Unable to send your request right now.');
  }
  return response.json();
};

export const cancelCreditRequest = async (token: string, id: number): Promise<CreditRequest> => {
  const response = await fetch(`${API_BASE_URL}/v1/billing/credit-requests/${id}/cancel`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    throw await readApiError(response, 'Unable to withdraw your request right now.');
  }
  return response.json();
};

/** The request still waiting on the team, if any. */
export const pendingCreditRequest = (state: CreditRequestsState | null) =>
  state?.requests.find((request) => request.status === 'pending') ?? null;

/**
 * Whether the typed amount and reason can be sent, and if not, the one thing
 * to fix — so the button explains itself instead of just greying out.
 */
export const creditRequestProblem = (
  credits: number | null,
  reason: string,
  limits: Pick<CreditRequestsState, 'min_credits' | 'max_credits' | 'min_reason' | 'max_reason'>
): string | null => {
  if (credits == null || !Number.isFinite(credits)) return 'Pick how many credits you need';
  if (credits < limits.min_credits || credits > limits.max_credits) {
    return `Ask for ${limits.min_credits} to ${limits.max_credits} credits`;
  }
  const length = reason.trim().length;
  if (length < limits.min_reason) {
    return `Tell us a little more (${limits.min_reason - length} more character${limits.min_reason - length === 1 ? '' : 's'})`;
  }
  if (length > limits.max_reason) return `Keep it under ${limits.max_reason} characters`;
  return null;
};

/** Parses the amount field: whole numbers only, empty is "not chosen". */
export const parseCreditAmount = (text: string): number | null => {
  const digits = text.replace(/[^0-9]/g, '');
  if (!digits) return null;
  return Number(digits);
};

const credits = (n: number) => `${n.toLocaleString('en-IN')} credit${n === 1 ? '' : 's'}`;

/** A row's title and one-line detail, in the product voice. */
export const creditRequestSummary = (request: CreditRequest): { title: string; detail: string } => {
  const asked = formatCreditDate(request.created_at) ?? '';
  switch (request.status) {
    case 'pending':
      return { title: `Waiting for review · ${credits(request.credits)}`, detail: `Asked on ${asked}` };
    case 'approved': {
      const until = formatCreditDate(request.grant_expires_at);
      const given = request.credits_granted || request.credits;
      return {
        title: `Approved · ${credits(given)} added`,
        detail: until ? `Use them by ${until}` : `Asked on ${asked}`,
      };
    }
    case 'declined':
      return {
        title: `Not accepted · ${credits(request.credits)}`,
        detail: request.reply || "Sorry, we can't accept your request this time.",
      };
    default:
      return { title: `Withdrawn · ${credits(request.credits)}`, detail: `Asked on ${asked}` };
  }
};

/** Why the form is closed, when it is: waiting on the team or on the week. */
export const creditRequestWaitLine = (state: CreditRequestsState | null): string | null => {
  if (!state || state.can_request) return null;
  if (pendingCreditRequest(state)) {
    return "The Finnri team will look at it soon. We'll send you a notification when they decide.";
  }
  const next = formatCreditDate(state.next_request_at);
  return next ? `You can ask again from ${next}.` : null;
};
