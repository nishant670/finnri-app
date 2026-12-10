import { create } from 'zustand';

import { readApiError } from './api-error';
import { formatMoney } from './money';
import { readFinding, type MoneyCheckFinding } from './money-check';
import { subscribeTransactionsChanged } from './transaction-events';
import { API_BASE_URL } from './transactions';

/**
 * Savings goals (B2). A goal is something the user is saving towards: a
 * target in rupees and a month to reach it by, or an amount to put aside each
 * month. Finnri never holds the money, so progress counts only what the user
 * logs as set aside for the goal (a transaction tagged Savings), instalments
 * of an investment linked to it, and what they already had. Money that was
 * merely not spent never counts.
 *
 * All of it is free: rules over the user's own rows.
 */

export type GoalKind =
  'trip' | 'emergency' | 'gadget' | 'vehicle' | 'home' | 'education' | 'wedding' | 'other';

export type GoalStatus = 'active' | 'paused' | 'achieved' | 'archived';
export type GoalState = 'on_track' | 'behind' | 'done' | 'paused';

export type GoalProgress = {
  saved: number;
  percent: number;
  remaining: number;
  /** `YYYY-MM`, the month these figures are for (India time). */
  month: string;
  /** This month's amount, fixed on the 1st. 0 once done or paused. */
  month_needed: number;
  month_set_aside: number;
  months_left: number | null;
  /** `YYYY-MM`: when a monthly-amount goal gets there at that pace. */
  finish_month: string | null;
  state: GoalState;
  behind_by: number;
};

export type Goal = {
  id: number;
  name: string;
  emoji: string;
  kind: GoalKind;
  target_amount: number;
  /** `YYYY-MM-DD`, the last day of the target month. */
  target_date: string | null;
  monthly_amount: number | null;
  starting_amount: number;
  status: GoalStatus;
  pinned: boolean;
  achieved_at: string | null;
  created_at?: string;
  progress: GoalProgress;
};

export type GoalMonth = { month: string; set_aside: number };
export type GoalInvestment = {
  id: number;
  name: string;
  amount: number;
  billing_interval: string;
  status: string;
};
/**
 * A pledge (B4b, P2): a category budget at the usual month less what the user
 * promised to cut, linked to a goal. The budget's alerts do the reminding.
 */
export type GoalPledge = {
  budget_id: number;
  category: string;
  pledge_amount: number;
  baseline: number;
  limit_amount: number;
  spent_this_month: number;
};

export type GoalDetail = {
  goal: Goal;
  months: GoalMonth[];
  investments: GoalInvestment[];
  pledges: GoalPledge[];
  /** Last closed month's leaks that concern this goal (B4b, P1), up to 5. */
  leaks: MoneyCheckFinding[];
};

export type GoalInput = {
  name: string;
  emoji?: string;
  kind?: GoalKind;
  target_amount: number;
  /** `YYYY-MM`. */
  target_date?: string | null;
  monthly_amount?: number | null;
  starting_amount?: number;
};

/** Mirrors the server's limit, so the form says so first. */
export const GOAL_NAME_MAX = 60;

/** The tag that marks a set-aside on the shared transaction form. */
export const SAVINGS_TAG = 'Savings';
export const SAVINGS_CATEGORY = 'Savings';

export const GOAL_KINDS: { kind: GoalKind; label: string; emoji: string }[] = [
  { kind: 'trip', label: 'Trip', emoji: '🏖️' },
  { kind: 'emergency', label: 'Emergency fund', emoji: '🛟' },
  { kind: 'gadget', label: 'Gadget', emoji: '📱' },
  { kind: 'vehicle', label: 'Vehicle', emoji: '🛵' },
  { kind: 'home', label: 'Home', emoji: '🏠' },
  { kind: 'education', label: 'Education', emoji: '🎓' },
  { kind: 'wedding', label: 'Wedding', emoji: '💍' },
  { kind: 'other', label: 'Something else', emoji: '🎯' },
];

export const goalKindEmoji = (kind: GoalKind) =>
  GOAL_KINDS.find((item) => item.kind === kind)?.emoji ?? '🎯';

/**
 * The starter chips on an empty Goals list. Each fills the form; the user
 * still picks the amount.
 */
export const GOAL_STARTERS: { kind: GoalKind; name: string }[] = [
  { kind: 'trip', name: 'Trip' },
  { kind: 'emergency', name: 'Emergency fund' },
  { kind: 'gadget', name: 'New phone' },
];

const authHeaders = (token: string) => ({
  Authorization: `Bearer ${token}`,
  'Content-Type': 'application/json',
});

