import { fireEvent, render, waitFor } from '@testing-library/react-native';
import React from 'react';

import { SubscriptionsPanel } from '@/components/money/SubscriptionsPanel';
import * as accounts from '@/lib/accounts';
import * as insights from '@/lib/insights';
import * as merchants from '@/lib/merchant-suggestions';
import * as recurring from '@/lib/recurring';
import { buildRecurringPayload, emptyExtraFigures } from '@/lib/subscription-form';
import * as subscriptions from '@/lib/subscriptions';
import { SubscriptionChangedError, updateSubscription, type Subscription } from '@/lib/subscriptions';

// A form opened before autopay (or Mark paid elsewhere) moved the item must not
// put its old schedule back: the update sends what it read, the API answers
// 409, and the panel reloads and says so.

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
const mockAlert = jest.fn().mockResolvedValue(undefined);
const mockConfirm = jest.fn().mockResolvedValue(false);
jest.mock('@/components/ui/AppDialogProvider', () => ({
  useAppDialog: () => ({ confirm: mockConfirm, alert: mockAlert }),
}));

const loan = {
  id: 1,
  user_id: 1,
  name: 'Bike loan',
  merchant: '',
  category: 'Bills',
  amount: 1938,
  currency: 'INR',
  billing_interval: 'monthly',
  next_due_date: '2026-09-02T00:00:00Z',
  status: 'active',
  reminder_days: 3,
  cancel_before_due: false,
  autopay: false,
  payment_mode: 'Cash',
  transaction_tag: 'EMI',
  purpose_type: 'normal_spend',
  notes: '',
  kind: 'loan',
  total_instalments: 3,
  instalments_paid: 2,
  days_until_due: 0,
  due_state: 'due',
  created_at: '',
  updated_at: '',
  schedule: { monthly_equivalent: 1938, total_instalments: 3, instalments_paid: 2, remaining_instalments: 1 },
} as unknown as Subscription;

const paidOff = {
  ...loan,
  next_due_date: '2026-10-02',
  status: 'cancelled',
  instalments_paid: 3,
} as unknown as Subscription;

const formValues = {
  name: 'Bike loan',
  merchant: '',
  category: 'Bills',
  amount: '1938',
  interval: 'monthly' as const,
  nextDueDate: '2026-09-02',
  status: 'paused' as const,
  reminderDays: 3,
  cancelBeforeDue: false,
  cancelOnDate: '',
  autopay: false,
  paymentMode: 'Cash',
  accountID: null,
  notes: '',
  formKind: 'loan' as const,
  startDate: '',
  totalEmis: '3',
  emisPaid: '2',
  loanType: '' as const,
  lender: '',
  principal: '',
  ratePct: '',
  processingFee: '',
  foreclosurePct: '',
  platform: '',
  stepUpPct: '',
  goalId: undefined,
  logPayment: false,
  extraFigures: emptyExtraFigures(false),
  kindMeta: recurring.recurringKindMeta.loan,
};

const mockPanelData = () => {
  jest.spyOn(subscriptions, 'syncSubscriptionReminders').mockResolvedValue(0);
  jest.spyOn(accounts, 'fetchAccounts').mockResolvedValue([]);
  jest.spyOn(insights, 'fetchDashboard').mockResolvedValue({ recurring_candidates: [] } as never);
  jest.spyOn(merchants, 'fetchMerchantSuggestions').mockResolvedValue([]);
  return jest.spyOn(recurring, 'fetchRecurring').mockResolvedValue({
    summary: { monthly_total: 1938, by_kind: { loan: 1938 }, active_count: 1, next_due: null },
    items: [loan],
    card_emis: [],
  } as never);
};

describe('stale recurring edit', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    mockAlert.mockClear();
    mockConfirm.mockClear();
  });

  it('sends the due date and status the form read, not what it now holds', () => {
    const edited = buildRecurringPayload({ ...formValues, editing: loan });
    expect(edited).toMatchObject({
      status: 'paused',
      expected_next_due_date: '2026-09-02',
      expected_status: 'active',
    });
    const created = buildRecurringPayload({ ...formValues, editing: null });
    expect(created).not.toHaveProperty('expected_next_due_date');
    expect(created).not.toHaveProperty('expected_status');
  });

  it('turns a 409 into SubscriptionChangedError carrying the item as it stands', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: false,
      status: 409,
      json: async () => ({ error: 'subscription_changed', subscription: paidOff }),
    } as Response);
    const failure = await updateSubscription('test-token', 1, {
      name: 'Bike loan',
      amount: 1938,
      next_due_date: '2026-09-02',
      expected_next_due_date: '2026-09-02',
      expected_status: 'active',
    }).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(SubscriptionChangedError);
    expect((failure as SubscriptionChangedError).current?.status).toBe('cancelled');
    const sent = JSON.parse(String(fetchSpy.mock.calls[0][1]?.body));
    expect(sent).toMatchObject({ expected_next_due_date: '2026-09-02', expected_status: 'active' });
  });

  it('closes the form, reloads and explains when the save is refused', async () => {
    const listSpy = mockPanelData();
    const updateSpy = jest
      .spyOn(subscriptions, 'updateSubscription')
      .mockRejectedValue(new SubscriptionChangedError(paidOff));

    const { findByTestId, findByText, findByLabelText, queryByText } = await render(
      <SubscriptionsPanel embedded />
    );
    await fireEvent.press(await findByTestId('recurring-kind-loan'));
    await fireEvent.press(await findByText('Bike loan'));
    await fireEvent.press(await findByLabelText('Edit Bike loan'));
    await fireEvent.press(await findByText('Save changes'));

    await waitFor(() => expect(mockAlert).toHaveBeenCalled());
    expect(updateSpy.mock.calls[0][2]).toMatchObject({
      expected_next_due_date: '2026-09-02',
      expected_status: 'active',
    });
    expect(mockAlert.mock.calls[0][0]).toMatchObject({
      title: 'Updated while you were editing',
      tone: 'warning',
      message: expect.stringContaining('paid off or closed'),
    });
    // The list is read again and the stale form is gone.
    expect(listSpy).toHaveBeenCalledTimes(2);
    expect(queryByText('Save changes')).toBeNull();
  });

  it('Cancel on a stale row reloads and says so instead of overwriting', async () => {
    const listSpy = mockPanelData();
    const updateSpy = jest
      .spyOn(subscriptions, 'updateSubscription')
      .mockRejectedValue(new SubscriptionChangedError(paidOff));

    // Cancel asks first now; this is the "Cancel it" answer.
    mockConfirm.mockResolvedValueOnce(true);
    const { findByTestId, findByText, findByLabelText } = await render(<SubscriptionsPanel embedded />);
    await fireEvent.press(await findByTestId('recurring-kind-loan'));
    await fireEvent.press(await findByText('Bike loan'));
    await fireEvent.press(await findByLabelText('Cancel Bike loan'));

    await findByText('Bike loan changed a moment ago. Check it and try again.');
    expect(updateSpy.mock.calls[0][2]).toMatchObject({
      status: 'cancelled',
      expected_next_due_date: '2026-09-02',
      expected_status: 'active',
    });
    expect(listSpy).toHaveBeenCalledTimes(2);
    expect(mockAlert).not.toHaveBeenCalled();
  });
});
