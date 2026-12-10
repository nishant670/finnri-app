import type { MaterialCommunityIcons } from '@expo/vector-icons';

import { readApiError } from './api-error';
import { createBudget, updateBudget, type Budget } from './budgets';
import { getClientTimeZone } from './datetime';
import type { GoalKind } from './goals';
import { formatMoney, toAmount } from './money';
import { API_BASE_URL } from './transactions';

/**
 * "Can I afford it?" (B6): a free, rules-only check of one purchase against
 * the last few months of what the user logged. The server does all the
 * maths (`POST /v1/plans/afford`); this module types the request and the
 * answer, reads the answer defensively, and words it.
 *
 * Contract: B6_AFFORD_CONTRACT.md in the session notes; spec
 * docs/afford-check/PLAN_2026-11-27.md.
 */

export type AffordItemKind = 'laptop' | 'phone' | 'vehicle' | 'trip' | 'home' | 'other';
export type AffordPayMode = 'emi' | 'full' | 'save_up';
export type AffordVerdictState = 'fits' | 'tight' | 'short';

export type AffordItem = { name: string; kind: AffordItemKind; price: number };

export type AffordPay = {
  mode: AffordPayMode;
  monthly?: number;
  months?: number;
  /** `YYYY-MM`. */
  start?: string;
  /** `YYYY-MM`, save up only. */
  by?: string;
};

/** An everyday cut by category, or a subscription dropped whole (amount optional). */
export type AffordCut =
  { category: string; amount: number } | { subscription_id: number; amount?: number };

export type AffordPause =
  { subscription_id: number; months: number } | { kind: 'one_off'; months: number };

export type AffordBaselineInput = {
  exclude_months: string[];
  include_months: string[];
  income_override: number | null;
};

export type AffordRequest = {
  item: AffordItem;
  pay: AffordPay;
  baseline: AffordBaselineInput;
  cuts: AffordCut[];
  pauses: AffordPause[];
  start_override?: string;
};

export type AffordLeftOutReason = 'thin' | 'one_off' | 'excluded';

export type AffordBaseline = {
  months: string[];
  left_out: { month: string; reason: AffordLeftOutReason }[];
  available: { month: string; used: boolean; reason: AffordLeftOutReason | null }[];
  confidence: 'normal' | 'early';
  income_source: 'recurring' | 'logged' | 'override' | 'none';
  meal_card: number;
  paid_for_others: number;
};

export type AffordMonth = {
  income: number;
  fixed: number;
  emis: number;
  investing: number;
  everyday: number;
  left: number;
  /** Goal money set aside, already inside `investing`. */
  set_aside: number;
};

export type AffordVerdict = {
  state: AffordVerdictState;
  gap: number;
  spare: number;
  first_fit_month: string | null;
};

export type AffordTimelineMonth = {
  month: string;
  room: number;
  need: number;
  fits: boolean;
  ending: { name: string; amount: number }[];
};

export type AffordEveryday = {
  category: string;
  usual: number;
  lowest: number;
  lowest_month: string | null;
  budget: number | null;
  over_budget: number | null;
  /** `YYYY-MM` the budget was blown in, when it was. */
  over_budget_month: string | null;
  suggested: number;
  one_off: boolean;
  /** The cut the server applied (what was sent), 0 when none. */
  cut: number;
};

export type AffordLastOptionItem = {
  subscription_id: number | null;
  name: string;
  amount: number;
  kind: 'sip' | 'rd' | 'ppf' | 'one_off';
};

export type AffordLadder = {
  everyday: AffordEveryday[];
  subscriptions: { subscription_id: number; name: string; amount: number }[];
  frees_up: { name: string; amount: number; last_month: string }[];
  last_option: {
    needed: boolean;
    later_start_fits: string | null;
    items: AffordLastOptionItem[];
  };
  fixed: { name: string; amount: number }[];
};

export type AffordResult = {
  baseline: AffordBaseline;
  month: AffordMonth;
  need: number;
  start: string;
  verdict: AffordVerdict;
  timeline: AffordTimelineMonth[];
  ladder: AffordLadder;
  /** Pay in full only. `short_by` is what the cash is short of the price. */
  cash: { total: number; short_by: number; accounts: { name: string; balance: number }[] } | null;
  save_up: { monthly: number; by: string; months: number } | null;
};

