import { fireEvent, render, waitFor, within } from '@testing-library/react-native';
import React from 'react';

import AccountDetailsScreen from '@/app/accounts/[id]';
import { AppDialogProvider } from '@/components/ui/AppDialogProvider';
import { annualFeeRowValue, reminderRowValue, usedFirstForValue } from '@/lib/account-display';
import * as accountsLib from '@/lib/accounts';
import * as billingLib from '@/lib/billing';
import * as cardProductsLib from '@/lib/card-products';
import * as emiLib from '@/lib/emi-plans';
import * as rulesLib from '@/lib/payment-rules';
import * as statementsLib from '@/lib/statements';
import * as transactionsLib from '@/lib/transactions';
import * as transfersLib from '@/lib/transfers';

const mockPush = jest.fn();
let mockParams: Record<string, string> = { id: '1' };
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return {
    router: { back: jest.fn(), push: (...args: unknown[]) => mockPush(...args) },
    useRouter: () => ({ back: jest.fn(), push: mockPush }),
    useLocalSearchParams: () => mockParams,
    useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
  };
});
jest.mock('@/hooks/use-auth-store', () => ({
  useAuthStore: () => ({ token: 'test-token', user: { username: 'Asha Rao' } }),
}));

const bill = {
  id: 41, statement_date: '2026-12-03', due_date: '2026-12-28', total_due: 41250, minimum_due: 2060,
  paid_amount: 0, remaining_due: 41250, status: 'unpaid', is_overdue: false, days_to_due: 5,
};
const summary = {
  spent_this_month: 11270, entries_this_month: 23, entries_total: 210, lifetime_spent: 184300,
  received_this_month: 18000,
};
const card = {
  id: 1, type: 'credit_card', name: 'HDFC Regalia', color: '#000', provider: 'HDFC Bank', last4: '4521',
  credit_limit: 200000, due_day: 28, reminder_enabled: true, reminder_days_before: 3, balance: 0,
  summary: {
    ...summary,
    current_statement: bill,
    annual_fee: {
      fee: 2500, fee_month: 'March', renewal_date: '2027-03-14', spent: 188000, waiver_spend: 300000,
      remaining_to_waive: 112000, waived: false,
    },
    limit: {
      credit_limit: 200000, outstanding: 58000, emi_blocked_principal: 12000, available_limit: 130000,
      utilisation_pct: 29, outstanding_source: 'statement',
    },
  },
};
const plan = {
  id: 9, title: 'iPhone 16', status: 'active', monthly_amount: 4000, principal: 24000, annual_rate_pct: 0,
  installments: [],
  progress: { installments_paid: 3, installments_total: 6, principal_remaining: 12000 },
};
const transfer = { id: 5, from_account_id: 2, to_account_id: 1, amount: 18000, date: '2026-12-02', kind: 'card_payment' };
const savings = { id: 2, type: 'bank', name: 'Salary', color: '#000', provider: 'HDFC Bank', last4: '9911', balance: 5000, summary };
const wallet = { id: 3, type: 'wallet', name: 'Paytm', color: '#000', balance: 0, summary };

const load = (account: Record<string, unknown>, over: { plans?: unknown[]; rules?: unknown[]; transfers?: unknown[]; gap?: unknown } = {}) => {
  jest.spyOn(accountsLib, 'fetchAccounts').mockResolvedValue([account, account.id === 2 ? card : savings, wallet] as never);
  jest.spyOn(accountsLib, 'fetchAccountCategories').mockResolvedValue({
    month: '2026-12', previous_month: '2026-11', total: 7440, previous_total: 5000,
    categories: [
      { category: 'Shopping', amount: 3270, percentage: 44, previous_amount: 3000 },
      { category: 'Food & Drinks', amount: 4170, percentage: 56, previous_amount: 2000 },
    ],
  } as never);
  jest.spyOn(billingLib, 'fetchBillingStatus').mockRejectedValue(new Error('not needed'));
  jest.spyOn(cardProductsLib, 'fetchCardProducts').mockResolvedValue([] as never);
  jest.spyOn(emiLib, 'fetchCardEMIPlans').mockResolvedValue((over.plans ?? [plan]) as never);
  jest.spyOn(rulesLib, 'listPaymentRules').mockResolvedValue((over.rules ?? [
    { id: 1, account_id: 1, phrase: 'Fuel' },
    { id: 2, account_id: 1, phrase: 'Groceries' },
    { id: 3, account_id: 2, phrase: 'Rent' },
  ]) as never);
  jest.spyOn(statementsLib, 'fetchStatement').mockResolvedValue({
    ...bill,
    reconciliation: over.gap ?? {
      state: 'under', gap: 3200, unitemized_amount: 3200, statement_total: 41250, itemized_total: 38050,
      cycle_start: '2026-11-04', cycle_end: '2026-12-03', entries_count: 20,
    },
  } as never);
  jest.spyOn(transactionsLib, 'loadTransactions').mockResolvedValue([] as never);
  jest.spyOn(transfersLib, 'fetchTransfers').mockResolvedValue((over.transfers ?? [transfer]) as never);
};

const open = () =>
  render(
    <AppDialogProvider>
      <AccountDetailsScreen />
    </AppDialogProvider>
  );

