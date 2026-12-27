import { fireEvent, render, waitFor } from '@testing-library/react-native';
import React from 'react';

import { SubscriptionsPanel } from '@/components/money/SubscriptionsPanel';
import * as accounts from '@/lib/accounts';
import * as insights from '@/lib/insights';
import * as merchants from '@/lib/merchant-suggestions';
import * as recurring from '@/lib/recurring';
import { describeCancelRecurring } from '@/lib/subscription-form';
import * as subscriptions from '@/lib/subscriptions';
import type { Subscription } from '@/lib/subscriptions';

// Cancel on a recurring item used to act on the tap: no question, and nothing
// to say it had happened but the item moving into the folded "Cancelled" row
// (27 Dec 2026 walk). Delete, one row below it in the same sheet, always asked.

jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return {
    useFocusEffect: (callback: () => void) => useEffect(callback, [callback]),
    useLocalSearchParams: () => ({}),
    useRouter: () => ({ push: jest.fn(), back: jest.fn(), setParams: jest.fn() }),
    useScrollToTop: () => undefined,
  };
});
jest.mock('@/hooks/use-auth-store', () => ({ useAuthStore: () => ({ token: 'test-token' }) }));
const mockConfirm = jest.fn();
jest.mock('@/components/ui/AppDialogProvider', () => ({
  useAppDialog: () => ({ confirm: mockConfirm, alert: jest.fn().mockResolvedValue(undefined) }),
}));

const netflix = {
  id: 4,
  user_id: 1,
  name: 'Netflix',
  merchant: 'Netflix',
  category: 'Entertainment',
  amount: 649,
  currency: 'INR',
  billing_interval: 'monthly',
  next_due_date: '2027-01-05T00:00:00Z',
  status: 'active',
  reminder_days: 3,
  cancel_before_due: true,
  autopay: false,
  payment_mode: 'UPI',
  transaction_tag: 'Subscription',
  purpose_type: 'normal_spend',
  notes: '',
  kind: 'subscription',
  days_until_due: 8,
  due_state: 'upcoming',
  created_at: '',
  updated_at: '',
} as unknown as Subscription;

const mockPanelData = () => {
  jest.spyOn(subscriptions, 'syncSubscriptionReminders').mockResolvedValue(0);
  jest.spyOn(accounts, 'fetchAccounts').mockResolvedValue([]);
  jest.spyOn(insights, 'fetchDashboard').mockResolvedValue({ recurring_candidates: [] } as never);
  jest.spyOn(merchants, 'fetchMerchantSuggestions').mockResolvedValue([]);
  return jest.spyOn(recurring, 'fetchRecurring').mockResolvedValue({
    summary: { monthly_total: 649, by_kind: { subscription: 649 }, active_count: 1, next_due: null },
    items: [netflix],
    card_emis: [],
  } as never);
};

const openActions = async () => {
  const screen = await render(<SubscriptionsPanel embedded />);
  await fireEvent.press(await screen.findByTestId('recurring-kind-subscription'));
  await fireEvent.press(await screen.findByText('Netflix'));
  return screen;
};

describe('cancelling a recurring item asks first', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    mockConfirm.mockReset();
  });

  it('"Keep it" sends nothing and leaves the list alone', async () => {
    const listSpy = mockPanelData();
    const updateSpy = jest.spyOn(subscriptions, 'updateSubscription');
    mockConfirm.mockResolvedValue(false);

    const { findByLabelText } = await openActions();
    await fireEvent.press(await findByLabelText('Cancel Netflix'));

    await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(1));
    expect(mockConfirm.mock.calls[0][0]).toMatchObject({
      title: 'Cancel Netflix?',
      confirmLabel: 'Cancel it',
      cancelLabel: 'Keep it',
    });
    // A plain question: the item is kept and can be set Active again, so it
    // is neither the red bin nor the stop sign.
    expect(mockConfirm.mock.calls[0][0]).not.toHaveProperty('destructive');
    expect(mockConfirm.mock.calls[0][0]).not.toHaveProperty('tone');
    expect(updateSpy).not.toHaveBeenCalled();
    expect(listSpy).toHaveBeenCalledTimes(1);
  });

  it('"Cancel it" cancels, as the tap alone used to', async () => {
    const listSpy = mockPanelData();
    const updateSpy = jest
      .spyOn(subscriptions, 'updateSubscription')
      .mockResolvedValue({ ...netflix, status: 'cancelled' } as never);
    mockConfirm.mockResolvedValue(true);

    const { findByLabelText } = await openActions();
    await fireEvent.press(await findByLabelText('Cancel Netflix'));

    await waitFor(() => expect(updateSpy).toHaveBeenCalledTimes(1));
    expect(updateSpy.mock.calls[0][1]).toBe(4);
    expect(updateSpy.mock.calls[0][2]).toMatchObject({ status: 'cancelled', cancel_before_due: false });
    await waitFor(() => expect(listSpy).toHaveBeenCalledTimes(2));
  });

  it('says what stops, what stays and how to turn it back on, for a payment and for income', () => {
    const payment = describeCancelRecurring('Netflix', 'subscription');
    expect(payment.message).toContain('Past payments stay');
    expect(payment.message).toContain('turn it back on from Edit');
    const salary = describeCancelRecurring('Salary', 'income');
    expect(salary.title).toBe('Cancel Salary?');
    expect(salary.message).toContain("won't be expected");
    expect(salary.message).not.toContain('payments');
    expect(describeCancelRecurring('  ', 'bill').title).toBe('Cancel this?');
  });
});
