import type { DashboardRecurringCandidate, DashboardResponse, InsightCard } from './insights';
import { getNeedsReview } from './insight-summary';
import { formatMoney } from './money';
import { amountWorthChecking, findingsLine, monthName, type MoneyCheck } from './money-check';

/**
 * "What stands out" on Insights: the one list to look at (cleaner screens, C7).
 *
 * The money check, budgets at risk, entries to fix and suspected subscriptions
 * each had a card of their own down the page. They are rows here now, one line
 * each, and open the screen where the thing is done.
 */
export type StandsOutRow =
  | { kind: 'money_check'; key: string; month: string; clear: boolean; title: string; body: string }
  | {
      kind: 'budget';
      key: string;
      budget: DashboardResponse['budget_statuses'][number];
      title: string;
      body: string;
    }
  | { kind: 'review'; key: string; title: string; body: string }
  | { kind: 'recurring'; key: string; title: string; body: string }
  | { kind: 'insight'; key: string; card: InsightCard; title: string; body: string };

/** Rows before "All". */
export const STANDS_OUT_ROWS = 3;

/** The API stops counting entries to review here (`dashboardReviewItems`). */
const REVIEW_CAP = 10;

const days = (count: number) => `${count} day${count === 1 ? '' : 's'} left`;

const moneyCheckRow = (check: MoneyCheck): StandsOutRow => {
  const clear = check.findings.length === 0;
  const atStake = amountWorthChecking(check.findings);
  return {
    kind: 'money_check',
    key: 'money-check',
    month: check.month,
    clear,
    title: `${monthName(check.month)} money check`,
    body: [findingsLine(check), atStake > 0 ? `${formatMoney(atStake)} worth checking` : null]
      .filter(Boolean)
      .join(' · '),
  };
};

const budgetRow = (budget: DashboardResponse['budget_statuses'][number]): StandsOutRow => {
  const label = budget.category || budget.name;
  return {
    kind: 'budget',
    key: `budget-${budget.budget_id}`,
    budget,
    title:
      budget.status === 'exceeded'
        ? `${label} budget is over its limit`
        : // Rounded down: 99.6% used is not yet all of it.
          `${label} budget is ${Math.floor(budget.percentage)}% used`,
    body: `${formatMoney(budget.spent_amount)} of ${formatMoney(budget.limit_amount)} · ${days(budget.days_left)}`,
  };
};

const reviewRow = (items: ReturnType<typeof getNeedsReview>): StandsOutRow => {
  const lacksCategory = items.filter((entry) => {
    const category = String(entry.category ?? '').trim().toLowerCase();
    return !category || category === 'uncategorized';
  }).length;
  const lacksAccount = items.filter((entry) => !entry.account_id).length;
  const what =
    lacksCategory && lacksAccount
      ? 'a category or account'
      : lacksAccount
        ? 'an account'
        : 'a category';
  const count = items.length >= REVIEW_CAP ? `${REVIEW_CAP}+` : String(items.length);
  return {
    kind: 'review',
    key: 'review',
    title: `${count} ${items.length === 1 ? 'entry needs' : 'entries need'} ${what}`,
    body: `Fix ${items.length === 1 ? 'it' : 'them'} so these figures stay right`,
  };
};

const recurringRow = (candidates: DashboardRecurringCandidate[]): StandsOutRow => {
  const [first] = candidates;
  const name = first.label || first.merchant;
  const every = first.interval_guess === 'weekly' ? 'week' : 'month';
  return {
    kind: 'recurring',
    key: 'recurring',
    title:
      candidates.length === 1
        ? `${name} looks like a ${every}ly payment`
        : `${candidates.length} payments look recurring`,
    body:
      candidates.length === 1
        ? `About ${formatMoney(first.average_amount)} a ${every} · track it or say no`
        : `${candidates
            .slice(0, 2)
            .map((candidate) => candidate.label || candidate.merchant)
            .join(', ')}${candidates.length > 2 ? ` and ${candidates.length - 2} more` : ''}`,
  };
};

/**
 * Every row, the ones to act on first. What Finnri noticed about the spending
 * always has one of the first three (owner, 23 Dec 2026): a busy month of
 * to-dos must not turn this into a chore list. A clear money check goes last:
 * good news, and nothing to do.
 */
export const buildStandsOut = (
  dashboard: DashboardResponse,
  check: MoneyCheck | null,
  /** False on an account too new for patterns: only what needs fixing shows. */
  withPatterns = true
): StandsOutRow[] => {
  const review = getNeedsReview(dashboard);
  const reviewRows = review.length > 0 ? [reviewRow(review)] : [];
  if (!withPatterns) return reviewRows;

  const budgets = (dashboard.budget_statuses ?? []).filter((budget) => budget.status !== 'safe');
  const candidates = dashboard.recurring_candidates ?? [];
  const checkRow = check ? moneyCheckRow(check) : null;
  const checkIsClear = check?.findings.length === 0;

  const todos: StandsOutRow[] = [
    ...budgets.filter((budget) => budget.status === 'exceeded').map(budgetRow),
    ...(checkRow && !checkIsClear ? [checkRow] : []),
    ...budgets.filter((budget) => budget.status !== 'exceeded').map(budgetRow),
    ...reviewRows,
    ...(candidates.length > 0 ? [recurringRow(candidates)] : []),
  ];
  const insights: StandsOutRow[] = [...(dashboard.insights ?? [])]
    // Each of these is a row of its own above, with its own numbers.
    .filter(
      (card) =>
        card.kind !== 'recurring_candidate' &&
        !(budgets.length > 0 && (card.kind === 'budget_watch' || card.kind === 'budget_exceeded'))
    )
    .sort((a, b) => Number(b.severity === 'warning') - Number(a.severity === 'warning'))
    .map((card, index) => ({
      kind: 'insight',
      key: `insight-${card.kind}-${index}`,
      card,
      title: card.title,
      body: card.body,
    }));

  const lead = STANDS_OUT_ROWS - 1;
  return [
    ...todos.slice(0, lead),
    ...insights.slice(0, 1),
    ...todos.slice(lead),
    ...insights.slice(1),
    ...(checkRow && checkIsClear ? [checkRow] : []),
  ];
};
