/**
 * Cleaner screens, Money: the tab as a whole screen
 * (docs/declutter/PROPOSAL_2026-12-17.md, section 5).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';

import MoneyScreen from '@/app/(tabs)/money';
import { NeedsYouCards } from '@/components/notifications/NeedsYouCards';
import * as accountsLib from '@/lib/accounts';
import type { Account } from '@/lib/accounts';
import * as firstWeek from '@/lib/first-week';
import { useGoals } from '@/lib/goals';
import * as insights from '@/lib/insights';
import * as recurring from '@/lib/recurring';
import * as refundables from '@/lib/refundables';
import * as subscriptions from '@/lib/subscriptions';
import * as transactions from '@/lib/transactions';
import * as transfers from '@/lib/transfers';

const mockPush = jest.fn();
let mockParams: Record<string, string | undefined> = {};
let mockRedraw: () => void = () => undefined;
const mockRouter = {
  push: mockPush,
  back: jest.fn(),
  navigate: jest.fn(),
  // As the real one: the URL changes and the screen reads it again.
  setParams: (next: Record<string, string | undefined>) => {
    mockParams = { ...mockParams, ...next };
    mockRedraw();
  },
};
jest.mock('expo-router', () => {
  const { useEffect, useState } = jest.requireActual('react');
  return {
    useFocusEffect: (callback: () => void) => useEffect(callback, [callback]),
    useLocalSearchParams: () => {
      const [, setTick] = useState(0);
      useEffect(() => {
        mockRedraw = () => setTick((tick: number) => tick + 1);
      }, []);
      return mockParams;
    },
    useRouter: () => mockRouter,
    useScrollToTop: () => undefined,
  };
});
const mockUser = { uuid: 'u1', is_guest: false };
jest.mock('@/hooks/use-auth-store', () => ({
  useAuthStore: (select?: (state: unknown) => unknown) => {
    const state = { token: 'test-token', user: mockUser };
    return select ? select(state) : state;
  },
}));
const mockDialog = { confirm: jest.fn(), alert: jest.fn() };
jest.mock('@/components/ui/AppDialogProvider', () => ({ useAppDialog: () => mockDialog }));

const account = (over: Partial<Account>): Account =>
  ({ color: '#000', linked_account_id: null, due_day: 0, ...over }) as Account;
const cardNoDue = account({ id: 1, type: 'credit_card', name: 'Regalia' });
const cardWithDue = account({ id: 2, type: 'credit_card', name: 'Swiggy', due_day: 5 });
const bank = account({ id: 3, type: 'bank', name: 'HDFC Bank', provider_id: 'hdfc' });
const debit = account({ id: 4, type: 'debit_card', name: 'HDFC Debit', provider_id: 'hdfc' });

const candidate = (label: string) => ({
  candidate_key: label.toLowerCase(),
  label,
  merchant: label,
  category: 'Entertainment',
  average_amount: 199,
  interval_guess: 'monthly',
  occurrences: 3,
});

const originalFetch = global.fetch;
beforeEach(async () => {
  jest.restoreAllMocks();
  mockPush.mockReset();
  mockParams = {};
  await AsyncStorage.clear();
  global.fetch = jest.fn(async () => ({
    ok: true,
    status: 200,
    json: async () => ({}),
    text: async () => '{}',
    headers: { get: () => null },
  })) as never;
  useGoals.setState({ goals: [], loadedFor: 'test-token', loadedAt: Date.now() });
  jest.spyOn(accountsLib, 'fetchAccounts').mockResolvedValue([cardNoDue, cardWithDue, bank, debit]);
  jest.spyOn(subscriptions, 'fetchSubscriptions').mockResolvedValue([]);
  jest.spyOn(subscriptions, 'syncSubscriptionReminders').mockResolvedValue(0);
  jest.spyOn(subscriptions, 'fetchSubscriptionOccurrences').mockResolvedValue([]);
  jest.spyOn(refundables, 'fetchRefundables').mockResolvedValue([]);
  jest.spyOn(transfers, 'fetchTransfers').mockResolvedValue([]);
  jest.spyOn(firstWeek, 'fetchFirstWeek').mockRejectedValue(new Error('offline'));
  jest
    .spyOn(transactions, 'loadTransactionPage')
    .mockResolvedValue({ transactions: [], categoryCounts: {}, total: 0 } as never);
  jest.spyOn(recurring, 'fetchRecurring').mockResolvedValue({
    summary: { monthly_total: 649, by_kind: { subscription: 649 }, active_count: 1, next_due: null },
    items: [{ id: 2, name: 'Netflix', kind: 'subscription', status: 'active', amount: 649 }],
    card_emis: [],
  } as never);
  jest.spyOn(insights, 'fetchDashboard').mockResolvedValue({
    budget_statuses: [],
    recurring_candidates: [candidate('Spotify'), candidate('Gym')],
  } as never);
});
afterEach(() => {
  global.fetch = originalFetch;
});

describe('Money header', () => {
  it('has one Tools icon; Events is in the Transactions menu', async () => {
    const ui = await render(<MoneyScreen />);
    await fireEvent.press(await ui.findByRole('button', { name: /^Tools: calculators/ }));
    expect(mockPush).toHaveBeenCalledWith('/tools');
    expect(ui.queryByRole('button', { name: 'Events' })).toBeNull();
  });
});

describe('Payments that look recurring', () => {
  it('are one line in Bills & dues until Review is tapped', async () => {
    mockParams = { segment: 'upcoming' };
    const ui = await render(<MoneyScreen />);
    const line = await ui.findByTestId('recurring-review-line');
    expect(ui.getByText('2 payments look recurring')).toBeTruthy();
    expect(ui.queryByText('Not now')).toBeNull();
    await fireEvent.press(line);
    ['Track all', 'Review each', 'Not now'].forEach((label) => expect(ui.getByText(new RegExp(label))).toBeTruthy());
    expect(ui.getByRole('checkbox', { name: 'Track Spotify' })).toBeTruthy();
    await fireEvent.press(line);
    expect(ui.queryByText('Not now')).toBeNull();
  });

  it('open by themselves for ?segment=upcoming&review=recurring, every time it is followed', async () => {
    mockParams = { segment: 'upcoming', review: 'recurring' };
    const ui = await render(<MoneyScreen />);
    expect(await ui.findByText('Not now')).toBeTruthy();
    // Used up, so the same link works again.
    expect(mockParams.review).toBeUndefined();

    await fireEvent.press(ui.getByTestId('recurring-review-line'));
    expect(ui.queryByText('Not now')).toBeNull();
    await act(async () => mockRouter.setParams({ review: 'recurring' }));
    expect(await ui.findByText('Not now')).toBeTruthy();
  });

  it('opens nothing extra when nothing looks recurring', async () => {
    jest.spyOn(insights, 'fetchDashboard').mockResolvedValue({ recurring_candidates: [] } as never);
    mockParams = { segment: 'upcoming', review: 'recurring' };
    const ui = await render(<MoneyScreen />);
    expect(await ui.findByText('Committed each month')).toBeTruthy();
    expect(ui.queryByTestId('recurring-review-line')).toBeNull();
  });

  it('says what is committed once', async () => {
    mockParams = { segment: 'upcoming' };
    const ui = await render(<MoneyScreen />);
    await ui.findByTestId('recurring-review-line');
    await waitFor(() => expect(ui.getAllByText('Committed each month')).toHaveLength(1));
    expect(ui.getByTestId('recurring-kind-subscription')).toBeTruthy();
  });
});

describe('Accounts list', () => {
  it('drops the caption, the two figures and the prompts, and keeps Move money', async () => {
    mockParams = { segment: 'accounts' };
    const ui = await render(<MoneyScreen />);
    await fireEvent.press(await ui.findByTestId('accounts-transfer'));
    expect(mockPush).toHaveBeenCalledWith('/transfers/manage');
    expect(ui.getByLabelText('All, 4 accounts')).toBeTruthy();
    expect(ui.queryByText(/^Payment sources/)).toBeNull();
    expect(ui.queryByText('Owed on cards')).toBeNull();
    expect(ui.queryByText(/^Add due dates/)).toBeNull();
    expect(ui.queryByTestId('account-link-prompt')).toBeNull();
  });

  it('has no Move money without two accounts to move between', async () => {
    jest.spyOn(accountsLib, 'fetchAccounts').mockResolvedValue([bank]);
    mockParams = { segment: 'accounts' };
    const ui = await render(<MoneyScreen />);
    await ui.findByLabelText('View HDFC Bank');
    expect(ui.queryByTestId('accounts-transfer')).toBeNull();
  });

  it('opens on the group a link names', async () => {
    mockParams = { segment: 'accounts', filter: 'credit_cards' };
    const ui = await render(<MoneyScreen />);
    expect(await ui.findByLabelText('View Regalia')).toBeTruthy();
    expect(ui.queryByLabelText('View HDFC Bank')).toBeNull();
    expect(mockParams.filter).toBeUndefined();
  });
});

describe('Goals list', () => {
  it('has a way to Plan a purchase, goals or not', async () => {
    mockParams = { segment: 'goals' };
    const ui = await render(<MoneyScreen />);
    await fireEvent.press(await ui.findByTestId('goals-plan-purchase'));
    expect(mockPush).toHaveBeenCalledWith('/plan-purchase');
  });
});

describe('Account prompts under Needs you', () => {
  const cards = (onCount: (count: number) => void) => (
    <NeedsYouCards onCount={onCount} onAutopayIds={jest.fn()} onSeeAllAutopay={jest.fn()} onChanged={jest.fn()} />
  );

  it('counts both, and the due dates open the cards', async () => {
    const onCount = jest.fn();
    const ui = await render(cards(onCount));
    expect(await ui.findByText('Add due dates to 1 credit card for better reminders.')).toBeTruthy();
    expect(ui.getByTestId('account-link-prompt')).toBeTruthy();
    await waitFor(() => expect(onCount).toHaveBeenLastCalledWith(2));
    await fireEvent.press(ui.getByTestId('needs-you-due-dates'));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/(tabs)/money',
      params: { segment: 'accounts', filter: 'credit_cards' },
    });
  });

  it('remembers Not now on the link question', async () => {
    const first = await render(cards(jest.fn()));
    await fireEvent.press(await first.findByTestId('account-link-prompt-no'));
    expect(first.queryByTestId('account-link-prompt')).toBeNull();
    await first.unmount();

    const again = await render(cards(jest.fn()));
    expect(await again.findByTestId('needs-you-due-dates')).toBeTruthy();
    expect(again.queryByTestId('account-link-prompt')).toBeNull();
  });

  it('links the account to its bank', async () => {
    const update = jest.spyOn(accountsLib, 'updateAccount').mockResolvedValue(debit as never);
    const ui = await render(cards(jest.fn()));
    await ui.findByTestId('account-link-prompt');
    jest.spyOn(accountsLib, 'fetchAccounts').mockResolvedValue([bank, { ...debit, linked_account_id: 3 }]);
    await fireEvent.press(ui.getByTestId('account-link-prompt-yes'));
    await waitFor(() => expect(ui.queryByTestId('account-link-prompt')).toBeNull());
    expect(update).toHaveBeenCalledWith('test-token', 4, expect.objectContaining({ balance: 0, linked_account_id: 3 }));
  });

  it('shows neither when the accounts do not load', async () => {
    jest.spyOn(accountsLib, 'fetchAccounts').mockRejectedValue(new Error('offline'));
    const onCount = jest.fn();
    const ui = await render(cards(onCount));
    await waitFor(() => expect(onCount).toHaveBeenLastCalledWith(0));
    expect(ui.queryByTestId('needs-you-due-dates')).toBeNull();
  });
});
