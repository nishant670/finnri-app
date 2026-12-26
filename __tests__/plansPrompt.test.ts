import { planOffer, type AIUsageEvent, type BillingPlan, type BillingStatus } from '@/lib/billing';
import { plansPromptCooldown, shouldShowPlansPrompt, summarizeAIUse } from '@/lib/plans-prompt';

const DAY = 24 * 60 * 60 * 1000;
const now = Date.UTC(2026, 9, 6, 10);

const iso = (at: number) => new Date(at).toISOString();

/** An account `age` days into its free month, with `credits` of its 1,000 left. */
const status = (
  overrides: Partial<BillingStatus> = {},
  { credits = 900, age = 10 }: { credits?: number; age?: number } = {}
): BillingStatus => ({
  subscription_status: 'free',
  credits: {
    total_credits_remaining: credits,
    daily_limit: 50,
    daily_credits_used: 0,
    daily_credits_remaining: 50,
    reset_at: '',
    grants:
      age < 30
        ? [
            {
              id: 1,
              source: 'free_trial',
              credits_granted: 1000,
              credits_remaining: credits,
              valid_from: iso(now - age * DAY),
              expires_at: iso(now + (30 - age) * DAY),
            },
          ]
        : [],
  },
  lifetime_eligibility: { eligible: false, paid_months_completed: 0, required_paid_months: 3 },
  ...overrides,
});

const habit = { days: 3, creditsThisWeek: 38 };

const decide = (input: Partial<Parameters<typeof shouldShowPlansPrompt>[0]> = {}) =>
  shouldShowPlansPrompt({
    status: status(),
    isGuest: false,
    interrupted: false,
    use: habit,
    memory: { dismissals: 0 },
    now,
    ...input,
  });

describe('shouldShowPlansPrompt', () => {
  it('has nothing to say just because there is no plan', () => {
    expect(decide()).toBeNull();
  });

  it('speaks once half the free credits are gone, to someone who uses AI', () => {
    expect(decide({ status: status({}, { credits: 499 }) })).toBe('half_used');
    expect(decide({ status: status({}, { credits: 500 }) })).toBeNull();
    expect(decide({ status: status({}, { credits: 499 }), use: { days: 2, creditsThisWeek: 38 } })).toBeNull();
    // Usage that could not be read is not a habit.
    expect(decide({ status: status({}, { credits: 499 }), use: null })).toBeNull();
  });

  it('speaks in the last seven days of the free month', () => {
    expect(decide({ status: status({}, { age: 23 }) })).toBe('free_ending');
    expect(decide({ status: status({}, { age: 22 }) })).toBeNull();
    expect(decide({ status: status({}, { age: 25 }), use: { days: 1, creditsThisWeek: 5 } })).toBeNull();
  });

  it('leads with low credits when they are nearly gone, even on a paid plan', () => {
    const low = status({ subscription_status: 'active' }, { credits: 24, age: 60 });
    expect(decide({ status: low })).toBe('low_credits');
    expect(decide({ status: low, use: null })).toBe('low_credits');
    expect(decide({ status: status({}, { credits: 25, age: 60 }) })).toBeNull();
  });

  it('does not count a used-up day as running low', () => {
    const base = status();
    const spentToday = { ...base, credits: { ...base.credits, daily_credits_remaining: 0 } };
    expect(decide({ status: spentToday })).toBeNull();
  });

  it('leaves a paying user with credits alone, and never shows to guests', () => {
    expect(decide({ status: status({ subscription_status: 'active' }, { credits: 300, age: 25 }) })).toBeNull();
    expect(decide({ status: status({}, { credits: 10 }), isGuest: true })).toBeNull();
    expect(decide({ status: null })).toBeNull();
  });

  it('never shows in the first three days, however low the credits', () => {
    expect(decide({ status: status({}, { credits: 10, age: 2 }) })).toBeNull();
    expect(decide({ status: status({}, { credits: 10, age: 3 }) })).toBe('low_credits');
  });

  it('never follows another pop-up in the same session', () => {
    expect(decide({ status: status({}, { credits: 10 }), interrupted: true })).toBeNull();
  });

  it('waits 3 days after the first dismissal, then 6, 12 and at most 21', () => {
    expect([1, 2, 3, 4, 10].map((times) => plansPromptCooldown(times) / DAY)).toEqual([3, 6, 12, 21, 21]);
    const low = status({}, { credits: 10 });
    const memory = { lastShownAt: now - 4 * DAY, dismissals: 2 };
    expect(decide({ status: low, memory })).toBeNull();
    expect(decide({ status: low, memory: { ...memory, dismissals: 1 } })).toBe('low_credits');
  });
});

describe('summarizeAIUse', () => {
  const event = (daysAgo: number, credits = 5) =>
    ({ started_at: iso(now - daysAgo * DAY), final_credits: credits }) as AIUsageEvent;
  const page = (events: AIUsageEvent[], total = events.length) => ({ events, total, page: 1, page_size: 100 });

  it('counts different days and the last week, leaving refunded reads out', () => {
    expect(summarizeAIUse(page([event(0), event(0), event(1), event(2, 0), event(9)]), now)).toEqual({
      days: 3,
      creditsThisWeek: 15,
    });
  });

  it('gives no weekly number when the page does not reach back a week', () => {
    expect(summarizeAIUse(page([event(0), event(1)], 300), now).creditsThisWeek).toBeNull();
    expect(summarizeAIUse(page([event(0), event(8)], 300), now).creditsThisWeek).toBe(5);
  });
});

describe('planOffer', () => {
  const plan = {
    code: 'monthly',
    offer: {
      code: 'launch_75',
      label: 'Launch offer',
      percent_off: 75,
      price_minor: 3700,
      original_price_minor: 14900,
      ends_at: '2027-01-01T00:00:00Z',
    },
  } as BillingPlan;

  it('applies while the user is still eligible', () => {
    const live = status({
      launch_offer: {
        active: true,
        eligible: true,
        code: 'launch_75',
        label: 'Launch offer',
        percent_off: 75,
      },
    });
    expect(planOffer(plan, live)?.price_minor).toBe(3700);
    expect(planOffer(plan)?.price_minor).toBe(3700);
  });

  it('is gone once used or sold out', () => {
    const used = status({
      launch_offer: {
        active: true,
        eligible: false,
        code: 'launch_75',
        label: 'Launch offer',
        percent_off: 75,
      },
    });
    expect(planOffer(plan, used)).toBeNull();
    expect(planOffer(plan, status())).toBeNull();
  });
});
