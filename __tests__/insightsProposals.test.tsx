import { fireEvent, render } from '@testing-library/react-native';

import {
  AskLine,
  QuickFacts,
  ReviewChips,
  StandsOut,
} from '@/components/insights/InsightsGlance';
import { categoryTrend } from '@/components/insights/insight-ui';
import { PeriodPicker } from '@/components/insights/PeriodPicker';
import { SpendingAnalysisCard } from '@/components/insights/SpendingAnalysisCard';
import { buildQuickFacts, glanceComparison, lastMonth, thisWeekRange } from '@/lib/insight-glance';
import type { DashboardResponse } from '@/lib/insights';
import type { MoneyCheck } from '@/lib/money-check';
import { buildStandsOut } from '@/lib/stands-out';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  router: { push: (...args: unknown[]) => mockPush(...args), replace: jest.fn() },
  useRouter: () => ({ push: mockPush }),
}));

const days = Array.from({ length: 12 }, (_, index) => ({
  date: `2026-10-${String(index + 1).padStart(2, '0')}`,
  amount: index === 4 ? 32550 : 1000,
  count: 1,
}));

const dashboard = {
  period: {
    start: '2026-10-01',
    end: '2026-10-12',
    comparison_label: 'Oct 1–12 vs Sep 1–12',
  },
  summary: {
    total_spent: 121311,
    total_income: 0,
    daily_average: 10109,
    transaction_count: 40,
    spend_change: 252,
    spend_change_comparable: true,
  },
  top_categories: [{ category: 'Bills', amount: 58150, percentage: 48, change: 24, change_comparable: true }],
  top_merchants: [],
  account_spending: [{ account_id: 1, account_name: 'Cash', amount: 58000, percentage: 48 }],
  budget_statuses: [],
  daily_spending: days,
  recent_transactions: [],
  review_items: [],
  insights: [
    { kind: 'top_merchant', severity: 'info', title: 'Noida flat led your spending', body: '₹32,550 in 1 payment' },
    { kind: 'unusual_spending', severity: 'warning', title: 'Rent was your largest single expense', body: '₹32,550 on 5 Oct' },
  ],
  recurring_candidates: [
    {
      candidate_key: 'wooden',
      label: 'Wooden street',
      merchant: 'Wooden street',
      category: 'Shopping',
      average_amount: 11253,
      interval_guess: 'monthly',
      confidence: 0.8,
      occurrences: 3,
      last_seen_date: '2026-10-09',
      next_expected_date: '2026-11-09',
      review_due: true,
    },
  ],
  largest_expense: {
    entry_id: 77,
    title: 'Rent',
    category: 'Rent',
    merchant: 'Landlord',
    amount: 32550,
    date: '2026-10-05',
  },
  overview: {
    has_history: true,
    months_tracked: 3,
    lifetime_spent: 0,
    lifetime_income: 0,
    lifetime_transaction_count: 0,
    average_monthly_spend: 0,
    typical_monthly_spend: 0,
    top_category_amount: 0,
    top_category_share: 0,
    recent_months: [
      { month: '2026-08', label: 'Aug', spent: 308665, income: 0, count: 40 },
      { month: '2026-09', label: 'Sep', spent: 61733, income: 0, count: 16 },
    ],
  },
} as unknown as DashboardResponse;

beforeEach(() => mockPush.mockClear());

