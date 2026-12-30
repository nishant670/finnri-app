import { track } from './analytics';
import { ApiFieldErrors, readApiError } from './api-error';
import { formatRelativeDay, formatTime, rowTimeLabel } from './datetime';
import { formatMoney } from './money';
import { API_BASE_URL } from './transactions';

export type SplitDirection = 'friend_owes_user' | 'user_owes_friend';
export type SettlementDirection = 'friend_paid_user' | 'user_paid_friend';

export type SplitFriend = {
  id: number;
  user_id: number;
  name: string;
  email?: string;
  phone?: string;
  phone_normalized?: string;
  linked_user_id?: number;
  archived: boolean;
  /** Their UPI ID, when saved: "Settle up" can then pay them by UPI (B5). */
  upi_id?: string;
  created_at?: string;
  updated_at?: string;
};

export type SplitParticipant = {
  id?: number;
  user_id?: number;
  bill_id?: number;
  friend_id: number;
  friend?: SplitFriend;
  share_amount: number;
  direction: SplitDirection;
};

export type SplitGroupMember = {
  id: number;
  user_id: number;
  group_id: number;
  friend_id: number;
  friend?: SplitFriend;
};

export type SplitGroupKind = 'trip' | 'home' | 'couple' | 'other';

export type SplitGroupDefaultSplitTab = 'equally' | 'percentages' | 'shares';

/**
 * The slot naming the group owner in a default split. Every other slot is a
 * member's friend id as a string.
 */
export const SPLIT_GROUP_OWNER_SLOT = 'owner';

export type SplitGroupDefaultSplitShare = {
  slot: string;
  weight?: string;
};

/**
 * A group-wide default split, anchored on the group owner rather than on
 * whoever is reading it — the row is shared, so a viewer-relative "you" would
 * mean a different person to each member.
 */
export type SplitGroupDefaultSplit = {
  payer: string;
  full_amount?: boolean;
  tab: SplitGroupDefaultSplitTab;
  participants: SplitGroupDefaultSplitShare[];
};

/**
 * What happened to somebody just added to a group. Adding raises an invite; it
 * never grants sight of the group, which still follows acceptance.
 */
export type SplitGroupMemberInvite = {
  friend_id: number;
  name: string;
  /**
   * `notified` — they have a Finnri account with an invite waiting in it.
   * `invite_created` — no account yet, so the link has to be shared.
   * `no_contact` — no email or phone on the friend, so nobody could be reached.
   */
  status: 'notified' | 'invite_created' | 'no_contact';
};

export type SplitGroupFriendBalance = {
  friend_id: number;
  /** Positive means they owe the caller. */
  net_balance: number;
};

/**
 * One person in a group, named the way the *caller* names them.
 *
 * `members` is the owner's list of the owner's own friend rows, so every screen
 * that rendered it directly was reading somebody else's address book: a member
 * saw one row — herself — and the person who owns the group was missing
 * entirely. This is the roster every viewer can draw.
 *
 * `friend_id` is 0 for the caller themselves, and 0 for anybody the caller has
 * no row of their own for yet. `name` is filled either way, so the roster stays
 * complete even where it is not yet something you can settle against.
 */
export type SplitGroupViewerMember = {
  /** The person in the owner's namespace: 'owner', or a friend id as text. */
  slot: string;
  friend_id: number;
  name: string;
  email?: string;
  phone?: string;
  is_viewer: boolean;
};

/**
 * One person's part in one bill, from the caller's side.
 *
 * A bill's own `participants` are unreadable by anybody but its author: the
 * rows name that author's friend ids and `direction` is stated from their side.
 * Read literally by another member, every expense the owner entered said "You
 * paid" on her phone. These rows are the same bill turned round to face
 * whoever asked for it.
 */
export type SplitBillViewerShare = {
  slot: string;
  /** The caller's own friend row for this person; 0 when it is the caller. */
  friend_id: number;
  name: string;
  is_viewer: boolean;
  /** What this person laid out. Only the payer has a non-zero figure. */
  paid: number;
  /** What the bill makes theirs to carry. */
  share: number;
};

export type SplitGroup = {
  id: number;
  user_id: number;
  name: string;
  archived: boolean;
  kind?: SplitGroupKind;
  /**
   * An "other" group's own name for its kind ("Office", "Diwali") and the icon
   * drawn beside it. Empty on the built-in kinds and on older servers.
   */
  kind_label?: string;
  kind_icon?: string;
  /**
   * The group's balance limit; 0 when the alert is off. The server notifies a
   * member when one person's balance with them in this group reaches it.
   */
  balance_alert_amount?: number;
  /**
   * The group's picture, hosted by the backend. Empty when it has none.
   *
   * A URL rather than a device path on purpose: the photo belongs to the group,
   * so every member has to see the same one. A file kept on whichever phone
   * picked it is a private note, not a group photo.
   */
  photo_url?: string;
  default_split?: SplitGroupDefaultSplit | null;
  /**
   * The group is the home of a friend's EMI: it holds that plan's months and
   * nothing else, and the API refuses any other bill in it (409
   * `split_group_holds_emi`). Absent on older servers and on ordinary groups.
   */
  holds_emi?: boolean;
  owner_name?: string;
  /** Which member friend row is the caller. Absent for the group's owner. */
  viewer_friend_id?: number | null;
  /**
   * The group's roster translated into the caller's *own* friend rows, keyed by
   * slot — 'owner', or an owner-side friend id as text.
   *
   * Sent only to members. A group's roster is written in the owner's namespace
   * and a composer can only name rows its author owns, so without this a member
   * could name nobody in the group but themselves. It never contains a row
   * standing for the caller, which is what stops a two-person split being
   * divided three ways between one person and two copies of the other.
   */
  viewer_slot_friends?: Record<string, number>;
  /**
   * This group's ledger from the caller's side, in their own friend rows.
   *
   * Served rather than summed on the client: a bill's `direction` is written
   * relative to whoever recorded it, so adding up every participant row in a
   * group as if the direction were absolute inverts the sign of every expense
   * somebody else entered — a card telling you a member owes you money she in
   * fact laid out for you.
   */
  viewer_balances?: SplitGroupFriendBalance[];
  /** Positive means the group owes the caller overall. */
  viewer_net_balance?: number;
  /**
   * The whole roster in the caller's own terms, themselves included and
   * flagged. Prefer this over `members` anywhere a person is drawn on screen.
   */
  viewer_members?: SplitGroupViewerMember[];
  members?: SplitGroupMember[];
  /** Returned only on a create or update, for the people just added. */
  member_invites?: SplitGroupMemberInvite[];
  viewer_role?: 'owner' | 'member';
  viewer_can_add_expense?: boolean;
  viewer_can_manage?: boolean;
  created_at?: string;
  updated_at?: string;
};

