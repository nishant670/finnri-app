import { fireEvent, render, waitFor } from '@testing-library/react-native';

import { PledgeSheet } from '@/components/goals/PledgeSheet';
import { useAuthStore } from '@/hooks/use-auth-store';
import { fetchGoal, readGoal, useGoals } from '@/lib/goals';
import { goalShareLine, readMoneyCheck } from '@/lib/money-check';

/** B4b goal leaks: ../docs/savings-goals/PLAN_2026-11-25.md, decisions P1–P4. */

jest.mock('@/lib/haptics', () => ({
  haptics: { select: jest.fn(), light: jest.fn(), saved: jest.fn() },
}));

const creep = {
  key: 'creep:food delivery:2026-11',
  kind: 'category_creep',
  severity: 'warning',
  title: 'Food delivery ₹4,200 in November',
  body: '₹1,500 above your usual ₹2,700.',
  why: 'Based on what you logged.',
  amount: 1500,
  entry_ids: [],
  action: {
    type: 'pledge',
    category: 'Food delivery',
    usual: 2700,
    this_month: 4200,
    suggested_amount: 1500,
    goal_id: 12,
    goal_name: 'Goa trip',
  },
  goal_share: { goal_id: 12, goal_name: 'Goa trip', percent: 6 },
};

const freed = {
  key: 'freed:7:2026-11',
  kind: 'freed_money',
  severity: 'info',
  title: '₹1,500 freed for Goa trip',
  amount: 1500,
  action: { type: 'set_aside', goal_id: 12, goal_name: 'Goa trip', amount: 1500 },
};

describe('goal leaks in the money check', () => {
  it('reads pledge and set-aside actions and the goal share', () => {
    const check = readMoneyCheck({ month: '2026-11', findings: [creep, freed] });
    expect(check.findings.map((finding) => finding.kind)).toEqual([
      'category_creep',
      'freed_money',
    ]);
    expect(check.findings[0].action).toMatchObject({
      type: 'pledge',
      usual: 2700,
      suggested_amount: 1500,
      goal_id: 12,
    });
    expect(check.findings[1].action).toEqual({
      type: 'set_aside',
      goal_id: 12,
      goal_name: 'Goa trip',
      amount: 1500,
    });
    expect(goalShareLine(check.findings[0].goal_share)).toBe("6% of the month's Goa trip amount");
    // Said once: not again when the finding's own sentence already gives it.
    expect(goalShareLine(check.findings[0].goal_share, "That's 6% of Goa trip's month.")).toBe('');
    expect(goalShareLine(undefined)).toBe('');
  });
});

describe('goal detail', () => {
  it('carries pledges and leaks', async () => {
    global.fetch = jest.fn(async () => ({
      ok: true,
      json: async () => ({
        goal: { id: 12, name: 'Goa trip', target_amount: 30000, status: 'active', progress: {} },
        months: [],
        investments: [],
        pledges: [
          {
            budget_id: 7,
            category: 'Food delivery',
            pledge_amount: 1500,
            baseline: 2700,
            limit_amount: 1200,
            spent_this_month: 300,
          },
        ],
        leaks: [creep, { key: 'x', kind: 'from_the_future' }],
      }),
    })) as unknown as typeof fetch;
    const detail = await fetchGoal('token', 12);
    expect(detail.pledges[0]).toMatchObject({ budget_id: 7, limit_amount: 1200 });
    expect(detail.leaks.map((leak) => leak.key)).toEqual(['creep:food delivery:2026-11']);
  });
});

describe('PledgeSheet', () => {
  const calls: { url: string; init?: RequestInit }[] = [];
  beforeEach(() => {
    calls.length = 0;
    useAuthStore.setState({ token: 'token' } as never);
    useGoals.setState({
      goals: [
        readGoal({
          id: 12,
          name: 'Goa trip',
          emoji: '🏖️',
          target_amount: 30000,
          status: 'active',
          pinned: true,
          progress: {},
        }),
      ],
      loadedFor: 'token',
      loadedAt: Date.now(),
    });
    global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      if (url.endsWith('/v1/goals')) {
        return {
          ok: true,
          json: async () => ({
            goals: [
              {
                id: 12,
                name: 'Goa trip',
                emoji: '🏖️',
                target_amount: 30000,
                status: 'active',
                pinned: true,
                progress: {},
              },
            ],
          }),
        };
      }
      return { ok: true, json: async () => ({}) };
    }) as unknown as typeof fetch;
  });

  it('pledges the gap to the usual for the goal, as a budget', async () => {
    const onPledged = jest.fn();
    const screen = await render(
      <PledgeSheet
        request={{ category: 'Food delivery', usual: 2700, suggested: 1500, goalId: 12 }}
        onClose={jest.fn()}
        onPledged={onPledged}
      />
    );
    expect(screen.getByText('Food delivery budget: ₹1,200 a month')).toBeTruthy();
    fireEvent.press(screen.getByTestId('pledge-save'));
    await waitFor(() => expect(onPledged).toHaveBeenCalledWith(12));
    const pledge = calls.find((call) => call.url.includes('/v1/goals/12/pledges'));
    expect(JSON.parse(String(pledge?.init?.body))).toEqual({
      category: 'Food delivery',
      pledge_amount: 1500,
      usual: 2700,
    });
  });

  it('refuses a pledge as big as the usual', async () => {
    const screen = await render(
      <PledgeSheet
        request={{ category: 'Food delivery', usual: 2700, suggested: 2700, goalId: 12 }}
        onClose={jest.fn()}
        onPledged={jest.fn()}
      />
    );
    expect(screen.getByText(/Pledge less than that/)).toBeTruthy();
  });
});
