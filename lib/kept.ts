import AsyncStorage from '@react-native-async-storage/async-storage';

import type { DashboardSummary } from './insights';
import { formatMoney } from './money';

/**
 * "Kept so far" (B1, ../docs/kept-this-month/PLAN_2026-12-09.md): what the
 * user kept out of the income they logged. Rules only, no AI.
 *
 * - K1: investments count as kept, so kept = income − spent. `total_spent`
 *   already leaves SIPs and Investment-tagged entries out; they are shown as
 *   "₹X of it invested" instead.
 * - K2: with no income logged there is no number at all, only a prompt to log
 *   it. A negative "kept" made of missing income would be false.
 * - K3: the percentage is of all income logged, never "of your salary".
 * - K2 and K3 read *earned* income (`total_earned`): refunds and card-statement
 *   cashback are stored as income, and a ₹300 cashback is not a salary. The
 *   kept amount still uses `total_income`, since that money did come in.
 * - K6: spending past income reads "Over income by ₹X", with no percentage.
 */
export type KeptFigures = {
  /** Rupees kept, rounded; never negative (see `over`). */
  amount: number;
  /** Whole percent of income logged, at most 100; null when over income. */
  pct: number | null;
  /** Rupees invested in the window, rounded; 0 when none. */
  invested: number;
  /** Rupees set aside for savings goals in the window, rounded; 0 when none (B2). */
  setAside: number;
  over: boolean;
};

/**
 * The part of "kept" that already has a home: "₹8,000 of it set aside,
 * ₹5,000 invested". Empty when neither. Set-asides count as kept because
 * they are not spent (B2, D2).
 */
export const keptDetail = (
  figures: Pick<KeptFigures, 'invested' | 'setAside'> & Partial<Pick<KeptFigures, 'amount' | 'over'>>,
  /** How each figure is written; Home passes the stealth mask through here. */
  money: (value: number) => string = formatMoney
) => {
  const parts: string[] = [];
  if (figures.setAside > 0) parts.push(`${money(figures.setAside)} set aside`);
  if (figures.invested > 0) parts.push(`${money(figures.invested)} invested`);
  if (parts.length === 0) return '';
  // "of it" only when it fits inside what was kept: putting aside more than
  // the month left over (from savings already in the bank) is not part of it.
  const fits =
    figures.amount === undefined ||
    (!figures.over && figures.setAside + figures.invested <= figures.amount);
  if (!fits) return parts.join(', ');
  parts[0] = parts[0].replace(/ (set aside|invested)$/, ' of it $1');
  return parts.join(', ');
};

export type KeptLine =
  | { kind: 'no_income' }
  | ({ kind: 'month' } & KeptFigures)
  /** The month just closed, shown in the first days of the next one (K4). */
  | ({ kind: 'closed_month'; month: string } & KeptFigures);

/** For how many days of a new month Home still shows the month just closed. */
export const CLOSED_MONTH_DAYS = 3;

/** Income earned in the window; falls back to all income on older APIs. */
export const earnedIncome = (summary: DashboardSummary) =>
  summary.total_earned ?? summary.total_income ?? 0;

export const keptFigures = (summary: DashboardSummary): KeptFigures | null => {
  const earned = earnedIncome(summary);
  if (!(earned > 0)) return null;
  const income = summary.total_income ?? 0;
  // `|| 0` turns a rounded -0 (spent a few paise over) into a plain ₹0.
  const kept = Math.round(income - (summary.total_spent ?? 0)) || 0;
  const invested = Math.max(0, Math.round(summary.total_invested ?? 0));
  const setAside = Math.max(0, Math.round(summary.total_set_aside ?? 0));
  if (kept < 0) return { amount: -kept, pct: null, invested, setAside, over: true };
  // Capped: `kept` counts refunds and cashback that `earned` leaves out, so
  // a refund in a month of little spending would read "102% of your income".
  return { amount: kept, pct: Math.min(100, Math.round((kept / earned) * 100)), invested, setAside, over: false };
};

/** The month needs this many days behind it before "kept" is an achievement. */
export const KEPT_WEEK_DAYS = 7;

/**
 * A week or more into the month with money still kept. Earlier than that it is
 * only a salary nobody has spent from yet.
 */
export const isKeptWeek = (summary: DashboardSummary, today = new Date()) => {
  const kept = keptFigures(summary);
  return !!kept && !kept.over && kept.amount > 0 && today.getDate() > KEPT_WEEK_DAYS;
};