const toNumber = (value: unknown) => {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

const toNullableNumber = (value: unknown) => (value == null ? null : toNumber(value));
const toText = (value: unknown) => (typeof value === 'string' ? value : '');

const KINDS = new Set<string>(GOAL_KINDS.map((item) => item.kind));
const STATUSES = new Set<string>(['active', 'paused', 'achieved', 'archived']);
const STATES = new Set<string>(['on_track', 'behind', 'done', 'paused']);

const readProgress = (raw: Record<string, unknown> | undefined): GoalProgress => ({
  saved: toNumber(raw?.saved),
  percent: Math.max(0, Math.min(100, Math.floor(toNumber(raw?.percent)))),
  remaining: toNumber(raw?.remaining),
  month: toText(raw?.month),
  month_needed: toNumber(raw?.month_needed),
  month_set_aside: toNumber(raw?.month_set_aside),
  months_left: toNullableNumber(raw?.months_left),
  finish_month: typeof raw?.finish_month === 'string' ? raw.finish_month : null,
  state: STATES.has(String(raw?.state)) ? (raw?.state as GoalState) : 'on_track',
  behind_by: toNumber(raw?.behind_by),
});

export const readGoal = (raw: Record<string, unknown>): Goal => ({
  id: toNumber(raw.id),
  name: toText(raw.name),
  emoji: toText(raw.emoji),
  kind: KINDS.has(String(raw.kind)) ? (raw.kind as GoalKind) : 'other',
  target_amount: toNumber(raw.target_amount),
  target_date:
    typeof raw.target_date === 'string' && raw.target_date.length >= 10
      ? raw.target_date.slice(0, 10)
      : null,
  monthly_amount: toNullableNumber(raw.monthly_amount),
  starting_amount: toNumber(raw.starting_amount),
  status: STATUSES.has(String(raw.status)) ? (raw.status as GoalStatus) : 'active',
  pinned: raw.pinned === true,
  achieved_at: typeof raw.achieved_at === 'string' ? raw.achieved_at : null,
  created_at: typeof raw.created_at === 'string' ? raw.created_at : undefined,
  progress: readProgress(raw.progress as Record<string, unknown> | undefined),
});

export const fetchGoals = async (token: string): Promise<Goal[]> => {
  const response = await fetch(`${API_BASE_URL}/v1/goals`, { headers: authHeaders(token) });
  if (!response.ok) throw await readApiError(response, 'Unable to load your goals.');
  const payload = (await response.json()) as { goals?: unknown } | null;
  return Array.isArray(payload?.goals)
    ? payload.goals.map((row) => readGoal((row ?? {}) as Record<string, unknown>))
    : [];
};

export const fetchGoal = async (token: string, id: number): Promise<GoalDetail> => {
  const response = await fetch(`${API_BASE_URL}/v1/goals/${id}`, { headers: authHeaders(token) });
  if (!response.ok) throw await readApiError(response, 'Unable to load this goal.');
  const body = ((await response.json()) ?? {}) as Record<string, unknown>;
  const months = Array.isArray(body.months) ? body.months : [];
  const investments = Array.isArray(body.investments) ? body.investments : [];
  return {
    goal: readGoal((body.goal ?? {}) as Record<string, unknown>),
    months: months.map((row) => {
      const value = (row ?? {}) as Record<string, unknown>;
      return { month: toText(value.month), set_aside: toNumber(value.set_aside) };
    }),
    investments: investments.map((row) => {
      const value = (row ?? {}) as Record<string, unknown>;
      return {
        id: toNumber(value.id),
        name: toText(value.name),
        amount: toNumber(value.amount),
        billing_interval: toText(value.billing_interval),
        status: toText(value.status),
      };
    }),
    pledges: (Array.isArray(body.pledges) ? body.pledges : []).map((row) => {
      const value = (row ?? {}) as Record<string, unknown>;
      return {
        budget_id: toNumber(value.budget_id),
        category: toText(value.category),
        pledge_amount: toNumber(value.pledge_amount),
        baseline: toNumber(value.baseline),
        limit_amount: toNumber(value.limit_amount),
        spent_this_month: toNumber(value.spent_this_month),
      };
    }),
    leaks: (Array.isArray(body.leaks) ? body.leaks : [])
      .map((row) => readFinding((row ?? {}) as Record<string, unknown>))
      .filter((row): row is MoneyCheckFinding => row !== null),
  };
};

/**
 * Pledge to cut a category by `pledge_amount` a month for a goal: the server
 * creates or lowers that category's monthly budget.
 */
export const createPledge = async (
  token: string,
  goalId: number,
  /** `usual`: the usual month shown with the leak, so the budget matches what the user saw. */
  input: { category: string; pledge_amount: number; usual?: number }
): Promise<void> => {
  const response = await fetch(`${API_BASE_URL}/v1/goals/${goalId}/pledges`, {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(input),
  });
  if (!response.ok) throw await readApiError(response, 'Unable to make this pledge.');
};

/** Stops a pledge; the budget stays unless `keepBudget` is false. */
export const deletePledge = async (
  token: string,
  goalId: number,
  budgetId: number,
  keepBudget: boolean
): Promise<void> => {
  const response = await fetch(
    `${API_BASE_URL}/v1/goals/${goalId}/pledges/${budgetId}?keep_budget=${keepBudget ? 'true' : 'false'}`,
    { method: 'DELETE', headers: authHeaders(token) }
  );
  if (!response.ok) throw await readApiError(response, 'Unable to stop this pledge.');
};

const sendGoal = async (
  token: string,
  path: string,
  method: 'POST' | 'PUT' | 'PATCH',
  body: unknown,
  fallback: string
): Promise<Goal> => {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method,
    headers: authHeaders(token),
    body: JSON.stringify(body),
  });
  if (!response.ok) throw await readApiError(response, fallback);
  return readGoal(((await response.json()) ?? {}) as Record<string, unknown>);
};