describe('At a glance and quick facts (P29)', () => {
  it('works out the four facts from the dashboard', () => {
    const facts = buildQuickFacts(dashboard);
    expect(facts.map((fact) => [fact.label, fact.value, fact.caption])).toEqual([
      ['Last 7 days', '₹7,000', '6 – 12 Oct'],
      ['Biggest expense', '₹32,550', 'Rent · 5 Oct'],
      ['Top category', 'Bills', '₹58,150 · 48% of spend'],
      ['Paid most with', 'Cash', '48% of spend'],
    ]);
    expect(glanceComparison(dashboard)).toEqual({
      more: true,
      lead: '252% more',
      rest: 'than Sep 1–12',
    });
  });

  it('names a real account under Paid most with, never "Unassigned"', () => {
    const facts = buildQuickFacts({
      ...dashboard,
      account_spending: [
        { account_id: null, account_name: 'Unassigned', amount: 9000, percentage: 60 },
        { account_id: 4, account_name: 'HDFC Card', amount: 6000, percentage: 40 },
      ],
    } as typeof dashboard);
    const paid = facts.find((fact) => fact.key === 'paidWith');
    expect([paid?.value, paid?.caption]).toEqual(['HDFC Card', '40% of spend']);
  });

  it('opens the biggest expense', async () => {
    const screen = await render(<QuickFacts dashboard={dashboard} />);
    await fireEvent.press(screen.getByLabelText('Biggest expense, ₹32,550, Rent · 5 Oct'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/entry/[id]', params: { id: '77' } });
  });
});

describe('What stands out (P30, C7)', () => {
  const budget = (over: Record<string, unknown> = {}) => ({
    budget_id: 9,
    name: 'Food',
    category: 'Food & Drinks',
    limit_amount: 7000,
    spent_amount: 6125,
    remaining_amount: 875,
    percentage: 87.5,
    days_left: 14,
    status: 'watch',
    ...over,
  });
  const check = (findings: number) =>
    ({
      month: '2026-09',
      findings: Array.from({ length: findings }, () => ({ kind: 'fee', amount: 620 })),
    }) as unknown as MoneyCheck;
  const missing = (over: Record<string, unknown>) => ({ category: 'Food', account_id: 1, ...over });
  const busy = {
    ...dashboard,
    budget_statuses: [budget()],
    review_items: [missing({ category: '' }), missing({ category: 'Uncategorized' })],
  } as unknown as DashboardResponse;
  const kinds = (...args: Parameters<typeof buildStandsOut>) =>
    buildStandsOut(...args).map((row) => row.kind);

  it('keeps one of the first three rows for something it noticed, however much there is to do', () => {
    expect(kinds(busy, check(2))).toEqual([
      'money_check',
      'budget',
      'insight',
      'review',
      'recurring',
      'insight',
    ]);
    // The warning is the one that gets the place.
    expect(buildStandsOut(busy, check(2))[2].title).toBe('Rent was your largest single expense');
  });

  it('gives the third place to a to-do when there is nothing noticed', () => {
    expect(kinds({ ...busy, insights: [] }, check(2))).toEqual([
      'money_check',
      'budget',
      'review',
      'recurring',
    ]);
  });

  it('puts a spent budget before the money check, and a clear check last', () => {
    const spent = { ...busy, budget_statuses: [budget({ status: 'exceeded' })] } as unknown as DashboardResponse;
    expect(kinds(spent, check(1)).slice(0, 2)).toEqual(['budget', 'money_check']);
    const last = buildStandsOut(spent, check(0)).at(-1);
    expect(last).toMatchObject({ kind: 'money_check', clear: true, body: 'Nothing looks off in September' });
  });

  it('says a budget once: its row replaces the insight about it', () => {
    const both = {
      ...busy,
      insights: [{ kind: 'budget_watch', severity: 'warning', title: 'Food nearing', body: '' }],
    } as unknown as DashboardResponse;
    expect(kinds(both, null)).toEqual(['budget', 'review', 'recurring']);
    expect(buildStandsOut(both, null)[0]).toMatchObject({
      title: 'Food & Drinks budget is 87% used',
      body: '₹6,125 of ₹7,000 · 14 days left',
    });
  });

  it('says what the entries lack, and does not claim to have counted past ten', () => {
    const title = (items: unknown[]) =>
      buildStandsOut({ ...dashboard, review_items: items } as DashboardResponse, null, false)[0].title;
    expect(title([missing({ category: '' })])).toBe('1 entry needs a category');
    expect(title([missing({ account_id: null }), missing({ account_id: null })])).toBe(
      '2 entries need an account'
    );
    expect(title([missing({ category: '' }), missing({ account_id: null })])).toBe(
      '2 entries need a category or account'
    );
    expect(title(Array.from({ length: 10 }, () => missing({ category: '' })))).toBe(
      '10+ entries need a category'
    );
  });

  it('on a new account shows only what needs fixing', () => {
    expect(kinds(busy, check(2), false)).toEqual(['review']);
  });

  it('shows three, then all of them, and folds back', async () => {
    const screen = await render(
      <StandsOut dashboard={busy} rangeLabel="October 2026" thisMonth check={check(2)} />
    );
    expect(screen.queryByText('2 entries need a category')).toBeNull();
    await fireEvent.press(screen.getByText('All 6'));
    expect(screen.getByText('2 entries need a category')).toBeTruthy();
    await fireEvent.press(screen.getByText('Show less'));
    expect(screen.queryByText('2 entries need a category')).toBeNull();
  });

  it('opens each row where the thing is done', async () => {
    const screen = await render(
      <StandsOut dashboard={busy} rangeLabel="October 2026" thisMonth check={check(2)} />
    );
    await fireEvent.press(screen.getByText('All 6'));
    await fireEvent.press(screen.getByText('September money check'));
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/money-check', params: { month: '2026-09' } });
    await fireEvent.press(screen.getByText('Food & Drinks budget is 87% used'));
    expect(mockPush.mock.calls.at(-1)[0]).toMatchObject({
      pathname: '/insight-detail',
      params: { kind: 'budget_watch', budgetId: '9', category: 'Food & Drinks' },
    });
    await fireEvent.press(screen.getByText('2 entries need a category'));
    expect(mockPush).toHaveBeenLastCalledWith({
      pathname: '/transactions',
      params: { review: '1', start_date: '2026-10-01', end_date: '2026-10-12' },
    });
    await fireEvent.press(screen.getByText('Wooden street looks like a monthly payment'));
    expect(mockPush).toHaveBeenLastCalledWith('/(tabs)/money?segment=upcoming&review=recurring');
  });

  it('reviews another period by its own dates, since Bills & dues only knows this month', async () => {
    const screen = await render(
      <StandsOut dashboard={busy} rangeLabel="Last 3 months" thisMonth={false} check={null} />
    );
    const more = screen.queryByText(/^All \d/);
    if (more) await fireEvent.press(more);
    await fireEvent.press(screen.getByText('Wooden street looks like a monthly payment'));
    expect(mockPush).toHaveBeenLastCalledWith({
      pathname: '/recurring-review',
      params: { start: '2026-10-01', end: '2026-10-12' },
    });
  });
});

describe('Spending breakdown (C7)', () => {
  const names = ['Food', 'Shopping', 'Bills', 'Transport', 'Health', 'Travel'];
  const withCategories = (count: number) =>
    ({
      ...dashboard,
      summary: { ...dashboard.summary, total_spent: 1000 * count },
      top_categories: names
        .slice(0, count)
        .map((category) => ({ category, amount: 1000, percentage: 100 / count, change: 0 })),
    }) as unknown as DashboardResponse;

  it('names the top four, with the rest behind Details', async () => {
    const onDetails = jest.fn();
    const screen = await render(<SpendingAnalysisCard dashboard={withCategories(6)} onDetails={onDetails} />);
    expect(screen.getByText('Transport')).toBeTruthy();
    expect(screen.queryByText('Health')).toBeNull();
    await fireEvent.press(screen.getByText('Details'));
    expect(onDetails).toHaveBeenCalled();
  });

  it('does not hide just one', async () => {
    const screen = await render(<SpendingAnalysisCard dashboard={withCategories(5)} onDetails={jest.fn()} />);
    expect(screen.getByText('Health')).toBeTruthy();
  });
});

describe('Period picker (C7)', () => {
  const overview = {
    ...dashboard.overview,
    recent_months: [
      { month: '2026-08', label: 'Aug', spent: 308665, income: 0, count: 40 },
      { month: '2026-09', label: 'Sep', spent: 61733, income: 0, count: 16 },
    ],
  } as DashboardResponse['overview'];

  it('picks a month from the bars, at once', async () => {
    const onSelect = jest.fn();
    const onClose = jest.fn();
    const screen = await render(
      <PeriodPicker
        visible
        onClose={onClose}
        onSelect={onSelect}
        currentRange={{ start: new Date(2026, 9, 1), end: new Date(2026, 9, 12), label: 'October 2026' }}
        overview={overview}
      />
    );
    await fireEvent(screen.getByTestId('overview-months'), 'layout', {
      nativeEvent: { layout: { width: 300 } },
    });
    await fireEvent.press(screen.getByLabelText('Sep, ₹61,733'));
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ label: 'September 2026' }));
    expect(onClose).toHaveBeenCalled();
  });
});

