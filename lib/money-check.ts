import { readApiError } from './api-error';
import { getClientTimeZone } from './datetime';
import { API_BASE_URL } from './transactions';

/**
 * The money check (B4): a free monthly "Anything I'm missing?" over what the
 * user logged. Rules on the server, no AI. Each finding is a one-tap job;
 * fixing or dismissing it is remembered so it never comes back.
 *
 * Contract: B4A_MONEY_CHECK_CONTRACT.md in the session notes; spec
 * docs/MONEY_CHECK_PLAN_2026-11-13.md.
 */

export type MoneyCheckKind =
  | 'possible_duplicate'
  | 'fees'
  | 'price_rise'
  | 'missing_bill'
  | 'refund_waiting'
  | 'friends_owe'
  // Goal leaks (B4b): money that could go to a goal.
  | 'category_creep'
  | 'repeat_spends'
  | 'freed_money'
  | 'left_over';

export type MoneyCheckDecision = 'fixed' | 'dismissed' | 'snoozed';

export type MissingBillPrefill = {
  title: string;
  amount: number;
  category: string;
  mode: string;
  account_id: number | null;
  merchant: string;
  /** `YYYY-MM-DD` the bill was due, so it lands in the month it was missing from. */
  date: string | null;
};

export type MoneyCheckAction =
  | { type: 'resolve_duplicate' }
  | { type: 'review_entries' }
  | { type: 'update_plan'; subscription_id: number; new_amount: number; old_amount: number }
  | { type: 'open_history'; merchant: string }
  | { type: 'log_missing'; prefill: MissingBillPrefill }
  | { type: 'open_entry'; entry_id: number }
  | { type: 'remind_friend'; friend_id: number; friend_name: string }
  | {
      type: 'pledge';
      category: string;
      /** The category's usual month (median of the last three). */
      usual: number;
      this_month: number;
      suggested_amount: number;
      goal_id: number | null;
      goal_name: string | null;
    }
  | { type: 'set_aside'; goal_id: number; goal_name: string; amount: number }
  | { type: 'unknown' };

/** A leak sized against the pinned goal's month (P4). */
export type GoalShare = { goal_id: number; goal_name: string; percent: number };

export type MoneyCheckFinding = {
  key: string;
  kind: MoneyCheckKind;
  severity: 'warning' | 'info';
  title: string;
  body: string;
  why: string;
  amount: number;
  entry_ids: number[];
  action: MoneyCheckAction;
  goal_share?: GoalShare;
  decision?: MoneyCheckDecision;
};

export type MoneyCheck = {
  month: string;
  label: string;
  findings: MoneyCheckFinding[];
  done: MoneyCheckFinding[];
  fees_ytd: number;
  checked: string[];
};

const KINDS = new Set<string>([
  'possible_duplicate',
  'fees',
  'price_rise',
  'missing_bill',
  'refund_waiting',
  'friends_owe',
  'category_creep',
  'repeat_spends',
  'freed_money',
  'left_over',
]);

const toNumber = (value: unknown) => {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};
const toText = (value: unknown) => (typeof value === 'string' ? value : '');

const readAction = (raw: Record<string, unknown> | undefined): MoneyCheckAction => {
  const type = toText(raw?.type);
  switch (type) {
    case 'resolve_duplicate':
    case 'review_entries':
      return { type };
    case 'update_plan':
      return {
        type,
        subscription_id: toNumber(raw?.subscription_id),
        new_amount: toNumber(raw?.new_amount),
        old_amount: toNumber(raw?.old_amount),
      };
    case 'open_history':
      return { type, merchant: toText(raw?.merchant) };
    case 'log_missing': {
      const prefill = (raw?.prefill ?? {}) as Record<string, unknown>;
      return {
        type,
        prefill: {
          title: toText(prefill.title),
          amount: toNumber(prefill.amount),
          category: toText(prefill.category),
          mode: toText(prefill.mode),
          account_id: prefill.account_id == null ? null : toNumber(prefill.account_id),
          merchant: toText(prefill.merchant),
          date: /^\d{4}-\d{2}-\d{2}$/.test(toText(prefill.date)) ? toText(prefill.date) : null,
        },
      };
    }
    case 'open_entry':
      return { type, entry_id: toNumber(raw?.entry_id) };
    case 'remind_friend':
      return { type, friend_id: toNumber(raw?.friend_id), friend_name: toText(raw?.friend_name) };
    case 'pledge':
      return {
        type,
        category: toText(raw?.category),
        usual: toNumber(raw?.usual),
        this_month: toNumber(raw?.this_month),
        suggested_amount: toNumber(raw?.suggested_amount),
        goal_id: raw?.goal_id == null ? null : toNumber(raw.goal_id),
        goal_name: raw?.goal_name == null ? null : toText(raw.goal_name),
      };
    case 'set_aside':
      return {
        type,
        goal_id: toNumber(raw?.goal_id),
        goal_name: toText(raw?.goal_name),
        amount: toNumber(raw?.amount),
      };
    default:
      return { type: 'unknown' };
  }
};

