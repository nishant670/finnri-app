import type { Account } from '@/lib/accounts';
import { normalizeAccountType } from '@/lib/accounts';
import type { Subscription } from '@/lib/subscriptions';
import type { RefundableEntry } from '@/lib/refundables';
import { addSubscriptionInterval } from '@/lib/subscription-schedule';

/**
 * What money leaves the account next, from every source that knows a date.
 *
 * Subscriptions carry `next_due_date` and credit cards carry `due_day`, and
 * before this the two were only ever readable on separate screens — a renewal
 * on Subscriptions, a card statement on Accounts — so nobody could answer
 * "what is due this week" without visiting both and doing the merge by hand.
 */
export type UpcomingDueKind = 'subscription' | 'card' | 'refund';

export type UpcomingDueState = 'overdue' | 'today' | 'soon' | 'scheduled';

export type UpcomingDue = {
  key: string;
  kind: UpcomingDueKind;
  /** The subscription or account id, for routing to the thing itself. */
  sourceID: number;
  title: string;
  subtitle: string;
  /** Null when the source knows a date but not a figure — an unused card. */
  amount: number | null;
  /** YYYY-MM-DD, local. */
  dueDate: string;
  /** Negative when the date has already passed. */
  daysUntil: number;
  state: UpcomingDueState;
  /**
   * Money coming in rather than going out: recurring income (a salary). It is
   * listed so its day is visible, but never added to what is due.
   */
  incoming?: boolean;
  /** A recurring payment the bank takes by itself: nothing for the user to do. */
  autopay?: boolean;
};

const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());

const toApiDate = (date: Date) => {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
};

const parseApiDate = (value?: string | null) => {
  const match = value?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  const [, year, month, day] = match;
  return new Date(Number(year), Number(month) - 1, Number(day));
};

const daysBetween = (from: Date, to: Date) =>
  Math.round((startOfDay(to).getTime() - startOfDay(from).getTime()) / 86400000);

const stateFor = (daysUntil: number): UpcomingDueState => {
  if (daysUntil < 0) return 'overdue';
  if (daysUntil === 0) return 'today';
  if (daysUntil <= 7) return 'soon';
  return 'scheduled';
};

/**
 * The next time a card falls due on `dueDay`, from `today` forward.
 *
 * A card billed on the 31st has no 31st in September, and `new Date(y, 8, 31)`
 * silently rolls into October — so the day is clamped to the month it lands in
 * rather than allowed to overflow into the next one.
 */
export const nextCardDueDate = (dueDay: number, today: Date): Date | null => {
  if (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 31) return null;

  const clampedFor = (year: number, month: number) => {
    const lastDay = new Date(year, month + 1, 0).getDate();
    return new Date(year, month, Math.min(dueDay, lastDay));
  };

  const base = startOfDay(today);
  const thisMonth = clampedFor(base.getFullYear(), base.getMonth());
  if (thisMonth >= base) return thisMonth;
  return clampedFor(base.getFullYear(), base.getMonth() + 1);
};

/**
 * What a card has falling due next, or null when nothing is.
 *
 * A card with a bill entered is due what the bill still asks for, on the
 * bill's own date — the figure the Cards screen shows. Bills & dues used to
 * state everything the card owed, unbilled spends included, and came back
 * every month whether or not the bill was paid.
 *
 * A paid bill stays quiet only until its date passes. The server's "current
 * statement" is simply the newest one entered, so a card whose one bill was
 * paid months ago would otherwise never be due again; from then on, as for a
 * card with no bill at all, the due day and the ledger are the guide.
 * `credit_limit` is money the user does not have and is never an amount due.
 */
const cardDueFor = (
  account: Account,
  base: Date
): { date: Date; amount: number | null; fromBill: boolean } | null => {
  const statement = account.summary?.current_statement;
  const billDate = statement ? parseApiDate(statement.due_date) : null;
  if (statement && billDate) {
    const remaining = Number(statement.remaining_due ?? 0);
    if (remaining > 0) return { date: billDate, amount: remaining, fromBill: true };
    if (billDate >= base) return { date: billDate, amount: 0, fromBill: true };
  }
  const dueDate = nextCardDueDate(Number(account.due_day), base);
  if (!dueDate) return null;
  const outstanding = Number(account.summary?.outstanding ?? 0);
  return {
    date: dueDate,
    amount: Number.isFinite(outstanding) && outstanding > 0 ? outstanding : null,
    fromBill: false,
  };
};

