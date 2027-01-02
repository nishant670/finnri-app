import { fireEvent, render } from '@testing-library/react-native';

import InsightScreen from '@/app/(tabs)/insight';
import { TrendCard } from '@/components/insights/TrendCard';
import * as insightsLib from '@/lib/insights';
import type { DashboardResponse } from '@/lib/insights';
import * as moneyCheckLib from '@/lib/money-check';
import { notifyTransactionsChanged } from '@/lib/transaction-events';

/**
 * The Insights tab in the visual refresh (boards R41-Insights and
 * R34-Insights-States): the new look on the arrangement the tab already had.
 * What each piece says and opens is covered by `insightsProposals`, `kept` and
 * `moneyCheck`; this is the page around them, in each of its states, and the
 * chart's own card.
 */

const mockPush = jest.fn();
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return {
    router: { push: (...args: unknown[]) => mockPush(...args) },
    useFocusEffect: (callback: () => void) => useEffect(callback, [callback]),
    useLocalSearchParams: () => ({}),
    useRouter: () => ({ push: mockPush }),
    useScrollToTop: () => undefined,
  };
});
jest.mock('@/hooks/use-auth-store', () => ({
  useAuthStore: (selector?: (state: { token: string }) => unknown) => {
    const state = { token: 'test-token' };
    return selector ? selector(state) : state;
  },
}));
jest.mock('@/lib/rating-prompt', () => ({ considerRatingPrompt: jest.fn() }));
// The donut and its total count up frame by frame; here they are simply there.
jest.mock('@/hooks/use-reveal', () => ({
  REVEAL_MS: 500,
  useReveal: () => 1,
  useCountUp: (amount: number) => amount,
}));

const pad = (value: number) => String(value).padStart(2, '0');

/** One day of spending a day, the fifth a rent day. */
const daysOf = (year: number, month: number, upTo: number) =>
  Array.from({ length: upTo }, (_, index) => ({
    date: `${year}-${pad(month + 1)}-${pad(index + 1)}`,
    amount: index === 4 ? 32550 : 1000,
    count: 1,
  }));

const october = daysOf(2026, 9, 12);

const dashboard = {
  period: { start: '2026-10-01', end: '2026-10-12', comparison_label: 'Oct 1–12 vs Sep 1–12' },
  summary: {
    total_spent: 121311,
    total_income: 0,
    daily_average: 10109,
    transaction_count: 40,
    spend_change: 252,
    spend_change_comparable: true,
  },
  top_categories: [
    { category: 'Bills', amount: 58150, percentage: 48, change: 24, change_comparable: true },
  ],
  top_merchants: [],
  account_spending: [{ account_id: 1, account_name: 'Cash', amount: 58000, percentage: 48 }],
  budget_statuses: [],
  daily_spending: october,
  recent_transactions: [],
  review_items: [],
  insights: [
    { kind: 'top_merchant', severity: 'info', title: 'Noida flat led your spending', body: '₹32,550 in 1 payment' },
  ],
  recurring_candidates: [],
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
    baseline_months: 2,
    lifetime_spent: 370398,
    lifetime_income: 0,
    lifetime_transaction_count: 56,
    average_monthly_spend: 185199,
    typical_monthly_spend: 185199,
    top_category_amount: 0,
    top_category_share: 0,
    last_active_month: { month: '2026-09', label: 'September 2026', spent: 61733, income: 0, count: 16 },
    recent_months: [
      { month: '2026-08', label: 'Aug', spent: 308665, income: 0, count: 40 },
      { month: '2026-09', label: 'Sep', spent: 61733, income: 0, count: 16 },
    ],
  },
} as unknown as DashboardResponse;

const withSummary = (summary: Partial<DashboardResponse['summary']>) =>
  ({ ...dashboard, summary: { ...dashboard.summary, ...summary } }) as DashboardResponse;

type Rendered = { props?: { testID?: string }; children?: (Rendered | string)[] | null };