export type SplitGroupInvite = {
  token: string;
  url: string;
  deep_link: string;
  group: SplitGroup;
  expires_at?: string | null;
};

/** An invite waiting on the signed-in user, ready to be offered on app open. */
export type PendingSplitGroupInvite = {
  id: number;
  token: string;
  group_id: number;
  group_name: string;
  owner_name: string;
  created_at: string;
};

export type SplitGroupDirectInvite = {
  id: number;
  target_email: string;
  target_phone: string;
  matched_user: boolean;
  notification_sent: boolean;
  url: string;
  deep_link: string;
  message: string;
  status: string;
  group: SplitGroup;
  created_at?: string;
};

export type SplitGroupInviteDetails = {
  token: string;
  group: SplitGroup;
  owner_name: string;
  member_count: number;
  status: string;
  expires_at?: string | null;
};

export type SplitGroupInviteAcceptResponse = {
  group: SplitGroup;
  friend: SplitFriend;
  member: SplitGroupMember;
};

export type SplitBill = {
  mode?: string;
  category?: string;
  merchant?: string;
  tag?: string;
  time?: string;
  attachment?: string;

  id: number;
  user_id: number;
  entry_id?: number | null;
  group_id?: number | null;
  group?: SplitGroup | null;
  title: string;
  total_amount: number;
  currency: 'INR';
  date: string;
  notes?: string;
  participants: SplitParticipant[];
  /**
   * Split equally with everybody in the group, whoever joins later. The server
   * works the shares out again each time somebody is added, until the split is
   * edited by hand or somebody in the group settles up. Lets an owner record
   * expenses in a group nobody has joined yet.
   */
  split_with_group?: boolean;
  /**
   * This bill restated for whoever asked for it. Prefer it over `participants`
   * on any screen that says "you": `participants` only ever describes the
   * author.
   */
  viewer_shares?: SplitBillViewerShare[];
  viewer_can_edit?: boolean;
  viewer_can_delete?: boolean;
  created_at?: string;
  updated_at?: string;
};

/**
 * Whether the other side agrees a recorded payment happened.
 *
 * A settlement is one person's word about money that moved outside Finnri, and
 * it rewrites both ledgers. `pending` still counts in every balance — the
 * payment is being asserted to have happened, and a ledger that waited for a
 * tap would disagree with the money — and a denial reverses it. A settlement
 * against a friend who has no Finnri account is born `confirmed`: there is
 * nobody to ask, and leaving it pending would be a prompt that never arrives.
 */
export type SplitSettlementStatus = 'pending' | 'confirmed' | 'denied';

/**
 * How a settlement was paid. The person asked to confirm it is being asked
 * whether money reached them, and "by UPI" or "in cash" is what lets them
 * check — a bare amount leaves them guessing which transfer is meant.
 * Absent on settlements recorded before it was asked.
 */
export type SettlementPaymentMode = 'cash' | 'upi' | 'bank_transfer' | 'card' | 'wallet' | 'other';

export const SETTLEMENT_PAYMENT_MODES: { value: SettlementPaymentMode; label: string }[] = [
  { value: 'upi', label: 'UPI' },
  { value: 'cash', label: 'Cash' },
  { value: 'bank_transfer', label: 'Bank transfer' },
  { value: 'card', label: 'Card' },
  { value: 'wallet', label: 'Wallet' },
  { value: 'other', label: 'Other' },
];

// The server words its notification the same way; "other" adds nothing to a
// sentence ("paid you ₹500 another way" says less than it seems to).
const settlementPaymentPhrases: Record<SettlementPaymentMode, string | null> = {
  upi: 'by UPI',
  cash: 'in cash',
  bank_transfer: 'by bank transfer',
  card: 'by card',
  wallet: 'from a wallet',
  other: null,
};

/** "by UPI", "in cash" — or null when it was not recorded, or was "other". */
export const settlementPaymentPhrase = (mode?: string | null): string | null =>
  mode && mode in settlementPaymentPhrases
    ? settlementPaymentPhrases[mode as SettlementPaymentMode]
    : null;

/** The feed's caption for how a settlement was paid: "Paid by UPI". */
export const settlementPaymentCaption = (mode?: string | null): string | null => {
  if (mode === 'other') return 'Paid another way';
  const phrase = settlementPaymentPhrase(mode);
  return phrase ? `Paid ${phrase}` : null;
};

export type SplitSettlement = {
  id: number;
  user_id: number;
  friend_id: number;
  friend?: SplitFriend;
  amount: number;
  direction: SettlementDirection;
  date: string;
  notes?: string;
  payment_mode?: SettlementPaymentMode | '';
  status?: SplitSettlementStatus;
  counterparty_user_id?: number | null;
  responded_at?: string | null;
  /** Half of two EMIs adjusted against each other: no money moved. */
  emi_offset_id?: number | null;
  /** Response-only, on a settlement somebody else recorded about the reader. */
  recorded_by_name?: string;
  group_name?: string;
  created_at?: string;
  updated_at?: string;
};