export type BuildUpcomingDuesOptions = {
  subscriptions: Subscription[];
  accounts: Account[];
  refundables?: RefundableEntry[];
  today?: Date;
  /** How far ahead to look. Anything already overdue is listed regardless. */
  horizonDays?: number;
};

export const buildUpcomingDues = ({
  subscriptions,
  accounts,
  refundables = [],
  today = new Date(),
  horizonDays = 30,
}: BuildUpcomingDuesOptions): UpcomingDue[] => {
  const base = startOfDay(today);
  const dues: UpcomingDue[] = [];

  for (const subscription of subscriptions) {
    // Paused and cancelled subscriptions still carry a date the backend never
    // cleared. Listing them would put money in this total that is not leaving.
    if (subscription.status !== 'active') continue;
    const dueDate = parseApiDate(subscription.next_due_date);
    if (!dueDate) continue;

    const daysUntil = daysBetween(base, dueDate);
    if (daysUntil > horizonDays) continue;

    const amount = Number(subscription.amount ?? 0);
    const incoming = subscription.kind === 'income';
    dues.push({
      ...(incoming ? { incoming: true } : {}),
      ...(subscription.autopay && !incoming ? { autopay: true } : {}),
      key: `subscription-${subscription.id}`,
      kind: 'subscription',
      sourceID: subscription.id,
      title: subscription.name?.trim() || subscription.merchant?.trim() || 'Subscription',
      subtitle: incoming
        ? 'Coming in'
        : subscription.merchant?.trim() || subscription.category?.trim() || 'Recurring',
      amount: Number.isFinite(amount) && amount > 0 ? amount : null,
      dueDate: toApiDate(dueDate),
      daysUntil,
      state: stateFor(daysUntil),
    });
  }

  for (const account of accounts) {
    if (normalizeAccountType(account.type) !== 'credit_card') continue;
    const cardDue = cardDueFor(account, base);
    // A bill paid in full is not a due; it counts as paid in the month's figures.
    if (!cardDue || (cardDue.fromBill && cardDue.amount === 0)) continue;
    const daysUntil = daysBetween(base, cardDue.date);
    if (daysUntil > horizonDays) continue;
    dues.push({
      key: `card-${account.id}`,
      kind: 'card',
      sourceID: account.id,
      title: account.name,
      subtitle: cardDue.fromBill ? 'Card bill' : 'Card payment · no bill added',
      amount: cardDue.amount,
      dueDate: toApiDate(cardDue.date),
      daysUntil,
      state: stateFor(daysUntil),
    });
  }

  for (const entry of refundables) {
    if (entry.refund_status !== 'pending') continue;
    const dueDate = parseApiDate(entry.refund_expected_on);
    if (!dueDate) continue;
    const daysUntil = daysBetween(base, dueDate);
    if (daysUntil > horizonDays) continue;
    const amount = Number(entry.refundable_amount);
    dues.push({
      key: `refund-${entry.id}`,
      kind: 'refund',
      sourceID: Number(entry.id),
      title: entry.title?.trim() || entry.merchant?.trim() || 'Expected refund',
      subtitle: 'Expected back',
      amount: Number.isFinite(amount) && amount > 0 ? amount : null,
      dueDate: toApiDate(dueDate),
      daysUntil,
      state: stateFor(daysUntil),
    });
  }

  return dues.sort((a, b) =>
    a.daysUntil === b.daysUntil ? a.title.localeCompare(b.title) : a.daysUntil - b.daysUntil
  );
};

/** What the panel header states — only figures it can back. */
export const totalUpcomingAmount = (dues: UpcomingDue[]) =>
  dues.reduce((sum, due) => sum + (isIncomingDue(due) ? 0 : (due.amount ?? 0)), 0);