/**
 * What the Home line says. `previous` is last calendar month's summary, which
 * Home fetches only when `shouldFetchClosedMonth` says so.
 */
export const keptLine = (
  current: DashboardSummary,
  options: { today?: Date; previous?: DashboardSummary | null; previousMonth?: string } = {}
): KeptLine => {
  const today = options.today ?? new Date();
  const figures = keptFigures(current);

  // The closed month leads until the first income of the new month lands.
  if (!figures && today.getDate() <= CLOSED_MONTH_DAYS && options.previous) {
    const closed = keptFigures(options.previous);
    if (closed) {
      return {
        kind: 'closed_month',
        month: options.previousMonth ?? previousMonthName(today),
        ...closed,
      };
    }
  }

  return figures ? { kind: 'month', ...figures } : { kind: 'no_income' };
};

const KEPT_LINES_SHOWN_KEY = 'finnri.kept-lines-shown.v1';
/** Month-and-kind keys kept on the phone: a few months of every kind. */
export const KEPT_LINES_SHOWN_KEEP = 16;
let keptLinesShown: Promise<string[]> | null = null;

const loadKeptLinesShown = () =>
  (keptLinesShown ??= AsyncStorage.getItem(KEPT_LINES_SHOWN_KEY)
    .then((raw) => {
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed)
        ? parsed.filter((key): key is string => typeof key === 'string')
        : [];
    })
    .catch(() => [] as string[]));

/**
 * Whether this phone has not yet reported this kept line (`<month start>:<label>`),
 * and records it if so. Kept on the phone, so a cold start doesn't send the
 * same line again; only the last few are kept. Two calls for one key settle
 * in turn on the same list, so only the first says yes.
 */
export const firstKeptLineShown = (key: string): Promise<boolean> =>
  loadKeptLinesShown().then(async (shown) => {
    if (shown.includes(key)) return false;
    shown.push(key);
    shown.splice(0, Math.max(0, shown.length - KEPT_LINES_SHOWN_KEEP));
    await AsyncStorage.setItem(KEPT_LINES_SHOWN_KEY, JSON.stringify(shown)).catch(
      () => undefined
    );
    return true;
  });

/** Test seam: forget the in-memory copy, as a cold start does. */
export const forgetKeptLinesLoadedForTests = () => {
  keptLinesShown = null;
};

/** The `kept_line_shown` label: which line Home drew, never a figure. */
export const keptAnalyticsLabel = (
  line: KeptLine
): 'kept' | 'over' | 'no_income' | 'closed_month' => {
  if (line.kind === 'no_income' || line.kind === 'closed_month') return line.kind;
  return line.over ? 'over' : 'kept';
};

/** The line as one plain sentence, for screen readers (the strip is one button). */
export const keptSentence = (
  line: KeptLine,
  money: (value: number) => string = formatMoney
) => {
  if (line.kind === 'no_income') return 'Log your salary to see what you kept.';
  const month = line.kind === 'closed_month' ? ` in ${line.month}` : '';
  if (line.over) return `Over income by ${money(line.amount)}${month}.`;
  const detail = keptDetail(line, money);
  const invested = detail ? ` ${detail}.` : '';
  return line.kind === 'closed_month'
    ? `You kept ${money(line.amount)}${month}, ${line.pct}% of your income.${invested}`
    : `Kept so far ${money(line.amount)}, ${line.pct}% of your income.${invested}`;
};

/** Last month is needed only early in a month that has no income yet. */
export const shouldFetchClosedMonth = (current: DashboardSummary, today = new Date()) =>
  today.getDate() <= CLOSED_MONTH_DAYS && !(earnedIncome(current) > 0);

const pad = (value: number) => String(value).padStart(2, '0');

/** First and last day of the calendar month before `today`, as YYYY-MM-DD. */
export const previousMonthRange = (today = new Date()) => {
  const start = new Date(today.getFullYear(), today.getMonth() - 1, 1);
  const end = new Date(today.getFullYear(), today.getMonth(), 0);
  const iso = (date: Date) =>
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  return { start: iso(start), end: iso(end) };
};

export const previousMonthName = (today = new Date()) =>
  new Date(today.getFullYear(), today.getMonth() - 1, 1).toLocaleString('en-US', {
    month: 'long',
  });
