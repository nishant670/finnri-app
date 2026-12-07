import { readApiError } from './api-error';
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

/**
 * What sharing a refund with a split would do, worked out the way the server
 * does it: each friend's part is their share × refund ÷ bill total, to the
 * paisa. `null` when it cannot be shared — a bill a friend paid (the money did
 * not come back to you), or a refund as big as the whole bill.
 */
export const refundShareCuts = (
  bill: Pick<SplitBill, 'total_amount' | 'participants'> | null | undefined,
  refund: number
): RefundShareCut[] | null => {
  if (!bill || !(refund > 0)) return null;
  const totalPaise = Math.round(Number(bill.total_amount) * 100);
  const refundPaise = Math.round(refund * 100);
  if (!(totalPaise > 0) || refundPaise >= totalPaise || bill.participants.length === 0) return null;
  if (bill.participants.some((participant) => participant.direction !== 'friend_owes_user')) {
    return null;
  }
  return bill.participants.map((participant) => {
    const sharePaise = Math.round(Number(participant.share_amount) * 100);
    // Half up, as the server rounds. A preview: a paisa off on a crore is fine.
    const partPaise = Math.floor((sharePaise * refundPaise) / totalPaise + 0.5);
    return {
      friendId: participant.friend_id,
      name: participant.friend?.name?.trim() || 'Friend',
      before: sharePaise / 100,
      after: (sharePaise - partPaise) / 100,
    };
  });
};
