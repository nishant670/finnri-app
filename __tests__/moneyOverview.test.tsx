import { fireEvent, render, waitFor } from '@testing-library/react-native';
import React from 'react';

import { MoneyOverview } from '@/components/money/MoneyOverview';
import * as accountsLib from '@/lib/accounts';
import type { Account } from '@/lib/accounts';
import * as goalsLib from '@/lib/goals';
import { useGoals } from '@/lib/goals';
import * as insights from '@/lib/insights';
import { accountKindGroups, cardTotalSummary, dueAction } from '@/lib/money-overview';
import * as refundables from '@/lib/refundables';
import * as subscriptions from '@/lib/subscriptions';
import type { UpcomingDue } from '@/lib/upcoming';

const mockPush = jest.fn();
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return {
    useFocusEffect: (callback: () => void) => useEffect(callback, [callback]),
    useLocalSearchParams: () => ({}),
    useRouter: () => ({ push: mockPush, back: jest.fn() }),
    useScrollToTop: () => undefined,
  };
});
jest.mock('@/hooks/use-auth-store', () => ({ useAuthStore: () => ({ token: 'test-token' }) }));
jest.mock('@/components/ui/AppDialogProvider', () => ({
  useAppDialog: () => ({ confirm: jest.fn(), alert: jest.fn() }),
}));

const card = (id: number, outstanding: number, limit: number): Account =>
  ({
    id,
    type: 'credit_card',
    name: `Card ${id}`,
    color: '#8257E5',
    credit_limit: limit,
    summary: { outstanding },
  }) as unknown as Account;

const due = (over: Partial<UpcomingDue>): UpcomingDue => ({
  key: 'k',
  kind: 'subscription',
  sourceID: 1,
  title: 'Zee',
  subtitle: 'Monthly',
  amount: 399,
  dueDate: '2026-10-01',
  daysUntil: -3,
  state: 'overdue',
  ...over,
});

describe('Honest card total (P19)', () => {
  it('names the limit only when every card has one', () => {
    expect(cardTotalSummary([card(1, 1000, 50000), card(2, 500, 20000)])).toMatchObject({
      outstanding: 1500,
      limit: 70000,
      headline: '₹1,500 owed on 2 cards',
      caption: 'of ₹70,000 limit',
    });
    expect(cardTotalSummary([card(1, 1000, 50000), card(2, 500, 0)])).toMatchObject({
      limit: null,
      caption: '2 cards · 1 without a limit',
    });
  });
});

describe('Pay later is not a card', () => {
  it('keeps pay-later lines out of the card total and gives them their own row', () => {
    const lazyPay = { ...card(3, 700, 0), name: 'LazyPay', credit_kind: 'pay_later' } as Account;
    expect(cardTotalSummary([card(1, 1000, 50000), lazyPay])).toMatchObject({
      cards: 1,
      outstanding: 1000,
      headline: '₹1,000 owed on 1 card',
      caption: 'of ₹50,000 limit',
    });
    expect(accountKindGroups([card(1, 1000, 50000), lazyPay]).map((group) => [group.label, group.amount])).toEqual([
      ['Credit cards', 1000],
      ['Pay later', 700],
    ]);
  });
});

describe('Accounts by kind (P17)', () => {
  it('sums what the cards owe and leaves a balance out when one is unknown', () => {
    const bank = { id: 9, type: 'bank', name: 'SBI', summary: {} } as unknown as Account;
    const groups = accountKindGroups([card(1, 1000, 0), bank]);
    expect(groups.map((group) => [group.label, group.amount])).toEqual([
      ['Credit cards', 1000],
      ['Bank', null],
    ]);
  });
});

describe('Due actions (P20)', () => {
  it('offers Mark paid on a due recurring payment and Got it on a refund', () => {
    expect(dueAction(due({}))).toBe('mark-paid');
    expect(dueAction(due({ state: 'scheduled', daysUntil: 20 }))).toBeNull();
    expect(dueAction(due({ kind: 'refund' }))).toBe('got-it');
    expect(dueAction(due({ kind: 'card' }))).toBeNull();
  });
});

