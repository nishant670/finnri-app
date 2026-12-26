import { readApiError } from './api-error';
import { withDeadline } from './deadline';
import { siteUrlForApi } from './legal';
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

/**
 * The page a reminder links to: finnri.app/settle/<token>, or the staging
 * site's in a build that made the token on staging.
 */
export const settleUrl = (token: string, apiBaseUrl: string = API_BASE_URL) =>
  `${siteUrlForApi(apiBaseUrl)}/settle/${encodeURIComponent(token)}`;

/**
 * The reminder text, with the link when there is one. Friendly and guilt-free
 * for both people (owner, 19 Dec 2026): "still open", never "you owe me".
 */
export const remindMessageWithLink = (friendName: string, amount: number, link?: string | null) => {
  const firstName = friendName.trim().split(/\s+/)[0] || friendName;
  const base = `Hi ${firstName}! A friendly reminder about our shared expenses: ${formatMoney(Math.abs(amount))} is still open.`;
  return link
    ? `${base} No rush. Here's what it's for, and you can pay by UPI: ${link}`
    : `${base} No rush, settle whenever it suits you.`;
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

/**
 * Friendly reminders for one friend (SPL-AUTOREMIND). `auto_remind` is the
 * user's own reminders about money this friend owes them: on by default, on
 * day 7, 14 and 28. `reminders_to_me` is only there for a friend on Finnri:
 * whether Finnri may remind the user about money they owe this friend.
 */
export type FriendReminders = {
  auto_remind: boolean;
  on_finnri: boolean;
  /**
   * Whether a reminder goes to the friend (on Finnri, with a row for the user)
   * rather than to the user as a nudge. Older servers leave it out: read
   * `on_finnri` then.
   */
  reminds_friend?: boolean;
  /**
   * The amount reminders name: what the friend owes the user, net, leaving
   * out Friend's EMI groups (those remind on their own). Reminders go only
   * while it is ₹100 or more. Older servers leave it out.
   */
  remind_amount?: number;
  reminders_to_me?: boolean;
};

export const fetchFriendReminders = async (token: string, friendId: number): Promise<FriendReminders> => {
  const response = await fetch(`${API_BASE_URL}/v1/split/friends/${friendId}/reminders`, {
    headers: headers(token),
  });
  if (!response.ok) {
    throw await readApiError(response, 'Could not load reminders right now.');
  }
  return response.json();
};

export const updateFriendReminders = async (
  token: string,
  friendId: number,
  change: { auto_remind?: boolean; reminders_to_me?: boolean }
): Promise<FriendReminders> => {
  const response = await fetch(`${API_BASE_URL}/v1/split/friends/${friendId}/reminders`, {
    method: 'PUT',
    headers: headers(token, true),
    body: JSON.stringify(change),
  });
  if (!response.ok) {
    throw await readApiError(response, 'Could not change reminders right now.');
  }
  return response.json();
};

/**
 * Tells the server the user just shared a reminder from Remind, so an
 * automatic one due in the next three days stays quiet. Best effort: an older
 * server answers 404 and nothing is lost but that.
 */
export const markFriendReminded = async (token: string, friendId: number): Promise<void> => {
  try {
    await fetch(`${API_BASE_URL}/v1/split/friends/${friendId}/reminded`, {
      method: 'POST',
      headers: headers(token),
    });
  } catch {
    // Offline: the automatic reminder may follow; it is friendly either way.
  }
};

/** How long the nudge waits for the server's amount before using the balance. */
export const REMIND_AMOUNT_DEADLINE_MS = 6000;

/**
 * The amount a nudge's Remind should name: the server's (Friend's EMI left
 * out, as in the push), or the friend's balance from an older server or when
 * offline.
 */
export const remindAmountForNudge = async (
  token: string | null | undefined,
  friendId: number,
  netBalance: number
): Promise<number> => {
  if (!token) return netBalance;
  try {
    const settings = await withDeadline(fetchFriendReminders(token, friendId), REMIND_AMOUNT_DEADLINE_MS);
    return typeof settings.remind_amount === 'number' ? settings.remind_amount : netBalance;
  } catch {
    return netBalance;
  }
};

/** Who a reminder about this friend goes to, read from either server. */
export const remindsFriend = (settings: FriendReminders) =>
  settings.reminds_friend ?? settings.on_finnri;

/**
 * The line under the reminders switch on a friend's page. `remindAmount` is
 * the server's: when the balance is all Friend's EMI, the EMI reminds on its
 * own and this row must not promise another.
 */
export const friendRemindersLine = (
  side: 'owed' | 'owing',
  friendName: string,
  onFinnri: boolean,
  options: { balance?: number; remindAmount?: number } = {}
) => {
  const firstName = friendName.trim().split(/\s+/)[0] || friendName;
  if (side === 'owing') {
    return `Finnri can send you a gentle reminder about what's open with ${firstName}.`;
  }
  const { balance, remindAmount } = options;
  const schedule = onFinnri
    ? `Finnri sends ${firstName} a gentle reminder after 7, 14 and 28 days`
    : `Finnri reminds you to send one after 7, 14 and 28 days`;
  if (
    remindAmount !== undefined &&
    balance !== undefined &&
    balance >= OWED_ROW_MIN &&
    remindAmount < OWED_ROW_MIN
  ) {
    return `Friend's EMI payments have monthly reminders of their own. ${schedule} for other shared expenses, while ₹100 or more is open.`;
  }
  return `${schedule}. Only while ₹100 or more is open.`;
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