const readGoalShare = (raw: unknown): GoalShare | undefined => {
  const value = (raw ?? null) as Record<string, unknown> | null;
  if (!value || value.goal_id == null) return undefined;
  return {
    goal_id: toNumber(value.goal_id),
    goal_name: toText(value.goal_name),
    percent: Math.max(0, Math.round(toNumber(value.percent))),
  };
};

export const readFinding = (raw: Record<string, unknown>): MoneyCheckFinding | null => {
  const kind = toText(raw.kind);
  const key = toText(raw.key);
  // A kind this build doesn't know (a newer API) is left out, not drawn wrong.
  if (!KINDS.has(kind) || !key) return null;
  const decision = toText(raw.decision);
  return {
    key,
    kind: kind as MoneyCheckKind,
    severity: raw.severity === 'info' ? 'info' : 'warning',
    title: toText(raw.title),
    body: toText(raw.body),
    why: toText(raw.why),
    amount: toNumber(raw.amount),
    entry_ids: Array.isArray(raw.entry_ids)
      ? raw.entry_ids.map(toNumber).filter((id) => id > 0)
      : [],
    action: readAction(raw.action as Record<string, unknown> | undefined),
    ...(readGoalShare(raw.goal_share) ? { goal_share: readGoalShare(raw.goal_share) } : {}),
    ...(decision === 'fixed' || decision === 'dismissed' || decision === 'snoozed'
      ? { decision }
      : {}),
  };
};

const readFindings = (value: unknown) =>
  Array.isArray(value)
    ? value
        .map((row) => readFinding((row ?? {}) as Record<string, unknown>))
        .filter((row): row is MoneyCheckFinding => row !== null)
    : [];

export const readMoneyCheck = (payload: unknown): MoneyCheck => {
  const body = (payload ?? {}) as Record<string, unknown>;
  return {
    month: toText(body.month),
    label: toText(body.label),
    findings: readFindings(body.findings),
    done: readFindings(body.done),
    fees_ytd: toNumber(body.fees_ytd),
    checked: Array.isArray(body.checked) ? body.checked.map(toText).filter(Boolean) : [],
  };
};

const authHeaders = (token: string) => ({
  Authorization: `Bearer ${token}`,
  'Content-Type': 'application/json',
});

export const fetchMoneyCheck = async (token: string, month?: string): Promise<MoneyCheck> => {
  // The phone's zone decides which month has ended, as on every monthly screen.
  const params = new URLSearchParams({ tz: getClientTimeZone() });
  if (month) params.set('month', month);
  const response = await fetch(`${API_BASE_URL}/v1/money-check?${params.toString()}`, {
    headers: authHeaders(token),
  });
  if (!response.ok) throw await readApiError(response, 'Unable to run the money check.');
  return readMoneyCheck(await response.json());
};

export const decideFinding = async (
  token: string,
  input: {
    key: string;
    decision: MoneyCheckDecision;
    snooze_until?: string;
    apply?: boolean;
    /** The finding as shown and its month: kept for "Done this month" once the fix makes it go away. */
    month?: string;
    finding?: MoneyCheckFinding;
  }
): Promise<void> => {
  const params = new URLSearchParams({ tz: getClientTimeZone() });
  const response = await fetch(`${API_BASE_URL}/v1/money-check/decisions?${params.toString()}`, {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(input),
  });
  if (!response.ok) throw await readApiError(response, 'Unable to save that.');
};

