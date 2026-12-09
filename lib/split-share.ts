import { readApiError } from './api-error';
import { SITE_URL } from './legal';
import { formatMoney } from './money';
import type { SplitBalance, SplitFriend, SplitSettlement } from './splits';
import { API_BASE_URL } from './transactions';

/**
 * Splits as "get your money back" (B5, ../docs/splits-money-back/
 * PLAN_2026-12-09.md): UPI IDs, the private link a reminder carries, and the
 * "I've paid" claims that link sends back. Finnri never holds or moves money;
 * a UPI link only opens the payer's own UPI app.
 */

/** Same shape the API accepts: handle@bank, lower case. Never checked with a bank. */
const UPI_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{1,62}@[a-z][a-z0-9]{1,30}$/;

export const normalizeUpiId = (raw: string) => raw.trim().toLowerCase();

/** True for empty (meaning "none") or anything shaped like name@bank. */
export const isValidUpiId = (raw: string) => {
  const value = normalizeUpiId(raw);
  return value === '' || (value.length <= 64 && UPI_ID_PATTERN.test(value));
};

/**
 * A UPI pay link: opens whichever UPI app the payer picks, with payee, amount
 * and note filled in. The amount stays editable in their app.
 */
export const upiPayUrl = ({
  upiId,
  payeeName,
  amount,
  note = 'Finnri: shared expenses',
}: {
  upiId: string;
  payeeName?: string;
  amount: number;
  note?: string;
}) => {
  const params = [
    // '@' stays as is: some UPI apps don't read pa=name%40bank.
    `pa=${encodeURIComponent(normalizeUpiId(upiId)).replace(/%40/g, '@')}`,
    ...(payeeName?.trim() ? [`pn=${encodeURIComponent(payeeName.trim())}`] : []),
    `am=${Math.max(0, amount).toFixed(2)}`,
    'cu=INR',
    `tn=${encodeURIComponent(note)}`,
  ];
  return `upi://pay?${params.join('&')}`;
};

/** The page a reminder links to: finnri.app/settle/<token>. */
export const settleUrl = (token: string) => `${SITE_URL}/settle/${encodeURIComponent(token)}`;

/** The reminder text, with the link when there is one. */
export const remindMessageWithLink = (friendName: string, amount: number, link?: string | null) => {
  const firstName = friendName.trim().split(/\s+/)[0] || friendName;
  const base = `Hi ${firstName}, a quick reminder: you owe me ${formatMoney(Math.abs(amount))} for our shared expenses.`;
  return link
    ? `${base} You can see what it's for and pay by UPI here: ${link}`
    : `${base} I'm keeping track in Finnri.`;
};

/** Gross money friends owe the user, across every friend (S4). Never net. */
export const owedToYou = (balances: SplitBalance[]) =>
  balances.reduce((sum, balance) => sum + Math.max(0, Number(balance.net_balance) || 0), 0);

/** The Home row shows from ₹100 owed (S4). */
export const OWED_ROW_MIN = 100;

// --- API -------------------------------------------------------------------

const headers = (token: string, json = false) => ({
  ...(json ? { 'Content-Type': 'application/json' } : {}),
  Authorization: `Bearer ${token}`,
});

export const saveMyUpiId = async (token: string, upiId: string): Promise<string> => {
  const response = await fetch(`${API_BASE_URL}/v1/user/upi-id`, {
    method: 'PUT',
    headers: headers(token, true),
    body: JSON.stringify({ upi_id: normalizeUpiId(upiId) }),
  });
  if (!response.ok) {
    throw await readApiError(response, 'Could not save your UPI ID right now.', {
      upi_id: 'UPI ID',
    });
  }
  const payload = (await response.json()) as { upi_id?: string };
  return payload.upi_id ?? '';
};

export type ShareLink = { token: string; expires_at: string };

/** The friend's private link; the server hands back the same one while it has a week left. */
export const fetchShareLink = async (token: string, friendId: number): Promise<ShareLink> => {
  const response = await fetch(`${API_BASE_URL}/v1/split/friends/${friendId}/share-link`, {
    method: 'POST',
    headers: headers(token),
  });
  if (!response.ok) {
    throw await readApiError(response, 'Could not make the link right now.');
  }
  return response.json();
};

export type PaymentClaim = {
  id: number;
  friend_id: number;
  friend?: SplitFriend;
  amount: number;
  status: 'pending' | 'recorded' | 'dismissed';
  created_at: string;
};

/**
 * What to tell the user when Record or Not received is refused (409). The card
 * goes either way; only a refused Record that recorded nothing needs words.
 */
export const paymentClaimConflictMessage = (
  code?: string
): { title: string; message: string } | null => {
  if (code === 'payment_claim_nothing_owed') {
    return {
      title: 'Nothing left to record',
      message: 'This friend owes you nothing now, so the payment was not recorded.',
    };
  }
  if (code === 'payment_claim_friend_gone') {
    return {
      title: 'Friend removed',
      message: 'This friend is no longer in your list, so the payment was not recorded.',
    };
  }
  return null;
};

export const fetchPaymentClaims = async (token: string): Promise<PaymentClaim[]> => {
  const response = await fetch(`${API_BASE_URL}/v1/split/payment-claims`, {
    headers: headers(token),
  });
  if (!response.ok) {
    throw await readApiError(response, 'Could not load payments to check.');
  }
  const payload: unknown = await response.json();
  if (!Array.isArray(payload)) return [];
  return (payload as PaymentClaim[]).map((claim) => ({ ...claim, amount: Number(claim.amount) }));
};

export const recordPaymentClaim = async (
  token: string,
  claimId: number
): Promise<SplitSettlement> => {
  const response = await fetch(`${API_BASE_URL}/v1/split/payment-claims/${claimId}/record`, {
    method: 'POST',
    headers: headers(token),
  });
  if (!response.ok) {
    throw await readApiError(response, 'Could not record this payment right now.');
  }
  return response.json();
};

export const dismissPaymentClaim = async (token: string, claimId: number): Promise<void> => {
  const response = await fetch(`${API_BASE_URL}/v1/split/payment-claims/${claimId}/dismiss`, {
    method: 'POST',
    headers: headers(token),
  });
  if (!response.ok) {
    throw await readApiError(response, 'Could not update this payment right now.');
  }
};
