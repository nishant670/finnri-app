import { fireEvent, render, waitFor } from '@testing-library/react-native';
import React from 'react';

import ManageAccountScreen from '@/app/accounts/manage';
import * as accountsLib from '@/lib/accounts';

jest.mock('expo-router', () => ({
  router: { back: jest.fn(), push: jest.fn() },
  useRouter: () => ({ back: jest.fn(), push: jest.fn() }),
  useLocalSearchParams: () => ({}),
}));
jest.mock('@/hooks/use-auth-store', () => ({ useAuthStore: () => ({ token: 'test-token' }) }));

describe('Add an account in one sheet (P21)', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    jest.spyOn(accountsLib, 'fetchAccountProviders').mockResolvedValue([]);
    jest.spyOn(accountsLib, 'fetchAccounts').mockResolvedValue([]);
  });

  it('takes the type, the name and the details on one screen, with one Save', async () => {
    const save = jest
      .spyOn(accountsLib, 'saveAccount')
      .mockResolvedValue({ id: 7, type: 'upi', name: 'Daily UPI', color: '#00D2B4' } as never);
    const ui = await render(<ManageAccountScreen />);

    expect(ui.getByText('What are you adding?')).toBeTruthy();
    expect(ui.queryByText('Continue')).toBeNull();

    await fireEvent.press(ui.getByTestId('account-type-upi'));
    expect(ui.getByText('Add an account')).toBeTruthy();
    await fireEvent.changeText(ui.getByLabelText('Account name'), 'Daily UPI');
    expect(ui.getByText('More details')).toBeTruthy();
    await fireEvent.press(ui.getByTestId('account-save'));

    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.calls[0][1]).toMatchObject({ type: 'upi', name: 'Daily UPI' });
  });

  const issuers = [
    { id: 'sbi', display_name: 'SBI Card', asset_key: 'credit-card' },
    { id: 'hdfc', display_name: 'HDFC Bank', asset_key: 'bank' },
  ] as never;

  it('labels every field and fills the name in from the card', async () => {
    jest.spyOn(accountsLib, 'fetchAccountProviders').mockResolvedValue(issuers);
    const ui = await render(<ManageAccountScreen />);
    await fireEvent.press(ui.getByTestId('account-type-bank'));
    expect(ui.getByText('What is it?')).toBeTruthy();
    expect(ui.getByLabelText('Account name').props.value).toBe('Bank Account');

    await fireEvent.press(ui.getByTestId('account-type-credit_card'));
    expect(ui.getByText('Which card?')).toBeTruthy();
    expect(ui.getByText('Save card')).toBeTruthy();
    expect(ui.getByText('Filled in for you. Change it to what you call this card.')).toBeTruthy();

    await fireEvent(ui.getByLabelText('Which card?'), 'focus');
    await fireEvent.press(await ui.findByText('SBI Card'));
    await fireEvent.changeText(ui.getByLabelText('Last 4 digits'), '4321');
    expect(ui.getByLabelText('Account name').props.value).toBe('SBI Card ••4321');
  });

  it('stops following the card once the name has been typed', async () => {
    const ui = await render(<ManageAccountScreen />);
    await fireEvent.press(ui.getByTestId('account-type-bank'));
    await fireEvent.changeText(ui.getByLabelText('Account name'), 'Salary');
    await fireEvent.changeText(ui.getByLabelText('Last 4 digits'), '1234');
    await fireEvent.press(ui.getByTestId('account-type-wallet'));
    expect(ui.getByLabelText('Account name').props.value).toBe('Salary');
    expect(ui.queryByText(/Filled in for you/)).toBeNull();
  });

  // 2 Dec device pass: five chips over an empty page, three types off-screen.
  it('shows every type on the first screen, each with a line saying what it is', async () => {
    const ui = await render(<ManageAccountScreen />);
    for (const type of ['bank', 'wallet', 'cash', 'upi', 'debit_card', 'credit_card', 'pay_later', 'other']) {
      expect(ui.getByTestId(`account-type-${type}`)).toBeTruthy();
    }
    expect(ui.getByText('Where your money sits')).toBeTruthy();
    expect(ui.getByText('LazyPay, Simpl, CRED flash')).toBeTruthy();
    expect(ui.queryByTestId('account-type-more')).toBeNull();

    await fireEvent.press(ui.getByTestId('account-type-pay_later'));
    expect(ui.getByText('Which lender?')).toBeTruthy();
    expect(ui.queryByLabelText('Last 4 digits')).toBeNull();
  });

  it('asks a bank account and a wallet for the balance up front, not inside the fold', async () => {
    const ui = await render(<ManageAccountScreen />);
    await fireEvent.press(ui.getByTestId('account-type-bank'));
    expect(ui.getByText('Balance today')).toBeTruthy();
    expect(ui.getByText('Colour, default')).toBeTruthy();

    await fireEvent.press(ui.getByTestId('account-type-debit_card'));
    expect(ui.queryByText('Current balance')).toBeNull();
    expect(ui.getByText('Balance, colour, default')).toBeTruthy();
  });

  it('points out an account that looks like one already added', async () => {
    jest.spyOn(accountsLib, 'fetchAccountProviders').mockResolvedValue(issuers);
    jest.spyOn(accountsLib, 'fetchAccounts').mockResolvedValue([
      { id: 3, type: 'bank', name: 'HDFC Bank', color: '#000', provider: 'HDFC Bank', provider_id: 'hdfc' },
    ] as never);
    const ui = await render(<ManageAccountScreen />);
    await fireEvent.press(ui.getByTestId('account-type-bank'));
    expect(ui.queryByTestId('account-twin-note')).toBeNull();
    await fireEvent(ui.getByLabelText('Which bank?'), 'focus');
    await fireEvent.press(await ui.findByText('HDFC Bank'));
    expect(await ui.findByTestId('account-twin-note')).toBeTruthy();
    expect(ui.getByText(/You already have HDFC Bank/)).toBeTruthy();
  });

  it('does not call a second card or UPI ID a twin of one that has its own', async () => {
    jest.spyOn(accountsLib, 'fetchAccountProviders').mockResolvedValue(issuers);
    jest.spyOn(accountsLib, 'fetchAccounts').mockResolvedValue([
      { id: 3, type: 'bank', name: 'HDFC Bank ••1234', color: '#000', provider_id: 'hdfc', last4: '1234', identifier: '1234' },
    ] as never);
    const ui = await render(<ManageAccountScreen />);
    await fireEvent.press(ui.getByTestId('account-type-bank'));
    await fireEvent(ui.getByLabelText('Which bank?'), 'focus');
    await fireEvent.press(await ui.findByText('HDFC Bank'));
    expect(ui.queryByTestId('account-twin-note')).toBeNull();
    await fireEvent.changeText(ui.getByLabelText('Last 4 digits'), '9999');
    expect(ui.queryByTestId('account-twin-note')).toBeNull();
    await fireEvent.changeText(ui.getByLabelText('Last 4 digits'), '1234');
    expect(ui.getByTestId('account-twin-note')).toBeTruthy();
  });

  it('lets the default switch on the added screen be turned back off', async () => {
    jest.spyOn(accountsLib, 'fetchAccounts').mockResolvedValue([
      { id: 3, type: 'bank', name: 'SBI Savings', color: '#000', is_default: true },
    ] as never);
    jest
      .spyOn(accountsLib, 'saveAccount')
      .mockResolvedValue({ id: 7, type: 'bank', name: 'Bank Account', color: '#54A0FF', is_default: false } as never);
    const update = jest
      .spyOn(accountsLib, 'updateAccount')
      .mockImplementation(async (_token, id, payload) => ({ id, ...payload }) as never);
    const ui = await render(<ManageAccountScreen />);
    await fireEvent.press(ui.getByTestId('account-type-bank'));
    await fireEvent.press(ui.getByTestId('account-save'));

    const toggle = await ui.findByTestId('account-success-default');
    await fireEvent(toggle, 'valueChange', true);
    await waitFor(() => expect(update).toHaveBeenCalledWith('test-token', 7, expect.objectContaining({ is_default: true })));
    expect(await ui.findByText(/Turn off to go back to SBI Savings/)).toBeTruthy();

    await fireEvent(ui.getByTestId('account-success-default'), 'valueChange', false);
    await waitFor(() => expect(update).toHaveBeenCalledWith('test-token', 3, expect.objectContaining({ is_default: true })));
    expect(ui.getByTestId('account-success-default').props.value).toBe(false);
  });

  it('folds limit, due date, colour and default, and saves what is in there', async () => {
    const save = jest
      .spyOn(accountsLib, 'saveAccount')
      .mockResolvedValue({ id: 7, type: 'credit_card', name: 'Card', color: '#8257E5' } as never);
    const ui = await render(<ManageAccountScreen />);
    await fireEvent.press(ui.getByTestId('account-type-credit_card'));
    expect(ui.getByText('Limit, due date, colour, default')).toBeTruthy();
    expect(ui.queryByPlaceholderText('500')).toBeNull();

    await fireEvent.press(ui.getByTestId('account-more-details'));
    // One level of fold: everything inside is on show at once.
    await fireEvent.changeText(ui.getByPlaceholderText('500'), '999');
    await fireEvent.press(ui.getByLabelText('Use as default account'));
    await fireEvent.press(ui.getByTestId('account-save'));

    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.calls[0][1]).toMatchObject({ annual_fee: 999, is_default: true });
  });

  it('keeps cash in hand on show, since it is all a cash account has', async () => {
    const ui = await render(<ManageAccountScreen />);
    await fireEvent.press(ui.getByTestId('account-type-cash'));
    expect(ui.getByText('Cash in hand')).toBeTruthy();
    expect(ui.getByText('Colour, default')).toBeTruthy();
  });

  it('will not save a blank name', async () => {
    const save = jest.spyOn(accountsLib, 'saveAccount');
    const ui = await render(<ManageAccountScreen />);
    await fireEvent.press(ui.getByTestId('account-type-bank'));
    await fireEvent.changeText(ui.getByLabelText('Account name'), '   ');
    await fireEvent.press(ui.getByTestId('account-save'));
    expect(ui.getByText('Give this account a name.')).toBeTruthy();
    expect(save).not.toHaveBeenCalled();
  });

  // 24 Nov device pass: with Bank preselected, two cards were saved as banks.
  it('asks what it is before showing any field, with nothing picked', async () => {
    const ui = await render(<ManageAccountScreen />);
    expect(ui.getByTestId('account-type-prompt')).toBeTruthy();
    expect(ui.getByTestId('account-type-bank').props.accessibilityState).toMatchObject({
      selected: false,
    });
    expect(ui.queryByLabelText('Account name')).toBeNull();
    expect(ui.queryByTestId('account-save')).toBeNull();

    await fireEvent.press(ui.getByTestId('account-type-credit_card'));
    expect(ui.queryByTestId('account-type-prompt')).toBeNull();
    expect(ui.getByText('Save card')).toBeTruthy();
  });

  it('keeps the type for Add another account', async () => {
    jest
      .spyOn(accountsLib, 'saveAccount')
      .mockResolvedValue({ id: 7, type: 'credit_card', name: 'Card ••1234', color: '#8257E5' } as never);
    const ui = await render(<ManageAccountScreen />);
    await fireEvent.press(ui.getByTestId('account-type-credit_card'));
    await fireEvent.press(ui.getByTestId('account-save'));
    await fireEvent.press(await ui.findByText('Add another account'));

    expect(ui.getByTestId('account-type-credit_card').props.accessibilityState).toMatchObject({
      selected: true,
    });
    expect(ui.getByText('Save card')).toBeTruthy();
  });
});
