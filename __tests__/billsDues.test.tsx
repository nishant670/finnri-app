import { fireEvent, render } from '@testing-library/react-native';
import React from 'react';

import { UpcomingPanel } from '@/components/money/UpcomingPanel';
import type { Account } from '@/lib/accounts';
import * as refundables from '@/lib/refundables';
import type { Subscription } from '@/lib/subscriptions';

jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return {
    useFocusEffect: (callback: () => void) => useEffect(callback, [callback]),
    useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
    useScrollToTop: () => undefined,
  };
});
jest.mock('@/hooks/use-auth-store', () => ({ useAuthStore: () => ({ token: 'test-token' }) }));
jest.mock('@/components/ui/AppDialogProvider', () => ({
  useAppDialog: () => ({ confirm: jest.fn().mockResolvedValue(false), alert: jest.fn() }),
}));

const inDays = (days: number) => {
  const date = new Date();
  date.setDate(date.getDate() + days);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${String(date.getDate()).padStart(2, '0')}`;
};

const item = (overrides: Partial<Subscription>): Subscription =>
  ({
    id: 1,
    user_id: 1,
    name: 'Netflix',
    merchant: '',
    category: 'Entertainment',
    amount: 649,
    currency: 'INR',
    billing_interval: 'monthly',
    next_due_date: inDays(2),
    status: 'active',
    reminder_days: 3,
    cancel_before_due: false,
    autopay: false,
    payment_mode: 'UPI',
    transaction_tag: '',
    purpose_type: '',
    notes: '',
    total_instalments: 0,
    instalments_paid: 0,
    days_until_due: 2,
    due_state: 'due_soon',
    kind: 'subscription',
    created_at: '',
    updated_at: '',
    ...overrides,
  }) as Subscription;

// 2 Dec device pass: a 30-day list held every monthly payment, 39 rows long,
// above a catalogue that listed them all again.
describe('Bills & dues, laid out', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    jest.spyOn(refundables, 'fetchRefundables').mockResolvedValue([]);
  });

  const panel = (subscriptions: Subscription[], accounts: Account[] = []) => (
    <UpcomingPanel
      scroll={false}
      prefetchedAccounts={accounts}
      prefetchedSubscriptions={subscriptions}
      onOpenRecurring={jest.fn()}
      onAddRecurring={jest.fn()}
    />
  );

  it('leads with the month, then only what needs doing this week', async () => {
    const ui = await render(
      panel([
        item({ id: 1, name: 'Netflix', next_due_date: inDays(2) }),
        item({ id: 2, name: 'Car loan', amount: 9000, next_due_date: inDays(12), kind: 'loan' }),
        item({ id: 3, name: 'Gold SIP', amount: 2000, next_due_date: inDays(13), kind: 'investment' }),
      ])
    );

    await ui.findByTestId('bills-month');
    expect(await ui.findByText('Needs you this week')).toBeTruthy();
    expect(ui.getByText('Netflix')).toBeTruthy();
    expect(ui.getByTestId('due-mark-paid-1')).toBeTruthy();

    // The rest is one row for its week, and opens in place.
    expect(ui.queryByText('Car loan')).toBeNull();
    const week = ui.getByTestId('due-fold-week-0');
    // Once over the group, once on the week's own row.
    expect(ui.getAllByText('₹11,000')).toHaveLength(2);
    await fireEvent.press(week);
    expect(await ui.findByText('Car loan')).toBeTruthy();
    expect(ui.getByText('Gold SIP')).toBeTruthy();
  });

  it('keeps autopay out of the way, in one row', async () => {
    const ui = await render(
      panel([
        item({ id: 1, name: 'Rent', next_due_date: inDays(1) }),
        item({ id: 2, name: 'Nifty SIP', next_due_date: inDays(3), autopay: true, kind: 'investment' }),
        item({ id: 3, name: 'ELSS SIP', next_due_date: inDays(4), autopay: true, kind: 'investment' }),
      ])
    );

    expect(await ui.findByText('2 on autopay this week')).toBeTruthy();
    expect(ui.queryByText('Nifty SIP')).toBeNull();
    await fireEvent.press(ui.getByTestId('due-fold-autopay'));
    expect(await ui.findByText('Nifty SIP')).toBeTruthy();
  });

  it('fills the last week row to its last date', async () => {
    const ui = await render(
      panel([
        item({ id: 1, name: 'Day 29', amount: 100, next_due_date: inDays(29) }),
        item({ id: 2, name: 'Day 34', amount: 200, next_due_date: inDays(34) }),
        item({ id: 3, name: 'Day 36', amount: 400, next_due_date: inDays(36) }),
      ])
    );
    await fireEvent.press(await ui.findByTestId('due-fold-week-3'));
    expect(await ui.findByText('Day 34')).toBeTruthy();
    expect(ui.queryByText('Day 36')).toBeNull();
  });

  it('says so when the week is clear', async () => {
    const ui = await render(panel([item({ id: 1, name: 'Insurance', next_due_date: inDays(20) })]));
    expect(await ui.findByTestId('bills-week-clear')).toBeTruthy();
    expect(ui.queryByText('Needs you this week')).toBeNull();
  });
});