/** Money going out that is past its date. Late income is not owed money. */
export const isLateDue = (due: UpcomingDue) => due.state === 'overdue' && !due.incoming;

/** Money expected in — a refund or recurring income — not money going out. */
export const isIncomingDue = (due: UpcomingDue) => due.kind === 'refund' || due.incoming === true;

/**
 * The status words for a due: "Due today" going out; for money coming in,
 * "Expected back · Due today" on a refund and "Expected today" on income —
 * and a late salary is "3 days late", not "overdue", which reads as owed.
 */
export const dueStatusLabel = (due: UpcomingDue) => {
  if (due.kind === 'refund') return `Expected back · ${formatDueLabel(due)}`;
  if (!due.incoming) return formatDueLabel(due);
  if (due.daysUntil === 0) return 'Expected today';
  if (due.daysUntil === 1) return 'Expected tomorrow';
  if (due.daysUntil === -1) return '1 day late';
  if (due.daysUntil < 0) return `${Math.abs(due.daysUntil)} days late`;
  return formatDueLabel(due).replace(/^Due/, 'Expected');
};

export const formatDueLabel = (due: UpcomingDue) => {
  if (due.daysUntil === 0) return 'Due today';
  if (due.daysUntil === 1) return 'Due tomorrow';
  if (due.daysUntil === -1) return '1 day overdue';
  if (due.daysUntil < 0) return `${Math.abs(due.daysUntil)} days overdue`;
  if (due.daysUntil <= 7) return `Due in ${due.daysUntil} days`;
  const parsed = parseApiDate(due.dueDate);
  return parsed
    ? `Due ${parsed.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`
    : `Due in ${due.daysUntil} days`;
};

/* ------------------------------------------------------------------ *
 * Bills & dues, laid out
 *
 * A 30-day window holds every monthly payment, so the list above the
 * catalogue was the catalogue again: 39 rows on the 2 Dec device pass, 15 of
 * them repeats. The screen leads with what needs doing this week, folds the
 * rest into weeks, and says how the calendar month stands.
 * ------------------------------------------------------------------ */

/** How far ahead "this week" reaches. */
export const NEEDS_YOU_DAYS = 7;

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const addDays = (date: Date, days: number) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);

/** "10 – 16 Dec", "29 Dec – 4 Jan", or "16 Dec" for a single day. */
export const formatDayRange = (from: Date, to: Date) => {
  const end = `${to.getDate()} ${MONTHS_SHORT[to.getMonth()]}`;
  if (from.getTime() === to.getTime()) return end;
  return from.getMonth() === to.getMonth()
    ? `${from.getDate()} – ${end}`
    : `${from.getDate()} ${MONTHS_SHORT[from.getMonth()]} – ${end}`;
};

export type DueWeek = {
  key: string;
  /** The week's dates: "10 – 16 Dec". */
  label: string;
  dues: UpcomingDue[];
  total: number;
};

export type DueSections = {
  /** Going out, late or due within the week, and not on autopay. */
  needsYou: UpcomingDue[];
  /** Going out within the week by autopay: listed, but nothing to do. */
  autopay: UpcomingDue[];
  /** Going out after this week, a row per week. */
  later: DueWeek[];
  /** Refunds and recurring income, soonest first. */
  comingIn: UpcomingDue[];
};

/**
 * Sorts the dues into what the screen shows. A late autopay is in `needsYou`:
 * a payment the bank should have taken and did not is worth a look.
 */