/** `YYYY-MM` of the last closed calendar month, as the server defaults to. */
export const lastClosedMonth = (today = new Date()) => {
  const date = new Date(today.getFullYear(), today.getMonth() - 1, 15);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
};

/** The month before or after `YYYY-MM`. */
export const shiftMonth = (month: string, by: number) => {
  const year = Number(month.slice(0, 4));
  const index = Number(month.slice(5, 7)) - 1 + by;
  const date = new Date(year, index, 15);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
};

/** "November" from `YYYY-MM`; the year only when it is not this year's. */
export const monthName = (month: string, today = new Date()) => {
  const year = Number(month.slice(0, 4));
  const index = Number(month.slice(5, 7)) - 1;
  if (!year || index < 0) return month;
  const date = new Date(year, index, 15);
  return date.toLocaleDateString(
    'en-IN',
    year === today.getFullYear() ? { month: 'long' } : { month: 'long', year: 'numeric' }
  );
};

/** "3 things to look at", "1 thing to look at", or the all-clear line. */
export const findingsLine = (check: Pick<MoneyCheck, 'findings' | 'month'>, today = new Date()) => {
  const count = check.findings.length;
  if (count === 0) return `Nothing looks off in ${monthName(check.month, today)}`;
  return count === 1 ? '1 thing to look at' : `${count} things to look at`;
};

/**
 * The kinds that are something to check (C1–C6). Goal leaks (B4b) are money
 * that could go to a goal, and `left_over` is money already kept, so neither
 * belongs in "₹X worth checking".
 */
const PROBLEM_KINDS = new Set<MoneyCheckKind>([
  'possible_duplicate',
  'fees',
  'price_rise',
  'missing_bill',
  'refund_waiting',
  'friends_owe',
]);

/** The ₹ worth checking: problem findings only, never leaks or money left over. */
export const amountWorthChecking = (findings: readonly Pick<MoneyCheckFinding, 'kind' | 'amount'>[]) =>
  findings
    .filter((finding) => PROBLEM_KINDS.has(finding.kind))
    .reduce((sum, finding) => sum + Math.max(0, finding.amount), 0);

/** `YYYY-MM-DD` a week from today, for "Remind me in a week". */
export const aWeekFrom = (today = new Date()) => {
  const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 7);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate()
  ).padStart(2, '0')}`;
};

/** What each kind looks like in the list. */
export const FINDING_ICONS: Record<MoneyCheckKind, string> = {
  possible_duplicate: 'content-copy',
  fees: 'percent-outline',
  price_rise: 'trending-up',
  missing_bill: 'calendar-question',
  refund_waiting: 'cash-refund',
  friends_owe: 'hand-coin-outline',
  category_creep: 'chart-line-variant',
  repeat_spends: 'repeat',
  freed_money: 'piggy-bank-outline',
  left_over: 'wallet-plus-outline',
};

/** The words a "Done this month" row shows for its decision. */
export const decisionLabel = (decision: MoneyCheckDecision | undefined) =>
  decision === 'fixed' ? 'Fixed' : decision === 'snoozed' ? 'Later' : 'Dismissed';

/**
 * "15% of the month's Goa trip amount", or "" with no goal to size against,
 * or when the finding's own sentence already says it.
 */
export const goalShareLine = (share: GoalShare | undefined, body = '') =>
  share && share.percent > 0 && !body.includes(`${share.percent}%`)
    ? `${share.percent}% of the month's ${share.goal_name} amount`
    : '';

/** `YYYY-MM` a finding's key ends with (fee, creep, repeat, freed, left-over keys carry one). */
export const findingMonth = (finding: Pick<MoneyCheckFinding, 'key'>) => {
  const last = finding.key.split(':').pop() ?? '';
  return /^\d{4}-\d{2}$/.test(last) ? last : null;
};
