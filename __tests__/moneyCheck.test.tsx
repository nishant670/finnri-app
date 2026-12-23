import { fireEvent, render, waitFor } from '@testing-library/react-native';

import MoneyCheckScreen from '@/app/money-check';
import { MoneyCheckCard } from '@/components/insights/MoneyCheckCard';
import { AppDialogProvider } from '@/components/ui/AppDialogProvider';
import { useAuthStore } from '@/hooks/use-auth-store';
import {
  amountWorthChecking,
  aWeekFrom,
  findingsLine,
  lastClosedMonth,
  monthName,
  readMoneyCheck,
  shiftMonth,
} from '@/lib/money-check';

/** B4a, the money check: ../docs/MONEY_CHECK_PLAN_2026-11-13.md, decisions 1–4. */

const mockPush = jest.fn();
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return {
    Stack: { Screen: () => null },
    router: {
      back: jest.fn(),
      push: (...args: unknown[]) => mockPush(...args),
      replace: jest.fn(),
    },
    useRouter: () => ({ back: jest.fn(), push: (...args: unknown[]) => mockPush(...args) }),
    useLocalSearchParams: () => ({ month: '2026-11' }),
    useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
  };
});
jest.mock('@/lib/haptics', () => ({
  haptics: { select: jest.fn(), light: jest.fn(), saved: jest.fn() },
}));

const today = new Date(2026, 11, 10);

const payload = {
  month: '2026-11',
  label: 'November 2026',
  findings: [
    {
      key: 'dup:812:815',
      kind: 'possible_duplicate',
      severity: 'warning',
      title: 'Swiggy ₹486 logged twice?',
      body: 'Two expenses of ₹486 on 3 Nov.',
      why: 'Same amount on the same day. Based on what you logged.',
      amount: 486,
      entry_ids: [812, 815],
      action: { type: 'resolve_duplicate' },
    },
    {
      key: 'price:sub:4:649',
      kind: 'price_rise',
      severity: 'warning',
      title: 'Netflix went up',
      body: 'Logged at ₹649, plan says ₹499.',
      why: 'Based on what you logged.',
      amount: 150,
      entry_ids: [],
      action: { type: 'update_plan', subscription_id: 4, new_amount: 649, old_amount: 499 },
    },
    { key: 'x:1', kind: 'from_the_future', title: 'Unknown', action: { type: 'nope' } },
  ],
  done: [
    {
      key: 'refund:9',
      kind: 'refund_waiting',
      title: 'Myntra refund',
      amount: 1200,
      action: { type: 'open_entry', entry_id: 9 },
      decision: 'snoozed',
    },
  ],
  fees_ytd: 2340,
  checked: ['duplicates', 'fees'],
};

describe('money check data', () => {
  it('reads findings, drops kinds this build does not know, and keeps actions typed', () => {
    const check = readMoneyCheck(payload);
    expect(check.findings.map((finding) => finding.key)).toEqual([
      'dup:812:815',
      'price:sub:4:649',
    ]);
    expect(check.findings[1].action).toEqual({
      type: 'update_plan',
      subscription_id: 4,
      new_amount: 649,
      old_amount: 499,
    });
    expect(check.done[0].decision).toBe('snoozed');
    expect(check.fees_ytd).toBe(2340);
  });

  it('reads the day a missed bill was due', () => {
    const check = readMoneyCheck({
      month: '2026-11',
      findings: [
        {
          key: 'missing:airtel|bills:2026-11',
          kind: 'missing_bill',
          title: 'Airtel not logged',
          amount: 799,
          action: {
            type: 'log_missing',
            prefill: {
              title: 'Airtel',
              amount: 799,
              category: 'Bills',
              mode: 'UPI',
              merchant: 'Airtel',
              date: '2026-11-20',
            },
          },
        },
      ],
    });
    expect(check.findings[0].action).toMatchObject({
      type: 'log_missing',
      prefill: { date: '2026-11-20' },
    });
  });

  it('works in closed months', () => {
    expect(lastClosedMonth(today)).toBe('2026-11');
    expect(lastClosedMonth(new Date(2027, 0, 3))).toBe('2026-12');
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(monthName('2026-11', today)).toBe('November');
    expect(monthName('2025-11', today)).toBe('November 2025');
    expect(aWeekFrom(today)).toBe('2026-12-17');
    expect(findingsLine({ month: '2026-11', findings: [] }, today)).toBe(
      'Nothing looks off in November'
    );
  });
});

describe('amountWorthChecking', () => {
  it('counts problems, never goal leaks or money left over', () => {
    expect(
      amountWorthChecking([
        { kind: 'possible_duplicate', amount: 49900 },
        { kind: 'left_over', amount: 3000000 },
        { kind: 'freed_money', amount: 120000 },
        { kind: 'category_creep', amount: 80000 },
        { kind: 'fees', amount: -5 },
      ])
    ).toBe(49900);
  });
});

describe('money check screens', () => {
  const calls: { url: string; init?: RequestInit }[] = [];
  beforeEach(() => {
    calls.length = 0;
    mockPush.mockClear();
    useAuthStore.setState({ token: 'token' } as never);
    global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      if (url.includes('/v1/money-check/decisions')) {
        return { ok: true, json: async () => ({ ok: true }) };
      }
      return { ok: true, json: async () => payload };
    }) as unknown as typeof fetch;
  });

  it('the Insights card (an empty period) leads with last month and opens the check', async () => {
    const screen = await render(<MoneyCheckCard check={readMoneyCheck(payload)} />);
    expect(screen.getByText('2 things to look at')).toBeTruthy();
    fireEvent.press(screen.getByText('2 things to look at'));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/money-check',
      params: { month: '2026-11' },
    });
  });

  it('lists findings, done ones apart, and updates a plan in one tap', async () => {
    const screen = await render(
      <AppDialogProvider>
        <MoneyCheckScreen />
      </AppDialogProvider>
    );
    await waitFor(() => expect(screen.getByText('Swiggy ₹486 logged twice?')).toBeTruthy());
    expect(screen.getByText('₹2,340 in fees and interest this year')).toBeTruthy();
    expect(screen.getByText('Done this month')).toBeTruthy();
    expect(screen.getByText('Later')).toBeTruthy();

    fireEvent.press(screen.getByTestId('money-check-finding-price:sub:4:649'));
    fireEvent.press(await waitFor(() => screen.getByTestId('money-check-update-plan')));
    await waitFor(() =>
      expect(calls.some((call) => call.url.includes('/v1/money-check/decisions'))).toBe(true)
    );
    const decision = calls.find((call) => call.url.includes('/decisions'));
    // The finding goes with it, so "Done this month" can show it after the fix.
    expect(JSON.parse(String(decision?.init?.body))).toMatchObject({
      key: 'price:sub:4:649',
      decision: 'fixed',
      apply: true,
      month: '2026-11',
      finding: { key: 'price:sub:4:649', title: 'Netflix went up' },
    });
    expect(decision?.url).toContain('tz=');
  });
});