export const createGoal = (token: string, input: GoalInput) =>
  sendGoal(token, '/v1/goals', 'POST', input, 'Unable to create this goal.');

export const updateGoal = (token: string, id: number, input: GoalInput) =>
  sendGoal(token, `/v1/goals/${id}`, 'PUT', input, 'Unable to save this goal.');

export const patchGoal = (
  token: string,
  id: number,
  change: { status?: GoalStatus; pinned?: boolean }
) => sendGoal(token, `/v1/goals/${id}`, 'PATCH', change, 'Unable to change this goal.');

export const deleteGoal = async (token: string, id: number): Promise<void> => {
  const response = await fetch(`${API_BASE_URL}/v1/goals/${id}`, {
    method: 'DELETE',
    headers: authHeaders(token),
  });
  if (!response.ok) throw await readApiError(response, 'Unable to delete this goal.');
};

/** The goal's name with its emoji, for pills and pickers. */
export const goalLabel = (goal: Pick<Goal, 'name' | 'emoji'>) =>
  goal.emoji ? `${goal.emoji} ${goal.name}` : goal.name;

/** "Dec 2027" from `YYYY-MM` or `YYYY-MM-DD`. */
export const goalMonthLabel = (value: string | null | undefined) => {
  if (!value || value.length < 7) return '';
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  if (!year || !month) return '';
  return new Date(year, month - 1, 15).toLocaleDateString('en-IN', {
    month: 'short',
    year: 'numeric',
  });
};

/** `YYYY-MM` of a date in the user's calendar. */
export const monthKey = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;

/**
 * Months from this month to the target month, both included, as the server
 * counts them. Used to show the monthly amount live while the form is typed.
 */
export const monthsUntil = (targetMonth: string, today: Date) => {
  const year = Number(targetMonth.slice(0, 4));
  const month = Number(targetMonth.slice(5, 7));
  if (!year || !month) return 0;
  return year * 12 + (month - 1) - (today.getFullYear() * 12 + today.getMonth()) + 1;
};

/**
 * The plan line the create form shows as the user types:
 * "₹3,00,000 by Dec 2027 = ₹25,000 a month", or for a monthly goal
 * "₹5,000 a month gets you there by Nov 2027". Null until it adds up.
 */
export const describeGoalPlan = (
  input: { target: number; saved: number; targetMonth: string | null; monthly: number | null },
  today: Date
): string | null => {
  const left = input.target - input.saved;
  if (!(input.target > 0)) return null;
  if (left <= 0) return 'You already have all of it.';
  if (input.targetMonth) {
    // A month already past asks for everything now, as the server counts it.
    const months = Math.max(1, monthsUntil(input.targetMonth, today));
    const perMonth = Math.ceil(left / months);
    return `${formatMoney(input.target)} by ${goalMonthLabel(input.targetMonth)} = ${formatMoney(perMonth)} a month`;
  }
  if (input.monthly && input.monthly > 0) {
    const months = Math.ceil(left / input.monthly);
    const finish = new Date(today.getFullYear(), today.getMonth() + months - 1, 15);
    return `${formatMoney(input.monthly)} a month gets you there by ${goalMonthLabel(monthKey(finish))}`;
  }
  return null;
};

/** The short status word a goal row shows. */
export const goalStateLabel = (goal: Goal): string => {
  if (goal.status === 'archived') return 'Archived';
  switch (goal.progress.state) {
    case 'done':
      return 'Done';
    case 'paused':
      return 'Paused';
    case 'behind':
      return 'Behind';
    default:
      return 'On track';
  }
};

/**
 * This month in one line: "₹8,000 of ₹25,000 this month", or what is left
 * when the month is done, or the finish when the goal is.
 */
