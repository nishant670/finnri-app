import { ApiError, readApiError } from './api-error';
import type { SplitBill } from './splits';
import { API_BASE_URL, parseDateLabel, type ApiEntry } from './transactions';

export type RefundStatus = 'pending' | 'received' | 'written_off';

export type RefundableEntry = ApiEntry & {
  id: string | number;
  refundable_amount: number | string;
  refund_expected_on: string;
  refund_status: RefundStatus;
};

export const refundReminderAtNineAM = (dateLabel: string) => {
  const date = parseDateLabel(dateLabel);
  if (!date) return null;
  date.setHours(9, 0, 0, 0);
  return date.toISOString();
};

export const fetchRefundables = async (
  token: string,
  status: RefundStatus | 'all' = 'pending'
): Promise<RefundableEntry[]> => {
  const response = await fetch(`${API_BASE_URL}/v1/refundables?status=${status}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    throw await readApiError(response, 'Unable to load expected refunds right now.');
  }
  const payload: unknown = await response.json();
  return Array.isArray(payload) ? (payload as RefundableEntry[]) : [];
};

export const updateRefundStatus = async (
  token: string,
  entryID: string | number,
  status: RefundStatus
): Promise<RefundableEntry> => {
  const response = await fetch(`${API_BASE_URL}/v1/refundables/${entryID}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ status }),
  });
  if (!response.ok) {
    throw await readApiError(response, 'Unable to update this refund right now.');
  }
  return response.json();
};

export type RefundReceiveInput = {
  amount: number;
  /** YYYY-MM-DD */
  date: string;
  /** HH:mm */
  time?: string;
  /** Where the money landed; with none, `mode` says how it came back. */
  account_id: number | null;
  mode?: string;
  /** Take each friend's part of the refund off their share of the split. */
  share_with_split: boolean;
};

export type RefundReceiveResult = {
  entry: ApiEntry;
  refund_entry: ApiEntry;
};

/**
 * Records a refund as received: the money becomes an income entry in the
 * account it landed in, linked to the expense, and — when shared — each
 * friend's share of the split falls by their part of it.
 */
export const receiveRefund = async (
  token: string,
  entryID: string | number,
  input: RefundReceiveInput
): Promise<RefundReceiveResult> => {
  const response = await fetch(`${API_BASE_URL}/v1/refundables/${entryID}/receive`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    throw await readApiError(response, 'Unable to record this refund right now.');
  }
  return response.json();
};

export type RefundShareCut = {
  friendId: number;
  name: string;
  before: number;
  after: number;
};

/** Why a refund cannot be shared with the expense's split. */
export type RefundShareBlock =
  /** A friend paid the bill (or part of it): the money did not come back to you. */
  | 'friend-paid'
  /** The refund is as big as the whole bill. */
  | 'whole-bill'
  /** Someone's share would drop to ₹0 or below. */
  | 'share-gone';

export type RefundSharePlan =
  | { shareable: true; cuts: RefundShareCut[] }
  | { shareable: false; reason: RefundShareBlock };

const ZERO = BigInt(0);
const ONE = BigInt(1);

/**
 * What sharing a refund with a split would do, worked out exactly as the
 * server does (api#142). In paise, with T the bill total, r the refund and s
 * each friend's share: every friend's cut is floor(s·r/T); the cuts together
 * come to ceil(Σs·r/T), and the paise that leaves over go one each to the
 * friends with the largest remainders (earlier friend first on a tie). If any
 * share would fall to ₹0 or below, the refund cannot be shared.
 *
 * `null` when there is no split or no refund to share.
 */
export const planRefundShare = (
  bill: Pick<SplitBill, 'total_amount' | 'participants'> | null | undefined,
  refund: number
): RefundSharePlan | null => {
  if (!bill || !(refund > 0) || bill.participants.length === 0) return null;
  if (bill.participants.some((participant) => participant.direction !== 'friend_owes_user')) {
    return { shareable: false, reason: 'friend-paid' };
  }
  const totalPaise = Math.round(Number(bill.total_amount) * 100);
  const refundPaise = Math.round(refund * 100);
  if (!(totalPaise > 0) || refundPaise >= totalPaise) return { shareable: false, reason: 'whole-bill' };

  // BigInt: share × refund in paise passes 2^53 on bills of a few crore.
  const total = BigInt(totalPaise);
  const refunded = BigInt(refundPaise);
  const rows = bill.participants.map((participant, index) => {
    const share = BigInt(Math.round(Number(participant.share_amount) * 100));
    const product = share * refunded;
    return { participant, index, share, cut: product / total, remainder: product % total };
  });
  const friendsTotal = rows.reduce((sum, row) => sum + row.share, ZERO);
  const cutTotal = (friendsTotal * refunded + total - ONE) / total;
  let extra = cutTotal - rows.reduce((sum, row) => sum + row.cut, ZERO);
  const byRemainder = [...rows].sort((a, b) =>
    a.remainder === b.remainder ? a.index - b.index : a.remainder > b.remainder ? -1 : 1
  );
  for (const row of byRemainder) {
    if (extra <= ZERO) break;
    row.cut += ONE;
    extra -= ONE;
  }
  if (rows.some((row) => row.share - row.cut <= ZERO)) return { shareable: false, reason: 'share-gone' };
  return {
    shareable: true,
    cuts: rows.map(({ participant, share, cut }) => ({
      friendId: participant.friend_id,
      name: participant.friend?.name?.trim() || 'Friend',
      before: Number(share) / 100,
      after: Number(share - cut) / 100,
    })),
  };
};

/** The cuts of {@link planRefundShare}, or `null` when the refund cannot be shared. */
export const refundShareCuts = (
  bill: Pick<SplitBill, 'total_amount' | 'participants'> | null | undefined,
  refund: number
): RefundShareCut[] | null => {
  const plan = planRefundShare(bill, refund);
  return plan?.shareable ? plan.cuts : null;
};

/**
 * The server already holds this refund. A retry of the same receive answers
 * 200; this 409 means the first send landed (perhaps with a different amount,
 * from another device) and its answer never arrived. Either way the money is
 * recorded, so the caller closes and reloads rather than showing an error.
 */
export const isRefundAlreadyRecorded = (error: unknown) =>
  error instanceof ApiError && error.status === 409 && error.code === 'refund_already_recorded';

/**
 * An edit the server refused because the expense's refund is recorded: it
 * would untag the refund or move it off received. The refund must be undone
 * first.
 */
export const isRefundRecordedEdit = (error: unknown) =>
  error instanceof ApiError && error.status === 409 && error.code === 'refund_recorded';