export type SplitBalance = {
  friend: SplitFriend;
  total_owed_by_friend: number;
  total_owed_to_friend: number;
  net_balance: number;
};

export type SplitActivityType = 'group_created' | 'friend_created' | 'bill' | 'settlement';

export type SplitActivityItem = {
  id: string;
  type: SplitActivityType;
  record_id: number;
  title: string;
  date: string;
  amount?: number;
  group_id?: number | null;
  group?: SplitGroup | null;
  friend_id?: number | null;
  friend?: SplitFriend | null;
  direction?: SettlementDirection;
  /** On settlement rows only: whether the other side has agreed to it yet. */
  status?: SplitSettlementStatus;
  /** On settlement rows only: how it was paid, when that was recorded. */
  payment_mode?: SettlementPaymentMode | '';
  /**
   * Who recorded this, when it was not the caller — named the way the caller
   * names them. Present only on items from a shared group.
   */
  actor_name?: string;
  participant_count?: number;
  participants?: SplitParticipant[];
  notes?: string;
  /** On settlement rows: the name of the group it settled, when it named one. */
  group_name?: string;
  /** On settlement rows: two EMIs were adjusted, and no money moved. */
  emi_offset_id?: number | null;
  /** On settlement rows: when the other side confirmed or denied it. */
  responded_at?: string | null;
  created_at: string;
  /**
   * When the row last happened — added, edited, or answered. The feed is
   * ordered on it, newest first. Absent from servers before 2026-10-15.
   */
  activity_at?: string;
};

export type SplitActivityResponse = {
  items: SplitActivityItem[];
  page: number;
  page_size: number;
  total: number;
};

export type SplitFriendPayload = {
  name: string;
  email?: string;
  phone?: string;
  /** Sent only when the form shows it: an absent key keeps the saved one. */
  upi_id?: string;
};

export type SplitBillPayload = {
  mode?: string;
  category?: string;
  merchant?: string;
  tag?: string;
  time?: string;
  attachment?: string;

  entry_id?: number | null;
  group_id?: number | null;
  title: string;
  total_amount: number;
  currency?: 'INR';
  date: string;
  notes?: string;
  participants: Array<{
    friend_id: number;
    share_amount: number;
    direction: SplitDirection;
  }>;
};

export type SplitGroupPayload = {
  name: string;
  kind: SplitGroupKind;
  /**
   * An "other" group's own label and icon. Omit to leave them alone; the server
   * clears both when the kind is one of the built-in four.
   */
  kind_label?: string;
  kind_icon?: string;
  /** The balance limit; 0 turns the alert off. Omit to leave it alone. */
  balance_alert_amount?: number;
  /**
   * Omit to leave the group's photo alone; send an empty string to remove it.
   * The server rejects anything that is not a URL it issued from `/v1/upload`.
   */
  photo_url?: string;
  friend_ids: number[];
  /**
   * Update only: the members taken off on this save — on the roster when the
   * editor opened, unticked now. `[]` when only adding. With it, the server
   * removes exactly these and keeps anybody else already in the group, so a
   * person who joined by invite link after this screen loaded (and so is
   * missing from `friend_ids`) is not dropped. Builds that leave it out get
   * the old wholesale rewrite, with nobody's access ended.
   */
  removed_friend_ids?: number[];
};

export type SplitSettlementPayload = {
  friend_id: number;
  /**
   * The group whose expenses this payment closes, when it was recorded from
   * one. A settlement that names a group is deleted with it — otherwise it
   * outlives the expenses it settled and keeps moving the running total with
   * nothing left on screen to explain it.
   */
  group_id?: number;
  amount: number;
  direction: SettlementDirection;
  date: string;
  notes?: string;
  payment_mode?: SettlementPaymentMode;
  /**
   * One-on-one only: ask the server to stop and say so when the other person
   * already recorded this payment in the last few days. Without it the second
   * record of one transfer counts twice. A server from before it ignores it.
   */
  duplicate_check?: boolean;
};

/**
 * The other person's record that looks like the one being saved: same pair,
 * same amount, within three days. `direction` is from the reader's side.
 */
export type DuplicateSettlementMatch = {
  id: number;
  amount: number;
  date: string;
  created_at: string;
  recorded_by_name: string;
  direction: 'they_paid_you' | 'you_paid_them';
  /** Absent from servers before it was sent. */
  status?: 'pending' | 'confirmed';
  /**
   * Their record is waiting on the reader, so "Same payment" confirms it
   * rather than leaving it pending. Absent (false) on older servers.
   */
  can_confirm: boolean;
};

/**
 * A 409 `possible_duplicate_settlement`: nothing was saved, and the person has
 * to say whether this is the payment the other side already recorded.
 */
export class DuplicateSettlementError extends Error {
  match: DuplicateSettlementMatch;

  constructor(match: DuplicateSettlementMatch) {
    super('This payment may already be recorded.');
    this.name = 'DuplicateSettlementError';
    this.match = match;
  }
}

const readDuplicateSettlementMatch = (payload: unknown): DuplicateSettlementMatch | null => {
  if (!payload || typeof payload !== 'object') return null;
  const { error, match } = payload as { error?: unknown; match?: Record<string, unknown> };
  if (error !== 'possible_duplicate_settlement' || !match || typeof match !== 'object') return null;
  const amount = Number(match.amount);
  const id = Number(match.id);
  if (!Number.isFinite(id) || !Number.isFinite(amount)) return null;
  return {
    id,
    amount,
    date: typeof match.date === 'string' ? match.date : '',
    created_at: typeof match.created_at === 'string' ? match.created_at : '',
    recorded_by_name: typeof match.recorded_by_name === 'string' ? match.recorded_by_name : '',
    direction: match.direction === 'you_paid_them' ? 'you_paid_them' : 'they_paid_you',
    ...(match.status === 'pending' || match.status === 'confirmed' ? { status: match.status } : {}),
    can_confirm: match.can_confirm === true,
  };
};