describe('Ask Finnri (P32, C7)', () => {
  it('is one line that opens Ask, where nothing is asked yet', async () => {
    const screen = await render(<AskLine thisMonth />);
    await fireEvent.press(screen.getByText('Ask Finnri about this month'));
    expect(mockPush).toHaveBeenCalledWith('/ask');
  });

  it('does not say "this month" about another one', async () => {
    const screen = await render(<AskLine thisMonth={false} />);
    expect(screen.getByText('Ask Finnri about your spending')).toBeTruthy();
  });
});

describe('Reviews (P31, C7)', () => {
  it('is two chips: this week from Monday, and the month that has finished', async () => {
    const screen = await render(<ReviewChips />);
    await fireEvent.press(screen.getByText('This week'));
    const week = thisWeekRange();
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/weekly-review',
      params: { start: week.start, end: week.end, label: 'This week' },
    });
    const month = lastMonth();
    await fireEvent.press(screen.getByText(month.name));
    expect(mockPush).toHaveBeenLastCalledWith({
      pathname: '/monthly-review',
      params: { month: month.key },
    });
  });

  it('starts the week on Monday', () => {
    expect(thisWeekRange(new Date(2026, 9, 14))).toMatchObject({
      start: '2026-10-12',
      end: '2026-10-14',
    });
  });
});

describe('Category change vs last month (P33)', () => {
  it('says which way it went, in the colour of the news', () => {
    expect(categoryTrend({ change: 24, change_comparable: true }, 'Sep 1–12')).toEqual({
      label: '↑ 24% vs Sep 1–12',
      tone: 'negative',
    });
    expect(categoryTrend({ change: -10, change_comparable: true }, 'Sep')?.tone).toBe('positive');
    expect(categoryTrend({ change: 40, change_comparable: false }, 'Sep')).toBeNull();
  });
});