/** Every testID and every piece of text on the page, in the order it is drawn. */
const marks = (node: unknown): string[] => {
  if (typeof node === 'string') return [node];
  if (Array.isArray(node)) return node.flatMap(marks);
  if (!node || typeof node !== 'object') return [];
  const { props, children } = node as Rendered;
  return [...(props?.testID ? [props.testID] : []), ...marks(children ?? [])];
};

let fetchDashboard: jest.SpyInstance;

beforeEach(() => {
  jest.restoreAllMocks();
  mockPush.mockReset();
  fetchDashboard = jest.spyOn(insightsLib, 'fetchDashboard').mockResolvedValue(dashboard);
  jest.spyOn(moneyCheckLib, 'fetchMoneyCheck').mockRejectedValue(new Error('offline'));
});

describe('Insights tab, with a period to read', () => {
  it('keeps every section it had, in the order it had them', async () => {
    const screen = await render(<InsightScreen />);
    await screen.findByTestId('insights-glance');

    const page = marks(screen.toJSON());
    const places = [
      'insights-glance',
      'insights-quick-facts',
      'What stands out',
      'Spending breakdown',
      'insights-ask',
      'Reviews',
    ].map((marker) => page.indexOf(marker));
    expect(places.every((place) => place >= 0)).toBe(true);
    expect([...places].sort((a, b) => a - b)).toEqual(places);
  });

  it('wears the title, the period and search above it', async () => {
    const screen = await render(<InsightScreen />);
    await screen.findByTestId('insights-glance');

    expect(screen.getByText('Insights')).toBeTruthy();
    expect(screen.getByLabelText(/^Period, .+\. Choose a period$/)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Search transactions'));
    expect(mockPush).toHaveBeenCalledWith('/transactions');
  });

  it('keeps the page when a refresh fails, and says so on it', async () => {
    const screen = await render(<InsightScreen />);
    await screen.findByTestId('insights-glance');

    fetchDashboard.mockRejectedValueOnce(new Error('Network request failed'));
    notifyTransactionsChanged();
    expect(await screen.findByTestId('error-banner')).toBeTruthy();
    expect(screen.getByTestId('insights-glance')).toBeTruthy();

    const calls = fetchDashboard.mock.calls.length;
    await fireEvent.press(screen.getByText('Retry'));
    expect(fetchDashboard.mock.calls.length).toBe(calls + 1);
  });
});

describe('Insights tab, with no period to read', () => {
  it('draws the shape of the page, under its header, while it loads', async () => {
    fetchDashboard.mockReturnValue(new Promise(() => undefined));
    const screen = await render(<InsightScreen />);

    expect(screen.getByTestId('insights-skeleton')).toBeTruthy();
    expect(screen.getByText('Insights')).toBeTruthy();
    expect(screen.getByLabelText(/^Period, /)).toBeTruthy();
  });

  it('says it did not load, under its header, and tries again', async () => {
    fetchDashboard.mockRejectedValue(new Error('Network request failed'));
    const screen = await render(<InsightScreen />);

    expect(await screen.findByText('Insights did not load')).toBeTruthy();
    expect(screen.getByLabelText('Search transactions')).toBeTruthy();

    const calls = fetchDashboard.mock.calls.length;
    await fireEvent.press(screen.getByText('Try again'));
    expect(fetchDashboard.mock.calls.length).toBe(calls + 1);
  });

  it('leads an empty period with the months and the way back to one', async () => {
    fetchDashboard.mockResolvedValue(
      withSummary({ transaction_count: 0, lifetime_transaction_count: 56, total_spent: 0 })
    );
    const screen = await render(<InsightScreen />);

    expect(await screen.findByText(/^No transactions in /)).toBeTruthy();
    expect(screen.getByText('Tracked so far')).toBeTruthy();
    expect(screen.getByTestId('overview-months')).toBeTruthy();
    expect(screen.getByText('Add a transaction')).toBeTruthy();
    expect(screen.queryByTestId('insights-glance')).toBeNull();
    expect(screen.queryByText('Spending breakdown')).toBeNull();

    // The jump row moves the whole tab to that month, and asks for it.
    await fireEvent.press(screen.getByLabelText('Show September 2026, ₹61,733 spent'));
    expect(screen.getByLabelText('Period, September 2026. Choose a period')).toBeTruthy();
    expect(fetchDashboard).toHaveBeenLastCalledWith('test-token', '2026-09-01', '2026-09-30');
  });

  it('asks a new account for three entries, and shows how far it is', async () => {
    fetchDashboard.mockResolvedValue(
      withSummary({ transaction_count: 1, lifetime_transaction_count: 1 })
    );
    const screen = await render(<InsightScreen />);

    expect(await screen.findByText('Add 3 transactions to unlock insights')).toBeTruthy();
    expect(screen.getByText('1 of 3')).toBeTruthy();
    expect(screen.queryByTestId('insights-glance')).toBeNull();
    await fireEvent.press(screen.getByText('Add transaction'));
    expect(mockPush).toHaveBeenCalledWith('/(tabs)');
  });
});

describe('The trend chart card', () => {
  it('reads a bar on the first tap, and opens its transactions on the second', async () => {
    const onOpenRange = jest.fn();
    const screen = await render(<TrendCard dashboard={dashboard} onOpenRange={onOpenRange} />);

    expect(screen.getByText(/^Tap a bar to see that day/)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('5 Oct, ₹32,550'));
    expect(onOpenRange).not.toHaveBeenCalled();
    expect(screen.getByText('₹32,550')).toBeTruthy();
    expect(screen.getByText('1 transaction')).toBeTruthy();
    expect(screen.getByText(/above the average day\.$/)).toBeTruthy();

    await fireEvent.press(screen.getByLabelText('5 Oct, ₹32,550'));
    expect(onOpenRange).toHaveBeenCalledWith(
      expect.objectContaining({ start: '2026-10-05', end: '2026-10-05' })
    );
  });

  it('draws the days of this month that have not come yet, and none it can tap', async () => {
    const today = new Date();
    const monthEnd = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
    const thisMonth = {
      ...dashboard,
      daily_spending: daysOf(today.getFullYear(), today.getMonth(), today.getDate()),
    } as DashboardResponse;
    const screen = await render(<TrendCard dashboard={thisMonth} onOpenRange={jest.fn()} />);

    expect(screen.getAllByRole('button')).toHaveLength(today.getDate());
    expect(screen.queryAllByTestId('trend-day-ahead')).toHaveLength(monthEnd - today.getDate());
    // The axis numbers the whole month, as the card shows it.
    ['1', '8', '15', '22', String(monthEnd)].forEach((day) =>
      expect(screen.getByText(day)).toBeTruthy()
    );
  });

  it('ends any other period where its days end, under its own dates', async () => {
    const screen = await render(<TrendCard dashboard={dashboard} onOpenRange={jest.fn()} />);

    expect(screen.getAllByRole('button')).toHaveLength(12);
    expect(screen.queryAllByTestId('trend-day-ahead')).toHaveLength(0);
    ['1 Oct', '6 Oct', '12 Oct'].forEach((day) => expect(screen.getByText(day)).toBeTruthy());
  });

  it('numbers a month that is over by day, with no days to come', async () => {
    const whole = { ...dashboard, daily_spending: daysOf(2026, 9, 31) } as DashboardResponse;
    const screen = await render(<TrendCard dashboard={whole} onOpenRange={jest.fn()} />);

    expect(screen.getAllByRole('button')).toHaveLength(31);
    expect(screen.queryAllByTestId('trend-day-ahead')).toHaveLength(0);
    expect(screen.getByText('31')).toBeTruthy();
    expect(screen.queryByText('31 Oct')).toBeNull();
  });

  it('draws nothing when the period has no days', async () => {
    const screen = await render(
      <TrendCard
        dashboard={{ ...dashboard, daily_spending: [] } as DashboardResponse}
        onOpenRange={jest.fn()}
      />
    );
    expect(screen.toJSON()).toBeNull();
  });
});
