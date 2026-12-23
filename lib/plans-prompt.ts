import AsyncStorage from '@react-native-async-storage/async-storage';

import type { AIUsageList, BillingStatus } from './billing';

/**
 * When Home may show the plans pop-up.
 *
 * The pop-up sells, so its timing decides whether it reads as help or as
 * nagging. The owner's gentler rules (17 Dec 2026, timing widened 23 Dec):
 *
 * - Never to guests: they cannot buy (checkout needs an account), and the
 *   credit card on Home already asks them to sign in.
 * - Only right after an entry made with AI (voice, typed, a bill scan) was
 *   saved. Someone who logs by hand has no use for a pass.
 * - Only when credits are relevant: nearly gone; or, once they have used AI on
 *   three different days, half gone or about to end with the free month.
 * - Never in the first three days, and never in a session where anything else
 *   has already interrupted (`lib/session-popups`).
 * - At most once a session, and after each dismissal it waits longer: 3 days,
 *   then 6, 12, capped at 3 weeks.
 */

export type PlansPromptReason = 'low_credits' | 'free_ending' | 'half_used';

/**
 * Why the sheet is open when the user ran into a wall — an AI request refused
 * for credits — rather than Home picking a quiet moment. These are asked for,
 * in effect, so they skip the cool-down and do not count towards it.
 */
export type BlockedAIReason = 'out_of_credits' | 'daily_limit';

export type PlansSheetReason = PlansPromptReason | BlockedAIReason;

export type PlansPromptMemory = {
  lastShownAt?: number;
  dismissals: number;
};

/** Under this many credits, the next voice capture or two may not go through. */
export const LOW_CREDITS = 25;

/** AI used on this many different days is a habit a pass would serve. */
const MIN_AI_DAYS = 3;

const DAY = 24 * 60 * 60 * 1000;
const SETTLING_IN = 3 * DAY;
const FREE_ENDING_WITHIN = 7 * DAY;
const BASE_COOLDOWN = 3 * DAY;
const MAX_COOLDOWN = 21 * DAY;

const hasPaidPlan = (status: BillingStatus) =>
  status.subscription_status === 'active' || status.subscription_status === 'cancelled';

/** The free month every account starts with. The server lists it only while it runs. */
const freeGrant = (status: BillingStatus) =>
  (status.credits.grants ?? []).find((grant) => grant.source === 'free_trial') ?? null;

/**
 * The free credits are granted at sign-up, so a grant under three days old is
 * a new account. No running grant means the first month is over.
 */
const isSettlingIn = (status: BillingStatus, now: number) => {
  const since = Date.parse(freeGrant(status)?.valid_from ?? '');
  return Number.isFinite(since) && now - since < SETTLING_IN;
};

export const plansPromptReason = (
  status: BillingStatus,
  now = Date.now()
): PlansPromptReason | null => {
  const left = status.credits.total_credits_remaining;
  if (left < LOW_CREDITS) return 'low_credits';
  // A pass with credits on it needs nothing sold on top.
  if (hasPaidPlan(status)) return null;
  const freeEnds = Date.parse(freeGrant(status)?.expires_at ?? '');
  if (Number.isFinite(freeEnds) && freeEnds > now && freeEnds - now <= FREE_ENDING_WITHIN) {
    return 'free_ending';
  }
  const granted = (status.credits.grants ?? []).reduce((sum, grant) => sum + grant.credits_granted, 0);
  return granted > 0 && left < granted / 2 ? 'half_used' : null;
};

/** What the person has done with AI lately, from their usage history. */
export type AIUse = {
  /** Different days AI was used on, as far back as the page read goes. */
  days: number;
  /** Credits spent in the last seven days; null when the page didn't reach back that far. */
  creditsThisWeek: number | null;
};

export const summarizeAIUse = (usage: AIUsageList, now = Date.now()): AIUse => {
  const weekAgo = now - 7 * DAY;
  // A read that failed was refunded: no credits, and nothing they got from AI.
  const paid = usage.events.filter((event) => event.final_credits > 0);
  const oldest = usage.events[usage.events.length - 1];
  const reachesBack =
    usage.events.length >= usage.total || (oldest && Date.parse(oldest.started_at) < weekAgo);
  return {
    days: new Set(paid.map((event) => new Date(event.started_at).toDateString())).size,
    creditsThisWeek: reachesBack
      ? paid
          .filter((event) => Date.parse(event.started_at) >= weekAgo)
          .reduce((sum, event) => sum + event.final_credits, 0)
      : null,
  };
};

/** How long to leave it after a showing that was dismissed this many times in all. */
export const plansPromptCooldown = (dismissals: number) =>
  Math.min(MAX_COOLDOWN, BASE_COOLDOWN * 2 ** Math.max(0, dismissals - 1));

export const isPlansPromptCoolingDown = (memory: PlansPromptMemory, now: number) =>
  memory.lastShownAt != null && now - memory.lastShownAt < plansPromptCooldown(memory.dismissals);

export const shouldShowPlansPrompt = ({
  status,
  isGuest,
  interrupted,
  use,
  memory,
  now,
}: {
  status: BillingStatus | null;
  isGuest: boolean;
  /** Something has already popped up this session. */
  interrupted: boolean;
  /** Null when the history could not be read: only nearly-gone credits speak for themselves. */
  use: AIUse | null;
  memory: PlansPromptMemory;
  now: number;
}): PlansPromptReason | null => {
  if (!status || isGuest || interrupted) return null;
  if (isSettlingIn(status, now) || isPlansPromptCoolingDown(memory, now)) return null;
  const reason = plansPromptReason(status, now);
  if (!reason || (reason !== 'low_credits' && (use?.days ?? 0) < MIN_AI_DAYS)) return null;
  return reason;
};

const MEMORY_KEY = 'finnri_plans_prompt_memory';

export const readPlansPromptMemory = async (): Promise<PlansPromptMemory> => {
  try {
    const raw = await AsyncStorage.getItem(MEMORY_KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<PlansPromptMemory>) : {};
    return {
      lastShownAt: typeof parsed.lastShownAt === 'number' ? parsed.lastShownAt : undefined,
      dismissals: typeof parsed.dismissals === 'number' ? parsed.dismissals : 0,
    };
  } catch {
    return { dismissals: 0 };
  }
};

/** Records a showing; a dismissal also lengthens the next wait. */
export const recordPlansPrompt = async (
  outcome: 'shown' | 'dismissed' | 'chose_plan',
  now = Date.now()
) => {
  try {
    const memory = await readPlansPromptMemory();
    const next: PlansPromptMemory = {
      lastShownAt: now,
      dismissals:
        outcome === 'dismissed'
          ? memory.dismissals + 1
          : outcome === 'chose_plan'
            ? 0
            : memory.dismissals,
    };
    await AsyncStorage.setItem(MEMORY_KEY, JSON.stringify(next));
  } catch {
    // A pop-up's memory must never break Home.
  }
};