export const sectionDues = (dues: UpcomingDue[], today: Date = new Date()): DueSections => {
  const base = startOfDay(today);
  const sections: DueSections = { needsYou: [], autopay: [], later: [], comingIn: [] };
  const weeks = new Map<number, UpcomingDue[]>();
  for (const due of dues) {
    if (isIncomingDue(due)) {
      sections.comingIn.push(due);
    } else if (due.daysUntil > NEEDS_YOU_DAYS) {
      const week = Math.floor((due.daysUntil - NEEDS_YOU_DAYS - 1) / 7);
      weeks.set(week, [...(weeks.get(week) ?? []), due]);
    } else if (due.autopay && due.daysUntil >= 0) {
      sections.autopay.push(due);
    } else {
      sections.needsYou.push(due);
    }
  }
  sections.later = [...weeks.keys()]
    .sort((a, b) => a - b)
    .map((week) => {
      const weekDues = weeks.get(week) ?? [];
      const from = addDays(base, NEEDS_YOU_DAYS + 1 + week * 7);
      return {
        key: `week-${week}`,
        label: formatDayRange(from, addDays(from, 6)),
        dues: weekDues,
        total: totalUpcomingAmount(weekDues),
      };
    });
  return sections;
};

export type DueMonth = {
  /** "December". */
  label: string;
  /** Still to go out by the month's last day, anything overdue included. */
  leftToPay: number;
  /** Recurring payments marked paid and card bills paid this month. */
  paid: number;
};

/**
 * How many of a payment's dates are still to be paid by `monthEnd`: the dates
 * inside this month, plus one for a payment already late when the month began.
 *
 * One, not every date missed: someone who stopped marking Netflix paid in
 * September owes this screen one overdue row, not four months of it.
 */
const countLeftThisMonth = (
  next: Date,
  monthStart: Date,
  monthEnd: Date,
  interval: Subscription['billing_interval']
) => {
  let count = next < monthStart ? 1 : 0;
  // Capped so a bad date cannot spin.
  for (let date = next, steps = 0; date <= monthEnd && steps < 400; steps += 1) {
    if (date >= monthStart) count += 1;
    date = addSubscriptionInterval(date, interval);
  }
  return count;
};

/**
 * How the calendar month stands: what is left to pay and what is paid.
 *
 * Two totals used to compete — "Due in the next 30 days" and "Committed each
 * month" — on different windows, and a paid item simply left the list, so the
 * screen never said a month was done. Money coming in is in neither figure.
 *
 * `paid` counts each recurring payment once when its last payment falls in
 * this month: the app holds the last date paid, not every date.
 */
export const summariseDueMonth = ({
  subscriptions,
  accounts,
  today = new Date(),
}: Pick<BuildUpcomingDuesOptions, 'subscriptions' | 'accounts' | 'today'>): DueMonth => {
  const base = startOfDay(today);
  const monthStart = new Date(base.getFullYear(), base.getMonth(), 1);
  const monthEnd = new Date(base.getFullYear(), base.getMonth() + 1, 0);
  let leftToPay = 0;
  let paid = 0;

  for (const subscription of subscriptions) {
    if (subscription.kind === 'income') continue;
    const amount = Number(subscription.amount ?? 0);
    if (!Number.isFinite(amount) || amount <= 0) continue;
    const lastPaid = parseApiDate(subscription.last_charged_date);
    if (lastPaid && lastPaid >= monthStart && lastPaid <= monthEnd) paid += amount;
    if (subscription.status !== 'active') continue;
    const total = subscription.total_instalments ?? 0;
    const remaining = total > 0 ? Math.max(0, total - (subscription.instalments_paid ?? 0)) : Infinity;
    const next = parseApiDate(subscription.next_due_date);
    if (!next) continue;
    leftToPay +=
      amount *
      Math.min(remaining, countLeftThisMonth(next, monthStart, monthEnd, subscription.billing_interval));
  }

  for (const account of accounts) {
    if (normalizeAccountType(account.type) !== 'credit_card') continue;
    // What went towards a bill that falls due this month, whether or not its
    // date has passed.
    const statement = account.summary?.current_statement;
    const billDate = statement ? parseApiDate(statement.due_date) : null;
    if (statement && billDate && billDate >= monthStart && billDate <= monthEnd) {
      paid += Math.max(0, Number(statement.paid_amount ?? 0));
    }
    const cardDue = cardDueFor(account, base);
    if (!cardDue || cardDue.date > monthEnd) continue;
    leftToPay += Math.max(0, cardDue.amount ?? 0);
  }

  return { label: MONTHS_LONG[base.getMonth()], leftToPay, paid };
};