// ---------------------------------------------------------------- reading

const toNumber = (value: unknown) => {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};
const toNullableNumber = (value: unknown) =>
  value == null || value === '' ? null : Number.isFinite(Number(value)) ? Number(value) : null;
const toText = (value: unknown) => (typeof value === 'string' ? value : '');
const isMonth = (value: unknown): value is string =>
  typeof value === 'string' && /^\d{4}-\d{2}$/.test(value);
const toMonthOrNull = (value: unknown) => (isMonth(value) ? value : null);
const rows = (value: unknown) =>
  (Array.isArray(value) ? value : []).map((row) => (row ?? {}) as Record<string, unknown>);
const reason = (value: unknown): AffordLeftOutReason =>
  value === 'one_off' || value === 'excluded' ? value : 'thin';

const readBaseline = (raw: Record<string, unknown>): AffordBaseline => ({
  months: (Array.isArray(raw.months) ? raw.months : []).filter(isMonth),
  left_out: rows(raw.left_out)
    .filter((row) => isMonth(row.month))
    .map((row) => ({ month: row.month as string, reason: reason(row.reason) })),
  available: rows(raw.available)
    .filter((row) => isMonth(row.month))
    .map((row) => ({
      month: row.month as string,
      used: row.used === true,
      reason: row.reason == null || row.reason === '' ? null : reason(row.reason),
    })),
  confidence: raw.confidence === 'early' ? 'early' : 'normal',
  income_source:
    raw.income_source === 'recurring' ||
    raw.income_source === 'override' ||
    raw.income_source === 'none'
      ? raw.income_source
      : 'logged',
  meal_card: toNumber(raw.meal_card),
  paid_for_others: toNumber(raw.paid_for_others),
});

/** `over_budget` is a number in the contract; an `{amount}` object is read too. */
const readOverBudget = (value: unknown) => {
  if (value && typeof value === 'object') {
    return toNullableNumber((value as Record<string, unknown>).amount);
  }
  return toNullableNumber(value);
};

const LAST_OPTION_KINDS = new Set(['sip', 'rd', 'ppf', 'one_off']);