/** "today at 3:10 pm", "yesterday at 9:05 am", "8 Dec": when they recorded it. */
const recordedWhen = (match: DuplicateSettlementMatch): string | null => {
  const recordedAt = match.created_at ? new Date(match.created_at) : null;
  if (recordedAt && !Number.isNaN(recordedAt.getTime())) {
    const day = formatRelativeDay(recordedAt);
    const time = formatTime(recordedAt);
    if (!day) return null;
    const relative = day === 'Today' || day === 'Yesterday' ? day.toLowerCase() : day;
    return time ? `${relative} at ${rowTimeLabel(time)}` : relative;
  }
  const day = formatRelativeDay(match.date);
  return day ? (day === 'Today' || day === 'Yesterday' ? day.toLowerCase() : day) : null;
};

/**
 * The "Same payment?" question for a 409 `possible_duplicate_settlement`,
 * worded from the reader's side: "Biwi already recorded paying you ₹500, today
 * at 3:10 pm. Is this the same payment?" — with "and it's waiting for you"
 * when their record is pending on the reader and Same payment confirms it.
 */
export const duplicateSettlementQuestion = (
  match: DuplicateSettlementMatch,
  fallbackName: string
): { title: string; message: string } => {
  const who = match.recorded_by_name.trim() || fallbackName;
  const amount = formatMoney(match.amount, { sign: 'never' });
  const what =
    match.direction === 'you_paid_them'
      ? `${who} already recorded getting ${amount} from you`
      : `${who} already recorded paying you ${amount}`;
  const when = recordedWhen(match);
  const waiting = match.can_confirm ? ", and it's waiting for you" : '';
  return {
    title: 'Same payment?',
    message: `${what}${when ? `, ${when}` : ''}${waiting}. Is this the same payment?`,
  };
};

export class SplitApiError extends Error {
  status: number;
  code?: string;
  fields?: ApiFieldErrors;

