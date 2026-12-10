import { ApiError, readApiError } from './api-error';
import { isLinkedAccount } from './account-links';
import { normalizeAccountType, type Account } from './accounts';
import { formatMoney } from './money';
import { API_BASE_URL } from './transactions';

/**
 * Transfers between the user's own accounts (Money tab audit A3): cash from
 * an ATM, a wallet topped up from the bank, savings moved to another bank.
 *
 * A transfer lowers one account's balance and raises another's. It is never
 * spending or income: the server keeps it out of entries altogether, so no
 * total, budget, insight or Ask Finnri sum counts it, and screens show it with
 * its own icon and words ("Moved to Paytm") rather than as an expense.
 *
 * Every screen hides transfers against an API that lacks them: the list call
 * answers null on a 404 and the Transfer buttons stay away.
 */

export type Transfer = {
  id: number;
  from_account_id: number;
  to_account_id: number;
  amount: number;
  /** YYYY-MM-DD. */
  date: string;
  note: string;
  created_at?: string;
};

export type TransferInput = {
  from_account_id: number;
  to_account_id: number;
  amount: number;
  date: string;
  note?: string;
};

const authHeaders = (token: string) => ({
  Authorization: `Bearer ${token}`,
  'Content-Type': 'application/json',
});

const toNumber = (value: unknown) => {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

export const readTransfer = (raw: Record<string, unknown>): Transfer => ({
  id: toNumber(raw.id),
  from_account_id: toNumber(raw.from_account_id),
  to_account_id: toNumber(raw.to_account_id),
  amount: toNumber(raw.amount),
  date: typeof raw.date === 'string' ? raw.date.slice(0, 10) : '',
  note: typeof raw.note === 'string' ? raw.note : '',
  created_at: typeof raw.created_at === 'string' ? raw.created_at : undefined,
});

/**
 * The user's transfers, newest first; `accountId` keeps those into or out of
 * that account. Null when the API predates transfers (404), so callers can
 * hide everything about them.
 */
export const fetchTransfers = async (
  token: string,
  options: { accountId?: number; limit?: number } = {}
): Promise<Transfer[] | null> => {
  const query = new URLSearchParams();
  if (options.accountId) query.set('account_id', String(options.accountId));
  if (options.limit) query.set('limit', String(options.limit));
  const suffix = query.toString() ? `?${query.toString()}` : '';
  const response = await fetch(`${API_BASE_URL}/v1/transfers${suffix}`, { headers: authHeaders(token) });
  if (response.status === 404) return null;
  if (!response.ok) throw await readApiError(response, 'Unable to load your transfers.');
  const payload = (await response.json()) as { transfers?: unknown } | null;
  return Array.isArray(payload?.transfers)
    ? payload.transfers.map((row) => readTransfer((row ?? {}) as Record<string, unknown>))
    : [];
};

const TRANSFER_LABELS = {
  from_account_id: 'From',
  to_account_id: 'To',
  amount: 'Amount',
  date: 'Date',
  note: 'Note',
};

const sendTransfer = async (
  token: string,
  path: string,
  method: 'POST' | 'PUT',
  input: TransferInput,
  fallback: string,
  idempotencyKey?: string
): Promise<Transfer> => {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method,
    headers: {
      ...authHeaders(token),
      ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : null),
    },
    body: JSON.stringify(input),
  });
  if (!response.ok) throw await readApiError(response, fallback, TRANSFER_LABELS);
  return readTransfer(((await response.json()) ?? {}) as Record<string, unknown>);
};

export const createTransfer = (token: string, input: TransferInput, idempotencyKey?: string) =>
  sendTransfer(token, '/v1/transfers', 'POST', input, 'Unable to save this transfer.', idempotencyKey);

export const updateTransfer = (token: string, id: number, input: TransferInput) =>
  sendTransfer(token, `/v1/transfers/${id}`, 'PUT', input, 'Unable to save this transfer.');

export const deleteTransfer = async (token: string, id: number): Promise<void> => {
  const response = await fetch(`${API_BASE_URL}/v1/transfers/${id}`, {
    method: 'DELETE',
    headers: authHeaders(token),
  });
  if (!response.ok && response.status !== 404) {
    throw await readApiError(response, 'Unable to delete this transfer.');
  }
};

/** A field message from the server for one field, if it sent one. */
export const transferFieldError = (error: unknown, field: keyof typeof TRANSFER_LABELS) =>
  error instanceof ApiError ? (error.fields?.[field] ?? null) : null;

/**
 * Accounts money can move between: the ones that hold money. Not a credit card
 * or pay-later line (a card bill is paid with Pay bill) and not a debit card or
 * UPI account linked to a bank (move the bank's money instead). The server
 * refuses the same.
 */
export const canTransferWith = (account: Account) =>
  normalizeAccountType(account.type) !== 'credit_card' && !isLinkedAccount(account);

export const transferAccounts = (accounts: Account[]) => accounts.filter(canTransferWith);

/** At least two accounts to move money between. */
export const canMakeTransfer = (accounts: Account[]) => transferAccounts(accounts).length >= 2;

/** A transfer as one account sees it: money in or money out. */
export type TransferRow = {
  transfer: Transfer;
  direction: 'in' | 'out';
  /** "Moved to Paytm", "Moved from ICICI Bank". */
  title: string;
  /** "+₹2,000" / "−₹2,000". */
  amountLabel: string;
  /** "Transfer · ATM". */
  meta: string;
};

const nameOf = (accounts: Account[], id: number) =>
  accounts.find((account) => account.id === id)?.name ?? 'an account you removed';

/**
 * How a transfer reads on one account's page. A bank account also sees the
 * transfers of the debit card and UPI linked to it (from before they were
 * linked), so "in" is judged by the transfer's other end.
 */
export const transferRowFor = (
  transfer: Transfer,
  accountId: number,
  accounts: Account[]
): TransferRow => {
  const pot = new Set([
    accountId,
    ...accounts.filter((account) => account.linked_account_id === accountId).map((account) => account.id),
  ]);
  const direction = pot.has(transfer.to_account_id) && !pot.has(transfer.from_account_id) ? 'in' : 'out';
  const other = direction === 'in' ? transfer.from_account_id : transfer.to_account_id;
  return {
    transfer,
    direction,
    title: direction === 'in' ? `Moved from ${nameOf(accounts, other)}` : `Moved to ${nameOf(accounts, other)}`,
    amountLabel: `${direction === 'in' ? '+' : '−'}${formatMoney(transfer.amount)}`,
    meta: ['Transfer', transfer.note].filter(Boolean).join(' · '),
  };
};

/** How a transfer reads in the all-transactions list: from → to, no sign. */
export const transferListTitle = (transfer: Transfer, accounts: Account[]) =>
  `${nameOf(accounts, transfer.from_account_id)} → ${nameOf(accounts, transfer.to_account_id)}`;

/** Amounts typed in the form: "2,000" and "2000.50" both read. */
export const parseTransferAmount = (value: string) => {
  const parsed = Number(value.replace(/[,\s₹]/g, ''));
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 100) / 100 : 0;
};

export const fetchTransfer = async (token: string, id: number): Promise<Transfer> => {
  const response = await fetch(`${API_BASE_URL}/v1/transfers/${id}`, { headers: authHeaders(token) });
  if (!response.ok) throw await readApiError(response, 'Unable to load this transfer.');
  return readTransfer(((await response.json()) ?? {}) as Record<string, unknown>);
};