/** The server's answer, with every field present and typed. */
export const readAfford = (payload: unknown): AffordResult => {
  const body = (payload ?? {}) as Record<string, unknown>;
  const month = (body.month ?? {}) as Record<string, unknown>;
  const verdict = (body.verdict ?? {}) as Record<string, unknown>;
  const ladder = (body.ladder ?? {}) as Record<string, unknown>;
  const lastOption = (ladder.last_option ?? {}) as Record<string, unknown>;
  const cash =
    body.cash && typeof body.cash === 'object' ? (body.cash as Record<string, unknown>) : null;
  const saveUp =
    body.save_up && typeof body.save_up === 'object'
      ? (body.save_up as Record<string, unknown>)
      : null;
  const state = verdict.state;
  return {
    baseline: readBaseline((body.baseline ?? {}) as Record<string, unknown>),
    month: {
      income: toNumber(month.income),
      fixed: toNumber(month.fixed),
      emis: toNumber(month.emis),
      investing: toNumber(month.investing),
      everyday: toNumber(month.everyday),
      left: toNumber(month.left),
      set_aside: toNumber(month.set_aside),
    },
    need: toNumber(body.need),
    start: toText(body.start),
    verdict: {
      state: state === 'fits' || state === 'tight' ? state : 'short',
      gap: Math.max(0, toNumber(verdict.gap)),
      spare: Math.max(0, toNumber(verdict.spare)),
      first_fit_month: toMonthOrNull(verdict.first_fit_month),
    },
    timeline: rows(body.timeline)
      .filter((row) => isMonth(row.month))
      .map((row) => ({
        month: row.month as string,
        room: toNumber(row.room),
        need: toNumber(row.need),
        fits: row.fits === true,
        ending: rows(row.ending).map((end) => ({
          name: toText(end.name),
          amount: toNumber(end.amount),
        })),
      })),
    ladder: {
      everyday: rows(ladder.everyday)
        .filter((row) => toText(row.category))
        .map((row) => ({
          category: toText(row.category),
          usual: toNumber(row.usual),
          lowest: toNumber(row.lowest),
          lowest_month: toMonthOrNull(row.lowest_month),
          budget: toNullableNumber(row.budget),
          over_budget: readOverBudget(row.over_budget),
          over_budget_month: toMonthOrNull(row.over_budget_month),
          suggested: Math.max(0, toNumber(row.suggested)),
          one_off: row.one_off === true,
          cut: Math.max(0, toNumber(row.cut)),
        })),
      subscriptions: rows(ladder.subscriptions).map((row) => ({
        subscription_id: toNumber(row.subscription_id),
        name: toText(row.name),
        amount: toNumber(row.amount),
      })),
      frees_up: rows(ladder.frees_up)
        .filter((row) => isMonth(row.last_month))
        .map((row) => ({
          name: toText(row.name),
          amount: toNumber(row.amount),
          last_month: row.last_month as string,
        })),
      last_option: {
        needed: lastOption.needed === true,
        later_start_fits: toMonthOrNull(lastOption.later_start_fits),
        items: rows(lastOption.items).map((row) => ({
          subscription_id: row.subscription_id == null ? null : toNumber(row.subscription_id),
          name: toText(row.name),
          amount: toNumber(row.amount),
          kind: LAST_OPTION_KINDS.has(toText(row.kind))
            ? (row.kind as AffordLastOptionItem['kind'])
            : 'sip',
        })),
      },
      fixed: rows(ladder.fixed).map((row) => ({
        name: toText(row.name),
        amount: toNumber(row.amount),
      })),
    },
    cash: cash
      ? {
          total: toNumber(cash.total),
          short_by: Math.max(0, toNumber(cash.short_by)),
          accounts: rows(cash.accounts).map((row) => ({
            name: toText(row.name),
            balance: toNumber(row.balance),
          })),
        }
      : null,
    save_up: saveUp
      ? {
          monthly: toNumber(saveUp.monthly),
          by: toText(saveUp.by),
          months: Math.max(0, Math.round(toNumber(saveUp.months))),
        }
      : null,
  };
};

// ---------------------------------------------------------------- request

const affordFieldLabels: Record<string, string> = {
  'item.name': 'Name',
  'item.price': 'Price',
  'pay.monthly': 'Monthly amount',
  'pay.months': 'Months',
  'pay.start': 'Start month',
  'pay.by': 'Target month',
  income_override: 'Monthly take-home',
};