describe('Money overview (P17, P18)', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    mockPush.mockClear();
    useGoals.setState({ goals: [], loadedFor: 'test-token', loadedAt: 0 });
    global.fetch = jest.fn(async () => ({ ok: true, status: 200, json: async () => ({ goals: [] }) })) as never;
    jest.spyOn(accountsLib, 'fetchAccounts').mockResolvedValue([card(1, 2000, 0)]);
    jest.spyOn(subscriptions, 'fetchSubscriptions').mockResolvedValue([]);
    jest.spyOn(refundables, 'fetchRefundables').mockResolvedValue([]);
  });
  const originalFetch = global.fetch;
  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('opens on the figures and sections, and budgets open the full list', async () => {
    jest.spyOn(insights, 'fetchDashboard').mockResolvedValue({
      budget_statuses: [
        {
          budget_id: 1,
          name: 'Bills',
          category: 'Bills',
          limit_amount: 64000,
          spent_amount: 58150,
          status: 'watch',
        },
      ],
    } as never);
    const onOpenList = jest.fn();
    const onAddTo = jest.fn();
    const ui = await render(<MoneyOverview onOpenList={onOpenList} onAddTo={onAddTo} />);

    expect(await ui.findByText('Owed on cards')).toBeTruthy();
    expect(ui.getByText('1 card · 1 without a limit')).toBeTruthy();
    expect(ui.getByText('Budgets')).toBeTruthy();
    expect(ui.getByText('₹58,150 of ₹64,000')).toBeTruthy();

    await fireEvent.press(ui.getByLabelText('See all, Budgets'));
    expect(onOpenList).toHaveBeenCalledWith('budgets');
    expect(mockPush).not.toHaveBeenCalledWith('/billing');

    await fireEvent.press(ui.getByLabelText('See all, Accounts'));
    expect(onOpenList).toHaveBeenCalledWith('accounts');
  });

  it("counts spending logged without an account in Spent this month, as Home does", async () => {
    jest.spyOn(accountsLib, 'fetchAccounts').mockResolvedValue([
      { id: 5, type: 'cash', name: 'Cash', summary: { spent_this_month: 0 } } as unknown as Account,
    ]);
    jest.spyOn(insights, 'fetchDashboard').mockResolvedValue({
      budget_statuses: [],
      summary: { total_spent: 2825, transaction_count: 14, expense_count: 12 },
    } as never);
    const ui = await render(<MoneyOverview onOpenList={jest.fn()} onAddTo={jest.fn()} />);

    expect(await ui.findByText('Spent this month')).toBeTruthy();
    await waitFor(() => expect(ui.getByText('₹2,825')).toBeTruthy());
    expect(ui.getByText('12 expenses so far')).toBeTruthy();
  });

  it('offers Add beside See all once a section has items, and straight to the form', async () => {
    jest.spyOn(insights, 'fetchDashboard').mockResolvedValue({
      budget_statuses: [
        { budget_id: 1, name: 'Bills', category: 'Bills', limit_amount: 100, spent_amount: 10, status: 'ok' },
      ],
    } as never);
    const onAddTo = jest.fn();
    const ui = await render(<MoneyOverview onOpenList={jest.fn()} onAddTo={onAddTo} />);

    await fireEvent.press(await ui.findByLabelText('Add, Budgets'));
    expect(onAddTo).toHaveBeenCalledWith('budgets');
    await fireEvent.press(ui.getByLabelText('Add, Accounts'));
    expect(mockPush).toHaveBeenCalledWith('/accounts/manage');
  });

  it('drops the sections with nothing in them for one row of chips', async () => {
    jest.spyOn(insights, 'fetchDashboard').mockResolvedValue({ budget_statuses: [] } as never);
    const onAddTo = jest.fn();
    const ui = await render(<MoneyOverview onOpenList={jest.fn()} onAddTo={onAddTo} />);

    await fireEvent.press(await ui.findByLabelText('Add a budget'));
    expect(onAddTo).toHaveBeenLastCalledWith('budgets');
    await fireEvent.press(ui.getByLabelText('Add a bill'));
    expect(onAddTo).toHaveBeenLastCalledWith('bills');
    await fireEvent.press(ui.getByLabelText('Add a goal'));
    expect(onAddTo).toHaveBeenLastCalledWith('goals');
    // There is a card, so accounts are a section and not a chip.
    expect(ui.queryByLabelText('Add an account')).toBeNull();
    expect(ui.getByText('Accounts')).toBeTruthy();
    ['Bills & dues', 'Budgets', 'Goals', 'Set a monthly budget', 'Plan a purchase'].forEach((text) =>
      expect(ui.queryByText(text)).toBeNull()
    );
  });

  it('gives a brand-new user one place to start, account included', async () => {
    jest.spyOn(accountsLib, 'fetchAccounts').mockResolvedValue([]);
    jest.spyOn(insights, 'fetchDashboard').mockResolvedValue({ budget_statuses: [] } as never);
    const ui = await render(<MoneyOverview onOpenList={jest.fn()} onAddTo={jest.fn()} />);

    expect(await ui.findByText('Start with one of these')).toBeTruthy();
    ['a bill', 'a budget', 'a goal'].forEach((what) => expect(ui.getByLabelText(`Add ${what}`)).toBeTruthy());
    await fireEvent.press(ui.getByLabelText('Add an account'));
    expect(mockPush).toHaveBeenCalledWith('/accounts/manage');
  });

  it('does not call a section empty when it failed to load', async () => {
    jest.spyOn(accountsLib, 'fetchAccounts').mockRejectedValue(new Error('offline'));
    jest.spyOn(subscriptions, 'fetchSubscriptions').mockRejectedValue(new Error('offline'));
    jest.spyOn(insights, 'fetchDashboard').mockRejectedValue(new Error('offline'));
    global.fetch = jest.fn().mockRejectedValue(new Error('offline')) as never;
    const ui = await render(<MoneyOverview onOpenList={jest.fn()} onAddTo={jest.fn()} />);

    expect(await ui.findAllByText('This did not load. Pull down to try again.')).toHaveLength(4);
    expect(ui.getByLabelText('See all, Budgets')).toBeTruthy();
    expect(ui.queryByLabelText('Add a budget')).toBeNull();
    expect(ui.queryByText('Start with one of these')).toBeNull();
  });

  it('keeps Bills & dues for someone whose payments are further off', async () => {
    jest.spyOn(subscriptions, 'fetchSubscriptions').mockResolvedValue([
      { id: 1, name: 'Insurance', status: 'active', amount: 9000, next_due_date: '2099-01-01', billing_interval: 'yearly' },
    ] as never);
    jest.spyOn(insights, 'fetchDashboard').mockResolvedValue({ budget_statuses: [] } as never);
    const ui = await render(<MoneyOverview onOpenList={jest.fn()} onAddTo={jest.fn()} />);

    expect(await ui.findByText('Nothing due in the next 30 days.')).toBeTruthy();
    expect(ui.queryByLabelText('Add a bill')).toBeNull();
  });

  it('orders the sections, and shows three budgets with the pressing ones first', async () => {
    const budget = (id: number, name: string, status: string) => ({
      budget_id: id, name, category: '', limit_amount: 100, spent_amount: 10, status,
    });
    jest.spyOn(subscriptions, 'fetchSubscriptions').mockResolvedValue([
      { id: 1, name: 'Insurance', status: 'active', amount: 9000, next_due_date: '2099-01-01', billing_interval: 'yearly' },
    ] as never);
    jest.spyOn(insights, 'fetchDashboard').mockResolvedValue({
      budget_statuses: [
        budget(1, 'Food', 'safe'),
        budget(2, 'Travel', 'watch'),
        budget(3, 'Fun', 'safe'),
        budget(4, 'Shopping', 'exceeded'),
      ],
    } as never);
    useGoals.setState({
      goals: [goalsLib.readGoal({ id: 1, name: 'Goa', target_amount: 100, status: 'active', progress: {} })],
      loadedFor: 'test-token',
      loadedAt: Date.now(),
    });
    const ui = await render(<MoneyOverview onOpenList={jest.fn()} onAddTo={jest.fn()} />);

    await ui.findByLabelText('See all 4, Budgets');
    const headings = ui.getAllByRole('header').map((node) => node.children.join(''));
    expect(headings).toEqual(['Bills & dues', 'Accounts', 'Budgets', 'Goals']);
    expect(ui.queryAllByText(/^(Food|Travel|Fun|Shopping)$/).map((node) => node.children.join(''))).toEqual([
      'Shopping',
      'Travel',
      'Food',
    ]);
  });

  // Visual refresh (board R30-Money-Tab): the rows are redrawn, what they say and do is not.
  it('keeps a budget’s and a goal’s figures, state and press after the redraw', async () => {
    jest.spyOn(insights, 'fetchDashboard').mockResolvedValue({
      budget_statuses: [
        { budget_id: 1, name: 'Bills', category: 'Bills', limit_amount: 64000, spent_amount: 58150, status: 'watch' },
      ],
    } as never);
    useGoals.setState({
      goals: [
        goalsLib.readGoal({
          id: 5,
          name: 'Goa',
          target_amount: 60000,
          status: 'active',
          pinned: true,
          progress: { saved: 45000, percent: 75, state: 'behind', month_needed: 5000, month_set_aside: 2000 },
        }),
        goalsLib.readGoal({
          id: 6,
          name: 'Laptop',
          target_amount: 90000,
          status: 'paused',
          progress: { saved: 9000, percent: 10, state: 'paused' },
        }),
      ],
      loadedFor: 'test-token',
      loadedAt: Date.now(),
    });
    const onOpenList = jest.fn();
    const ui = await render(<MoneyOverview onOpenList={onOpenList} onAddTo={jest.fn()} />);

    // The budget: its share as a tag, and the whole row opens the list.
    expect(await ui.findByText('91%')).toBeTruthy();
    await fireEvent.press(ui.getByLabelText('Bills, ₹58,150 of ₹64,000'));
    expect(onOpenList).toHaveBeenLastCalledWith('budgets');

    // The goal: saved of target, this month's line, its state, and it opens the goal.
    expect(ui.getByText('₹45,000 of ₹60,000 · On Home')).toBeTruthy();
    expect(ui.getByText('₹2,000 of ₹5,000 this month')).toBeTruthy();
    expect(ui.getByText('Behind')).toBeTruthy();
    await fireEvent.press(ui.getByTestId('goal-row-5'));
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/goals/[id]', params: { id: '5' } });

    // A paused goal says its figures once, in the app's own words.
    expect(ui.getByText('₹9,000 of ₹90,000 so far')).toBeTruthy();
    expect(ui.queryByText('₹9,000 of ₹90,000')).toBeNull();
    expect(ui.getByText('Paused')).toBeTruthy();
  });
});