export const goalMonthLine = (goal: Goal): string => {
  const { progress } = goal;
  if (progress.state === 'done') {
    return `${formatMoney(progress.saved)} set aside. Goal reached.`;
  }
  if (progress.state === 'paused') {
    return `${formatMoney(progress.saved)} of ${formatMoney(goal.target_amount)} so far`;
  }
  const setAside = Math.max(0, progress.month_set_aside);
  if (progress.month_needed > 0 && setAside >= progress.month_needed) {
    return `This month’s ${formatMoney(progress.month_needed)} is set aside`;
  }
  return `${formatMoney(setAside)} of ${formatMoney(progress.month_needed)} this month`;
};

/** What is still to set aside this month, for the "Set aside" prefill. */
export const monthAmountLeft = (goal: Goal) =>
  Math.max(0, goal.progress.month_needed - Math.max(0, goal.progress.month_set_aside));

/** The milestones celebrated once each: 25, 50, 75 and 100%. */
export const GOAL_MILESTONES = [25, 50, 75, 100] as const;

/**
 * The highest milestone crossed between two percents, or null. Going down
 * (a take-out) never celebrates.
 */
export const crossedMilestone = (before: number, after: number): number | null => {
  let crossed: number | null = null;
  for (const milestone of GOAL_MILESTONES) {
    if (before < milestone && after >= milestone) crossed = milestone;
  }
  return crossed;
};

export const milestoneMessage = (goal: Pick<Goal, 'name' | 'emoji'>, milestone: number) =>
  milestone >= 100
    ? {
        title: `${goalLabel(goal)}: done!`,
        message: 'You’ve set aside the whole amount. Based on what you logged.',
      }
    : {
        title: `${milestone}% of the way`,
        message: `You’re ${milestone}% of the way to ${goal.name}. Based on what you logged.`,
      };

/** Only active and paused goals can take a set-aside. */
export const goalAcceptsSetAside = (goal: Goal) =>
  goal.status === 'active' || goal.status === 'paused';

type GoalsState = {
  goals: Goal[];
  /** Whose list this is, so the next account to sign in does not see it. */
  loadedFor: string | null;
  loadedAt: number;
  load: (token: string, options?: { force?: boolean }) => Promise<void>;
  invalidate: () => void;
  replace: (goal: Goal) => void;
  drop: (id: number) => void;
  reset: () => void;
};

const GOALS_FRESH_MS = 60_000;

/** Bumped by every invalidate, so a fetch that started before it cannot mark the list fresh. */
let generation = 0;
let inFlight: { token: string; generation: number; promise: Promise<Goal[]> } | null = null;

/**
 * The user's goals, for Home's pinned strip, the Money tab, the form's Goal
 * picker and the recurring form. Progress moves with every transaction, so
 * any transaction change marks the list stale.
 */
export const useGoals = create<GoalsState>()((set, get) => ({
  goals: [],
  loadedFor: null,
  loadedAt: 0,

  load: async (token, options) => {
    if (get().loadedFor !== token) {
      inFlight = null;
      set({ goals: [], loadedFor: token, loadedAt: 0 });
    } else if (!options?.force && Date.now() - get().loadedAt < GOALS_FRESH_MS) {
      return;
    }
    // One request at a time per generation: Home's strip and the Money tab
    // both ask on focus.
    if (inFlight && inFlight.token === token && inFlight.generation === generation) {
      try {
        await inFlight.promise;
      } catch (error) {
        if (options?.force) throw error;
      }
      return;
    }
    const startedAt = generation;
    const promise = fetchGoals(token);
    inFlight = { token, generation: startedAt, promise };
    try {
      const goals = await promise;
      // A save that landed while this was in flight made it stale already:
      // show these figures and read the list once more.
      if (get().loadedFor === token) {
        const fresh = startedAt === generation;
        set({ goals, loadedAt: fresh ? Date.now() : 0 });
        if (!fresh) void get().load(token);
      }
    } catch (error) {
      if (options?.force) throw error;
    } finally {
      if (inFlight?.promise === promise) inFlight = null;
    }
  },

  invalidate: () => {
    generation += 1;
    set({ loadedAt: 0 });
  },

  replace: (goal) =>
    set((state) => {
      // Pinning one unpins the others.
      const goals = state.goals.map((existing) =>
        existing.id === goal.id ? goal : goal.pinned ? { ...existing, pinned: false } : existing
      );
      return {
        goals: goals.some((existing) => existing.id === goal.id) ? goals : [goal, ...goals],
      };
    }),

  drop: (id) => set((state) => ({ goals: state.goals.filter((goal) => goal.id !== id) })),

  reset: () => {
    inFlight = null;
    set({ goals: [], loadedFor: null, loadedAt: 0 });
  },
}));

/** The goal Home shows: the pinned one that is not archived. */
export const pinnedGoal = (goals: Goal[]) =>
  goals.find((goal) => goal.pinned && goal.status !== 'archived') ?? null;

subscribeTransactionsChanged(() => useGoals.getState().invalidate());