export const fetchAfford = async (token: string, body: AffordRequest): Promise<AffordResult> => {
  // The phone's zone decides which months are complete, as on every monthly screen.
  const params = new URLSearchParams({ tz: getClientTimeZone() });
  const response = await fetch(`${API_BASE_URL}/v1/plans/afford?${params.toString()}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    throw await readApiError(response, 'Unable to check this right now.', affordFieldLabels);
  }
  return readAfford(await response.json());
};

// ---------------------------------------------------------------- months

/** `YYYY-MM` of a date. */
export const monthOf = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;

/** The month before or after `YYYY-MM`. */
export const addMonths = (month: string, by: number) => {
  const year = Number(month.slice(0, 4));
  const index = Number(month.slice(5, 7)) - 1 + by;
  return monthOf(new Date(year, index, 15));
};

/** Whole months from `from` to `to` (`2026-12` → `2027-06` is 6). */
export const monthsBetween = (from: string, to: string) =>
  (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 +
  (Number(to.slice(5, 7)) - Number(from.slice(5, 7)));

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Mar", or "Mar 2028" when it is not this year or next. `long` always adds the year. */
export const monthLabel = (month: string, today = new Date(), long = false) => {
  if (!isMonth(month)) return month;
  const year = Number(month.slice(0, 4));
  const name = MONTHS[Number(month.slice(5, 7)) - 1] ?? month;
  return long || year !== today.getFullYear() ? `${name} ${year}` : name;
};

/** A first due date inside `month`, on today's day of the month, never before today. */
export const firstDueDate = (month: string, today = new Date()) => {
  const day = Math.min(today.getDate(), 28);
  const candidate = `${month}-${String(day).padStart(2, '0')}`;
  const todayIso = `${monthOf(today)}-${String(today.getDate()).padStart(2, '0')}`;
  return candidate < todayIso ? todayIso : candidate;
};

// ---------------------------------------------------------------- screen A

export const AFFORD_KINDS: {
  kind: AffordItemKind;
  label: string;
  name: string;
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
}[] = [
  { kind: 'laptop', label: 'Laptop', name: 'Laptop', icon: 'laptop' },
  { kind: 'phone', label: 'Phone', name: 'Phone', icon: 'cellphone' },
  { kind: 'vehicle', label: 'Bike/Car', name: 'Bike', icon: 'car-side' },
  { kind: 'trip', label: 'Trip', name: 'Trip', icon: 'airplane' },
  { kind: 'home', label: 'Home', name: 'Home setup', icon: 'sofa-outline' },
  { kind: 'other', label: 'Other', name: '', icon: 'shopping-outline' },
];

export const affordKindIcon = (kind: AffordItemKind) =>
  AFFORD_KINDS.find((item) => item.kind === kind)?.icon ?? 'shopping-outline';

/** The goal a save-up starts (A6). */
export const goalKindFor = (kind: AffordItemKind): GoalKind =>
  kind === 'laptop' || kind === 'phone'
    ? 'gadget'
    : kind === 'vehicle' || kind === 'trip' || kind === 'home'
      ? kind
      : 'other';

export type AffordForm = {
  kind: AffordItemKind;
  name: string;
  price: string;
  mode: AffordPayMode;
  emiMonthly: string;
  emiMonths: string;
  /** `YYYY-MM`. */
  emiStart: string;
  /** `YYYY-MM`; this month means "now". */
  fullMonth: string;
  saveHow: 'by' | 'monthly';
  saveBy: string;
  saveMonthly: string;
};

export const defaultAffordForm = (today = new Date()): AffordForm => ({
  kind: 'laptop',
  name: 'Laptop',
  price: '',
  mode: 'emi',
  emiMonthly: '',
  emiMonths: '6',
  emiStart: addMonths(monthOf(today), 1),
  fullMonth: monthOf(today),
  saveHow: 'by',
  saveBy: addMonths(monthOf(today), 6),
  saveMonthly: '',
});

/** Digits typed into an amount field, as a number; null when empty or not one. */
export const readAmountInput = (value: string) => {
  const cleaned = value.replace(/[^0-9.]/g, '');
  if (!cleaned) return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
};

export type AffordFormErrors = Partial<
  Record<'name' | 'price' | 'monthly' | 'months' | 'start' | 'by', string>
>;

/**
 * Screen A's checks and the request it makes. Errors name the field; a form
 * with none gives the item and pay to post.
 */
export const validateAffordForm = (
  form: AffordForm,
  today = new Date()
): { errors: AffordFormErrors; item?: AffordItem; pay?: AffordPay } => {
  const errors: AffordFormErrors = {};
  const thisMonth = monthOf(today);
  const name = form.name.trim();
  const price = readAmountInput(form.price);
  if (!name) errors.name = 'Say what you are buying.';
  if (!price || price <= 0) errors.price = 'Enter the price.';

  let pay: AffordPay | undefined;
  if (form.mode === 'emi') {
    const monthly = readAmountInput(form.emiMonthly);
    const months = Number(form.emiMonths);
    if (!monthly || monthly <= 0) errors.monthly = 'Enter the EMI a month.';
    if (!Number.isInteger(months) || months < 1 || months > 120) {
      errors.months = 'Months must be 1 to 120.';
    }
    if (!isMonth(form.emiStart) || form.emiStart < thisMonth) {
      errors.start = 'Pick this month or later.';
    }
    pay = { mode: 'emi', monthly: monthly ?? 0, months, start: form.emiStart };
  } else if (form.mode === 'full') {
    if (!isMonth(form.fullMonth) || form.fullMonth < thisMonth) {
      errors.start = 'Pick this month or later.';
    }
    pay = { mode: 'full', start: form.fullMonth };
  } else if (form.saveHow === 'by') {
    if (!isMonth(form.saveBy) || form.saveBy <= thisMonth) {
      errors.by = 'Pick a month after this one.';
    }
    pay = { mode: 'save_up', by: form.saveBy };
  } else {
    const monthly = readAmountInput(form.saveMonthly);
    if (!monthly || monthly <= 0) errors.monthly = 'Enter an amount a month.';
    else if (price && monthly > price) errors.monthly = 'That is more than the price.';
    pay = { mode: 'save_up', monthly: monthly ?? 0 };
  }

  if (Object.keys(errors).length > 0) return { errors };
  return { errors, item: { name, kind: form.kind, price: price ?? 0 }, pay };
};

/** "6 × ₹43,000 = ₹2,58,000 · ₹7,000 less than the price". */
export const emiCompareLine = (monthly: number | null, months: number, price: number | null) => {
  if (!monthly || !months || months < 1) return '';
  const total = monthly * months;
  const head = `${months} × ${formatMoney(monthly)} = ${formatMoney(total)}`;
  if (!price) return head;
  const diff = Math.round(total - price);
  if (diff === 0) return `${head} · the same as the price`;
  return diff < 0
    ? `${head} · ${formatMoney(-diff)} less than the price`
    : `${head} · ${formatMoney(diff)} more (interest)`;
};

/** Save up: what a month needs to reach `by`, or the month a monthly amount gets there. */
export const saveUpLine = (
  form: Pick<AffordForm, 'saveHow' | 'saveBy' | 'saveMonthly'>,
  price: number | null,
  today = new Date()
) => {
  if (!price) return '';
  const thisMonth = monthOf(today);
  // From this month, both ends counted, the way a goal counts them (B2), so
  // the goal "Start a goal" makes asks for the same amount.
  if (form.saveHow === 'by') {
    const months = monthsBetween(thisMonth, form.saveBy) + 1;
    if (months < 1) return '';
    return `${formatMoney(Math.ceil(price / months))} a month for ${months} month${months === 1 ? '' : 's'}`;
  }
  const monthly = readAmountInput(form.saveMonthly);
  if (!monthly || monthly <= 0) return '';
  const months = Math.ceil(price / monthly);
  return `You get there in ${monthLabel(addMonths(thisMonth, months - 1), today, true)}`;
};

// ---------------------------------------------------------------- screen B

/**
 * The chip's words. Pay in full is short of cash, not of a month: its
 * "short by" is `cash.short_by` (the verdict's gap is the saving plan's).
 */
export const verdictLabel = (
  verdict: Pick<AffordVerdict, 'state' | 'gap' | 'spare'>,
  mode: AffordPayMode = 'emi',
  cashShortBy?: number | null
) => {
  if (verdict.state === 'fits') return 'Fits';
  if (verdict.state === 'tight') return `Fits, with ${formatMoney(verdict.spare)} to spare`;
  return mode === 'full'
    ? `Short by ${formatMoney(cashShortBy || verdict.gap)}`
    : `Short by ${formatMoney(verdict.gap)} a month`;
};

/** "Based on Oct–Nov · 2 months", or "Early estimate · 1 month". */
export const baselineLine = (
  baseline: Pick<AffordBaseline, 'months' | 'confidence'>,
  today = new Date()
) => {
  const months = [...baseline.months].sort();
  const count = months.length;
  if (count === 0) return 'Based on what you logged';
  const span =
    count === 1
      ? monthLabel(months[0], today)
      : `${monthLabel(months[0], today)}–${monthLabel(months[count - 1], today)}`;
  const counted = `${count} month${count === 1 ? '' : 's'}`;
  return baseline.confidence === 'early'
    ? `Early estimate · ${span} · ${counted}`
    : `Based on ${span} · ${counted}`;
};

export const leftOutReasonLabel = (value: AffordLeftOutReason | null) =>
  value === 'thin'
    ? 'Looks lightly logged'
    : value === 'one_off'
      ? 'Looks like a one-off month'
      : value === 'excluded'
        ? 'Left out by you'
        : '';

/** Months the plan runs for: EMI months, one for pay in full, the save-up months. */
export const planMonths = (pay: AffordPay | null, result: AffordResult | null) => {
  if (!pay) return 1;
  if (pay.mode === 'emi') return Math.max(1, pay.months ?? 1);
  if (pay.mode === 'save_up')
    return Math.max(1, result?.save_up?.months ?? result?.timeline.length ?? 1);
  return Math.max(1, result?.timeline.length ?? 1);
};

// ---------------------------------------------------------------- screen C

export type CutOption = { key: 'suggested' | 'ten' | 'quarter'; label: string; amount: number };

const roundTo100 = (value: number) => Math.max(0, Math.round(value / 100) * 100);

/** Suggested (−₹6,000) · −10% · −25%; Custom is the screen's own. */
export const cutOptions = (
  row: Pick<AffordEveryday, 'usual' | 'suggested' | 'one_off'>
): CutOption[] => {
  const options: CutOption[] = [];
  if (row.suggested > 0) {
    options.push({
      key: 'suggested',
      label: `Suggested (${formatMoney(-row.suggested)})`,
      amount: Math.round(row.suggested),
    });
  }
  if (!row.one_off) {
    const ten = roundTo100(row.usual * 0.1);
    const quarter = roundTo100(row.usual * 0.25);
    if (ten > 0 && !options.some((option) => option.amount === ten)) {
      options.push({ key: 'ten', label: '−10%', amount: ten });
    }
    if (quarter > 0 && !options.some((option) => option.amount === quarter)) {
      options.push({ key: 'quarter', label: '−25%', amount: quarter });
    }
  }
  return options;
};

/** The one line of evidence under a category: a blown budget, else the cheapest month. */
export const cutEvidence = (row: AffordEveryday, today = new Date()) => {
  if (row.one_off) return 'Mostly one-off (one month)';
  if (row.over_budget && row.over_budget > 0) {
    return row.over_budget_month
      ? `Over budget by ${formatMoney(row.over_budget)} in ${monthLabel(row.over_budget_month, today)}`
      : `Over budget by ${formatMoney(row.over_budget)} recently`;
  }
  if (row.lowest_month && row.lowest > 0) {
    return `You spent ${formatMoney(row.lowest)} in ${monthLabel(row.lowest_month, today)}`;
  }
  return '';
};

/** Sorted by how much room each could give. */
export const sortEveryday = (everyday: AffordEveryday[]) =>
  [...everyday].sort((a, b) => b.suggested - a.suggested || b.usual - a.usual);

/**
 * The cuts as the request carries them: categories largest first, zeroes
 * dropped, then each dropped subscription as `{subscription_id}` (the
 * server counts the whole subscription).
 */
export const cutsToRequest = (cuts: Record<string, number>, drops: number[] = []): AffordCut[] => [
  ...Object.entries(cuts)
    .filter(([, amount]) => amount > 0)
    .map(([category, amount]) => ({ category, amount: Math.round(amount) }))
    .sort((a, b) => b.amount - a.amount || a.category.localeCompare(b.category)),
  ...[...drops].sort((a, b) => a - b).map((subscription_id) => ({ subscription_id })),
];

export const pauseKey = (pause: AffordPause) =>
  'subscription_id' in pause ? `sub:${pause.subscription_id}` : `one_off`;

export const pauseFor = (item: AffordLastOptionItem, months: number): AffordPause =>
  item.kind === 'one_off' || item.subscription_id == null
    ? { kind: 'one_off', months }
    : { subscription_id: item.subscription_id, months };

// ---------------------------------------------------------------- screen D

export type BudgetStep =
  | { action: 'create'; category: string; cut: number; limit: number }
  | {
      action: 'lower';
      category: string;
      cut: number;
      limit: number;
      budget: Budget;
      pledged: boolean;
    }
  | {
      action: 'keep';
      category: string;
      cut: number;
      limit: number;
      budget: Budget;
      pledged: boolean;
    }
  | { action: 'one_off'; category: string; cut: number };

/**
 * A category as the server keys it (`leakCategoryKey` /
 * `normalizeRecurringKeyPart`): lower case, trimmed, inner spaces folded,
 * so "Food  & drinks" and "food & Drinks" are one budget, not two.
 */
export const categoryKey = (category: string) =>
  category.trim().toLowerCase().split(/\s+/).filter(Boolean).join(' ');

const sameCategory = (a: string, b: string) => categoryKey(a) === categoryKey(b);

/** A custom cut leaves at least this much of a category's month (a one-off may go whole). */
export const MIN_LEFT_AFTER_CUT = 100;

/** The most a custom cut may take from a category. */
export const maxCustomCut = (row: Pick<AffordEveryday, 'usual' | 'one_off'>) =>
  row.one_off ? Math.round(row.usual) : Math.max(0, Math.round(row.usual) - MIN_LEFT_AFTER_CUT);

/**
 * What "Set these budgets" will do, per cut: a new monthly budget at usual −
 * cut, or an existing one lowered to it. Never raised. A pledged budget
 * (goal-linked, B4b) is left as it is: its limit is the pledge's own number,
 * and changing it here would make the goal's pledge stop adding up.
 * A one-off category (move-in month) needs no budget.
 */
export const planBudgets = (
  everyday: AffordEveryday[],
  cuts: Record<string, number>,
  budgets: Budget[]
): BudgetStep[] =>
  everyday
    .filter((row) => (cuts[row.category] ?? 0) > 0)
    // One budget per category key, even if two rows spell it differently.
    .filter(
      (row, index, rows) =>
        rows.findIndex((other) => categoryKey(other.category) === categoryKey(row.category)) ===
        index
    )
    .map((row): BudgetStep => {
      const cut = Math.round(cuts[row.category]);
      const limit = Math.round(row.usual - cut);
      if (row.one_off || limit <= 0) return { action: 'one_off', category: row.category, cut };
      const budget = budgets.find(
        (item) =>
          item.active &&
          (item.period ?? 'monthly') === 'monthly' &&
          sameCategory(item.category ?? '', row.category)
      );
      if (!budget) return { action: 'create', category: row.category, cut, limit };
      const pledged = budget.goal_id != null;
      if (pledged) return { action: 'keep', category: row.category, cut, limit, budget, pledged };
      return toAmount(budget.limit_amount) > limit
        ? { action: 'lower', category: row.category, cut, limit, budget, pledged }
        : { action: 'keep', category: row.category, cut, limit, budget, pledged };
    });

/**
 * Writes the steps in order and stops at the first failure. Returns how
 * many budgets changed and the failure, so a partial save can say so.
 */
export const commitBudgetSteps = async (
  token: string,
  steps: BudgetStep[]
): Promise<{ changed: number; failed: unknown }> => {
  let changed = 0;
  try {
    for (const step of steps) {
      if (step.action === 'create') {
        await createBudget(token, {
          name: step.category,
          category: step.category,
          limit_amount: step.limit,
        });
        changed += 1;
      } else if (step.action === 'lower') {
        // Same name and category; pledged budgets never reach here.
        await updateBudget(token, step.budget.id, {
          name: step.budget.name,
          category: step.budget.category,
          limit_amount: step.limit,
          alert_threshold_percent: step.budget.alert_threshold_percent,
          active: step.budget.active,
        });
        changed += 1;
      }
    }
  } catch (err) {
    return { changed, failed: err };
  }
  return { changed, failed: null };
};

/** The receipt's right-hand words for a step. */
export const budgetStepNote = (step: BudgetStep) =>
  step.action === 'one_off'
    ? 'one-off, done'
    : step.action === 'keep'
      ? step.pledged
        ? `pledged for a goal, budget ${formatMoney(toAmount(step.budget.limit_amount))} stays`
        : `budget ${formatMoney(toAmount(step.budget.limit_amount))} stays`
      : `budget ${formatMoney(step.limit)}`;

/** "MacBook · ₹43,000 × 6 · from Mar 2027". */
export const planHeadline = (
  item: AffordItem,
  pay: AffordPay,
  result: AffordResult,
  today = new Date()
) => {
  const start = result.start || pay.start || '';
  if (pay.mode === 'emi') {
    return `${item.name} · ${formatMoney(pay.monthly ?? result.need)} × ${pay.months ?? 0}${
      start ? ` · from ${monthLabel(start, today, true)}` : ''
    }`;
  }
  if (pay.mode === 'save_up') {
    const monthly = result.save_up?.monthly ?? result.need;
    const by = result.save_up?.by || pay.by;
    return `${item.name} · save ${formatMoney(monthly)} a month${by ? ` · by ${monthLabel(by, today, true)}` : ''}`;
  }
  return `${item.name} · ${formatMoney(item.price)}${start ? ` · ${monthLabel(start, today, true)}` : ''}`;
};