  constructor(message: string, status: number, code?: string, fields?: ApiFieldErrors) {
    super(message);
    this.name = 'SplitApiError';
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

const splitFieldLabels: Record<string, string> = {
  name: 'Friend name',
  email: 'Email',
  phone: 'Phone',
  title: 'Bill title',
  total_amount: 'Total amount',
  date: 'Date',
  participants: 'Friend shares',
  entry_id: 'Transaction',
  friend_id: 'Friend',
  group_id: 'Group',
  group_name: 'Group',
  friend_ids: 'Group friends',
  share_amount: 'Share amount',
  amount: 'Settlement amount',
  direction: 'Direction',
};

const readSplitError = async (response: Response, fallback: string): Promise<SplitApiError> => {
  const apiError = await readApiError(response, fallback, splitFieldLabels);
  return new SplitApiError(apiError.message, apiError.status, apiError.code, apiError.fields);
};

const authHeaders = (token: string, json = false) => ({
  ...(json ? { 'Content-Type': 'application/json' } : {}),
  Authorization: `Bearer ${token}`,
});

const coerceAmount = (record: Record<string, unknown>, keys: string[]) => {
  const next = { ...record };
  for (const key of keys) {
    if (next[key] != null) {
      next[key] = Number(next[key]);
    }
  }
  return next;
};

const normalizeSplitBill = (bill: SplitBill): SplitBill => ({
  ...bill,
  total_amount: Number(bill.total_amount),
  participants: (bill.participants ?? []).map((participant) =>
    coerceAmount(participant as unknown as Record<string, unknown>, ['share_amount'])
  ) as SplitParticipant[],
  viewer_shares: (bill.viewer_shares ?? []).map((share) =>
    coerceAmount(share as unknown as Record<string, unknown>, ['paid', 'share'])
  ) as SplitBillViewerShare[],
});

export const fetchSplitFriends = async (token: string): Promise<SplitFriend[]> => {
  const response = await fetch(`${API_BASE_URL}/v1/split/friends`, {
    headers: authHeaders(token),
  });
  if (!response.ok) {
    throw await readSplitError(response, 'Unable to load split friends right now.');
  }
  const payload: unknown = await response.json();
  if (!Array.isArray(payload)) {
    throw new Error('The split friends response was invalid.');
  }
  return payload as SplitFriend[];
};

/**
 * A friend made from what was typed into a new group's members (P28). A
 * phone number is kept as the phone too, so an invite can reach it later. An
 * email is kept as the email: people sign in to Finnri with Google, so the
 * email is what links this row to them when they join (the server matches a
 * joining user's email against the owner's friends; a phone only matches a
 * verified phone, which Google sign-in never gives).
 */
export const newMemberPayload = (typed: string): SplitFriendPayload => {
  const name = typed.trim().replace(/\s+/g, ' ');
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(name)) return { name, email: name.toLowerCase() };
  return /^\+?\d[\d\s-]{6,}$/.test(name) ? { name, phone: name.replace(/[\s-]/g, '') } : { name };
};

export const createSplitFriend = async (
  token: string,
  payload: SplitFriendPayload
): Promise<SplitFriend> => {
  const response = await fetch(`${API_BASE_URL}/v1/split/friends`, {
    method: 'POST',
    headers: authHeaders(token, true),
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    throw await readSplitError(response, 'Unable to add this friend right now.');
  }
  return response.json();
};

export const updateSplitFriend = async (
  token: string,
  friendId: number,
  payload: SplitFriendPayload
): Promise<SplitFriend> => {
  const response = await fetch(`${API_BASE_URL}/v1/split/friends/${friendId}`, {
    method: 'PUT',
    headers: authHeaders(token, true),
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    throw await readSplitError(response, 'Unable to update this friend right now.');
  }
  return response.json();
};

export const archiveSplitFriend = async (token: string, friendId: number): Promise<void> => {
  const response = await fetch(`${API_BASE_URL}/v1/split/friends/${friendId}`, {
    method: 'DELETE',
    headers: authHeaders(token),
  });
  if (!response.ok) {
    throw await readSplitError(response, 'Unable to archive this friend right now.');
  }
};

export const mergeSplitFriend = async (
  token: string,
  friendId: number,
  targetFriendId: number
): Promise<SplitFriend> => {
  const response = await fetch(
    `${API_BASE_URL}/v1/split/friends/${friendId}/merge-into/${targetFriendId}`,
    {
      method: 'POST',
      headers: authHeaders(token),
    }
  );
  if (!response.ok) {
    throw await readSplitError(response, 'Unable to merge these friends right now.');
  }
  const payload = (await response.json()) as { friend?: SplitFriend };
  if (!payload.friend) throw new Error('The merged friend response was invalid.');
  return payload.friend;
};

/**
 * The groups a new expense can go in: all but a friend's EMI group. Add
 * screens other than Splits list groups through this, so they never offer
 * one the API will refuse.
 */
export const groupsTakingBills = (groups: SplitGroup[]) =>
  groups.filter((group) => !group.holds_emi);

export const fetchSplitGroups = async (token: string): Promise<SplitGroup[]> => {
  const response = await fetch(`${API_BASE_URL}/v1/split/groups`, {
    headers: authHeaders(token),
  });
  if (!response.ok) {
    throw await readSplitError(response, 'Unable to load split groups right now.');
  }
  const payload: unknown = await response.json();
  if (!Array.isArray(payload)) {
    throw new Error('The split groups response was invalid.');
  }
  // Money arrives as a JSON number already; coerced for the same reason the
  // balances endpoint coerces, so one bad payload cannot turn arithmetic into
  // string concatenation further down.
  return (payload as SplitGroup[]).map((group) => ({
    ...group,
    viewer_net_balance: Number(group.viewer_net_balance ?? 0),
    balance_alert_amount: Number(group.balance_alert_amount ?? 0),
    viewer_balances: (group.viewer_balances ?? []).map((entry) => ({
      friend_id: entry.friend_id,
      net_balance: Number(entry.net_balance),
    })),
  }));
};

export const createSplitGroup = async (
  token: string,
  payload: SplitGroupPayload
): Promise<SplitGroup> => {
  const response = await fetch(`${API_BASE_URL}/v1/split/groups`, {
    method: 'POST',
    headers: authHeaders(token, true),
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    throw await readSplitError(response, 'Unable to create this split group right now.');
  }
  return response.json();
};

export const updateSplitGroup = async (
  token: string,
  groupId: number,
  payload: SplitGroupPayload
): Promise<SplitGroup> => {
  const response = await fetch(`${API_BASE_URL}/v1/split/groups/${groupId}`, {
    method: 'PUT',
    headers: authHeaders(token, true),
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    throw await readSplitError(response, 'Unable to update this split group right now.');
  }
  return response.json();
};

/**
 * Any active member may set the group's default split, not only the owner: it
 * describes how the group divides its costs. Passing null clears it.
 */
export const setSplitGroupDefaultSplit = async (
  token: string,
  groupId: number,
  defaultSplit: SplitGroupDefaultSplit | null
): Promise<SplitGroup> => {
  const response = await fetch(`${API_BASE_URL}/v1/split/groups/${groupId}/default-split`, {
    method: 'PUT',
    headers: authHeaders(token, true),
    body: JSON.stringify({ default_split: defaultSplit }),
  });
  if (!response.ok) {
    throw await readSplitError(response, 'Unable to save this default split right now.');
  }
  return response.json();
};

/**
 * Invites addressed to the caller. Returns an empty list rather than throwing:
 * a failed poll must never block the app opening, and there is nothing to say
 * when we cannot tell whether somebody was invited.
 */
export const fetchPendingSplitGroupInvites = async (
  token: string
): Promise<PendingSplitGroupInvite[]> => {
  try {
    const response = await fetch(`${API_BASE_URL}/v1/split/pending-invites`, {
      headers: authHeaders(token),
    });
    if (!response.ok) return [];
    const payload: unknown = await response.json();
    return Array.isArray(payload) ? (payload as PendingSplitGroupInvite[]) : [];
  } catch {
    return [];
  }
};

export const createSplitGroupInviteLink = async (
  token: string,
  groupId: number
): Promise<SplitGroupInvite> => {
  const response = await fetch(`${API_BASE_URL}/v1/split/groups/${groupId}/invite-link`, {
    method: 'POST',
    headers: authHeaders(token),
  });
  if (!response.ok) {
    throw await readSplitError(response, 'Unable to create this group invite link right now.');
  }
  track('invite_created', 'link');
  return response.json();
};

export const createSplitGroupDirectInvite = async (
  token: string,
  groupId: number,
  payload: { email?: string; phone?: string }
): Promise<SplitGroupDirectInvite> => {
  const response = await fetch(`${API_BASE_URL}/v1/split/groups/${groupId}/invites`, {
    method: 'POST',
    headers: authHeaders(token, true),
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    throw await readSplitError(response, 'Unable to invite this friend right now.');
  }
  track('invite_created', 'direct');
  return response.json();
};

export const fetchSplitGroupDirectInvites = async (
  token: string,
  groupId: number
): Promise<SplitGroupDirectInvite[]> => {
  const response = await fetch(`${API_BASE_URL}/v1/split/groups/${groupId}/invites`, {
    headers: authHeaders(token),
  });
  if (!response.ok) {
    throw await readSplitError(response, 'Unable to load pending invites right now.');
  }
  const payload: unknown = await response.json();
  if (!Array.isArray(payload)) {
    throw new Error('The pending invites response was invalid.');
  }
  return payload as SplitGroupDirectInvite[];
};

export const revokeSplitGroupDirectInvite = async (
  token: string,
  groupId: number,
  inviteId: number
): Promise<void> => {
  const response = await fetch(`${API_BASE_URL}/v1/split/groups/${groupId}/invites/${inviteId}`, {
    method: 'DELETE',
    headers: authHeaders(token),
  });
  if (!response.ok) {
    throw await readSplitError(response, 'Unable to revoke this invite right now.');
  }
};

export const fetchSplitGroupInvite = async (
  token: string,
  inviteToken: string
): Promise<SplitGroupInviteDetails> => {
  const response = await fetch(`${API_BASE_URL}/v1/split/invites/${inviteToken}`, {
    headers: authHeaders(token),
  });
  if (!response.ok) {
    throw await readSplitError(response, 'Unable to load this split group invite right now.');
  }
  return response.json();
};

export const acceptSplitGroupInvite = async (
  token: string,
  inviteToken: string
): Promise<SplitGroupInviteAcceptResponse> => {
  const response = await fetch(`${API_BASE_URL}/v1/split/invites/${inviteToken}/accept`, {
    method: 'POST',
    headers: authHeaders(token),
  });
  if (!response.ok) {
    throw await readSplitError(response, 'Unable to join this split group right now.');
  }
  track('invite_accepted');
  return response.json();
};

/**
 * What happens to the transactions behind a group's split expenses when the
 * group goes.
 *
 * They are two records of the same evening: the split bill says who owed whom,
 * and the transaction says money left the account — which it did, and which
 * deleting a group does not undo. So the two are separable, and which one the
 * user meant is a question only they can answer.
 */
export type SplitGroupEntryDisposition = 'keep' | 'delete';

export type ArchiveSplitGroupResult = {
  /** How many transactions the server actually deleted. */
  deleted_entries: number;
};

export const archiveSplitGroup = async (
  token: string,
  groupId: number,
  entries: SplitGroupEntryDisposition = 'keep'
): Promise<ArchiveSplitGroupResult> => {
  const response = await fetch(
    `${API_BASE_URL}/v1/split/groups/${groupId}?entries=${entries}`,
    {
      method: 'DELETE',
      headers: authHeaders(token),
    }
  );
  if (!response.ok) {
    throw await readSplitError(response, 'Unable to delete this split group right now.');
  }
  const payload = (await response.json().catch(() => null)) as ArchiveSplitGroupResult | null;
  return { deleted_entries: payload?.deleted_entries ?? 0 };
};

export const leaveSplitGroup = async (token: string, groupId: number): Promise<void> => {
  const response = await fetch(`${API_BASE_URL}/v1/split/groups/${groupId}/leave`, {
    method: 'POST',
    headers: authHeaders(token),
  });
  if (!response.ok) {
    throw await readSplitError(response, 'Unable to leave this split group right now.');
  }
};

export const fetchSplitBills = async (token: string): Promise<SplitBill[]> => {
  const response = await fetch(`${API_BASE_URL}/v1/split/bills`, {
    headers: authHeaders(token),
  });
  if (!response.ok) {
    throw await readSplitError(response, 'Unable to load split bills right now.');
  }
  const payload: unknown = await response.json();
  if (!Array.isArray(payload)) {
    throw new Error('The split bills response was invalid.');
  }
  return (payload as SplitBill[]).map(normalizeSplitBill);
};

/** The split an entry carries, or `null` when it has none. */
export const fetchSplitBillByEntry = async (
  token: string,
  entryID: number | string
): Promise<SplitBill | null> => {
  const response = await fetch(`${API_BASE_URL}/v1/split/bills/by-entry/${entryID}`, {
    headers: authHeaders(token),
  });
  if (!response.ok) {
    throw await readSplitError(response, 'Unable to load this split right now.');
  }
  const payload: unknown = await response.json();
  return payload && typeof payload === 'object' ? normalizeSplitBill(payload as SplitBill) : null;
};

export const createSplitBill = async (
  token: string,
  payload: SplitBillPayload,
  idempotencyKey?: string
): Promise<SplitBill> => {
  const response = await fetch(`${API_BASE_URL}/v1/split/bills`, {
    method: 'POST',
    headers: {
      ...authHeaders(token, true),
      ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
    },
    body: JSON.stringify({ ...payload, currency: payload.currency ?? 'INR' }),
  });
  if (!response.ok) {
    throw await readSplitError(response, 'Unable to save this split bill right now.');
  }
  return normalizeSplitBill(await response.json());
};

export const updateSplitBill = async (
  token: string,
  billId: number,
  payload: SplitBillPayload
): Promise<SplitBill> => {
  const response = await fetch(`${API_BASE_URL}/v1/split/bills/${billId}`, {
    method: 'PUT',
    headers: authHeaders(token, true),
    body: JSON.stringify({ ...payload, currency: payload.currency ?? 'INR' }),
  });
  if (!response.ok) {
    throw await readSplitError(response, 'Unable to update this split bill right now.');
  }
  return normalizeSplitBill(await response.json());
};

export const deleteSplitBill = async (token: string, billId: number): Promise<void> => {
  const response = await fetch(`${API_BASE_URL}/v1/split/bills/${billId}`, {
    method: 'DELETE',
    headers: authHeaders(token),
  });
  if (!response.ok) {
    throw await readSplitError(response, 'Unable to remove this split bill right now.');
  }
};

const normalizeSettlement = (settlement: SplitSettlement): SplitSettlement => ({
  ...settlement,
  amount: Number(settlement.amount),
  status: settlement.status ?? 'confirmed',
});

/**
 * Settlements somebody else recorded that the reader has to confirm or deny.
 *
 * Its own call rather than a filter on the settlements list: that list is rows
 * the reader *wrote*, and every row here was written by somebody else about
 * them. Failure returns an empty list — a decision prompt that cannot load is a
 * missing prompt, never a broken Splits screen.
 */
export const fetchPendingSplitSettlements = async (
  token: string
): Promise<SplitSettlement[]> => {
  const response = await fetch(`${API_BASE_URL}/v1/split/settlements/pending`, {
    headers: authHeaders(token),
  });
  if (!response.ok) {
    throw await readSplitError(response, 'Unable to load settlement requests right now.');
  }
  const payload: unknown = await response.json();
  const settlements = (payload as { settlements?: SplitSettlement[] })?.settlements;
  return Array.isArray(settlements) ? settlements.map(normalizeSettlement) : [];
};

/** How the reader answers a payment somebody recorded about them. */
export type SettlementDecision = 'confirm' | 'deny' | 'already_recorded';

/**
 * The check before "Already recorded": it takes this record off, so it is only
 * right when the reader has their own record of the same money.
 */
export const alreadyRecordedQuestion = (amount: number | null) => ({
  title: 'Already recorded?',
  message: `Only if you already saved this ${amount === null ? '' : `${formatMoney(amount, { sign: 'never' })} `}payment yourself in Finnri. Your record stays and this one comes off, so it counts once.`,
  confirmLabel: 'Already recorded',
  cancelLabel: 'Back',
});

/**
 * 409 `no_matching_record` on Already recorded: the reader has no record of
 * their own to match it with, so nothing changed.
 */
export const isNoMatchingRecord = (error: unknown): boolean =>
  error instanceof SplitApiError && error.status === 409 && error.code === 'no_matching_record';

export const noMatchingRecordMessage = (amount: number | null) => ({
  title: 'Nothing to match',
  message: `You haven't recorded this ${amount === null ? '' : `${formatMoney(amount, { sign: 'never' })} `}payment yourself, so there's nothing to match it with. Confirm it if it reached you, or Deny it if it didn't.`,
  tone: 'warning' as const,
});

/** 409 `split_settlement_not_disputable` on Not mine. */
export const isNotDisputable = (error: unknown): boolean =>
  error instanceof SplitApiError && error.status === 409 && error.code === 'split_settlement_not_disputable';

export const notDisputableMessage = (author: string | null) => ({
  title: "Can't question this one",
  message: `This one can't be questioned from here. Ask ${author ?? 'them'} to delete it if it's wrong.`,
  tone: 'warning' as const,
});

/** The `error` code of a JSON error body, read from a copy of the response. */
const peekErrorCode = async (response: Response): Promise<string | null> => {
  const payload: unknown = await response.clone().json().catch(() => null);
  const code = (payload as { error?: unknown } | null)?.error;
  return typeof code === 'string' ? code : null;
};

/**
 * Answer a settlement recorded against the reader.
 *
 * A 409 means somebody — another device, the same tap twice — already answered
 * it. That is not a failure the user needs to read about; the caller refreshes
 * and the prompt is simply gone.
 */
export const decideSplitSettlement = async (
  token: string,
  settlementId: number,
  decision: SettlementDecision
): Promise<SplitSettlement | null> => {
  // "Already recorded" is a deny with a reason: the reader wrote this payment
  // down themselves, so this copy must not count it a second time. A server
  // from before the reason reads it as a plain deny, which is the same outcome.
  const alreadyRecorded = decision === 'already_recorded';
  const response = await fetch(
    `${API_BASE_URL}/v1/split/settlements/${settlementId}/${alreadyRecorded ? 'deny' : decision}`,
    alreadyRecorded
      ? {
          method: 'POST',
          headers: authHeaders(token, true),
          body: JSON.stringify({ reason: 'already_recorded' }),
        }
      : { method: 'POST', headers: authHeaders(token) }
  );
  if (response.status === 409 && alreadyRecorded && (await peekErrorCode(response)) === 'no_matching_record') {
    // Nothing changed: the reader has no record of their own to match.
    throw new SplitApiError(
      "You haven't recorded this payment yourself, so there's nothing to match it with.",
      409,
      'no_matching_record'
    );
  }
  if (response.status === 409 || response.status === 404) {
    return null;
  }
  if (!response.ok) {
    throw await readSplitError(response, 'Unable to record that decision right now.');
  }
  return normalizeSettlement((await response.json()) as SplitSettlement);
};

/**
 * Remove a payment the reader recorded. It comes off both balances.
 *
 * A 404 means it is not theirs, is already gone, or the server predates
 * deleting — all of which read the same to the person: it did not go.
 */
export const deleteSplitSettlement = async (token: string, settlementId: number): Promise<void> => {
  const response = await fetch(`${API_BASE_URL}/v1/split/settlements/${settlementId}`, {
    method: 'DELETE',
    headers: authHeaders(token),
  });
  if (response.status === 404) {
    throw new SplitApiError("Couldn't remove it. Try again in a while.", 404, 'not_found');
  }
  if (!response.ok) {
    throw await readSplitError(response, "Couldn't remove it right now.");
  }
};

/**
 * "Not mine": the payer says they never made a payment the other person
 * recorded receiving. It comes off both balances and the recorder is told.
 * 404/409 — not theirs to question, already questioned, or an older server.
 */
export const disputeSplitSettlement = async (token: string, settlementId: number): Promise<void> => {
  const response = await fetch(`${API_BASE_URL}/v1/split/settlements/${settlementId}/dispute`, {
    method: 'POST',
    headers: authHeaders(token),
  });
  if (response.status === 404 || response.status === 409) {
    const code = response.status === 409 ? await peekErrorCode(response) : null;
    throw new SplitApiError(
      code === 'split_settlement_not_disputable'
        ? "This one can't be questioned from here."
        : "Couldn't send that. The payment may already be removed or questioned.",
      response.status,
      code ?? (response.status === 404 ? 'not_found' : 'conflict')
    );
  }
  if (!response.ok) {
    throw await readSplitError(response, "Couldn't send that right now.");
  }
};

export const fetchSplitSettlements = async (token: string): Promise<SplitSettlement[]> => {
  const response = await fetch(`${API_BASE_URL}/v1/split/settlements`, {
    headers: authHeaders(token),
  });
  if (!response.ok) {
    throw await readSplitError(response, 'Unable to load settlements right now.');
  }
  const payload: unknown = await response.json();
  if (!Array.isArray(payload)) {
    throw new Error('The settlements response was invalid.');
  }
  return (payload as SplitSettlement[]).map(normalizeSettlement);
};

/** One page of the split feed, newest first, with the feed's full length in `total`. */
export const fetchSplitActivityPage = async (
  token: string,
  query?: Record<string, string>
): Promise<SplitActivityResponse> => {
  const search = query ? `?${new URLSearchParams(query).toString()}` : '';
  const response = await fetch(`${API_BASE_URL}/v1/split/activity${search}`, {
    headers: authHeaders(token),
  });
  if (!response.ok) {
    throw await readSplitError(response, 'Unable to load split activity right now.');
  }
  const payload: unknown = await response.json();
  if (
    !payload ||
    typeof payload !== 'object' ||
    !Array.isArray((payload as SplitActivityResponse).items)
  ) {
    throw new Error('The split activity response was invalid.');
  }
  const page = payload as SplitActivityResponse;
  return {
    ...page,
    total: Number(page.total ?? page.items.length),
    items: page.items.map((item) => ({
      ...item,
      amount: item.amount == null ? undefined : Number(item.amount),
      participants: (item.participants ?? []).map((participant) =>
        coerceAmount(participant as unknown as Record<string, unknown>, ['share_amount'])
      ) as SplitParticipant[],
    })),
  };
};

/** Largest page the API serves; the history reads every page of it. */
const SETTLEMENT_HISTORY_PAGE_SIZE = 100;

/**
 * Every settlement between the caller and one friend, newest first: the ones
 * either of them recorded, confirmed, waiting or denied.
 *
 * All of it, not a page. This is a ledger someone opens to check a payment
 * from months ago, and a history that silently stops at its hundredth row
 * would answer "it never happened" for the one they were looking for.
 */
export const fetchFriendSettlementHistory = async (
  token: string,
  friendId: number
): Promise<SplitActivityItem[]> => {
  const items: SplitActivityItem[] = [];
  for (let page = 1; ; page += 1) {
    const result = await fetchSplitActivityPage(token, {
      type: 'settlement',
      friend_id: String(friendId),
      // A ledger of payments reads by when each was paid; the feed itself is
      // in the order things were recorded.
      order: 'date',
      page: String(page),
      page_size: String(SETTLEMENT_HISTORY_PAGE_SIZE),
    });
    items.push(...result.items);
    if (result.items.length === 0 || items.length >= result.total) {
      // Checked here as well: a server from before the filters existed ignores
      // them and sends the whole feed.
      return items.filter((item) => item.type === 'settlement' && item.friend_id === friendId);
    }
  }
};

export const createSplitSettlement = async (
  token: string,
  payload: SplitSettlementPayload,
  idempotencyKey?: string
): Promise<SplitSettlement> => {
  const response = await fetch(`${API_BASE_URL}/v1/split/settlements`, {
    method: 'POST',
    headers: {
      ...authHeaders(token, true),
      ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
    },
    body: JSON.stringify(payload),
  });
  if (response.status === 409) {
    // Read from a copy: any other 409 (a reused attempt key) still goes
    // through the ordinary error reader below.
    const match = readDuplicateSettlementMatch(await response.clone().json().catch(() => null));
    if (match) throw new DuplicateSettlementError(match);
  }
  if (!response.ok) {
    throw await readSplitError(response, 'Unable to record this settlement right now.');
  }
  return response.json();
};

export const fetchSplitBalances = async (token: string): Promise<SplitBalance[]> => {
  const response = await fetch(`${API_BASE_URL}/v1/split/balances`, {
    headers: authHeaders(token),
  });
  if (!response.ok) {
    throw await readSplitError(response, 'Unable to load split balances right now.');
  }
  const payload: unknown = await response.json();
  if (!Array.isArray(payload)) {
    throw new Error('The split balances response was invalid.');
  }
  return (payload as SplitBalance[]).map((balance) => ({
    ...balance,
    total_owed_by_friend: Number(balance.total_owed_by_friend),
    total_owed_to_friend: Number(balance.total_owed_to_friend),
    net_balance: Number(balance.net_balance),
  }));
};

/**
 * What the Splits screen is actually in a position to draw.
 *
 * The screen keeps five collections and every one of them is `[]` both when
 * the user has nothing and when the request for it failed. Reading "empty" off
 * them without asking which kind of empty it is put a confident ledger on top
 * of no data at all: "Overall, settled up" over "Create your first group", on
 * an account that may well have eight groups and an outstanding balance. The
 * second line is worse than the first — it does not merely misreport, it
 * invites a duplicate.
 *
 * Naming the three cases is what stops that recurring. There is no fourth, and
 * in particular no "empty" — an emptied-out ledger is still `ledger`, and the
 * per-section empty states inside it are the ones that know whether a search
 * filter is on.
 */
export type SplitScreenState =
  /** Nothing to show yet and the request still out: skeleton. */
  | 'loading'
  /** The request came back with nothing usable: say so, offer a retry. */
  | 'unavailable'
  /** Real data, even if stale or partial: draw it. */
  | 'ledger';

export const splitScreenState = ({
  loading,
  loadFailed,
  hasData,
}: {
  loading: boolean;
  loadFailed: boolean;
  hasData: boolean;
}): SplitScreenState => {
  // Anything already loaded outranks both: a refresh that fails, or one still
  // in flight, is no reason to take away figures the user can already see.
  if (hasData) return 'ledger';
  if (loading) return 'loading';
  return loadFailed ? 'unavailable' : 'ledger';
};