describe('Cleaner card page (C8)', () => {
  beforeEach(() => {
    mockPush.mockClear();
    mockParams = { id: '1' };
  });
  afterEach(() => jest.restoreAllMocks());

  it('keeps the bill, its minimum and what is not itemised, in one card', async () => {
    load(card);
    const ui = await open();
    expect(await ui.findByText('Minimum due ₹2,060')).toBeTruthy();
    expect(ui.getByText('Record payment')).toBeTruthy();
    expect(ui.queryByText(/Your bill is/)).toBeNull();
    await fireEvent.press(await ui.findByTestId('statement-gap'));
    expect(ui.getByText('₹3,200 not itemised yet')).toBeTruthy();
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/statements/[id]', params: { id: '41' } });
  });

  it('says how everything else stands on one line each', async () => {
    load(card);
    const ui = await open();
    const label = async (id: string) => (await ui.findByTestId(id)).props.accessibilityLabel;
    expect(await label('account-row-fee')).toBe('Annual fee, ₹2,500 · renews in March');
    expect(await label('account-row-emis')).toBe('EMIs, 1 active · ₹12,000 held');
    await waitFor(async () => expect(await label('account-row-rules')).toBe('Used first for, Fuel, Groceries'));
    expect(await label('account-row-categories')).toBe('Where it went, Food & Drinks ₹4,170');
    expect(await label('account-row-transfers')).toBe('Transfers, 1');
    const month = within(ui.getByTestId('account-month'));
    ['Spent', 'Transactions', 'Paid off', 'All time'].forEach((name) => expect(month.getByText(name)).toBeTruthy());
    // The blocks are behind the lines, not on the page as well.
    expect(ui.queryByTestId('annual-fee-card')).toBeNull();
    expect(ui.queryByTestId('payment-rules-section')).toBeNull();
    expect(ui.queryByTestId('account-categories')).toBeNull();
    expect(ui.queryByText('Edit account')).toBeNull();
  });

  it('opens what was on the page from its line', async () => {
    load(card);
    const ui = await open();
    await fireEvent.press(await ui.findByTestId('account-row-fee'));
    expect(await ui.findByText(/₹1,12,000 more by/)).toBeTruthy();
    await fireEvent.press(ui.getByTestId('account-row-emis'));
    await fireEvent.press(await ui.findByLabelText('EMI plan for iPhone 16'));
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/emi-plans/[id]', params: { id: '9' } });
    await fireEvent.press(ui.getByTestId('account-row-statements'));
    await fireEvent.press(await ui.findByText('All statements'));
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/statements', params: { accountId: '1' } });
    await fireEvent.press(ui.getByTestId('account-row-transfers'));
    await fireEvent.press(await ui.findByTestId('account-transfer-5'));
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/transfers/manage', params: { id: '5' } });
    // A card's bill is paid, not transferred to, so it offers no Move money.
    expect(ui.queryByTestId('account-transfer')).toBeNull();
  });

  it('hides EMIs when there are none, and keeps adding one in the actions', async () => {
    load(card, { plans: [] });
    const ui = await open();
    await ui.findByTestId('account-row-fee');
    expect(ui.queryByTestId('account-row-emis')).toBeNull();
    await fireEvent.press(ui.getByLabelText('Account actions'));
    expect(await ui.findByTestId('account-add-emi')).toBeTruthy();
    expect(ui.getByText('Edit account')).toBeTruthy();
  });

  it('counts "Which card is this?" as one more thing to set up', async () => {
    load({ ...card, provider_id: 'hdfc' });
    jest.spyOn(cardProductsLib, 'fetchCardProducts').mockResolvedValue([{ id: 'hdfc-regalia' }] as never);
    const ui = await open();
    const row = await ui.findByTestId('account-setup');
    const [, done, total] = /(\d+) of (\d+)/.exec(row.props.accessibilityLabel) ?? [];
    expect(Number(total) - Number(done)).toBe(1);
    await fireEvent.press(row);
    await fireEvent.press(await ui.findByTestId('setup-add-product'));
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/accounts/manage', params: { id: '1' } });
  });

  it('explains an estimate behind the "?" on the ring', async () => {
    const estimate = { ...card.summary.limit, outstanding_source: 'ledger' };
    load({ ...card, summary: { ...card.summary, current_statement: undefined, limit: estimate } });
    const ui = await open();
    expect(await ui.findByText('Track your bill')).toBeTruthy();
    expect(ui.queryByTestId('card-limit-why')).toBeNull();
    await fireEvent.press(ui.getByTestId('card-limit-help'));
    expect(ui.getByTestId('card-limit-why')).toBeTruthy();
    expect(ui.queryByTestId('account-row-statements')).toBeNull();
  });

  it('gives a bank account the same page without the card lines', async () => {
    mockParams = { id: '2' };
    load(savings, { transfers: [] });
    const ui = await open();
    await waitFor(() =>
      expect(ui.getByTestId('account-row-rules').props.accessibilityLabel).toBe('Used first for, Rent')
    );
    expect(ui.getByText('Money in')).toBeTruthy();
    ['account-row-reminder', 'account-row-fee', 'account-row-emis', 'account-row-statements'].forEach((id) =>
      expect(ui.queryByTestId(id)).toBeNull()
    );
    // Nothing moved yet: the line starts a transfer.
    await fireEvent.press(await ui.findByTestId('account-transfer'));
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/transfers/manage', params: { from: '2' } });
  });

  it('keeps Move money beside the transfers it made', async () => {
    mockParams = { id: '2' };
    load(savings);
    const ui = await open();
    await fireEvent.press(await ui.findByTestId('account-row-transfers'));
    await fireEvent.press(await ui.findByText('Move money'));
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/transfers/manage', params: { from: '2' } });
  });

  it('words each value on its own', () => {
    expect(reminderRowValue('Reminders off')).toBe('Off');
    expect(reminderRowValue('Reminder tomorrow')).toBe('Tomorrow');
    expect(reminderRowValue('Reminder 25 Dec')).toBe('25 Dec');
    expect(annualFeeRowValue({ fee: 500, renewal_date: '', fee_month: 'July' })).toBe('₹500 · renews in July');
    expect(usedFirstForValue([])).toBe('Nothing yet');
  });
});
